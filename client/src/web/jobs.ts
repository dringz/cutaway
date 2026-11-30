import { ApiError } from '@/lib/apiTypes';
import type { AnalysisJobEvent } from '@shared/types';
import { hasBrowserLocks, withBrowserLock, withIdleBrowserLock } from './browserLocks';
import { runBrowserAnalysis } from './engine';
import { getCoverUrl, hydrateCover, registerAnalysisMedia, type LocalImportOptions } from './media';
import { commitAnalysis, getAnalysisRecord, identifyFile, readJob, readJobs, removeJob, storageError, writeJob } from './storage';

interface Task {
  controller: AbortController;
  event: AnalysisJobEvent;
  writes: Promise<void>;
  lastWrite: number;
}

type JobsSignal =
  | { kind: 'event'; event: AnalysisJobEvent; cover?: Blob }
  | { kind: 'cancel'; id: string }
  | { kind: 'dismiss'; id: string };

const tasks = new Map<string, Task>();
const recent = new Map<string, AnalysisJobEvent>();
const covers = new Map<string, string>();
const subscribers = new Set<(event: AnalysisJobEvent) => void>();
let channel: BroadcastChannel | undefined;

function isTerminal(event: AnalysisJobEvent): boolean {
  return event.stage === 'done' || event.stage === 'error' || event.stage === 'cancelled';
}

function jobLock(id: string): string {
  return `job:${id}`;
}

function jobMissing(jobId: string): ApiError {
  return new ApiError('Job not found', 404, 'JOB_NOT_FOUND', { jobId });
}

function clearJob(id: string): void {
  const url = covers.get(id);
  if (url) URL.revokeObjectURL(url);
  covers.delete(id);
  recent.delete(id);
}

function localChannel(): BroadcastChannel | undefined {
  if (!channel && typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('cutaway-browser-jobs');
    channel.onmessage = ({ data }: MessageEvent<JobsSignal>) => {
      if (data.kind === 'event') receive(data.event, data.cover);
      if (data.kind === 'cancel') tasks.get(data.id)?.controller.abort();
      if (data.kind === 'dismiss') clearJob(data.id);
    };
  }
  return channel;
}

function withCover(event: AnalysisJobEvent, cover?: Blob): AnalysisJobEvent {
  const { jobId, analysisId } = event;
  if (cover && !covers.has(jobId)) covers.set(jobId, URL.createObjectURL(cover));
  const coverUrl = (analysisId && getCoverUrl(analysisId)) || covers.get(jobId);
  return coverUrl ? { ...event, preview: { ...event.preview, coverUrl } } : event;
}

function receive(event: AnalysisJobEvent, cover?: Blob): void {
  const previous = recent.get(event.jobId);
  if (previous && (isTerminal(previous) || (previous.updatedAt ?? '') > (event.updatedAt ?? ''))) return;
  const next = withCover(event, cover);
  recent.set(event.jobId, next);
  for (const listener of [...subscribers]) {
    try {
      listener(next);
    } catch (error) {
      globalThis.reportError?.(error);
    }
  }
}

function publish(event: AnalysisJobEvent, cover?: Blob): void {
  receive(event, cover);
  localChannel()?.postMessage({ kind: 'event', event, cover } satisfies JobsSignal);
}

function storageEvent(event: AnalysisJobEvent): AnalysisJobEvent {
  return event.preview ? { ...event, preview: { ...event.preview, coverUrl: undefined } } : event;
}

function updateProgress(task: Task, patch: Partial<AnalysisJobEvent>, cover?: Blob): void {
  if (task.controller.signal.aborted || isTerminal(task.event)) return;
  const previousStage = task.event.stage;
  const event: AnalysisJobEvent = {
    ...task.event,
    ...patch,
    jobId: task.event.jobId,
    progress: Math.min(99, Math.max(task.event.progress, patch.progress ?? 0)),
    preview: task.event.preview || patch.preview ? { ...task.event.preview, ...patch.preview, coverUrl: undefined } : undefined,
    updatedAt: new Date().toISOString(),
  };
  task.event = event;
  publish(event, cover);
  const now = Date.now();
  if (previousStage !== event.stage || now - task.lastWrite >= 1_000) {
    task.writes = task.writes.then(() => writeJob(storageEvent(event))).catch(() => undefined);
    task.lastWrite = now;
  }
}

