import os from 'node:os';
import * as ort from 'onnxruntime-node';
import { DEFAULT_CUT_CONFIG, extractAutoCutFrames } from '../../shared/analytics.js';
import { ensureModel } from './modelManager.js';
import {
  TRANSNET_CHANNELS,
  TRANSNET_FRAME_BYTES,
  TRANSNET_HEIGHT,
  TRANSNET_WIDTH,
} from './ffmpeg.js';

const WINDOW_SIZE = 100;
const WINDOW_STRIDE = 50;
const PAD_START = 25;
const KEEP_OFFSET = 25;
const MAX_PREVIEW_SPIKES = 240;

export interface TransNetProgress {
  progress: number;
  framesProcessed: number;
  totalFrames: number;
  spikes: number[];
  cutsSoFar: number;
}

export interface TransNetTensorInfo {
  inputName: string;
  inputType: 'float32' | 'uint8';
  inputShape: readonly (number | string)[];
  isNchw: boolean;
  outputName: string;
  outputNames: readonly string[];
}

interface CachedSessionState {
  modelPath: string;
  session: ort.InferenceSession;
  info: TransNetTensorInfo;
}

let cached: CachedSessionState | null = null;
let sessionPromise: Promise<CachedSessionState> | null = null;

function inspectSessionMetadata(session: ort.InferenceSession): TransNetTensorInfo {
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  if (!inputName || !outputName) {
    throw new Error('TransNetV2 ONNX model is missing expected input or output tensors');
  }

  let inputType: 'float32' | 'uint8' = 'float32';
  let inputShape: readonly (number | string)[] = [
    1,
    WINDOW_SIZE,
    TRANSNET_HEIGHT,
    TRANSNET_WIDTH,
    TRANSNET_CHANNELS,
  ];
  let isNchw = false;

  const metaList = session.inputMetadata as ReadonlyArray<{
    name?: string;
    isTensor?: boolean;
    type?: string;
    shape?: readonly (number | string)[];
  }>;

  const inputMeta = metaList.find((m) => m.name === inputName) ?? metaList[0];
  if (inputMeta) {
    if (inputMeta.type === 'uint8') {
      inputType = 'uint8';
    } else {
      inputType = 'float32';
    }
    if (Array.isArray(inputMeta.shape) && inputMeta.shape.length === 5) {
      inputShape = inputMeta.shape;
      if (inputMeta.shape[2] === TRANSNET_CHANNELS && inputMeta.shape[4] === TRANSNET_WIDTH) {
        isNchw = true;
      }
    }
  }

  return {
    inputName,
    inputType,
    inputShape,
    isNchw,
    outputName,
    outputNames: session.outputNames,
  };
}

export async function getTransNetSession(
  modelPath?: string,
  signal?: AbortSignal,
): Promise<CachedSessionState> {
  signal?.throwIfAborted();
  const resolvedPath = modelPath ?? (await ensureModel(undefined, signal));
  signal?.throwIfAborted();

  if (cached && cached.modelPath === resolvedPath) {
    return cached;
  }

  if (sessionPromise) {
    return sessionPromise;
  }

  sessionPromise = (async () => {
    if (cached && cached.modelPath !== resolvedPath) {
      await cached.session.release().catch(() => undefined);
      cached = null;
    }

    const intraOpNumThreads = Math.max(1, Math.min(4, Math.floor((os.cpus().length || 2) / 2)));
    const session = await ort.InferenceSession.create(resolvedPath, {
      executionProviders: ['cpu'],
      intraOpNumThreads,
      interOpNumThreads: 1,
    });

    const info = inspectSessionMetadata(session);
    cached = {
      modelPath: resolvedPath,
      session,
      info,
    };
    return cached;
  })();

  try {
    return await sessionPromise;
  } finally {
    sessionPromise = null;
  }
}

