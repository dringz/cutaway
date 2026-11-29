import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
} from '../../shared/analytics.js';
import type {
  AnalysisDetail,
  AnalysisJobEvent,
  AnalysisJobPreview,
  AnalysisJobStage,
  AnalysisSourceType,
  ColorBarcodeBin,
} from '../../shared/types.js';
import { getAnalysisDirInRoot, getPrimaryStorageDir, insertAnalysis } from '../db.js';
import {
  createAbortError,
  extractAudioEnvelope,
  extractCoverImage,
  extractLowResFramesAndBarcode,
  generateSpriteSheet,
  isAbortError,
  probeVideo,
} from './ffmpeg.js';
import {
  jobQueue,
  type CancelJobResult,
  type DismissJobResult,
  type JobEventListener,
} from './jobQueue.js';
import { ensureModel } from './modelManager.js';
import { predictCutProbabilities } from './transnetv2.js';
import type {
  AnalysisWorkerControlMessage,
  AnalysisWorkerData,
  AnalysisWorkerMessage,
} from './analysisWorker.js';

export type { JobEventListener } from './jobQueue.js';

const STREAM_THROTTLE_MS = 250; // <= 4Hz
const MAX_EVENT_BYTES = 4000; // Strictly < 4KB

/**
 * Tracks storage root directories for active (in-flight) analyses before their DB row is inserted,
 * so `GET /api/analyses/:id/cover` can resolve preview covers across non-default storage roots.
 */
const inFlightAnalysisDirs = new Map<string, string>();

export function getInFlightAnalysisDir(analysisId: string): string | undefined {
  return inFlightAnalysisDirs.get(analysisId);
}

function downsampleBarcode(bins: ColorBarcodeBin[], targetCount: number): ColorBarcodeBin[] {
  if (bins.length <= targetCount || targetCount <= 0) return bins;
  const out = new Array<ColorBarcodeBin>(targetCount);
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor((i * bins.length) / targetCount);
    const end = Math.max(start + 1, Math.min(bins.length, Math.floor(((i + 1) * bins.length) / targetCount)));
    let r = 0;
    let g = 0;
    let b = 0;
    let luma = 0;
    let t = 0;
    const count = end - start;
    for (let j = start; j < end; j += 1) {
      r += bins[j].r;
      g += bins[j].g;
      b += bins[j].b;
      luma += bins[j].luma;
      t += bins[j].t;
    }
    out[i] = {
      t: Math.round((t / count) * 100) / 100,
      r: Math.round(r / count),
      g: Math.round(g / count),
      b: Math.round(b / count),
      luma: Math.round((luma / count) * 100) / 100,
    };
  }
  return out;
}

function downsampleSpikes(spikes: number[], targetCount: number): number[] {
  if (spikes.length <= targetCount || targetCount <= 0) return spikes;
  const out = new Array<number>(targetCount);
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor((i * spikes.length) / targetCount);
    const end = Math.max(start + 1, Math.min(spikes.length, Math.floor(((i + 1) * spikes.length) / targetCount)));
    let maxVal = 0;
    for (let j = start; j < end; j += 1) {
      if (spikes[j] > maxVal) maxVal = spikes[j];
    }
    out[i] = Math.round(maxVal * 100) / 100;
  }
  return out;
}

function fitEventToByteBudget(event: AnalysisJobEvent): AnalysisJobEvent {
  if (!event.preview) return event;
  if (Buffer.byteLength(JSON.stringify(event), 'utf8') <= MAX_EVENT_BYTES) {
    return event;
  }

  let candidatePreview: AnalysisJobPreview = { ...event.preview };
  const barcodeSteps = [56, 42, 30, 20, 12];
  const spikeSteps = [180, 140, 100, 64, 32];

  for (let i = 0; i < barcodeSteps.length; i += 1) {
    if (candidatePreview.barcode && candidatePreview.barcode.length > barcodeSteps[i]) {
      candidatePreview = {
        ...candidatePreview,
        barcode: downsampleBarcode(candidatePreview.barcode, barcodeSteps[i]),
      };
    }
    const nextEvent: AnalysisJobEvent = { ...event, preview: candidatePreview };
    if (Buffer.byteLength(JSON.stringify(nextEvent), 'utf8') <= MAX_EVENT_BYTES) {
      return nextEvent;
    }

    if (candidatePreview.spikes && candidatePreview.spikes.length > spikeSteps[i]) {
      candidatePreview = {
        ...candidatePreview,
        spikes: downsampleSpikes(candidatePreview.spikes, spikeSteps[i]),
      };
    }
    const nextEvent2: AnalysisJobEvent = { ...event, preview: candidatePreview };
    if (Buffer.byteLength(JSON.stringify(nextEvent2), 'utf8') <= MAX_EVENT_BYTES) {
      return nextEvent2;
    }
  }

  // Last resort: drop barcode from this event if still too large
  const trimmed: AnalysisJobPreview = { ...candidatePreview };
  delete trimmed.barcode;
  return { ...event, preview: trimmed };
}

