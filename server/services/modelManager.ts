import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { ModelStatus } from '../../shared/types.js';
import { getDataDir } from '../db.js';

const MIN_MODEL_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB sanity threshold
const FALLBACK_ESTIMATED_SIZE = 30 * 1024 * 1024; // ~30 MB when content-length missing
const CONNECT_TIMEOUT_MS = 30_000;
const STALL_TIMEOUT_MS = 30_000;
const DEFAULT_MODEL_SHA256 = 'c4d54a682bace32f25136ef83ca2c9d403e8f8193775efeb995172a0d95a8e0c';

export type ModelProgressCallback = (progress: number, message: string) => void;

interface DownloadState {
  downloading: boolean;
  progress: number;
  error?: string;
  promise: Promise<string> | null;
  listeners: Set<ModelProgressCallback>;
}

const state: DownloadState = {
  downloading: false,
  progress: 0,
  error: undefined,
  promise: null,
  listeners: new Set(),
};

function isValidModelFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > MIN_MODEL_SIZE_BYTES;
  } catch {
    return false;
  }
}

export function getModelPath(): string {
  if (process.env.TRANSNETV2_MODEL_PATH) {
    return path.resolve(process.env.TRANSNETV2_MODEL_PATH);
  }
  const dataModelPath = path.join(getDataDir(), 'models', 'transnetv2.onnx');
  if (isValidModelFile(dataModelPath)) {
    return dataModelPath;
  }
  if (process.env.CUTAWAY_BUNDLED_MODEL_PATH) {
    const bundledPath = path.resolve(process.env.CUTAWAY_BUNDLED_MODEL_PATH);
    if (isValidModelFile(bundledPath)) {
      return bundledPath;
    }
  }
  return dataModelPath;
}

export function getModelDownloadUrls(): string[] {
  const primaryBase = (process.env.HF_ENDPOINT || 'https://huggingface.co').replace(/\/+$/, '');
  const primary = `${primaryBase}/elya5/transnetv2/resolve/main/transnetv2.onnx`;
  const fallback = 'https://hf-mirror.com/elya5/transnetv2/resolve/main/transnetv2.onnx';
  return primary === fallback ? [primary] : [primary, fallback];
}

export function getModelStatus(): ModelStatus {
  const modelPath = getModelPath();
  let ready = false;
  let sizeBytes: number | undefined;

  try {
    const stat = fs.statSync(modelPath);
    if (stat.isFile()) {
      sizeBytes = stat.size;
      ready = stat.size > MIN_MODEL_SIZE_BYTES;
    }
  } catch {
    ready = false;
  }

  return {
    ready,
    path: modelPath,
    sizeBytes,
    downloading: state.downloading,
    progress: state.downloading ? state.progress : ready ? 100 : undefined,
    error: state.error,
  };
}

function notifyProgress(progress: number, message: string): void {
  state.progress = Math.max(0, Math.min(100, Math.round(progress)));
  for (const listener of state.listeners) {
    try {
      listener(state.progress, message);
    } catch {
      // Ignore listener errors
    }
  }
}

