import type { AnalysisJobEvent } from '@shared/types';
import { waitForOfflineControl } from './offline';
import { EngineError, type BrowserAnalysisRequest, type BrowserAnalysisResult, type WorkerRequest, type WorkerResponse } from './protocol';

export function engineManifestUrl(): string {
  return new URL('engine/manifest.json', new URL(import.meta.env.BASE_URL, document.baseURI)).href;
}

class ThreadPoolInitError extends Error {}
type ProgressListener = (event: AnalysisJobEvent, previewCover?: Blob) => void;

export async function runBrowserAnalysis(
  request: BrowserAnalysisRequest,
  signal: AbortSignal,
  onEvent: ProgressListener,
): Promise<BrowserAnalysisResult> {
  signal.throwIfAborted();
  if (!globalThis.isSecureContext || typeof Worker === 'undefined') {
    throw new EngineError('UNSUPPORTED_BROWSER', 'Analysis requires a secure context and dedicated workers.');
  }
  await waitForOfflineControl();
  const job = { ...request, manifestUrl: engineManifestUrl() };
  try {
    return await runWorker(job, signal, onEvent);
  } catch (error) {
    if (!(error instanceof ThreadPoolInitError)) throw error;
    // ORT remembers failed initialization. A fresh worker gets a clean single-thread runtime.
    return runWorker({ ...job, singleThread: true }, signal, onEvent);
  }
}

async function runWorker(request: WorkerRequest, signal: AbortSignal, onEvent: ProgressListener): Promise<BrowserAnalysisResult> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<BrowserAnalysisResult>((resolve, reject) => {
      let startingThreadPool = false;
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => signal.removeEventListener('abort', onAbort);
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'starting-thread-pool') {
          startingThreadPool = true;
          return;
        }
        if (data.type === 'progress') {
          if (data.event.stage !== 'model') startingThreadPool = false;
          onEvent(data.event, data.previewCover);
          return;
        }
        cleanup();
        if (data.type === 'done') resolve(data.result);
        else if (startingThreadPool) reject(new ThreadPoolInitError(data.message));
        else reject(new EngineError(data.code, data.message));
      };
      worker.onerror = (event) => {
        cleanup();
        const message = event.message || 'Could not start the local analysis worker.';
        reject(startingThreadPool ? new ThreadPoolInitError(message) : new EngineError('ENGINE_UNAVAILABLE', message));
      };
      worker.onmessageerror = () => {
        cleanup();
        reject(new EngineError('ANALYSIS_FAILED', 'Could not read the analysis worker response.'));
      };
      try {
        worker.postMessage(request);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  } finally {
    // Termination also interrupts an in-progress synchronous WASM inference and frees its memory.
    worker.terminate();
  }
}
