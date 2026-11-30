import { ApiError, type HealthResponse, type StorageDirMutationResponse, type StorageDirRemoveResponse, type UploadWithProgressHandle } from '@/lib/apiTypes';
import type { AnalysisDetail, AnalysisGroup, AnalysisSummary, ModelStatus, StorageDirsResponse, UpdateAnalysisPatch } from '@shared/types';
import { engineManifestUrl } from './engine';
import { enqueueJob } from './jobs';
import { announceLibraryChange, listenForLibraryChanges } from './libraryEvents';
import { forgetMedia, getLocalImportOptions, getLocalMediaStatus, hydrateCover, hydrateDetail, type LocalImportOptions } from './media';
import { getOfflineStatus, prepareOfflineAnalysis } from './offline';
import {
  addGroup, assignGroups, editGroup, listAnalysisRecords, readAnalysis, readGroups, recoverMedia,
  removeAnalysis, removeGroup, restoreStoredAnalysis, sortGroupRecords, updateAnalysis,
} from './storage';

export * from '@/lib/apiTypes';
export { cancelJob, dismissJob, listJobs, subscribeAllJobs, subscribeJobEvents } from './jobs';
export {
  getCoverUrl, getFrameImageUrl, getLocalMediaStatus, getVideoUrl, keepLocalMedia, pickLocalVideo,
  reconnectLocalMedia, releaseFrameImageUrl, relinkLocalMedia, rememberLocalImport,
  type LocalImportOptions, type LocalMediaStatus,
} from './media';

let modelDownload: Promise<ModelStatus> | undefined;
let modelProgress: number | undefined;
let modelError: string | undefined;

listenForLibraryChanges(change => {
  if (change.kind === 'media') {
    void getLocalMediaStatus(change.id).then(() => window.dispatchEvent(new Event('cutaway-media-change'))).catch(() => undefined);
    return;
  }
  if (change.kind === 'permanent-delete') forgetMedia(change.id);
  window.dispatchEvent(new Event('cutaway-library-change'));
});

export async function getModelStatus(): Promise<ModelStatus> {
  const ready = await getOfflineStatus() === 'ready';
  return {
    ready,
    path: engineManifestUrl(),
    downloading: Boolean(modelDownload) && !ready,
    progress: ready ? 100 : modelProgress,
    error: ready ? undefined : modelError,
  };
}

export async function getHealth(): Promise<HealthResponse> {
  const available = globalThis.isSecureContext && typeof Worker !== 'undefined' && Boolean(navigator.storage?.getDirectory) && Boolean(globalThis.indexedDB);
  return { ok: available, ffmpeg: available, model: await getModelStatus() };
}

export async function downloadModel(): Promise<ModelStatus> {
  if (!modelDownload) {
    modelProgress = 0;
    modelError = undefined;
    modelDownload = prepareOfflineAnalysis((completed, total) => {
      modelProgress = total > 0 ? Math.min(100, Math.round(completed / total * 100)) : 0;
    }).then(() => ({ ready: true, path: engineManifestUrl(), downloading: false, progress: 100 })).catch((error: unknown) => {
      modelError = error instanceof Error ? error.message : 'Could not save the analysis engine for offline use.';
      throw new ApiError(modelError, 503, 'MODEL_DOWNLOAD_FAILED');
    }).finally(() => { modelDownload = undefined; });
  }
  return modelDownload;
}

export async function listAnalyses(): Promise<AnalysisSummary[]> {
  const records = await listAnalysisRecords();
  void recoverMedia().catch(() => undefined);
  const batchSize = 12;
  for (let offset = 0; offset < records.length; offset += batchSize) {
    await Promise.allSettled(records.slice(offset, offset + batchSize).map(hydrateCover));
  }
  return records.map(({ summary }) => summary);
}

export const listGroups = readGroups;

export async function createGroup(name: string, color?: string | null): Promise<AnalysisGroup> {
  const group = await addGroup(name, color);
  announceLibraryChange({ kind: 'library' });
  return group;
}