function classifyAnalysisError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'ENOENT' && /ffmpeg|ffprobe/i.test(message)) {
    return 'FFMPEG_MISSING';
  }
  if (/transnetv2\.onnx|download/i.test(message)) {
    return 'MODEL_DOWNLOAD_FAILED';
  }
  if (/ffprobe|no video stream|video metadata is invalid|zero video frames/i.test(message)) {
    return 'VIDEO_UNAVAILABLE';
  }
  return 'ANALYSIS_FAILED';
}

export function getJobEvent(jobId: string): AnalysisJobEvent | null {
  return jobQueue.getJobEvent(jobId);
}

export function listJobs(): AnalysisJobEvent[] {
  return jobQueue.listJobs();
}

export function subscribeToJob(jobId: string, listener: JobEventListener): (() => void) | null {
  return jobQueue.subscribeToJob(jobId, listener);
}

export function subscribeAllJobs(
  listener: JobEventListener,
  options?: { replay?: boolean },
): () => void {
  return jobQueue.subscribeAllJobs(listener, options);
}

export function cancelJob(jobId: string): Promise<CancelJobResult> {
  return jobQueue.cancelJob(jobId);
}

export function dismissJob(jobId: string): DismissJobResult {
  return jobQueue.dismissJob(jobId);
}

export interface AnalyzeVideoOptions {
  filePath: string;
  sourceType: AnalysisSourceType;
  title?: string;
  analysisId?: string;
  jobId?: string;
  storageDir?: string;
  signal?: AbortSignal;
  onEvent?: JobEventListener;
  managedByQueue?: boolean;
}

