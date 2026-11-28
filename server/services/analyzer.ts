import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
} from '../../shared/analytics.js';
import type {
  AnalysisDetail,
  AnalysisJobEvent,
  AnalysisJobStage,
  AnalysisSourceType,
} from '../../shared/types.js';
import { getAnalysisDir, insertAnalysis } from '../db.js';
import {
  extractAudioEnvelope,
  extractLowResFramesAndBarcode,
  generateSpriteSheet,
  probeVideo,
} from './ffmpeg.js';
import { ensureModel } from './modelManager.js';
import { predictCutProbabilities } from './transnetv2.js';

const JOB_RETENTION_MS = 30 * 60 * 1000;

export type JobEventListener = (event: AnalysisJobEvent) => void;

interface ActiveJob {
  latestEvent: AnalysisJobEvent;
  listeners: Set<JobEventListener>;
  finishedAt?: number;
}

const jobs = new Map<string, ActiveJob>();

function cleanupExpiredJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (job.finishedAt && now - job.finishedAt > JOB_RETENTION_MS && job.listeners.size === 0) {
      jobs.delete(id);
    }
  }
}

export function getJobEvent(jobId: string): AnalysisJobEvent | null {
  return jobs.get(jobId)?.latestEvent ?? null;
}

export function subscribeToJob(jobId: string, listener: JobEventListener): (() => void) | null {
  const job = jobs.get(jobId);
  if (!job) return null;

  job.listeners.add(listener);
  // Immediately replay latest state so late-connecting SSE clients never miss updates
  try {
    listener(job.latestEvent);
  } catch {
    // Ignore listener error
  }

  return () => {
    job.listeners.delete(listener);
  };
}

function publishJobEvent(jobId: string, event: AnalysisJobEvent): void {
  const job = jobs.get(jobId);
  if (!job) return;
  job.latestEvent = event;
  if (event.stage === 'done' || event.stage === 'error') {
    job.finishedAt = Date.now();
  }
  for (const listener of job.listeners) {
    try {
      listener(event);
    } catch {
      // Ignore broken client stream listener
    }
  }
}

export interface AnalyzeVideoOptions {
  filePath: string;
  sourceType: AnalysisSourceType;
  title?: string;
  analysisId?: string;
  jobId?: string;
  onEvent?: JobEventListener;
}

export async function analyzeVideo(options: AnalyzeVideoOptions): Promise<AnalysisDetail> {
  const analysisId = options.analysisId ?? crypto.randomUUID();
  const jobId = options.jobId ?? crypto.randomUUID();
  const resolvedPath = path.resolve(options.filePath);
  const title =
    options.title?.trim() ||
    path.basename(resolvedPath, path.extname(resolvedPath)) ||
    'Untitled Trailer';

  let lastProgress = 0;

  const emit = (
    stage: AnalysisJobStage,
    progress: number,
    message: string,
    extra?: { analysisId?: string; error?: string },
  ) => {
    const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
    lastProgress = clampedProgress;
    const event: AnalysisJobEvent = {
      jobId,
      stage,
      progress: clampedProgress,
      message,
      ...extra,
    };
    publishJobEvent(jobId, event);
    options.onEvent?.(event);
  };

  const analysisDir = getAnalysisDir(analysisId);
  const spritePath = path.join(analysisDir, 'sprite.webp');
  const coverPath = path.join(analysisDir, 'cover.webp');
  let savedToDb = false;

  try {
    emit('probing', 2, 'Inspecting video streams and timing...');
    const probe = await probeVideo(resolvedPath);
    if (probe.durationSec <= 0 || probe.width <= 0 || probe.height <= 0) {
      throw new Error('Video metadata is invalid or unreadable');
    }

    emit('model', 6, 'Checking TransNetV2 ONNX model...');
    const modelPath = await ensureModel((pct, msg) => {
      emit('model', 6 + pct * 0.09, msg);
    });

    emit('decoding', 15, 'Decoding 48×27 RGB frames & computing color barcode...');
    const { framesBuffer, totalFrames, barcode } = await extractLowResFramesAndBarcode(
      resolvedPath,
      probe.durationSec,
      320,
      (p) => {
        emit('decoding', 15 + p * 20, `Decoding frames (${Math.round(p * 100)}%)...`);
      },
      probe.totalFramesEstimate,
    );

    if (totalFrames <= 0) {
      throw new Error('Decoded zero video frames');
    }

    emit('inference', 35, `Running TransNetV2 inference on ${totalFrames} frames...`);
    const predictions = await predictCutProbabilities(
      framesBuffer,
      totalFrames,
      (p) => {
        emit('inference', 35 + p * 37, `Running TransNetV2 inference (${Math.round(p * 100)}%)...`);
      },
      modelPath,
    );

    emit('audio', 73, probe.hasAudio ? 'Extracting audio RMS energy envelope...' : 'No audio stream detected');
    const audio = await extractAudioEnvelope(resolvedPath, probe.durationSec, probe.hasAudio, 700);

    emit('sprites', 83, 'Generating dense WebP storyboard sprite sheet...');
    const { sprite, coverTimestampSec } = await generateSpriteSheet(
      resolvedPath,
      probe.durationSec,
      spritePath,
      coverPath,
      analysisId,
    );

    emit('saving', 96, 'Computing shot pacing metrics & saving to SQLite...');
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
      sourceType: options.sourceType,
      videoPath: resolvedPath,
      durationSec: Math.round(effectiveDurationSec * 1000) / 1000,
      fps: Math.round(effectiveFps * 1000) / 1000,
      width: probe.width,
      height: probe.height,
      totalFrames,
      shotCount: metrics.shotCount,
      asl: metrics.asl,
      cpm: metrics.cpm,
      coverTimestampSec,
      hasAudio: audio.hasAudio,
      createdAt: nowIso,
      updatedAt: nowIso,
      predictions,
      config,
      manualEdits,
      notes: {},
      audio,
      barcode,
      sprite,
    };

    const saved = insertAnalysis(detail);
    savedToDb = true;

    emit('done', 100, 'Analysis complete', { analysisId: saved.id });
    return saved;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!savedToDb) {
      await fsp.rm(analysisDir, { recursive: true, force: true }).catch(() => undefined);
    }
    emit('error', lastProgress, message, { error: message });
    throw err;
  }
}

export function startAnalysisJob(options: {
  filePath: string;
  sourceType: AnalysisSourceType;
  title?: string;
  analysisId?: string;
}): string {
  cleanupExpiredJobs();
  const jobId = crypto.randomUUID();
  const initialEvent: AnalysisJobEvent = {
    jobId,
    stage: 'queued',
    progress: 0,
    message: 'Queued for analysis...',
  };

  jobs.set(jobId, {
    latestEvent: initialEvent,
    listeners: new Set(),
  });

  void analyzeVideo({
    ...options,
    jobId,
  }).catch(() => {
    // Error already emitted via job event stream
  });

  return jobId;
}
