import type {
  AnalysisDetail,
  AnalysisGroup,
  AnalysisJobEvent,
  AnalysisSummary,
  ApiErrorResponse,
  ModelStatus,
  StorageDirInfo,
  StorageDirsResponse,
  UpdateAnalysisPatch,
} from '@shared/types';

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

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    let code: string | undefined;
    let params: Record<string, string | number> | undefined;
    try {
      const data = (await res.json()) as Partial<ApiErrorResponse> & { message?: string };
      if (data.error) msg = data.error;
      else if (data.message) msg = data.message;
      if (typeof data.code === 'string') code = data.code;
      if (data.params && typeof data.params === 'object') params = data.params;
    } catch {
      const text = await res.text().catch(() => '');
      if (text) msg = text.slice(0, 200);
    }
    throw new ApiError(msg, res.status, code, params);
  }
  return (await res.json()) as T;
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  return parseJson<HealthResponse>(res);
}

export async function getModelStatus(): Promise<ModelStatus> {
  const res = await fetch('/api/model/status');
  return parseJson<ModelStatus>(res);
}

export async function downloadModel(): Promise<ModelStatus> {
  const res = await fetch('/api/model/download', { method: 'POST' });
  return parseJson<ModelStatus>(res);
}

export async function listAnalyses(): Promise<AnalysisSummary[]> {
  const res = await fetch('/api/analyses');
  const data = await parseJson<{ items: AnalysisSummary[] }>(res);
  return data.items ?? [];
}

export async function listGroups(): Promise<AnalysisGroup[]> {
  const res = await fetch('/api/groups');
  const data = await parseJson<{ items: AnalysisGroup[] }>(res);
  return data.items ?? [];
}

export async function createGroup(name: string, color?: string | null): Promise<AnalysisGroup> {
  const res = await fetch('/api/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, color: color ?? null }),
  });
  const data = await parseJson<{ item: AnalysisGroup }>(res);
  return data.item;
}