export async function analyzeVideo(options: AnalyzeVideoOptions): Promise<AnalysisDetail> {
  const analysisId = options.analysisId ?? crypto.randomUUID();
  const jobId = options.jobId ?? crypto.randomUUID();
  const resolvedPath = path.resolve(options.filePath);
  const title =
    options.title?.trim() ||
    path.basename(resolvedPath, path.extname(resolvedPath)) ||
    'Untitled Trailer';
  const signal = options.signal;

  const startedAt = Date.now();
  let lastProgress = 0;
  let lastEmitAt = 0;
  let lastEmittedStage: AnalysisJobStage | null = null;
  let inferenceStartedAt = 0;

  const preview: AnalysisJobPreview = {};
  let hasPreviewData = false;

  const estimateEtaSec = (
    stage: AnalysisJobStage,
    clampedProgress: number,
    stageFraction?: number,
  ): number | undefined => {
    if (
      stage === 'queued' ||
      stage === 'done' ||
      stage === 'error' ||
      stage === 'cancelled'
    ) {
      return undefined;
    }

    if (stage === 'inference' && inferenceStartedAt > 0 && stageFraction !== undefined && stageFraction > 0.05) {
      const stageElapsedSec = (Date.now() - inferenceStartedAt) / 1000;
      if (stageElapsedSec >= 0.3) {
        const estimatedInferenceTotal = stageElapsedSec / stageFraction;
        const inferenceRemaining = Math.max(0, estimatedInferenceTotal - stageElapsedSec);
        // Post-inference stages (audio + sprites + saving) are roughly 25% of inference time
        return Math.max(1, Math.round(inferenceRemaining + estimatedInferenceTotal * 0.25));
      }
    }

    const elapsedSec = (Date.now() - startedAt) / 1000;
    if (clampedProgress >= 4 && clampedProgress < 100 && elapsedSec >= 0.3) {
      return Math.max(1, Math.round((elapsedSec * (100 - clampedProgress)) / clampedProgress));
    }
    return undefined;
  };

  const emit = (
    stage: AnalysisJobStage,
    progress: number,
    message: string,
    extra?: {
      messageKey?: string;
      params?: Record<string, string | number>;
      analysisId?: string;
      error?: string;
      errorCode?: string;
      force?: boolean;
      stageFraction?: number;
    },
  ) => {
    const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
    lastProgress = clampedProgress;

    const now = Date.now();
    const isTerminal = stage === 'done' || stage === 'error' || stage === 'cancelled';
    const stageChanged = stage !== lastEmittedStage;

    if (!extra?.force && !isTerminal && !stageChanged && now - lastEmitAt < STREAM_THROTTLE_MS) {
      return;
    }

    lastEmitAt = now;
    lastEmittedStage = stage;

    const etaSec = estimateEtaSec(stage, clampedProgress, extra?.stageFraction);
    const rawEvent: AnalysisJobEvent = {
      jobId,
      stage,
      progress: clampedProgress,
      message,
      messageKey: extra?.messageKey ?? `jobs.stage.${stage}`,
      params: extra?.params,
      title,
      etaSec,
      analysisId: extra?.analysisId,
      error: extra?.error,
      errorCode: extra?.errorCode,
      preview: hasPreviewData ? { ...preview } : undefined,
    };

    const fittedEvent = fitEventToByteBudget(rawEvent);
    options.onEvent?.(fittedEvent);
  };

  const storageDir = options.storageDir
    ? path.resolve(options.storageDir)
    : getPrimaryStorageDir().path;
  const analysisDir = getAnalysisDirInRoot(storageDir, analysisId);
  const spritePath = path.join(analysisDir, 'sprite.webp');
  const coverPath = path.join(analysisDir, 'cover.webp');
  let savedToDb = false;

  const registeredInFlightLocally = !inFlightAnalysisDirs.has(analysisId);
  if (registeredInFlightLocally) {
    inFlightAnalysisDirs.set(analysisId, storageDir);
  }

  try {
    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    emit('probing', 2, 'Inspecting video streams and timing...', {
      messageKey: 'jobs.stage.probing',
      force: true,
    });
    const probe = await probeVideo(resolvedPath, signal);
    if (probe.durationSec <= 0 || probe.width <= 0 || probe.height <= 0) {
      throw new Error('Video metadata is invalid or unreadable');
    }

    // Extract cover immediately after probing so preview.coverUrl works right away
    let coverTimestampSec: number | undefined;
    try {
      coverTimestampSec = await extractCoverImage(
        resolvedPath,
        probe.durationSec,
        coverPath,
        signal,
      );
      preview.coverUrl = `/api/analyses/${analysisId}/cover`;
    } catch (coverErr) {
      if (isAbortError(coverErr) || signal?.aborted) {
        throw coverErr;
      }
      // Non-fatal: generateSpriteSheet will retry cover extraction later
    }

    preview.durationSec = Math.round(probe.durationSec * 1000) / 1000;
    preview.fps = Math.round(probe.fps * 1000) / 1000;
    preview.width = probe.width;
    preview.height = probe.height;
    hasPreviewData = true;

    emit('probing', 5, 'Video metadata ready', {
      messageKey: 'jobs.stage.probing',
      force: true,
    });

    emit('model', 6, 'Checking TransNetV2 ONNX model...', {
      messageKey: 'jobs.stage.model',
      params: { pct: 0 },
      force: true,
    });
    const modelPath = await ensureModel(
      (pct, msg) => {
        emit('model', 6 + pct * 0.04, msg, {
          messageKey: 'jobs.stage.model',
          params: { pct: Math.round(pct) },
          force: pct >= 100,
        });
      },
      signal,
    );

    emit('decoding', 10, 'Decoding 48×27 RGB frames & computing color barcode...', {
      messageKey: 'jobs.stage.decoding',
      params: { pct: 0, frames: 0 },
      force: true,
    });
    const { framesBuffer, totalFrames, barcode } = await extractLowResFramesAndBarcode(
      resolvedPath,
      probe.durationSec,
      320,
      (update) => {
        preview.barcode = update.barcode;
        hasPreviewData = true;
        const pct = Math.round(update.progress * 100);
        emit('decoding', 10 + update.progress * 20, `Decoding frames (${pct}%)...`, {
          messageKey: 'jobs.stage.decoding',
          params: { pct, frames: update.framesProcessed },
          force: update.progress >= 1,
        });
      },
      probe.totalFramesEstimate,
      signal,
    );

    if (totalFrames <= 0) {
      throw new Error('Decoded zero video frames');
    }

    inferenceStartedAt = Date.now();
    emit('inference', 30, `Running TransNetV2 inference on ${totalFrames} frames...`, {
      messageKey: 'jobs.stage.inference',
      params: { pct: 0, frames: 0, totalFrames, cuts: 0 },
      force: true,
    });
    const predictions = await predictCutProbabilities(
      framesBuffer,
      totalFrames,
      (update) => {
        preview.spikes = update.spikes;
        preview.cutsSoFar = update.cutsSoFar;
        hasPreviewData = true;
        const pct = Math.round(update.progress * 100);
        emit('inference', 30 + update.progress * 48, `Running TransNetV2 inference (${pct}%)...`, {
          messageKey: 'jobs.stage.inference',
          params: {
            pct,
            frames: update.framesProcessed,
            totalFrames: update.totalFrames,
            cuts: update.cutsSoFar,
          },
          stageFraction: update.progress,
          force: update.progress >= 1,
        });
      },
      modelPath,
      signal,
    );

    emit(
      'audio',
      78,
      probe.hasAudio ? 'Extracting audio RMS energy envelope...' : 'No audio stream detected',
      {
        messageKey: 'jobs.stage.audio',
        force: true,
      },
    );
    const audio = await extractAudioEnvelope(
      resolvedPath,
      probe.durationSec,
      probe.hasAudio,
      700,
      signal,
    );

    emit('sprites', 84, 'Generating dense WebP storyboard sprite sheet...', {
      messageKey: 'jobs.stage.sprites',
      force: true,
    });
    const { sprite, coverTimestampSec: finalCoverTimestampSec } = await generateSpriteSheet(
      resolvedPath,
      probe.durationSec,
      spritePath,
      coverPath,
      analysisId,
      signal,
      coverTimestampSec,
    );

    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    emit('saving', 96, 'Computing shot pacing metrics & saving to SQLite...', {
      messageKey: 'jobs.stage.saving',
      force: true,
    });
    const effectiveFps = probe.fps > 0 ? probe.fps : 30;
    const effectiveDurationSec =
      probe.durationSec > 0 ? probe.durationSec : totalFrames / effectiveFps;

    const config = { ...DEFAULT_CUT_CONFIG };
    const manualEdits = {
      addedFrames: [...EMPTY_MANUAL_EDITS.addedFrames],
      removedFrames: [...EMPTY_MANUAL_EDITS.removedFrames],
    };
    const shots = buildShots(totalFrames, effectiveFps, predictions, config, manualEdits);
    const metrics = computeShotMetrics(shots, effectiveDurationSec);
    const nowIso = new Date().toISOString();

    const detail: AnalysisDetail = {
      id: analysisId,
      title,
      groupId: null,
      sourceType: options.sourceType,
      storageDir,
      videoPath: resolvedPath,
      durationSec: Math.round(effectiveDurationSec * 1000) / 1000,
      fps: Math.round(effectiveFps * 1000) / 1000,
      width: probe.width,
      height: probe.height,
      totalFrames,
      shotCount: metrics.shotCount,
      asl: metrics.asl,
      cpm: metrics.cpm,
      coverTimestampSec: finalCoverTimestampSec,
      hasAudio: audio.hasAudio,
      createdAt: nowIso,
      updatedAt: nowIso,
      predictions,
      config,
      manualEdits,
      notes: {},
      structure: [],
      audio,
      barcode,
      sprite,
    };

    const saved = insertAnalysis(detail);
    savedToDb = true;

    emit('done', 100, 'Analysis complete', {
      messageKey: 'jobs.stage.done',
      params: { shots: saved.shotCount },
      analysisId: saved.id,
      force: true,
    });
    return saved;
  } catch (err) {
    if (!savedToDb) {
      await fsp.rm(analysisDir, { recursive: true, force: true }).catch(() => undefined);
    }

    if (signal?.aborted || isAbortError(err)) {
      if (!options.managedByQueue) {
        emit('cancelled', lastProgress, 'Analysis cancelled', {
          messageKey: 'jobs.stage.cancelled',
          force: true,
        });
      }
      throw isAbortError(err) ? err : createAbortError(signal?.reason);
    }

    const message = err instanceof Error ? err.message : String(err);
    const errorCode = classifyAnalysisError(err);
    emit('error', lastProgress, message, {
      messageKey: 'jobs.stage.error',
      error: message,
      errorCode,
      force: true,
    });
    throw err;
  } finally {
    if (registeredInFlightLocally) {
      inFlightAnalysisDirs.delete(analysisId);
    }
  }
}

