import type { ModelStatus, StorageDirInfo, StorageDirsResponse } from '@shared/types';

export interface HealthResponse {
  ok: boolean;
  ffmpeg: boolean;
  model: ModelStatus;
  dataDir?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  params?: Record<string, string | number>;

  constructor(
    message: string,
    status: number,
    code?: string,
    params?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

export interface UploadWithProgressHandle {
  promise: Promise<{ jobId: string }>;
  abort: () => void;
}

export interface StorageDirMutationResponse extends StorageDirsResponse {
  item: StorageDirInfo;
}

export interface StorageDirRemoveResponse extends StorageDirsResponse {
  ok: boolean;
}