function updateQueuePositions(): void {
  let position = 0;
  for (const task of tasks.values()) {
    if (task.event.stage !== 'queued' || task.controller.signal.aborted) continue;
    position += 1;
    if (task.event.queuePosition !== position) updateProgress(task, { queuePosition: position });
  }
}

function cancelledEvent(event: AnalysisJobEvent): AnalysisJobEvent {
  return {
    ...event,
    stage: 'cancelled',
    message: 'Analysis cancelled.',
    messageKey: 'jobs:stage.cancelled',
    queuePosition: undefined,
    updatedAt: new Date().toISOString(),
  };
}

function errorEvent(event: AnalysisJobEvent, error: unknown): AnalysisJobEvent {
  const normalized = storageError(error);
  const errorCode = typeof (normalized as { code?: unknown } | null)?.code === 'string'
    ? (normalized as { code: string }).code : 'ANALYSIS_FAILED';
  const message = normalized instanceof Error ? normalized.message : 'Local analysis failed.';
  return {
    ...event,
    stage: 'error',
    message,
    messageKey: undefined,
    error: message,
    errorCode: errorCode === 'UNSUPPORTED_MEDIA' ? 'WEB_UNSUPPORTED_CODEC' : errorCode,
    queuePosition: undefined,
    updatedAt: new Date().toISOString(),
  };
}

async function runTask(task: Task, analysisId: string, file: File, options: LocalImportOptions): Promise<void> {
  const { signal } = task.controller;
  try {
    await withBrowserLock('analysis-engine', async () => {
      signal.throwIfAborted();
      updateProgress(task, { stage: 'probing', message: 'Reading video…', messageKey: 'jobs:stage.probing', queuePosition: undefined });
      updateQueuePositions();
      const identity = await identifyFile(file, signal);
      const { jobId, title = 'Untitled Trailer' } = task.event;
      const result = await runBrowserAnalysis({ analysisId, jobId, title, file }, signal, (event, cover) => {
        updateProgress(task, event, cover);
      });
      signal.throwIfAborted();
      const done: AnalysisJobEvent = {
        ...task.event,
        stage: 'done',
        analysisId,
        progress: 100,
        message: 'Analysis completed.',
        messageKey: 'jobs:stage.done',
        updatedAt: new Date().toISOString(),
      };
      await task.writes;
      const { record, event } = await commitAnalysis(result, identity, {
        original: options.keepOriginal ? file : undefined,
        fileHandle: options.handle,
      }, storageEvent(done), signal);
      task.event = event;
      try {
        registerAnalysisMedia(record, file, result.cover, result.sprite);
      } finally {
        publish(event, result.cover);
      }
    }, signal);
  } catch (error) {
    if (isTerminal(task.event)) return;
    const terminal = signal.aborted ? cancelledEvent(task.event) : errorEvent(task.event, error);
    task.event = terminal;
    await task.writes;
    await writeJob(storageEvent(terminal)).catch(() => undefined);
    publish(terminal);
  } finally {
    tasks.delete(task.event.jobId);
    updateQueuePositions();
  }
}

export async function enqueueJob(file: File, title: string | undefined, options: LocalImportOptions, signal?: AbortSignal): Promise<{ jobId: string }> {
  if (file.size <= 0) throw new ApiError('Missing or empty video file', 400, 'MISSING_FILE');
  signal?.throwIfAborted();
  const jobId = crypto.randomUUID();
  const analysisId = crypto.randomUUID();
  const now = new Date().toISOString();
  const task: Task = {
    controller: new AbortController(),
    event: {
      jobId,
      title: title?.trim() || file.name.replace(/\.[^/.]+$/, '') || file.name || 'Untitled Trailer',
      stage: 'queued',
      progress: 0,
      message: 'Queued for analysis…',
      messageKey: 'jobs:stage.queued',
      createdAt: now,
      updatedAt: now,
    },
    writes: Promise.resolve(),
    lastWrite: Date.now(),
  };

  return new Promise((resolve, reject) => {
    void withBrowserLock(jobLock(jobId), async () => {
      signal?.throwIfAborted();
      await writeJob(task.event);
      if (signal?.aborted) {
        await removeJob(jobId);
        signal.throwIfAborted();
      }
      tasks.set(jobId, task);
      publish(task.event);
      updateQueuePositions();
      resolve({ jobId });
      await runTask(task, analysisId, file, options);
    }).catch(reject);
  });
}

