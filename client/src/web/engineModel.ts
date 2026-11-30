import * as ort from 'onnxruntime-web/wasm';
import { EngineError } from './protocol';

// The browser and desktop use the same complete ONNX graph and float32 weights.
const MODEL_SHA256 = 'c4d54a682bace32f25136ef83ca2c9d403e8f8193775efeb995172a0d95a8e0c';
const MODEL_SIZE = 31_250_929;

interface EngineManifest {
  version: number;
  model: { file: string; sha256: string; bytes: number; packedBytes: number; spans: [number, number][] };
  ort: { wasm: string; mjs: string };
}

function assetUrl(manifestUrl: string, name: string): string {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(name) || name.startsWith('.')) {
    throw new Error('Invalid engine asset name.');
  }
  return new URL(name, manifestUrl).href;
}

async function fetchAsset(url: string): Promise<Response> {
  const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error('Could not load ' + new URL(url).pathname.split('/').at(-1));
  return response;
}

async function readModel(manifest: EngineManifest, url: string, progress: (pct: number) => void) {
  const { model } = manifest;
  if (manifest.version !== 1 || model.sha256 !== MODEL_SHA256 || model.bytes !== MODEL_SIZE) {
    throw new Error('Incompatible model manifest.');
  }
  const response = await fetchAsset(assetUrl(url, model.file));
  if (!response.body) throw new Error('Empty model response.');
  let received = 0;
  const compressed = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, BufferSource>({
    transform(chunk, controller) {
      received += chunk.length;
      progress(Math.min(79, Math.round(79 * received / model.packedBytes)));
      controller.enqueue(chunk);
    },
  }));
  const reader = compressed.pipeThrough(new DecompressionStream('gzip')).getReader();
  const bytes = new Uint8Array(MODEL_SIZE);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    await reader.cancel();
  }
  if (offset !== MODEL_SIZE) throw new Error('Incomplete ONNX model.');
  for (const [start, length] of model.spans) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) ||
        length <= 0 || length % 4 || start < 0 || start + length > bytes.length) {
      throw new Error('Invalid model weight span.');
    }
    const planar = bytes.slice(start, start + length);
    const count = length / 4;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 4; j++) bytes[start + 4 * i + j] = planar[j * count + i];
    }
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== MODEL_SHA256) throw new Error('TransNetV2 model integrity check failed.');
  return bytes;
}

export async function loadModel(
  manifestUrl: string,
  singleThread: boolean,
  progress: (pct: number) => void,
  onStartingThreadPool: () => void,
) {
  try {
    const manifest: EngineManifest = await (await fetchAsset(manifestUrl)).json();
    const bytes = await readModel(manifest, manifestUrl, progress);
    progress(85);
    const canUseThreads = !singleThread && globalThis.crossOriginIsolated &&
      typeof SharedArrayBuffer !== 'undefined' && typeof Worker !== 'undefined';
    const threads = canUseThreads ? Math.min(4, Math.ceil((navigator.hardwareConcurrency || 1) / 2)) : 1;
    ort.env.wasm.numThreads = threads;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = {
      wasm: assetUrl(manifestUrl, manifest.ort.wasm),
      mjs: assetUrl(manifestUrl, manifest.ort.mjs),
    };
    if (threads > 1) {
      // Some hosts allow shared memory but block a nested worker from starting.
      ort.env.wasm.initTimeout = 30_000;
      onStartingThreadPool();
    }
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    progress(100);
    return session;
  } catch (error) {
    throw new EngineError('ENGINE_UNAVAILABLE', error instanceof Error ? error.message : 'Could not load the local engine.');
  }
}

export async function predictWindow(session: ort.InferenceSession, pixels: Float32Array): Promise<Float32Array> {
  const input = new ort.Tensor('float32', pixels, [1, 100, 27, 48, 3]);
  const outputName = session.outputNames[0];
  try {
    const outputs = await session.run({ [session.inputNames[0]]: input }, [outputName]);
    try {
      const output = outputs[outputName].data;
      if (!(output instanceof Float32Array) || output.length !== 100) {
        throw new Error('Unexpected TransNetV2 output shape.');
      }
      // The pinned graph includes Sigmoid. Its first head predicts single-frame cuts.
      return output.slice(25, 75);
    } finally {
      for (const tensor of Object.values(outputs)) tensor.dispose();
    }
  } finally {
    input.dispose();
  }
}
