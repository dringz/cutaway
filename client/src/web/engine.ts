import type { AnalysisJobEvent } from '@shared/types';
import { waitForOfflineControl } from './offline';
import { EngineError, type BrowserAnalysisRequest, type BrowserAnalysisResult, type WorkerRequest, type WorkerResponse } from './protocol';

export function engineManifestUrl(): string {
  return new URL('engine/manifest.json', new URL(import.meta.env.BASE_URL, document.baseURI)).href;
}

export async function runBrowserAnalysis(
  request: BrowserAnalysisRequest,
  signal: AbortSignal,
  onEvent: (event: AnalysisJobEvent, previewCover?: Blob) => void,
): Promise<BrowserAnalysisResult> {
  signal.throwIfAborted();
  if (!globalThis.isSecureContext || typeof Worker === 'undefined') {
    throw new EngineError('UNSUPPORTED_BROWSER', 'Analysis requires a secure context and dedicated workers.');
  }
  await waitForOfflineControl();
  signal.throwIfAborted();
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<BrowserAnalysisResult>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => signal.removeEventListener('abort', onAbort);
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'progress') {
          onEvent(data.event, data.previewCover);
          return;
        }
        cleanup();
        if (data.type === 'done') resolve(data.result);
        else reject(new EngineError(data.code, data.message));
      };
      worker.onerror = (event) => {
        cleanup();
        reject(new EngineError('ENGINE_UNAVAILABLE', event.message || 'Could not start the local analysis worker.'));
      };
      worker.onmessageerror = () => {
        cleanup();
        reject(new EngineError('ANALYSIS_FAILED', 'Could not read the analysis worker response.'));
      };
      try {
        worker.postMessage({ ...request, manifestUrl: engineManifestUrl() } satisfies WorkerRequest);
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