export async function updateGroup(
  id: string,
  patch: { name?: string; color?: string | null; sortOrder?: number },
): Promise<AnalysisGroup> {
  const res = await fetch(`/api/groups/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ item: AnalysisGroup }>(res);
  return data.item;
}

export async function deleteGroup(id: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/groups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseJson<{ ok: boolean }>(res);
}

export async function reorderGroups(orderedIds: string[]): Promise<AnalysisGroup[]> {
  const res = await fetch('/api/groups/reorder', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderedIds }),
  });
  const data = await parseJson<{ items: AnalysisGroup[] }>(res);
  return data.items ?? [];
}

export async function batchAssignGroup(
  ids: string[],
  groupId: string | null,
): Promise<{ ok: boolean }> {
  const res = await fetch('/api/analyses/batch-group', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, groupId }),
  });
  return parseJson<{ ok: boolean }>(res);
}

export async function uploadAnalysis(file: File, title?: string): Promise<{ jobId: string }> {
  const form = new FormData();
  form.append('file', file);
  if (title && title.trim()) {
    form.append('title', title.trim());
  }
  const res = await fetch('/api/analyses/upload', {
    method: 'POST',
    body: form,
  });
  return parseJson<{ jobId: string }>(res);
}

export interface UploadWithProgressHandle {
  promise: Promise<{ jobId: string }>;
  abort: () => void;
}

export function uploadAnalysisWithProgress(
  file: File,
  title: string | undefined,
  onProgress: (progress: number) => void,
): UploadWithProgressHandle {
  const xhr = new XMLHttpRequest();

  const promise = new Promise<{ jobId: string }>((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    if (title && title.trim()) {
      form.append('title', title.trim());
    }

    xhr.open('POST', '/api/analyses/upload', true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const ratio = Math.max(0, Math.min(1, ev.loaded / ev.total));
        onProgress(ratio);
      }
    };

    xhr.onload = () => {
      const status = xhr.status;
      if (status >= 200 && status < 300) {
        onProgress(1);
        try {
          const parsed = JSON.parse(xhr.responseText) as { jobId?: string };
          if (parsed && typeof parsed.jobId === 'string') {
            resolve({ jobId: parsed.jobId });
            return;
          }
          reject(new ApiError('Invalid upload response', status, 'UPLOAD_FAILED'));
        } catch {
          reject(new ApiError('Invalid JSON response from upload', status, 'UPLOAD_FAILED'));
        }
        return;
      }

      let msg = `Upload failed (${status})`;
      let code: string | undefined = 'UPLOAD_FAILED';
      let params: Record<string, string | number> | undefined;
      try {
        const data = JSON.parse(xhr.responseText) as Partial<ApiErrorResponse> & {
          message?: string;
        };
        if (data.error) msg = data.error;
        else if (data.message) msg = data.message;
        if (typeof data.code === 'string') code = data.code;
        if (data.params && typeof data.params === 'object') params = data.params;
      } catch {
        if (xhr.responseText) msg = xhr.responseText.slice(0, 200);
      }
      reject(new ApiError(msg, status, code, params));
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error during upload', 0, 'NETWORK_ERROR'));
    };

    xhr.onabort = () => {
      reject(new ApiError('Upload cancelled', 0, 'UPLOAD_CANCELLED'));
    };

    xhr.send(form);
  });

  return {
    promise,
    abort: () => {
      xhr.abort();
    },
  };
}

export async function analyzeLocalPath(
  filePath: string,
  title?: string,
): Promise<{ jobId: string }> {
  const res = await fetch('/api/analyses/local-path', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filePath: filePath.trim(),
      title: title?.trim() || undefined,
    }),
  });
  return parseJson<{ jobId: string }>(res);
}

export function subscribeJobEvents(
  jobId: string,
  onEvent: (event: AnalysisJobEvent) => void,
  onConnectionError?: (event: Event) => void,
): () => void {
  const source = new EventSource(`/api/analyses/jobs/${encodeURIComponent(jobId)}/events`);

  const handleMessage = (raw: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(raw.data) as AnalysisJobEvent;
      onEvent(parsed);
      if (parsed.stage === 'done' || parsed.stage === 'error' || parsed.stage === 'cancelled') {
        source.close();
      }
    } catch {
      // Ignore malformed keepalive frames
    }
  };

  source.onmessage = handleMessage;
  source.addEventListener('progress', (ev) => {
    handleMessage(ev as MessageEvent<string>);
  });

  source.onerror = (err) => {
    if (source.readyState === EventSource.CLOSED) return;
    onConnectionError?.(err);
  };

  return () => {
    source.close();
  };
}

export async function listJobs(): Promise<AnalysisJobEvent[]> {
  const res = await fetch('/api/jobs');
  const data = await parseJson<{ items?: AnalysisJobEvent[] } | AnalysisJobEvent[]>(res);
  if (Array.isArray(data)) return data;
  return data.items ?? [];
}

export async function cancelJob(jobId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
  return parseJson<{ ok: boolean }>(res);
}

export async function dismissJob(jobId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  return parseJson<{ ok: boolean }>(res);
}

export function subscribeAllJobs(
  onEvent: (event: AnalysisJobEvent) => void,
  onError?: (event: Event) => void,
): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let source: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;

  const handleMessage = (raw: MessageEvent<string>) => {
    reconnectAttempts = 0;
    try {
      const parsed = JSON.parse(raw.data) as AnalysisJobEvent;
      if (parsed && typeof parsed.jobId === 'string') {
        onEvent(parsed);
      }
    } catch {
      // Ignore malformed keepalive frames
    }
  };

  const connect = () => {
    if (disposed) return;
    const es = new EventSource('/api/jobs/events');
    source = es;

    es.onopen = () => {
      reconnectAttempts = 0;
    };

    es.onmessage = handleMessage;
    es.addEventListener('progress', (ev) => {
      handleMessage(ev as MessageEvent<string>);
    });
    es.addEventListener('job', (ev) => {
      handleMessage(ev as MessageEvent<string>);
    });

    es.onerror = (err) => {
      if (disposed) return;
      onError?.(err);
      // EventSource automatically retries while CONNECTING; only manually
      // reconnect with backoff if the browser transitioned it to CLOSED.
      if (es.readyState === EventSource.CLOSED) {
        es.close();
        if (source === es) source = null;
        const delayMs = Math.min(5000, 1000 * Math.pow(1.5, reconnectAttempts));
        reconnectAttempts += 1;
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, delayMs);
      }
    };
  };

  connect();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (source) {
      source.close();
      source = null;
    }
  };
}

export async function getAnalysis(id: string, signal?: AbortSignal): Promise<AnalysisDetail> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, { signal });
  return parseJson<AnalysisDetail>(res);
}

export async function patchAnalysis(
  id: string,
  patch: UpdateAnalysisPatch,
  options?: { keepalive?: boolean },
): Promise<AnalysisDetail> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    keepalive: options?.keepalive,
  });
  return parseJson<AnalysisDetail>(res);
}

export async function deleteAnalysis(
  id: string,
  options?: { permanent?: boolean },
): Promise<{ ok: boolean }> {
  const query = options?.permanent ? '?permanent=true' : '';
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}${query}`, {
    method: 'DELETE',
  });
  return parseJson<{ ok: boolean }>(res);
}

export async function restoreAnalysis(id: string): Promise<AnalysisDetail> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
  const data = await parseJson<{ item?: AnalysisDetail } | AnalysisDetail>(res);
  if (data && typeof data === 'object' && 'item' in data && data.item) {
    return data.item;
  }
  return data as AnalysisDetail;
}

export function getCoverUrl(id: string): string {
  return `/api/analyses/${encodeURIComponent(id)}/cover`;
}

export function getVideoUrl(id: string): string {
  return `/api/analyses/${encodeURIComponent(id)}/video`;
}

export function getFrameUrl(id: string, timeSec: number): string {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  return `/api/analyses/${encodeURIComponent(id)}/frame?t=${encodeURIComponent(safeTime.toFixed(3))}`;
}

export interface StorageDirMutationResponse extends StorageDirsResponse {
  item: StorageDirInfo;
}

export interface StorageDirRemoveResponse extends StorageDirsResponse {
  ok: boolean;
}

export async function listStorageDirs(): Promise<StorageDirsResponse> {
  const res = await fetch('/api/storage-dirs');
  return parseJson<StorageDirsResponse>(res);
}

export async function addStorageDir(
  dirPath: string,
  makePrimary = false,
): Promise<StorageDirMutationResponse> {
  const res = await fetch('/api/storage-dirs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: dirPath.trim(), makePrimary }),
  });
  return parseJson<StorageDirMutationResponse>(res);
}

export async function setPrimaryStorageDir(id: string): Promise<StorageDirMutationResponse> {
  const res = await fetch(`/api/storage-dirs/${encodeURIComponent(id)}/primary`, {
    method: 'PATCH',
  });
  return parseJson<StorageDirMutationResponse>(res);
}

export async function removeStorageDir(id: string): Promise<StorageDirRemoveResponse> {
  const res = await fetch(`/api/storage-dirs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseJson<StorageDirRemoveResponse>(res);
}
