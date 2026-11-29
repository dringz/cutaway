import { parentPort, workerData } from 'node:worker_threads';
import type { AnalysisDetail, AnalysisJobEvent, AnalysisSourceType } from '../../shared/types.js';
import { resetDefaultDb } from '../db.js';
import { analyzeVideo } from './analyzer.js';
import { createAbortError, isAbortError } from './ffmpeg.js';
import { disposeTransNetSession } from './transnetv2.js';

export interface AnalysisWorkerData {
  filePath: string;
  sourceType: AnalysisSourceType;
  title: string;
  analysisId: string;
  jobId: string;
  storageDir?: string;
}

export type AnalysisWorkerControlMessage = {
  type: 'abort';
};

export type AnalysisWorkerMessage =
  | { type: 'event'; event: AnalysisJobEvent }
  | { type: 'done'; detail: AnalysisDetail }
  | { type: 'error'; message: string; name?: string; code?: string; aborted?: boolean };

async function runWorker(): Promise<void> {
  if (!parentPort) return;
  const data = workerData as AnalysisWorkerData | undefined;
  if (!data || typeof data.filePath !== 'string') return;

  const controller = new AbortController();
  const port = parentPort;

  const onMessage = (msg: AnalysisWorkerControlMessage) => {
    if (msg && msg.type === 'abort') {
      controller.abort(createAbortError('Job cancelled'));
    }
  };
  port.on('message', onMessage);

  try {
    const detail = await analyzeVideo({
      filePath: data.filePath,
      sourceType: data.sourceType,
      title: data.title,
      analysisId: data.analysisId,
      jobId: data.jobId,
      storageDir: data.storageDir,
      signal: controller.signal,
      managedByQueue: true,
      onEvent: (event) => {
        port.postMessage({ type: 'event', event } satisfies AnalysisWorkerMessage);
      },
    });
    port.postMessage({ type: 'done', detail } satisfies AnalysisWorkerMessage);
  } catch (err) {
    const aborted = controller.signal.aborted || isAbortError(err);
    const message = err instanceof Error ? err.message : String(err);
    const code =
      typeof (err as { code?: unknown })?.code === 'string'
        ? (err as { code: string }).code
        : undefined;
    port.postMessage({
      type: 'error',
      message,
      name: err instanceof Error ? err.name : undefined,
      code,
      aborted,
    } satisfies AnalysisWorkerMessage);
  } finally {
    port.off('message', onMessage);
    await disposeTransNetSession().catch(() => undefined);
    resetDefaultDb();
    port.close();
  }
}

if (parentPort) {
  void runWorker();
}