const WORKER_ABORT_KILL_TIMEOUT_MS = 5000;

function resolveWorkerUrl(): URL {
  const currentFilePath = fileURLToPath(import.meta.url);
  const isCompiledJs = currentFilePath.endsWith('.js') || currentFilePath.endsWith('.mjs');
  return new URL(isCompiledJs ? './analysisWorker.js' : './analysisWorker.ts', import.meta.url);
}

async function runAnalysisInWorker(options: AnalyzeVideoOptions): Promise<AnalysisDetail> {
  if (process.env.VITEST) {
    return analyzeVideo(options);
  }

  if (options.signal?.aborted) {
    throw createAbortError(options.signal.reason);
  }

  const workerData: AnalysisWorkerData = {
    filePath: options.filePath,
    sourceType: options.sourceType,
    title: options.title ?? '',
    analysisId: options.analysisId ?? crypto.randomUUID(),
    jobId: options.jobId ?? crypto.randomUUID(),
    storageDir: options.storageDir,
  };

  let worker: Worker;
  try {
    worker = new Worker(resolveWorkerUrl(), { workerData });
  } catch (err) {
    console.warn('[cutaway] Falling back to in-process analysis (worker spawn failed):', err);
    return analyzeVideo(options);
  }

  return new Promise<AnalysisDetail>((resolve, reject) => {
    let settled = false;
    let receivedAnyMessage = false;
    let killTimer: NodeJS.Timeout | null = null;
    const signal = options.signal;

    const cleanup = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      try {
        worker.postMessage({ type: 'abort' } satisfies AnalysisWorkerControlMessage);
      } catch {
        // Ignore if worker already closed
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          void worker.terminate().catch(() => undefined);
          if (!settled) {
            settled = true;
            cleanup();
            reject(createAbortError(signal?.reason));
          }
        }, WORKER_ABORT_KILL_TIMEOUT_MS);
        killTimer.unref?.();
      }
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    worker.on('message', (msg: AnalysisWorkerMessage) => {
      receivedAnyMessage = true;
      if (msg.type === 'event') {
        options.onEvent?.(msg.event);
        return;
      }
      if (msg.type === 'done') {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(msg.detail);
        }
        return;
      }
      if (msg.type === 'error') {
        if (!settled) {
          settled = true;
          cleanup();
          if (msg.aborted || signal?.aborted) {
            reject(createAbortError(msg.message));
          } else {
            const err = new Error(msg.message) as Error & { code?: string };
            if (msg.name) err.name = msg.name;
            if (msg.code) err.code = msg.code;
            reject(err);
          }
        }
      }
    });

    worker.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted) {
        reject(createAbortError(signal.reason));
        return;
      }
      // If the worker failed during boot (e.g. dev TS loader mismatch), fall back cleanly
      if (!receivedAnyMessage) {
        console.warn('[cutaway] Worker failed on startup, falling back to in-process analysis:', err);
        analyzeVideo(options).then(resolve, reject);
        return;
      }
      reject(err);
    });

    worker.on('exit', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted) {
        reject(createAbortError(signal.reason));
        return;
      }
      if (!receivedAnyMessage && code !== 0) {
        console.warn(
          `[cutaway] Worker exited (${code}) before starting, falling back to in-process analysis`,
        );
        analyzeVideo(options).then(resolve, reject);
        return;
      }
      reject(new Error(`Analysis worker exited unexpectedly (code ${code})`));
    });
  });
}

