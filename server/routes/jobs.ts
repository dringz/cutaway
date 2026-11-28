import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AnalysisJobEvent, ApiErrorResponse } from '../../shared/types.js';
import { cancelJob, dismissJob, listJobs, subscribeAllJobs } from '../services/analyzer.js';

function apiError(
  error: string,
  code: string,
  params?: Record<string, string | number>,
): ApiErrorResponse {
  return params ? { error, code, params } : { error, code };
}

export function createJobRoutes(): Hono {
  const jobs = new Hono();

  jobs.get('/jobs', (c) => {
    const items = listJobs();
    return c.json({ items });
  });

  jobs.get('/jobs/events', (c) => {
    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('Connection', 'keep-alive');
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      let closed = false;
      let resolveClosed: (() => void) | null = null;
      const closedPromise = new Promise<void>((resolve) => {
        resolveClosed = resolve;
      });

      let writeChain = Promise.resolve();

      const enqueueEvent = (event: AnalysisJobEvent) => {
        if (closed) return;
        writeChain = writeChain
          .then(async () => {
            if (closed) return;
            await stream.writeSSE({
              data: JSON.stringify(event),
            });
          })
          .catch(() => {
            closed = true;
            resolveClosed?.();
          });
      };

      const unsubscribe = subscribeAllJobs(enqueueEvent, { replay: true });

      const heartbeat = setInterval(() => {
        if (closed) return;
        writeChain = writeChain
          .then(async () => {
            if (closed) return;
            await stream.write(': heartbeat\n\n');
          })
          .catch(() => {
            closed = true;
            resolveClosed?.();
          });
      }, 15_000);
      heartbeat.unref?.();

      stream.onAbort(() => {
        closed = true;
        resolveClosed?.();
      });

      await closedPromise;
      clearInterval(heartbeat);
      unsubscribe();
      await writeChain;
    });
  });

  jobs.post('/jobs/:id/cancel', async (c) => {
    const id = c.req.param('id');
    const result = await cancelJob(id);
    if (!result.found) {
      return c.json(apiError('Job not found', 'JOB_NOT_FOUND', { jobId: id }), 404);
    }
    return c.json({
      ok: true,
      cancelled: result.cancelled,
      event: result.event,
    });
  });

  jobs.delete('/jobs/:id', (c) => {
    const id = c.req.param('id');
    const result = dismissJob(id);
    if (result === 'not_found') {
      return c.json(apiError('Job not found', 'JOB_NOT_FOUND', { jobId: id }), 404);
    }
    if (result === 'active') {
      return c.json(
        apiError('Cannot dismiss an active job; cancel it first', 'JOB_ACTIVE', { jobId: id }),
        409,
      );
    }
    return c.json({ ok: true });
  });

  return jobs;
}
