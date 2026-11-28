import crypto from 'node:crypto';
import type { AnalysisJobEvent, AnalysisSourceType } from '../../shared/types.js';
import { createAbortError, isAbortError } from './ffmpeg.js';

export const DEFAULT_JOB_RETENTION_MS = 30 * 60 * 1000;

export type JobEventListener = (event: AnalysisJobEvent) => void;

export interface JobExecutionContext {
  jobId: string;
  analysisId: string;
  title: string;
  sourceType: AnalysisSourceType;
  signal: AbortSignal;
  emit: (event: Omit<AnalysisJobEvent, 'jobId' | 'createdAt' | 'updatedAt'>) => void;
}

export type JobExecutor = (ctx: JobExecutionContext) => Promise<void>;

export interface EnqueueJobOptions {
  jobId?: string;
  analysisId?: string;
  title: string;
  sourceType: AnalysisSourceType;
  run: JobExecutor;
  cleanup?: () => Promise<void> | void;
}

export interface CancelJobResult {
  found: boolean;
  cancelled: boolean;
  event?: AnalysisJobEvent;
}

export type DismissJobResult = 'ok' | 'not_found' | 'active';

export interface JobQueueOptions {
  concurrency?: number;
  retentionMs?: number;
}

type InternalJobState = 'queued' | 'running' | 'terminal';

interface InternalJobRecord {
  jobId: string;
  analysisId: string;
  title: string;
  sourceType: AnalysisSourceType;
  createdAt: string;
  updatedAt: string;
  controller: AbortController;
  state: InternalJobState;
  queuePosition?: number;
  latestEvent: AnalysisJobEvent;
  listeners: Set<JobEventListener>;
  run: JobExecutor;
  cleanup?: () => Promise<void> | void;
  finishedAt?: number;
  runningPromise?: Promise<void>;
}

function isTerminalStage(stage: AnalysisJobEvent['stage']): boolean {
  return stage === 'done' || stage === 'error' || stage === 'cancelled';
}

export class JobQueue {
  private readonly explicitConcurrency?: number;
  private readonly retentionMs: number;
  private readonly jobs = new Map<string, InternalJobRecord>();
  private readonly pendingQueue: string[] = [];
  private readonly globalListeners = new Set<JobEventListener>();
  private runningCount = 0;

  constructor(options: JobQueueOptions = {}) {
    if (options.concurrency !== undefined && Number.isFinite(options.concurrency)) {
      this.explicitConcurrency = Math.max(1, Math.floor(options.concurrency));
    }
    this.retentionMs = options.retentionMs ?? DEFAULT_JOB_RETENTION_MS;
  }

  getConcurrency(): number {
    if (this.explicitConcurrency !== undefined) {
      return this.explicitConcurrency;
    }
    const raw = process.env.CUTAWAY_JOB_CONCURRENCY || process.env.CUTSCOPE_JOB_CONCURRENCY;
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  }