export function startAnalysisJob(options: {
  filePath: string;
  sourceType: AnalysisSourceType;
  title?: string;
  analysisId?: string;
  storageDir?: string;
}): string {
  const analysisId = options.analysisId ?? crypto.randomUUID();
  const resolvedPath = path.resolve(options.filePath);
  const title =
    options.title?.trim() ||
    path.basename(resolvedPath, path.extname(resolvedPath)) ||
    'Untitled Trailer';
  const storageDir = options.storageDir
    ? path.resolve(options.storageDir)
    : getPrimaryStorageDir().path;
  const analysisDir = getAnalysisDirInRoot(storageDir, analysisId);

  inFlightAnalysisDirs.set(analysisId, storageDir);

  return jobQueue.enqueue({
    analysisId,
    title,
    sourceType: options.sourceType,
    cleanup: async () => {
      inFlightAnalysisDirs.delete(analysisId);
      await fsp.rm(analysisDir, { recursive: true, force: true }).catch(() => undefined);
    },
    run: async (ctx) => {
      try {
        await runAnalysisInWorker({
          filePath: resolvedPath,
          sourceType: options.sourceType,
          title,
          analysisId,
          jobId: ctx.jobId,
          storageDir,
          signal: ctx.signal,
          managedByQueue: true,
          onEvent: (event) => {
            const { jobId: _jobId, createdAt: _c, updatedAt: _u, ...rest } = event;
            ctx.emit(rest);
          },
        });
      } finally {
        inFlightAnalysisDirs.delete(analysisId);
      }
    },
  });
}
