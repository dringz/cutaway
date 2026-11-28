import { describe, expect, it, vi } from 'vitest';
import type { AnalysisJobEvent } from '../../shared/types.js';
import { JobQueue } from './jobQueue.js';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('JobQueue', () => {
  it('runs jobs sequentially in FIFO order when concurrency is 1 and updates queuePosition', async () => {
    const queue = new JobQueue({ concurrency: 1 });
    const startedOrder: string[] = [];
    const d1 = createDeferred();
    const d2 = createDeferred();
    const d3 = createDeferred();

    const globalEvents: AnalysisJobEvent[] = [];
    const unsubscribe = queue.subscribeAllJobs((ev) => globalEvents.push(ev), { replay: false });

    const j1 = queue.enqueue({
      title: 'Trailer 1',
      sourceType: 'local-path',
      run: async (ctx) => {
        startedOrder.push(ctx.title);
        ctx.emit({ stage: 'probing', progress: 10, message: 'Probing 1', messageKey: 'jobs.stage.probing' });
        await d1.promise;
        ctx.emit({ stage: 'done', progress: 100, message: 'Done 1', messageKey: 'jobs.stage.done', analysisId: ctx.analysisId });
      },
    });

    const j2 = queue.enqueue({
      title: 'Trailer 2',
      sourceType: 'local-path',
      run: async (ctx) => {
        startedOrder.push(ctx.title);
        ctx.emit({ stage: 'probing', progress: 10, message: 'Probing 2', messageKey: 'jobs.stage.probing' });
        await d2.promise;
        ctx.emit({ stage: 'done', progress: 100, message: 'Done 2', messageKey: 'jobs.stage.done', analysisId: ctx.analysisId });
      },
    });

    const j3 = queue.enqueue({
      title: 'Trailer 3',
      sourceType: 'local-path',
      run: async (ctx) => {
        startedOrder.push(ctx.title);
        ctx.emit({ stage: 'probing', progress: 10, message: 'Probing 3', messageKey: 'jobs.stage.probing' });
        await d3.promise;
        ctx.emit({ stage: 'done', progress: 100, message: 'Done 3', messageKey: 'jobs.stage.done', analysisId: ctx.analysisId });
      },
    });

    await flushMicrotasks();

    expect(startedOrder).toEqual(['Trailer 1']);
    expect(queue.getJobEvent(j1)?.stage).toBe('probing');
    expect(queue.getJobEvent(j1)?.queuePosition).toBeUndefined();
    expect(queue.getJobEvent(j2)?.stage).toBe('queued');
    expect(queue.getJobEvent(j2)?.queuePosition).toBe(1);
    expect(queue.getJobEvent(j3)?.stage).toBe('queued');
    expect(queue.getJobEvent(j3)?.queuePosition).toBe(2);

    // Finish job 1 -> job 2 starts, job 3 shifts to queuePosition 1
    d1.resolve();
    await flushMicrotasks();

    expect(startedOrder).toEqual(['Trailer 1', 'Trailer 2']);
    expect(queue.getJobEvent(j1)?.stage).toBe('done');
    expect(queue.getJobEvent(j2)?.stage).toBe('probing');
    expect(queue.getJobEvent(j2)?.queuePosition).toBeUndefined();
    expect(queue.getJobEvent(j3)?.stage).toBe('queued');
    expect(queue.getJobEvent(j3)?.queuePosition).toBe(1);

    // Verify global subscriber received queuePosition update for j3
    const j3QueuedEvents = globalEvents.filter((e) => e.jobId === j3 && e.stage === 'queued');
    expect(j3QueuedEvents.map((e) => e.queuePosition)).toEqual([2, 1]);

    // Finish job 2 -> job 3 starts
    d2.resolve();
    await flushMicrotasks();
    expect(startedOrder).toEqual(['Trailer 1', 'Trailer 2', 'Trailer 3']);
    expect(queue.getJobEvent(j3)?.stage).toBe('probing');
    expect(queue.getJobEvent(j3)?.queuePosition).toBeUndefined();

    // Finish job 3
    d3.resolve();
    await flushMicrotasks();
    expect(queue.getJobEvent(j3)?.stage).toBe('done');

    unsubscribe();
  });

  it('respects configurable concurrency via CUTSCOPE_JOB_CONCURRENCY', async () => {
    const prev = process.env.CUTSCOPE_JOB_CONCURRENCY;
    process.env.CUTSCOPE_JOB_CONCURRENCY = '2';

    try {
      const queue = new JobQueue();
      expect(queue.getConcurrency()).toBe(2);

      const d1 = createDeferred();
      const d2 = createDeferred();
      const d3 = createDeferred();
      const started: string[] = [];

      queue.enqueue({
        title: 'A',
        sourceType: 'local-path',
        run: async () => {
          started.push('A');
          await d1.promise;
        },
      });
      queue.enqueue({
        title: 'B',
        sourceType: 'local-path',
        run: async () => {
          started.push('B');
          await d2.promise;
        },
      });
      const j3 = queue.enqueue({
        title: 'C',
        sourceType: 'local-path',
        run: async () => {
          started.push('C');
          await d3.promise;
        },
      });

      await flushMicrotasks();
      expect(started).toEqual(['A', 'B']);
      expect(queue.getJobEvent(j3)?.queuePosition).toBe(1);

      d1.resolve();
      await flushMicrotasks();
      expect(started).toEqual(['A', 'B', 'C']);

      d2.resolve();
      d3.resolve();
      await flushMicrotasks();
    } finally {
      if (prev === undefined) {
        delete process.env.CUTSCOPE_JOB_CONCURRENCY;
      } else {
        process.env.CUTSCOPE_JOB_CONCURRENCY = prev;
      }
    }
  });

  it('cancels a queued job immediately, runs cleanup, emits cancelled, and shifts remaining queue positions', async () => {
    const queue = new JobQueue({ concurrency: 1 });
    const d1 = createDeferred();
    const d3 = createDeferred();
    const cleanup2 = vi.fn();
    const run2 = vi.fn();

    queue.enqueue({
      title: 'Job 1',
      sourceType: 'local-path',
      run: async () => {
        await d1.promise;
      },
    });

    const j2 = queue.enqueue({
      title: 'Job 2',
      sourceType: 'upload',
      cleanup: cleanup2,
      run: run2,
    });

    const j3 = queue.enqueue({
      title: 'Job 3',
      sourceType: 'local-path',
      run: async () => {
        await d3.promise;
      },
    });

    await flushMicrotasks();
    expect(queue.getJobEvent(j2)?.queuePosition).toBe(1);
    expect(queue.getJobEvent(j3)?.queuePosition).toBe(2);

    const j2Events: AnalysisJobEvent[] = [];
    const unsub = queue.subscribeToJob(j2, (ev) => j2Events.push(ev));

    const cancelRes = await queue.cancelJob(j2);
    expect(cancelRes.found).toBe(true);
    expect(cancelRes.cancelled).toBe(true);
    expect(cancelRes.event?.stage).toBe('cancelled');
    expect(cleanup2).toHaveBeenCalledTimes(1);
    expect(run2).not.toHaveBeenCalled();

    // Job 3 moved up to position 1
    expect(queue.getJobEvent(j3)?.queuePosition).toBe(1);
    expect(j2Events[j2Events.length - 1]?.stage).toBe('cancelled');

    d1.resolve();
    await flushMicrotasks();
    expect(queue.getJobEvent(j3)?.queuePosition).toBeUndefined();

    d3.resolve();
    await flushMicrotasks();
    unsub?.();
  });

  it('cancels a running job by aborting its AbortSignal, awaiting cleanup, emitting cancelled, and starting next job', async () => {
    const queue = new JobQueue({ concurrency: 1 });
    const cleanup1 = vi.fn();
    let observedAbort = false;
    let job2Started = false;

    const j1 = queue.enqueue({
      title: 'Running Job',
      sourceType: 'upload',
      cleanup: cleanup1,
      run: async (ctx) => {
        ctx.emit({ stage: 'decoding', progress: 25, message: 'Decoding...', messageKey: 'jobs.stage.decoding' });
        await new Promise<void>((_, reject) => {
          ctx.signal.addEventListener(
            'abort',
            () => {
              observedAbort = true;
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            },
            { once: true },
          );
        });
      },
    });

    const d2 = createDeferred();
    const j2 = queue.enqueue({
      title: 'Next Job',
      sourceType: 'local-path',
      run: async (ctx) => {
        job2Started = true;
        ctx.emit({ stage: 'probing', progress: 5, message: 'Probing', messageKey: 'jobs.stage.probing' });
        await d2.promise;
      },
    });

    await flushMicrotasks();
    expect(queue.getJobEvent(j1)?.stage).toBe('decoding');

    const res = await queue.cancelJob(j1);
    expect(res.found).toBe(true);
    expect(res.cancelled).toBe(true);
    expect(observedAbort).toBe(true);
    expect(cleanup1).toHaveBeenCalled();
    expect(queue.getJobEvent(j1)?.stage).toBe('cancelled');
    expect(queue.getJobEvent(j1)?.messageKey).toBe('jobs.stage.cancelled');

    // Next queued job should now be running
    await flushMicrotasks();
    expect(job2Started).toBe(true);
    expect(queue.getJobEvent(j2)?.stage).toBe('probing');

    d2.resolve();
    await flushMicrotasks();
    expect(queue.getJobEvent(j2)?.stage).toBe('done');
  });

  it('dismisses only terminal jobs and replays active/recent jobs to global subscribers', async () => {
    const queue = new JobQueue({ concurrency: 1 });
    const d1 = createDeferred();

    const j1 = queue.enqueue({
      title: 'Active Job',
      sourceType: 'local-path',
      run: async () => {
        await d1.promise;
      },
    });

    await flushMicrotasks();
    expect(queue.dismissJob(j1)).toBe('active');
    expect(queue.dismissJob('missing-id')).toBe('not_found');

    d1.resolve();
    await flushMicrotasks();
    expect(queue.getJobEvent(j1)?.stage).toBe('done');

    const replayed: AnalysisJobEvent[] = [];
    const unsub = queue.subscribeAllJobs((ev) => replayed.push(ev), { replay: true });
    expect(replayed.some((e) => e.jobId === j1 && e.stage === 'done')).toBe(true);
    unsub();

    expect(queue.dismissJob(j1)).toBe('ok');
    expect(queue.getJobEvent(j1)).toBeNull();
    expect(queue.listJobs()).toEqual([]);
  });

  it('retains terminal jobs within retentionMs and cleans up expired ones', async () => {
    vi.useFakeTimers();
    try {
      const queue = new JobQueue({ concurrency: 1, retentionMs: 1000 });
      const j1 = queue.enqueue({
        title: 'Short Job',
        sourceType: 'local-path',
        run: async () => undefined,
      });

      await vi.advanceTimersByTimeAsync(10);
      expect(queue.getJobEvent(j1)?.stage).toBe('done');

      await vi.advanceTimersByTimeAsync(500);
      expect(queue.getJobEvent(j1)?.stage).toBe('done');

      await vi.advanceTimersByTimeAsync(600);
      expect(queue.getJobEvent(j1)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