export async function disposeTransNetSession(): Promise<void> {
  if (cached) {
    const toRelease = cached.session;
    cached = null;
    await toRelease.release().catch(() => undefined);
  }
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

function fillWindowNHWC(
  framesBuffer: Uint8Array,
  totalFrames: number,
  windowStart: number,
  target: Float32Array | Uint8Array,
): void {
  const lastFrame = totalFrames - 1;
  for (let j = 0; j < WINDOW_SIZE; j += 1) {
    const rawIdx = windowStart + j - PAD_START;
    const srcIdx = rawIdx < 0 ? 0 : rawIdx > lastFrame ? lastFrame : rawIdx;
    const srcOffset = srcIdx * TRANSNET_FRAME_BYTES;
    const dstOffset = j * TRANSNET_FRAME_BYTES;

    if (target instanceof Uint8Array) {
      target.set(framesBuffer.subarray(srcOffset, srcOffset + TRANSNET_FRAME_BYTES), dstOffset);
    } else {
      for (let k = 0; k < TRANSNET_FRAME_BYTES; k += 1) {
        // Official TransNetV2 ONNX expects raw 0..255 pixel intensities cast to float32
        target[dstOffset + k] = framesBuffer[srcOffset + k];
      }
    }
  }
}

function fillWindowNCHW(
  framesBuffer: Uint8Array,
  totalFrames: number,
  windowStart: number,
  target: Float32Array | Uint8Array,
): void {
  const lastFrame = totalFrames - 1;
  const planeSize = TRANSNET_HEIGHT * TRANSNET_WIDTH;

  for (let j = 0; j < WINDOW_SIZE; j += 1) {
    const rawIdx = windowStart + j - PAD_START;
    const srcIdx = rawIdx < 0 ? 0 : rawIdx > lastFrame ? lastFrame : rawIdx;
    const srcOffset = srcIdx * TRANSNET_FRAME_BYTES;
    const dstBase = j * TRANSNET_FRAME_BYTES;

    for (let p = 0; p < planeSize; p += 1) {
      const rgbOffset = srcOffset + p * 3;
      target[dstBase + p] = framesBuffer[rgbOffset];
      target[dstBase + planeSize + p] = framesBuffer[rgbOffset + 1];
      target[dstBase + planeSize * 2 + p] = framesBuffer[rgbOffset + 2];
    }
  }
}

function downsampleSpikes(
  predictions: number[],
  framesProcessed: number,
  totalFrames: number,
  maxPoints = MAX_PREVIEW_SPIKES,
): number[] {
  if (framesProcessed <= 0 || totalFrames <= 0) return [];
  const totalBuckets = Math.max(1, Math.min(maxPoints, totalFrames));
  const filledBuckets = Math.max(
    1,
    Math.min(totalBuckets, Math.ceil((framesProcessed / totalFrames) * totalBuckets)),
  );
  const out = new Array<number>(filledBuckets);

  for (let b = 0; b < filledBuckets; b += 1) {
    const startF = Math.floor((b * totalFrames) / totalBuckets);
    const endF = Math.min(
      framesProcessed,
      Math.max(startF + 1, Math.floor(((b + 1) * totalFrames) / totalBuckets)),
    );
    let maxVal = 0;
    for (let f = startF; f < endF; f += 1) {
      const v = predictions[f] ?? 0;
      if (v > maxVal) maxVal = v;
    }
    out[b] = Math.round(maxVal * 100) / 100;
  }

  return out;
}

/**
 * Runs official soCzech/TransNetV2 sliding-window shot boundary detection on raw 48x27 RGB24 frames.
 * - Pads 25 copies of frame 0 at start and `25 + ((50 - totalFrames % 50) % 50)` copies of last frame at end.
 * - Slides a 100-frame window with stride 50, keeping middle 50 predictions [25..74] per window.
 * - Trims output to exact `totalFrames`.
 */
export async function predictCutProbabilities(
  framesBuffer: Uint8Array,
  totalFrames: number,
  onProgress?: (update: TransNetProgress) => void,
  modelPath?: string,
  signal?: AbortSignal,
): Promise<number[]> {
  signal?.throwIfAborted();

  if (totalFrames <= 0) {
    onProgress?.({
      progress: 1,
      framesProcessed: 0,
      totalFrames: 0,
      spikes: [],
      cutsSoFar: 0,
    });
    return [];
  }

  const expectedBytes = totalFrames * TRANSNET_FRAME_BYTES;
  if (framesBuffer.byteLength < expectedBytes) {
    throw new Error(
      `framesBuffer too small: got ${framesBuffer.byteLength} bytes, expected at least ${expectedBytes} bytes for ${totalFrames} frames`,
    );
  }

  const { session, info } = await getTransNetSession(modelPath, signal);
  signal?.throwIfAborted();

  const rem = (WINDOW_STRIDE - (totalFrames % WINDOW_STRIDE)) % WINDOW_STRIDE;
  const padEnd = 25 + rem;
  const paddedLength = PAD_START + totalFrames + padEnd;
  const totalWindows = Math.floor((paddedLength - WINDOW_SIZE) / WINDOW_STRIDE) + 1;

  const windowElementCount = WINDOW_SIZE * TRANSNET_FRAME_BYTES;
  const tensorDims = info.isNchw
    ? [1, WINDOW_SIZE, TRANSNET_CHANNELS, TRANSNET_HEIGHT, TRANSNET_WIDTH]
    : [1, WINDOW_SIZE, TRANSNET_HEIGHT, TRANSNET_WIDTH, TRANSNET_CHANNELS];

  const windowData =
    info.inputType === 'uint8'
      ? new Uint8Array(windowElementCount)
      : new Float32Array(windowElementCount);

  const predictions = new Array<number>(totalFrames);

  for (let w = 0; w < totalWindows; w += 1) {
    signal?.throwIfAborted();

    const windowStart = w * WINDOW_STRIDE;
    if (info.isNchw) {
      fillWindowNCHW(framesBuffer, totalFrames, windowStart, windowData);
    } else {
      fillWindowNHWC(framesBuffer, totalFrames, windowStart, windowData);
    }

    const inputTensor = new ort.Tensor(info.inputType, windowData, tensorDims);
    const outputs = await session.run({ [info.inputName]: inputTensor });
    signal?.throwIfAborted();

    const singlePredTensor = outputs[info.outputName];

    if (!singlePredTensor) {
      throw new Error(`TransNetV2 output tensor "${info.outputName}" not returned`);
    }

    const rawData = singlePredTensor.data as Float32Array | Float64Array | number[];
    let needsSigmoid = false;
    for (let i = 0; i < rawData.length; i += 1) {
      const val = Number(rawData[i]);
      if (val < -1e-4 || val > 1 + 1e-4) {
        needsSigmoid = true;
        break;
      }
    }

    const outBase = w * WINDOW_STRIDE;
    for (let i = 0; i < WINDOW_STRIDE; i += 1) {
      const frameIdx = outBase + i;
      if (frameIdx >= totalFrames) break;
      const rawVal = Number(rawData[KEEP_OFFSET + i]);
      predictions[frameIdx] = needsSigmoid ? sigmoid(rawVal) : clamp01(rawVal);
    }

    const framesProcessed = Math.min(totalFrames, outBase + WINDOW_STRIDE);
    if (onProgress) {
      const partialSlice = predictions.slice(0, framesProcessed);
      const cutsSoFar = extractAutoCutFrames(partialSlice, DEFAULT_CUT_CONFIG.threshold).length;
      const spikes = downsampleSpikes(predictions, framesProcessed, totalFrames);
      onProgress({
        progress: (w + 1) / totalWindows,
        framesProcessed,
        totalFrames,
        spikes,
        cutsSoFar,
      });
    }
  }

  return predictions;
}