async function downloadFromUrl(url: string, tmpPath: string, label: string): Promise<void> {
  const controller = new AbortController();
  let connectTimer: NodeJS.Timeout | null = setTimeout(() => {
    controller.abort(new Error(`Connection timed out after ${CONNECT_TIMEOUT_MS / 1000}s`));
  }, CONNECT_TIMEOUT_MS);

  let stallTimer: NodeJS.Timeout | null = null;
  const resetStallTimer = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort(new Error(`Download stalled for ${STALL_TIMEOUT_MS / 1000}s`));
    }, STALL_TIMEOUT_MS);
  };

  try {
    notifyProgress(0, `Downloading TransNetV2 model from ${label}...`);
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Cutaway/0.3 (TransNetV2 ONNX Downloader)',
      },
    });

    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    if (!response.body) {
      throw new Error('Response body is empty');
    }

    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
    let downloadedBytes = 0;
    let lastReportedPct = -1;

    const webStream = response.body as unknown as WebReadableStream<Uint8Array>;
    const nodeReadable = Readable.fromWeb(webStream);

    const hash = crypto.createHash('sha256');
    resetStallTimer();
    nodeReadable.on('data', (chunk: Buffer) => {
      resetStallTimer();
      hash.update(chunk);
      downloadedBytes += chunk.length;
      const pct =
        totalBytes > 0
          ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100))
          : Math.min(95, Math.round((downloadedBytes / FALLBACK_ESTIMATED_SIZE) * 100));

      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        const mb = (downloadedBytes / (1024 * 1024)).toFixed(1);
        const totalMb = totalBytes > 0 ? ` / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB` : ' MB';
        notifyProgress(pct, `Downloading TransNetV2 model (${mb}${totalMb})...`);
      }
    });

    const writeStream = fs.createWriteStream(tmpPath);
    await pipeline(nodeReadable, writeStream);

    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }

    const stat = await fsp.stat(tmpPath);
    if (stat.size <= MIN_MODEL_SIZE_BYTES) {
      throw new Error(
        `Downloaded model file is too small (${stat.size} bytes, expected > ${MIN_MODEL_SIZE_BYTES} bytes)`,
      );
    }

    const expectedSha256 = (process.env.TRANSNETV2_MODEL_SHA256 ?? DEFAULT_MODEL_SHA256)
      .trim()
      .toLowerCase();
    if (expectedSha256 && expectedSha256 !== 'skip') {
      const actualSha256 = hash.digest('hex');
      if (actualSha256 !== expectedSha256) {
        throw new Error(
          `Downloaded model SHA-256 mismatch (got ${actualSha256}, expected ${expectedSha256})`,
        );
      }
    }
  } catch (err) {
    if (connectTimer) clearTimeout(connectTimer);
    if (stallTimer) clearTimeout(stallTimer);
    await fsp.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === 'AbortError') {
    return reason;
  }
  const err = new Error('Operation aborted');
  err.name = 'AbortError';
  return err;
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(createAbortError(signal.reason));
    };
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err) => {
        cleanup();
        reject(err);
      },
    );
  });
}

export async function ensureModel(
  onProgress?: ModelProgressCallback,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  const status = getModelStatus();
  if (status.ready) {
    onProgress?.(100, 'TransNetV2 model ready');
    return status.path;
  }

  if (onProgress) {
    state.listeners.add(onProgress);
  }

  if (state.promise) {
    try {
      return await raceWithSignal(state.promise, signal);
    } finally {
      if (onProgress) state.listeners.delete(onProgress);
    }
  }

  const modelPath = getModelPath();
  const tmpPath = `${modelPath}.tmp`;
  state.downloading = true;
  state.progress = 0;
  state.error = undefined;

  const sharedPromise = (async (): Promise<string> => {
    try {
      await fsp.mkdir(path.dirname(modelPath), { recursive: true });
      const urls = getModelDownloadUrls();
      const errors: string[] = [];

      for (let i = 0; i < urls.length; i += 1) {
        const url = urls[i];
        const host = new URL(url).host;
        try {
          await downloadFromUrl(url, tmpPath, host);
          await fsp.rename(tmpPath, modelPath);
          state.error = undefined;
          notifyProgress(100, 'TransNetV2 model downloaded and verified');
          return modelPath;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${host}: ${msg}`);
          if (i < urls.length - 1) {
            notifyProgress(0, `Primary mirror failed (${msg}), switching to fallback mirror...`);
          }
        }
      }

      const finalError = `Failed to download transnetv2.onnx: ${errors.join(' | ')}`;
      state.error = finalError;
      throw new Error(finalError);
    } finally {
      state.downloading = false;
      state.promise = null;
    }
  })();

  // Prevent unhandled rejection if a single awaiting job aborts while shared download continues
  sharedPromise.catch(() => undefined);
  state.promise = sharedPromise;

  try {
    return await raceWithSignal(sharedPromise, signal);
  } finally {
    if (onProgress) state.listeners.delete(onProgress);
  }
}

export async function downloadModel(
  onProgress?: ModelProgressCallback,
  signal?: AbortSignal,
): Promise<ModelStatus> {
  try {
    await ensureModel(onProgress, signal);
  } catch {
    // Error is recorded on state.error and surfaced in getModelStatus()
  }
  return getModelStatus();
}
