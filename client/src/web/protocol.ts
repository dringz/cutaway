import type { AnalysisDetail, AnalysisJobEvent } from '@shared/types';

export interface BrowserAnalysisRequest {
  file: File;
  jobId: string;
  analysisId: string;
  title: string;
}

export interface BrowserAnalysisResult {
  detail: AnalysisDetail;
  sprite: Blob;
  cover: Blob;
}

export type EngineErrorCode = 'UNSUPPORTED_BROWSER' | 'UNSUPPORTED_MEDIA' | 'ENGINE_UNAVAILABLE' | 'ANALYSIS_FAILED';

export class EngineError extends Error {
  constructor(public readonly code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
  }
}

export type WorkerRequest = BrowserAnalysisRequest & { manifestUrl: string; singleThread?: boolean };
export type WorkerResponse =
  | { type: 'starting-thread-pool' }
  | { type: 'progress'; event: AnalysisJobEvent; previewCover?: Blob }
  | { type: 'done'; result: BrowserAnalysisResult }
  | { type: 'error'; code: EngineErrorCode; message: string };
