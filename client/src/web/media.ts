import { ApiError } from '@/lib/apiTypes';
import type { AnalysisDetail } from '@shared/types';
import { announceLibraryChange } from './libraryEvents';
import type { AnalysisRecord } from './storage';
import { getAnalysisRecord, matchesSource, readMedia, saveSourceHandle, setStoredOriginal } from './storage';

interface ReadableFileHandle extends FileSystemFileHandle {
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>;
}

interface SessionMedia {
  cover?: string;
  sprite?: string;
  source?: { file: File; url: string; kind: 'selection' | 'handle' | 'copy' };
  fileHandle?: ReadableFileHandle;
  coverRead?: Promise<void>;
  spriteRead?: Promise<void>;
  sourceRead?: Promise<void>;
}

export interface LocalMediaStatus {
  available: boolean;
  kept: boolean;
  hasHandle: boolean;
  name: string;
}

export interface LocalImportOptions {
  handle?: FileSystemFileHandle;
  keepOriginal?: boolean;
}

const session = new Map<string, SessionMedia>();
const importOptions = new WeakMap<File, LocalImportOptions>();

export function rememberLocalImport(file: File, options: LocalImportOptions): void {
  importOptions.set(file, { ...options });
}

export function getLocalImportOptions(file: File): LocalImportOptions {
  return importOptions.get(file) ?? {};
}

