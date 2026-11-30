import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

export const maxAssetBytes = 25 * 1024 * 1024;
export const ortVersion = '1.31.1';
export const ortSha256 = Object.freeze({
  mjs: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  wasm: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
});
export const modelRevision = 'e1cfcb717af91e41ffb84b5fd851505682c576ee';
export const modelSha256 = 'c4d54a682bace32f25136ef83ca2c9d403e8f8193775efeb995172a0d95a8e0c';
const modelSource = `https://huggingface.co/elya5/transnetv2/resolve/${modelRevision}/transnetv2.onnx`;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function gzip(bytes) {
  return gzipSync(bytes, { level: 9 });
}

function readVarint(bytes, cursor, end) {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (cursor.offset >= end || shift > 63) throw new Error('Invalid ONNX varint');
    const octet = bytes[cursor.offset++];
    // Values used as a tag, type or size are checked separately. Other scalar fields can be int64.
    value += (octet & 127) * 2 ** shift;
    if ((octet & 128) === 0) return value;
    shift += 7;
  }
}

function* fields(bytes, start, end) {
  const cursor = { offset: start };
  while (cursor.offset < end) {
    const tag = readVarint(bytes, cursor, end);
    const wire = tag % 8;
    const number = Math.floor(tag / 8);
    if (!Number.isSafeInteger(tag) || number < 1) throw new Error('Invalid ONNX tag');
    if (wire === 0) {
      yield { number, wire, value: readVarint(bytes, cursor, end) };
      continue;
    }
    if (wire !== 2 && wire !== 1 && wire !== 5) throw new Error('Unsupported ONNX wire type');
    const size = wire === 2 ? readVarint(bytes, cursor, end) : wire === 1 ? 8 : 4;
    const offset = cursor.offset;
    cursor.offset += size;
    if (!Number.isSafeInteger(size) || cursor.offset > end) throw new Error('Invalid ONNX field size');
    yield { number, wire, offset, size };
  }
}

export function floatSpans(bytes) {
  // ModelProto.graph → GraphProto.initializer → TensorProto float32 raw_data.
  const graph = [...fields(bytes, 0, bytes.length)].find(({ number, wire }) => number === 7 && wire === 2);
  if (!graph) throw new Error('The pinned ONNX model has no graph');
  const spans = [];
  for (const initializer of fields(bytes, graph.offset, graph.offset + graph.size)) {
    if (initializer.number !== 5 || initializer.wire !== 2) continue;
    const tensor = [...fields(bytes, initializer.offset, initializer.offset + initializer.size)];
    const type = tensor.find(({ number, wire }) => number === 2 && wire === 0)?.value;
    if (type !== 1) continue;
    const raw = tensor.find(({ number, wire }) => number === 9 && wire === 2);
    if (!raw || raw.size === 0 || raw.size % 4 !== 0) throw new Error('Invalid float32 initializer');
    spans.push([raw.offset, raw.size]);
  }
  if (!spans.length) throw new Error('No float32 initializer spans in the pinned model');
  return spans;
}

function shuffle(bytes, spans) {
  const shuffled = Buffer.from(bytes);
  for (const [offset, size] of spans) {
    const words = size / 4;
    for (let byte = 0; byte < 4; byte++) {
      const plane = offset + byte * words;
      for (let word = 0; word < words; word++) {
        shuffled[plane + word] = bytes[offset + word * 4 + byte];
      }
    }
  }
  return shuffled;
}

export function verifyModelPack(packed, model) {
  if (packed.length !== model.packedBytes || sha256(packed) !== model.packedSha256) {
    throw new Error('Packed model checksum mismatch');
  }
  const shuffled = gunzipSync(packed, { maxOutputLength: 32 * 1024 * 1024 });
  const spans = floatSpans(shuffled);
  if (shuffled.length !== model.bytes || JSON.stringify(spans) !== JSON.stringify(model.spans)) {
    throw new Error('Packed model shuffle layout mismatch');
  }
  const modelBytes = Buffer.from(shuffled);
  for (const [offset, size] of spans) {
    const words = size / 4;
    for (let byte = 0; byte < 4; byte++) {
      const plane = offset + byte * words;
      for (let word = 0; word < words; word++) {
        modelBytes[offset + word * 4 + byte] = shuffled[plane + word];
      }
    }
  }
  if (sha256(modelBytes) !== modelSha256) throw new Error('Restored model checksum mismatch');
}

async function pinnedModel(root) {
  for (const file of ['data/models/transnetv2.onnx', `data/web-models/${modelRevision}.onnx`]) {
    const bytes = await readFile(path.join(root, file)).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (bytes && sha256(bytes) === modelSha256) return bytes;
  }
  const response = await fetch(modelSource, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Pinned TransNetV2 download failed (HTTP ${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== modelSha256) throw new Error('Pinned TransNetV2 SHA-256 mismatch');
  const cache = path.join(root, 'data/web-models');
  await mkdir(cache, { recursive: true });
  await writeFile(path.join(cache, `${modelRevision}.onnx`), bytes);
  return bytes;
}

export async function prepareEngine(root, destination) {
  const ort = path.join(root, 'node_modules/onnxruntime-web');
  const { version } = JSON.parse(await readFile(path.join(ort, 'package.json'), 'utf8'));
  if (version !== ortVersion) throw new Error(`Expected onnxruntime-web ${ortVersion}`);
  const stem = 'ort-wasm-simd-threaded';
  const runtimeFiles = await Promise.all(Object.entries(ortSha256).map(async ([ext, checksum]) => {
    const bytes = await readFile(path.join(ort, 'dist', `${stem}.${ext}`));
    if (sha256(bytes) !== checksum) throw new Error(`ONNX Runtime ${ext} SHA-256 mismatch`);
    return { ext, bytes, file: `${stem}-${checksum.slice(0, 16)}.${ext}` };
  }));
  await mkdir(destination, { recursive: true });
  const modelBytes = await pinnedModel(root);
  const spans = floatSpans(modelBytes);
  const packed = gzip(shuffle(modelBytes, spans));
  if (packed.length >= maxAssetBytes) throw new Error('Packed model must be smaller than 25 MiB');
  const packedSha256 = sha256(packed);
  const file = `transnetv2-${packedSha256.slice(0, 16)}.onnx.shuffled.pack`;
  await writeFile(path.join(destination, file), packed);
  await Promise.all(runtimeFiles.map(({ bytes, file: name }) => writeFile(path.join(destination, name), bytes)));
  const runtime = Object.fromEntries(runtimeFiles.map(({ ext, file: name }) => [ext, name]));
  await writeFile(path.join(destination, 'manifest.json'), `${JSON.stringify({
    version: 1,
    model: { file, sha256: modelSha256, packedSha256, bytes: modelBytes.length, packedBytes: packed.length, spans },
    ort: runtime,
  }, null, 2)}\n`);
  console.log(`[web] Packed verified model: ${packed.length.toLocaleString('en-US')} bytes`);
}