async function recoverJobs(): Promise<void> {
  const jobs = await readJobs();
  for (const job of jobs) {
    if (isTerminal(job) || tasks.has(job.jobId)) continue;
    if (!hasBrowserLocks() && Date.now() - Date.parse(job.updatedAt ?? '') < 2 * 60 * 60 * 1000) continue;
    await withIdleBrowserLock(jobLock(job.jobId), async () => {
      const current = await readJob(job.jobId);
      if (!current || isTerminal(current)) return;
      const error = new ApiError('The previous analysis was interrupted. Select the video to analyze it again.', 409, 'WEB_JOB_INTERRUPTED');
      const interrupted = errorEvent(current, error);
      await writeJob(storageEvent(interrupted));
      publish(interrupted);
    });
  }
}

export async function listJobs(): Promise<AnalysisJobEvent[]> {
  await recoverJobs();
  const jobs = await readJobs();
  return Promise.all(jobs.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).map(async (event) => {
    if (event.stage === 'done' && event.analysisId && !getCoverUrl(event.analysisId)) {
      await getAnalysisRecord(event.analysisId).then(hydrateCover).catch(() => undefined);
    }
    const latest = recent.get(event.jobId);
    return withCover(latest && (latest.updatedAt ?? '') >= (event.updatedAt ?? '') ? latest : event);
  }));
}

export function subscribeAllJobs(onEvent: (event: AnalysisJobEvent) => void): () => void {
  localChannel();
  subscribers.add(onEvent);
  return () => { subscribers.delete(onEvent); };
}

export function subscribeJobEvents(jobId: string, onEvent: (event: AnalysisJobEvent) => void, onError?: (event: Event) => void): () => void {
  let active = true;
  let delivered = false;
  const handler = (event: AnalysisJobEvent) => {
    if (!active || event.jobId !== jobId) return;
    delivered = true;
    onEvent(event);
    if (isTerminal(event)) unsubscribe();
  };
  const remove = subscribeAllJobs(handler);
  const unsubscribe = () => {
    active = false;
    remove();
  };
  void (async () => {
    const event = recent.get(jobId) ?? await readJob(jobId);
    if (!active || delivered) return;
    if (event) handler(withCover(event));
    else onError?.(new Event('error'));
  })().catch(() => { if (active) onError?.(new Event('error')); });
  return unsubscribe;
}

export async function cancelJob(jobId: string): Promise<{ ok: boolean }> {
  const task = tasks.get(jobId);
  if (task) {
    if (!isTerminal(task.event)) task.controller.abort();
    return { ok: true };
  }
  const event = await readJob(jobId);
  if (!event) throw jobMissing(jobId);
  if (!isTerminal(event)) {
    localChannel()?.postMessage({ kind: 'cancel', id: jobId } satisfies JobsSignal);
    await withIdleBrowserLock(jobLock(jobId), async () => {
      const latest = await readJob(jobId);
      if (!latest || isTerminal(latest)) return;
      const cancelled = cancelledEvent(latest);
      await writeJob(storageEvent(cancelled));
      publish(cancelled);
    });
  }
  return { ok: true };
}

export async function dismissJob(jobId: string): Promise<{ ok: boolean }> {
  const event = recent.get(jobId) ?? await readJob(jobId);
  if (!event) throw jobMissing(jobId);
  if (!isTerminal(event)) throw new ApiError('Cancel the active job before dismissing it.', 409, 'JOB_ACTIVE', { jobId });
  await removeJob(jobId);
  clearJob(jobId);
  localChannel()?.postMessage({ kind: 'dismiss', id: jobId } satisfies JobsSignal);
  return { ok: true };
}