  private cleanupExpiredJobs(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs.entries()) {
      if (
        job.state === 'terminal' &&
        job.finishedAt !== undefined &&
        now - job.finishedAt > this.retentionMs &&
        job.listeners.size === 0
      ) {
        this.jobs.delete(id);
      }
    }
  }

  private notifyListeners(job: InternalJobRecord, event: AnalysisJobEvent): void {
    for (const listener of job.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken client stream listener
      }
    }
    for (const listener of this.globalListeners) {
      try {
        listener(event);
      } catch {
        // Ignore broken global stream listener
      }
    }
  }

  private publish(
    job: InternalJobRecord,
    partial: Omit<AnalysisJobEvent, 'jobId' | 'createdAt' | 'updatedAt'>,
  ): void {
    if (job.state === 'terminal') {
      return;
    }

    const nowIso = new Date().toISOString();
    const terminal = isTerminalStage(partial.stage);
    const queuePosition = partial.stage === 'queued' ? job.queuePosition : undefined;

    const event: AnalysisJobEvent = {
      ...partial,
      jobId: job.jobId,
      title: partial.title ?? job.title,
      analysisId: partial.analysisId ?? (partial.stage === 'done' ? job.analysisId : undefined),
      queuePosition,
      createdAt: job.createdAt,
      updatedAt: nowIso,
    };

    job.latestEvent = event;
    job.updatedAt = nowIso;

    if (terminal) {
      job.state = 'terminal';
      job.queuePosition = undefined;
      job.finishedAt = Date.now();
    }

    this.notifyListeners(job, event);
  }

  private recomputeQueuePositions(): void {
    for (let i = 0; i < this.pendingQueue.length; i += 1) {
      const id = this.pendingQueue[i];
      const qJob = this.jobs.get(id);
      if (!qJob || qJob.state !== 'queued') continue;
      const nextPos = i + 1;
      if (qJob.queuePosition !== nextPos) {
        qJob.queuePosition = nextPos;
        this.publish(qJob, {
          stage: 'queued',
          progress: 0,
          message: `Queued (#${nextPos})...`,
          messageKey: 'jobs.stage.queued',
          params: { position: nextPos },
          queuePosition: nextPos,
        });
      }
    }
  }

  private startJob(job: InternalJobRecord): void {
    const hadQueuePosition =
      job.queuePosition !== undefined || job.latestEvent.queuePosition !== undefined;
    job.state = 'running';
    job.queuePosition = undefined;
    if (hadQueuePosition) {
      const nowIso = new Date().toISOString();
      job.updatedAt = nowIso;
      job.latestEvent = {
        ...job.latestEvent,
        queuePosition: undefined,
        params: undefined,
        updatedAt: nowIso,
      };
    }
    this.runningCount += 1;

    const safeCleanup = async () => {
      if (!job.cleanup) return;
      try {
        await job.cleanup();
      } catch {
        // Ignore cleanup errors
      }
    };

    const runPromise = (async () => {
      try {
        await job.run({
          jobId: job.jobId,
          analysisId: job.analysisId,
          title: job.title,
          sourceType: job.sourceType,
          signal: job.controller.signal,
          emit: (ev) => {
            if (job.controller.signal.aborted && ev.stage !== 'cancelled') {
              return;
            }
            this.publish(job, ev);
          },
        });

        if (job.state !== 'terminal') {
          if (job.controller.signal.aborted) {
            await safeCleanup();
            this.publish(job, {
              stage: 'cancelled',
              progress: job.latestEvent.progress,
              message: 'Analysis cancelled',
              messageKey: 'jobs.stage.cancelled',
            });
          } else {
            this.publish(job, {
              stage: 'done',
              progress: 100,
              message: 'Analysis complete',
              messageKey: 'jobs.stage.done',
              analysisId: job.analysisId,
            });
          }
        }
      } catch (err) {
        if (job.state !== 'terminal') {
          if (job.controller.signal.aborted || isAbortError(err)) {
            await safeCleanup();
            this.publish(job, {
              stage: 'cancelled',
              progress: job.latestEvent.progress,
              message: 'Analysis cancelled',
              messageKey: 'jobs.stage.cancelled',
            });
          } else {
            await safeCleanup();
            const message = err instanceof Error ? err.message : String(err);
            const errorCode =
              typeof (err as { code?: unknown })?.code === 'string'
                ? ((err as { code: string }).code)
                : 'ANALYSIS_FAILED';
            this.publish(job, {
              stage: 'error',
              progress: job.latestEvent.progress,
              message,
              messageKey: 'jobs.stage.error',
              error: message,
              errorCode,
            });
          }
        }
      } finally {
        this.runningCount = Math.max(0, this.runningCount - 1);
        job.runningPromise = undefined;
        this.drain();
      }
    })();

    job.runningPromise = runPromise;
  }

  private drain(): void {
    const concurrency = this.getConcurrency();
    let shifted = false;

    while (this.runningCount < concurrency && this.pendingQueue.length > 0) {
      const nextId = this.pendingQueue.shift();
      if (!nextId) break;
      const nextJob = this.jobs.get(nextId);
      if (!nextJob || nextJob.state !== 'queued') continue;
      shifted = true;
      this.startJob(nextJob);
    }

    if (shifted) {
      this.recomputeQueuePositions();
    }
  }

  enqueue(options: EnqueueJobOptions): string {
    this.cleanupExpiredJobs();

    const jobId = options.jobId ?? crypto.randomUUID();
    const analysisId = options.analysisId ?? crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const startsImmediately = this.runningCount < this.getConcurrency() && this.pendingQueue.length === 0;
    const queuePosition = startsImmediately ? undefined : this.pendingQueue.length + 1;

    const initialEvent: AnalysisJobEvent = {
      jobId,
      stage: 'queued',
      progress: 0,
      message: queuePosition ? `Queued (#${queuePosition})...` : 'Queued for analysis...',
      messageKey: 'jobs.stage.queued',
      params: queuePosition ? { position: queuePosition } : undefined,
      title: options.title,
      queuePosition,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const record: InternalJobRecord = {
      jobId,
      analysisId,
      title: options.title,
      sourceType: options.sourceType,
      createdAt: nowIso,
      updatedAt: nowIso,
      controller: new AbortController(),
      state: 'queued',
      queuePosition,
      latestEvent: initialEvent,
      listeners: new Set(),
      run: options.run,
      cleanup: options.cleanup,
    };

    this.jobs.set(jobId, record);

    if (startsImmediately) {
      this.notifyListeners(record, initialEvent);
      this.startJob(record);
    } else {
      this.pendingQueue.push(jobId);
      this.notifyListeners(record, initialEvent);
    }

    return jobId;
  }

  getJobEvent(jobId: string): AnalysisJobEvent | null {
    this.cleanupExpiredJobs();
    return this.jobs.get(jobId)?.latestEvent ?? null;
  }

  listJobs(): AnalysisJobEvent[] {
    this.cleanupExpiredJobs();
    const priority = (state: InternalJobState): number => {
      if (state === 'running') return 0;
      if (state === 'queued') return 1;
      return 2;
    };

    return Array.from(this.jobs.values())
      .sort((a, b) => {
        const pa = priority(a.state);
        const pb = priority(b.state);
        if (pa !== pb) return pa - pb;
        if (a.state === 'queued' && b.state === 'queued') {
          return (a.queuePosition ?? 0) - (b.queuePosition ?? 0);
        }
        if (a.state === 'running' && b.state === 'running') {
          return a.createdAt.localeCompare(b.createdAt);
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .map((j) => j.latestEvent);
  }

  subscribeToJob(jobId: string, listener: JobEventListener): (() => void) | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;

    job.listeners.add(listener);
    try {
      listener(job.latestEvent);
    } catch {
      // Ignore listener error
    }

    return () => {
      job.listeners.delete(listener);
    };
  }

  subscribeAllJobs(
    listener: JobEventListener,
    options: { replay?: boolean } = {},
  ): () => void {
    const { replay = true } = options;
    this.globalListeners.add(listener);

    if (replay) {
      for (const ev of this.listJobs()) {
        try {
          listener(ev);
        } catch {
          // Ignore listener error
        }
      }
    }

    return () => {
      this.globalListeners.delete(listener);
    };
  }

  async cancelJob(jobId: string): Promise<CancelJobResult> {
    const job = this.jobs.get(jobId);
    if (!job) {
      return { found: false, cancelled: false };
    }

    if (job.state === 'terminal') {
      return {
        found: true,
        cancelled: job.latestEvent.stage === 'cancelled',
        event: job.latestEvent,
      };
    }

    if (job.state === 'queued') {
      const idx = this.pendingQueue.indexOf(jobId);
      if (idx !== -1) {
        this.pendingQueue.splice(idx, 1);
      }
      job.queuePosition = undefined;
      job.controller.abort(createAbortError('Job cancelled'));
      if (job.cleanup) {
        try {
          await job.cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }
      this.publish(job, {
        stage: 'cancelled',
        progress: 0,
        message: 'Analysis cancelled',
        messageKey: 'jobs.stage.cancelled',
      });
      this.recomputeQueuePositions();
      return { found: true, cancelled: true, event: job.latestEvent };
    }

    // Running job: abort controller and await graceful stop + cleanup
    const runningPromise = job.runningPromise;
    job.controller.abort(createAbortError('Job cancelled'));
    if (runningPromise) {
      await runningPromise.catch(() => undefined);
    }

    // Ensure cleanup ran if the job ended up cancelled
    if (job.latestEvent.stage === 'cancelled' && job.cleanup) {
      try {
        await job.cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }

    return {
      found: true,
      cancelled: job.latestEvent.stage === 'cancelled',
      event: job.latestEvent,
    };
  }

  dismissJob(jobId: string): DismissJobResult {
    const job = this.jobs.get(jobId);
    if (!job) return 'not_found';
    if (job.state !== 'terminal') return 'active';
    this.jobs.delete(jobId);
    return 'ok';
  }

  clear(): void {
    for (const job of this.jobs.values()) {
      if (job.state !== 'terminal') {
        job.controller.abort(createAbortError('Queue cleared'));
      }
    }
    this.pendingQueue.length = 0;
    this.jobs.clear();
    this.globalListeners.clear();
    this.runningCount = 0;
  }
}

export const jobQueue = new JobQueue();
