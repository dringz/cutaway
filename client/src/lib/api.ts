import type {
  AnalysisDetail,
  AnalysisJobEvent,
  AnalysisSummary,
  ModelStatus,
  UpdateAnalysisPatch,
} from '@shared/types';

export interface HealthResponse {
  ok: boolean;
  ffmpeg: boolean;
  model: ModelStatus;
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      if (data.error) msg = data.error;
      else if (data.message) msg = data.message;
    } catch {
      const text = await res.text().catch(() => '');
      if (text) msg = text.slice(0, 200);
    }
    throw new ApiError(msg, res.status);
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
      if (parsed.stage === 'done' || parsed.stage === 'error') {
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

export async function getAnalysis(id: string): Promise<AnalysisDetail> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`);
  return parseJson<AnalysisDetail>(res);
}

export async function patchAnalysis(
  id: string,
  patch: UpdateAnalysisPatch,
): Promise<AnalysisDetail> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return parseJson<AnalysisDetail>(res);
}

export async function deleteAnalysis(id: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/analyses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseJson<{ ok: boolean }>(res);
}

export function getCoverUrl(id: string): string {
  return `/api/analyses/${encodeURIComponent(id)}/cover`;
}