export async function updateGroup(id: string, patch: { name?: string; color?: string | null; sortOrder?: number }): Promise<AnalysisGroup> {
  const group = await editGroup(id, patch);
  announceLibraryChange({ kind: 'library' });
  return group;
}

export async function reorderGroups(orderedIds: string[]): Promise<AnalysisGroup[]> {
  const groups = await sortGroupRecords(orderedIds);
  announceLibraryChange({ kind: 'library' });
  return groups;
}

export async function deleteGroup(id: string): Promise<{ ok: boolean }> {
  await removeGroup(id);
  announceLibraryChange({ kind: 'library' });
  return { ok: true };
}

export async function batchAssignGroup(ids: string[], groupId: string | null): Promise<{ ok: boolean }> {
  await assignGroups(ids, groupId);
  announceLibraryChange({ kind: 'library' });
  return { ok: true };
}

export async function uploadAnalysis(file: File, title?: string, options?: LocalImportOptions): Promise<{ jobId: string }> {
  return enqueueJob(file, title, { ...getLocalImportOptions(file), ...options });
}

export function uploadAnalysisWithProgress(file: File, title: string | undefined, onProgress: (progress: number) => void, options?: LocalImportOptions): UploadWithProgressHandle {
  const controller = new AbortController();
  const promise = enqueueJob(file, title, { ...getLocalImportOptions(file), ...options }, controller.signal)
    .then(result => {
      onProgress(1);
      return result;
    }).catch((error: unknown) => {
      if (controller.signal.aborted) throw new ApiError('Selection cancelled', 0, 'UPLOAD_CANCELLED');
      throw error;
    });
  return { promise, abort: () => controller.abort() };
}

export async function analyzeLocalPath(_filePath: string, _title?: string): Promise<{ jobId: string }> {
  throw new ApiError('Choose a video file in the browser.', 400, 'WEB_PATH_UNSUPPORTED');
}

export async function getAnalysis(id: string, signal?: AbortSignal): Promise<AnalysisDetail> {
  signal?.throwIfAborted();
  const { record, detail } = await readAnalysis(id);
  signal?.throwIfAborted();
  const hydrated = await hydrateDetail(record, detail);
  signal?.throwIfAborted();
  return hydrated;
}

export async function patchAnalysis(id: string, patch: UpdateAnalysisPatch, _options?: { keepalive?: boolean }): Promise<AnalysisDetail> {
  const { record, detail } = await updateAnalysis(id, patch);
  announceLibraryChange({ kind: 'library' });
  return hydrateDetail(record, detail);
}

export async function deleteAnalysis(id: string, options?: { permanent?: boolean }): Promise<{ ok: boolean }> {
  const permanent = Boolean(options?.permanent);
  await removeAnalysis(id, permanent);
  if (permanent) forgetMedia(id);
  announceLibraryChange(permanent ? { kind: 'permanent-delete', id } : { kind: 'library' });
  return { ok: true };
}

export async function restoreAnalysis(id: string): Promise<AnalysisDetail> {
  const { record, detail } = await restoreStoredAnalysis(id);
  announceLibraryChange({ kind: 'library' });
  return hydrateDetail(record, detail);
}

export async function listStorageDirs(): Promise<StorageDirsResponse> {
  return { dirs: [], dbPath: '' };
}

function storagePathUnsupported(): ApiError {
  return new ApiError('Browser storage does not use local folders.', 400, 'WEB_PATH_UNSUPPORTED');
}

export async function addStorageDir(_dirPath: string, _makePrimary?: boolean): Promise<StorageDirMutationResponse> {
  throw storagePathUnsupported();
}

export async function setPrimaryStorageDir(_id: string): Promise<StorageDirMutationResponse> {
  throw storagePathUnsupported();
}

export async function removeStorageDir(_id: string): Promise<StorageDirRemoveResponse> {
  throw storagePathUnsupported();
}