export async function pickLocalVideo(): Promise<{ file: File; handle: FileSystemFileHandle } | null> {
  const picker = (window as Window & {
    showOpenFilePicker?: (options: {
      multiple: boolean;
      types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle[]>;
  }).showOpenFilePicker;
  if (!picker) return null;
  try {
    const [handle] = await picker.call(window, {
      multiple: false,
      types: [{ description: 'Video', accept: {
        'video/mp4': ['.mp4', '.m4v'],
        'video/quicktime': ['.mov'],
        'video/webm': ['.webm'],
        'video/x-matroska': ['.mkv'],
        'video/x-msvideo': ['.avi'],
      } }],
    });
    return handle ? { file: await handle.getFile(), handle } : null;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

function entryFor(id: string): SessionMedia {
  let entry = session.get(id);
  if (!entry) {
    entry = {};
    session.set(id, entry);
  }
  return entry;
}

function replaceSource(entry: SessionMedia, file: File, kind: NonNullable<SessionMedia['source']>['kind']): void {
  if (entry.source?.file === file) return;
  if (entry.source) URL.revokeObjectURL(entry.source.url);
  entry.source = { file, kind, url: URL.createObjectURL(file) };
}

export function registerAnalysisMedia(record: AnalysisRecord, file: File, cover: Blob, sprite: Blob): void {
  const entry = entryFor(record.id);
  entry.cover ??= URL.createObjectURL(cover);
  entry.sprite ??= URL.createObjectURL(sprite);
  entry.fileHandle = record.fileHandle;
  replaceSource(entry, file, 'selection');
}

export function forgetMedia(id: string): void {
  const entry = session.get(id);
  if (!entry) return;
  for (const url of [entry.cover, entry.sprite, entry.source?.url]) {
    if (url) URL.revokeObjectURL(url);
  }
  session.delete(id);
}

export function hydrateCover(record: AnalysisRecord): Promise<void> {
  const { id } = record;
  const entry = entryFor(id);
  if (entry.cover) return Promise.resolve();
  entry.coverRead ??= readMedia(id, 'cover', record.coverType).then(cover => {
    if (cover && session.get(id) === entry) entry.cover ??= URL.createObjectURL(cover);
  }).finally(() => { entry.coverRead = undefined; });
  return entry.coverRead;
}

function hydrateSprite(record: AnalysisRecord): Promise<void> {
  const { id } = record;
  const entry = entryFor(id);
  if (entry.sprite) return Promise.resolve();
  entry.spriteRead ??= readMedia(id, 'sprite', record.spriteType).then(sprite => {
    if (sprite && session.get(id) === entry) entry.sprite ??= URL.createObjectURL(sprite);
  }).finally(() => { entry.spriteRead = undefined; });
  return entry.spriteRead;
}

async function hydrateSource(record: AnalysisRecord): Promise<void> {
  const { id, source } = record;
  const entry = entryFor(id);
  entry.fileHandle = record.fileHandle;
  if (entry.source?.kind === 'copy' && !record.keepsOriginal) {
    URL.revokeObjectURL(entry.source.url);
    entry.source = undefined;
  }
  if (entry.source) return;
  entry.sourceRead ??= (async () => {
    if (record.keepsOriginal) {
      const stored = await readMedia(id, 'original', source.type);
      if (stored?.size === source.size && session.get(id) === entry && !entry.source) {
        replaceSource(entry, new File([stored], source.name, { type: source.type }), 'copy');
        return;
      }
    }
    const handle = entry.fileHandle;
    if (!handle) return;
    try {
      if ((await handle.queryPermission?.({ mode: 'read' })) !== 'granted') return;
      const file = await handle.getFile();
      if (await matchesSource(file, source) && session.get(id) === entry && !entry.source) {
        replaceSource(entry, file, 'handle');
      }
    } catch {
      // The user can relink if the remembered file was moved, revoked, or changed.
    }
  })().finally(() => { entry.sourceRead = undefined; });
  await entry.sourceRead;
}

export async function hydrateDetail(record: AnalysisRecord, detail: AnalysisDetail): Promise<AnalysisDetail> {
  await Promise.allSettled([hydrateCover(record), hydrateSprite(record), hydrateSource(record)]);
  return { ...detail, sprite: { ...detail.sprite, url: session.get(record.id)?.sprite ?? '' } };
}

export function getCoverUrl(id: string): string {
  return session.get(id)?.cover ?? '';
}

export function getVideoUrl(id: string): string {
  return session.get(id)?.source?.url ?? '';
}

function localMediaStatus(record: AnalysisRecord): LocalMediaStatus {
  return {
    available: Boolean(session.get(record.id)?.source),
    kept: record.keepsOriginal,
    hasHandle: Boolean(record.fileHandle),
    name: record.source.name,
  };
}

export async function getLocalMediaStatus(id: string): Promise<LocalMediaStatus> {
  const record = await getAnalysisRecord(id);
  await hydrateSource(record).catch(() => undefined);
  return localMediaStatus(record);
}

function relinkMismatch(): ApiError {
  return new ApiError('Select the same video file used for this analysis.', 400, 'WEB_RELINK_MISMATCH');
}

export async function relinkLocalMedia(id: string, file: File, handle?: FileSystemFileHandle): Promise<LocalMediaStatus> {
  let record = await getAnalysisRecord(id);
  if (!(await matchesSource(file, record.source))) throw relinkMismatch();
  if (handle) {
    try {
      record = await saveSourceHandle(id, handle);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'DataCloneError')) throw error;
    }
  } else {
    // Re-read after hashing so an analysis removed in another tab is not relinked.
    record = await getAnalysisRecord(id);
  }
  const entry = entryFor(id);
  entry.fileHandle = record.fileHandle;
  replaceSource(entry, file, 'selection');
  return localMediaStatus(record);
}

export async function reconnectLocalMedia(id: string): Promise<LocalMediaStatus> {
  // The media controls hydrate the cached handle before this click, letting the permission request retain user activation.
  const handle = session.get(id)?.fileHandle as ReadableFileHandle | undefined;
  let file: File;
  try {
    if (!handle || (await handle.requestPermission?.({ mode: 'read' })) !== 'granted') {
      throw new Error('Read permission is unavailable');
    }
    file = await handle.getFile();
  } catch {
    throw new ApiError('The browser could not reopen the video. Relink the source file.', 403, 'WEB_HANDLE_PERMISSION');
  }
  return relinkLocalMedia(id, file, handle);
}

export async function keepLocalMedia(id: string, keep: boolean): Promise<LocalMediaStatus> {
  if (keep) void navigator.storage?.persist?.().catch(() => undefined);
  const record = await getAnalysisRecord(id);
  if (record.keepsOriginal === keep) return getLocalMediaStatus(id);
  if (!keep) {
    const updated = await setStoredOriginal(id, null);
    await hydrateSource(updated).catch(() => undefined);
    announceLibraryChange({ kind: 'media', id });
    return localMediaStatus(updated);
  }

  await hydrateSource(record);
  const source = session.get(id)?.source;
  if (!source) throw videoUnavailable();
  const updated = await setStoredOriginal(id, source.file);
  announceLibraryChange({ kind: 'media', id });
  return localMediaStatus(updated);
}

function videoUnavailable(): ApiError {
  return new ApiError('Relink the original video to save a frame.', 404, 'VIDEO_UNAVAILABLE');
}

function grabFrame(videoSrc: string, timeSec: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    let drawing = false;
    let target: number | undefined;

    const finish = (blob?: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      if (blob) resolve(blob);
      else reject(new ApiError('Failed to extract frame.', 500, 'FRAME_EXTRACT_FAILED'));
    };

    const draw = () => {
      if (target === undefined || video.seeking || video.readyState < 2 || drawing || settled) return;
      drawing = true;
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1920 / video.videoWidth, 1080 / video.videoHeight);
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          finish();
          return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(finish, 'image/jpeg', 0.88);
      } catch {
        finish();
      }
    };

    const timer = setTimeout(finish, 12_000);
    video.onloadedmetadata = () => {
      const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
      const end = Math.max(0, video.duration - 0.001);
      target = Number.isFinite(end) ? Math.min(safeTime, end) : safeTime;
      try {
        if (target !== video.currentTime) video.currentTime = target;
        draw();
      } catch {
        finish();
      }
    };
    video.onloadeddata = draw;
    video.onseeked = draw;
    video.onerror = () => finish();
    video.src = videoSrc;
  });
}

export async function getFrameImageUrl(id: string, timeSec: number): Promise<string> {
  const record = await getAnalysisRecord(id);
  await hydrateSource(record).catch(() => undefined);
  const url = getVideoUrl(id);
  if (!url) throw videoUnavailable();
  return URL.createObjectURL(await grabFrame(url, timeSec));
}

export function releaseFrameImageUrl(url: string): void {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
}
