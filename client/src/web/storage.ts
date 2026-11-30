import { ApiError } from '@/lib/apiTypes';
import { buildShots, computeShotMetrics, normalizeStructureSegments } from '@shared/analytics';
import type { AnalysisDetail, AnalysisGroup, AnalysisJobEvent, AnalysisSummary, UpdateAnalysisPatch } from '@shared/types';
import { hasBrowserLocks, withBrowserLock, withIdleBrowserLock } from './browserLocks';

const DATABASE_NAME = 'cutaway-browser';
const MEDIA_DIRECTORY = 'cutaway-media-v1';
const RECOVERY_AGE_WITHOUT_LOCKS_MS = 2 * 60 * 60 * 1000;
const HASH_CHUNK_BYTES = 4 * 1024 * 1024;

export interface FileIdentity {
  name: string;
  type: string;
  size: number;
  fingerprint: string;
}

export interface AnalysisRecord {
  id: string;
  summary: AnalysisSummary;
  source: FileIdentity;
  keepsOriginal: boolean;
  fileHandle?: FileSystemFileHandle;
  deletedAt?: string;
  coverType: string;
  spriteType: string;
}

type AnalysisData = Omit<AnalysisDetail, keyof AnalysisSummary>;
type StoredDetails = AnalysisData & { id: string };

interface PendingMedia {
  id: string;
  kind: 'directory' | 'original';
  createdAt: number;
}

type StoreName = 'analyses' | 'details' | 'groups' | 'jobs' | 'pendingMedia';
type GroupPatch = { name?: string; color?: string | null; sortOrder?: number };

let database: Promise<IDBDatabase> | undefined;
let recovery: Promise<void> | undefined;

export function storageError(error: unknown): unknown {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return new ApiError('Browser storage is full.', 507, 'WEB_STORAGE_QUOTA');
  }
  if (error instanceof DOMException && (error.name === 'SecurityError' || error.name === 'InvalidStateError')) {
    return new ApiError('Browser storage is unavailable.', 503, 'WEB_STORAGE_UNAVAILABLE');
  }
  return error;
}

function isStorageQuota(error: unknown): boolean {
  const normalized = storageError(error);
  return normalized instanceof ApiError && normalized.code === 'WEB_STORAGE_QUOTA';
}

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new ApiError('Browser storage is unavailable.', 503, 'WEB_STORAGE_UNAVAILABLE'));
      return;
    }
    const open = indexedDB.open(DATABASE_NAME, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('analyses', { keyPath: 'id' });
      db.createObjectStore('details', { keyPath: 'id' });
      db.createObjectStore('groups', { keyPath: 'id' });
      db.createObjectStore('jobs', { keyPath: 'jobId' });
      db.createObjectStore('pendingMedia', { keyPath: 'id' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
  }).catch((error: unknown) => {
    database = undefined;
    throw storageError(error);
  });
  return database;
}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

async function withTransaction<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const db = await openDatabase();
  signal?.throwIfAborted();
  const tx = db.transaction(stores, mode);
  const completion = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? signal?.reason ?? new DOMException('Transaction aborted', 'AbortError'));
  });
  void completion.catch(() => undefined);
  const abort = () => {
    try {
      tx.abort();
    } catch {
      // An already committed transaction cannot be aborted.
    }
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const result = await work(tx);
    await completion;
    return result;
  } catch (error) {
    abort();
    await completion.catch(() => undefined);
    throw storageError(error);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

async function readActive(store: IDBObjectStore, id: string): Promise<AnalysisRecord> {
  const record = (await request(store.get(id))) as AnalysisRecord | undefined;
  if (!record || record.deletedAt) throw analysisMissing(id);
  return record;
}

function analysisMissing(id: string): ApiError {
  return new ApiError('Analysis not found', 404, 'ANALYSIS_NOT_FOUND', { id });
}

function groupMissing(id: string): ApiError {
  return new ApiError('Group not found', 404, 'GROUP_NOT_FOUND', { id });
}

function nextUpdateTime(previous: string): string {
  return new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
}

function splitDetail(detail: AnalysisDetail): { summary: AnalysisSummary; data: AnalysisData } {
  const { videoPath, predictions, frameTimesSec, config, manualEdits, notes, structure, audio, barcode, sprite, ...summary } = detail;
  return {
    summary,
    data: { videoPath, predictions, frameTimesSec, config, manualEdits, notes, structure, audio, barcode, sprite: { ...sprite, url: '' } },
  };
}

async function readDetail(tx: IDBTransaction, record: AnalysisRecord): Promise<AnalysisDetail> {
  const data = (await request(tx.objectStore('details').get(record.id))) as StoredDetails | undefined;
  if (!data) throw analysisMissing(record.id);
  return { ...data, ...record.summary };
}

export function updateAnalysisDetail(existing: AnalysisDetail, patch: UpdateAnalysisPatch): AnalysisDetail {
  const config = { ...existing.config, ...patch.config };
  const rounded = (frames: number[] | undefined, fallback: number[]) =>
    Array.isArray(frames) ? frames.filter(Number.isFinite).map(Math.round) : fallback;
  const manualEdits = {
    addedFrames: rounded(patch.manualEdits?.addedFrames, existing.manualEdits.addedFrames),
    removedFrames: rounded(patch.manualEdits?.removedFrames, existing.manualEdits.removedFrames),
  };
  const shots = buildShots(existing.totalFrames, existing.fps, existing.predictions, config, manualEdits, existing.frameTimesSec);
  const { shotCount, asl, cpm } = computeShotMetrics(shots, existing.durationSec);
  return {
    ...existing,
    title: patch.title?.trim() || existing.title,
    groupId: patch.groupId === undefined ? existing.groupId : patch.groupId?.trim() || null,
    config,
    manualEdits,
    notes: patch.notes ?? existing.notes,
    structure: Array.isArray(patch.structure)
      ? normalizeStructureSegments(patch.structure, existing.durationSec)
      : existing.structure,
    shotCount,
    asl,
    cpm,
    updatedAt: nextUpdateTime(existing.updatedAt),
  };
}

export async function identifyFile(file: File, signal?: AbortSignal): Promise<FileIdentity> {
  // Hash every byte in fixed-sized chunks so selecting a large file does not require loading it all in memory.
  const chunks = Math.ceil(file.size / HASH_CHUNK_BYTES);
  const digests = new Uint8Array(chunks * 32);
  for (let index = 0; index < chunks; index += 1) {
    signal?.throwIfAborted();
    const offset = index * HASH_CHUNK_BYTES;
    const bytes = await file.slice(offset, offset + HASH_CHUNK_BYTES).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    digests.set(new Uint8Array(digest), index * 32);
  }
  signal?.throwIfAborted();
  const digest = await crypto.subtle.digest('SHA-256', digests);
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { name: file.name, type: file.type, size: file.size, fingerprint };
}

export async function matchesSource(file: File, identity: FileIdentity): Promise<boolean> {
  return file.size === identity.size && (await identifyFile(file)).fingerprint === identity.fingerprint;
}

export function listAnalysisRecords(): Promise<AnalysisRecord[]> {
  return withTransaction(['analyses'], 'readonly', async (tx) => {
    const records = (await request(tx.objectStore('analyses').getAll())) as AnalysisRecord[];
    return records.filter((record) => !record.deletedAt).sort((a, b) => b.summary.createdAt.localeCompare(a.summary.createdAt));
  });
}

export function getAnalysisRecord(id: string): Promise<AnalysisRecord> {
  return withTransaction(['analyses'], 'readonly', (tx) => readActive(tx.objectStore('analyses'), id));
}

export function readAnalysis(id: string): Promise<{ record: AnalysisRecord; detail: AnalysisDetail }> {
  return withTransaction(['analyses', 'details'], 'readonly', async (tx) => {
    const record = await readActive(tx.objectStore('analyses'), id);
    return { record, detail: await readDetail(tx, record) };
  });
}

export function updateAnalysis(id: string, patch: UpdateAnalysisPatch): Promise<{ record: AnalysisRecord; detail: AnalysisDetail }> {
  return withTransaction(['analyses', 'details', 'groups'], 'readwrite', async (tx) => {
    const analyses = tx.objectStore('analyses');
    const record = await readActive(analyses, id);
    const groupId = patch.groupId?.trim();
    if (groupId && !(await request(tx.objectStore('groups').getKey(groupId)))) throw groupMissing(groupId);
    const detail = updateAnalysisDetail(await readDetail(tx, record), patch);
    const { summary, data } = splitDetail(detail);
    record.summary = summary;
    await Promise.all([request(analyses.put(record)), request(tx.objectStore('details').put({ id, ...data }))]);
    return { record, detail };
  });
}

export function restoreStoredAnalysis(id: string): Promise<{ record: AnalysisRecord; detail: AnalysisDetail }> {
  return withTransaction(['analyses', 'details'], 'readwrite', async (tx) => {
    const analyses = tx.objectStore('analyses');
    const record = (await request(analyses.get(id))) as AnalysisRecord | undefined;
    if (!record?.deletedAt) throw analysisMissing(id);
    delete record.deletedAt;
    const detail = await readDetail(tx, record);
    await request(analyses.put(record));
    return { record, detail };
  });
}

async function getMediaRoot(create = false): Promise<FileSystemDirectoryHandle> {
  if (!globalThis.navigator?.storage?.getDirectory) {
    throw new ApiError('Browser media storage is unavailable.', 503, 'WEB_STORAGE_UNAVAILABLE');
  }
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(MEDIA_DIRECTORY, { create });
}

function assetLock(id: string): string {
  return `assets:${id}`;
}

async function writeAsset(directory: FileSystemDirectoryHandle, name: string, blob: Blob, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const handle = await directory.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await blob.stream().pipeTo(stream, { signal });
  } catch (error) {
    await stream.abort().catch(() => undefined);
    throw storageError(error);
  }
}

async function setPendingMedia(id: string, kind: PendingMedia['kind']): Promise<void> {
  await withTransaction(['pendingMedia'], 'readwrite', async (tx) => {
    await request(tx.objectStore('pendingMedia').put({ id, kind, createdAt: Date.now() } satisfies PendingMedia));
  });
}

async function cleanupMedia(id: string, kind: PendingMedia['kind']): Promise<void> {
  try {
    const root = await getMediaRoot();
    if (kind === 'directory') {
      await root.removeEntry(id, { recursive: true });
    } else {
      const directory = await root.getDirectoryHandle(id);
      await directory.removeEntry('original');
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
  }
  await withTransaction(['pendingMedia'], 'readwrite', async (tx) => {
    await request(tx.objectStore('pendingMedia').delete(id));
  });
}

export function recoverMedia(): Promise<void> {
  if (recovery) return recovery;
  recovery = withTransaction(['pendingMedia'], 'readonly', async (tx) => (
    (await request(tx.objectStore('pendingMedia').getAll())) as PendingMedia[]
  )).then(async (records) => {
    for (const candidate of records) {
      if (!hasBrowserLocks() && Date.now() - candidate.createdAt < RECOVERY_AGE_WITHOUT_LOCKS_MS) continue;
      await withIdleBrowserLock(assetLock(candidate.id), async () => {
        const pending = await withTransaction(['pendingMedia'], 'readonly', async (tx) => (
          (await request(tx.objectStore('pendingMedia').get(candidate.id))) as PendingMedia | undefined
        ));
        if (pending) await cleanupMedia(pending.id, pending.kind).catch(() => undefined);
      });
    }
  }).finally(() => {
    recovery = undefined;
  });
  return recovery;
}

export async function readMedia(id: string, name: 'cover' | 'sprite' | 'original', type: string): Promise<Blob | undefined> {
  try {
    const root = await getMediaRoot();
    const directory = await root.getDirectoryHandle(id);
    const handle = await directory.getFileHandle(name);
    const file = await handle.getFile();
    return file.type === type ? file : file.slice(0, file.size, type);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
    throw storageError(error);
  }
}

export async function commitAnalysis(
  result: { detail: AnalysisDetail; cover: Blob; sprite: Blob },
  source: FileIdentity,
  options: { original?: File; fileHandle?: FileSystemFileHandle },
  done: AnalysisJobEvent,
  signal: AbortSignal,
): Promise<{ record: AnalysisRecord; event: AnalysisJobEvent }> {
  const { detail, cover, sprite } = result;
  const { id } = detail;
  const { summary, data } = splitDetail(detail);
  const record: AnalysisRecord = {
    id,
    summary,
    source,
    keepsOriginal: Boolean(options.original),
    fileHandle: options.fileHandle,
    coverType: cover.type,
    spriteType: sprite.type,
  };
  return withBrowserLock(assetLock(id), async () => {
    signal.throwIfAborted();
    const root = await getMediaRoot(true);
    await setPendingMedia(id, 'directory');
    try {
      const directory = await root.getDirectoryHandle(id, { create: true });
      await writeAsset(directory, 'cover', cover, signal);
      await writeAsset(directory, 'sprite', sprite, signal);
      let event = done;
      const removeOptionalCopy = async () => {
        await directory.removeEntry('original').catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
        });
        record.keepsOriginal = false;
        event = { ...done, warningCode: 'WEB_ORIGINAL_COPY_QUOTA' };
      };
      if (options.original) {
        try {
          await writeAsset(directory, 'original', options.original, signal);
        } catch (error) {
          if (!isStorageQuota(error)) throw error;
          await removeOptionalCopy();
        }
      }
      const save = () => withTransaction(['analyses', 'details', 'jobs', 'pendingMedia'], 'readwrite', async (tx) => {
        await Promise.all([
          request(tx.objectStore('analyses').add(record)),
          request(tx.objectStore('details').add({ id, ...data })),
          request(tx.objectStore('jobs').put(event)),
          request(tx.objectStore('pendingMedia').delete(id)),
        ]);
      }, signal);
      const saveWithHandleFallback = async () => {
        try {
          await save();
        } catch (error) {
          if (!(record.fileHandle && error instanceof DOMException && error.name === 'DataCloneError')) throw error;
          delete record.fileHandle;
          await save();
        }
      };
      try {
        await saveWithHandleFallback();
      } catch (error) {
        if (!record.keepsOriginal || !isStorageQuota(error)) throw error;
        await removeOptionalCopy();
        await saveWithHandleFallback();
      }
      return { record, event };
    } catch (error) {
      await cleanupMedia(id, 'directory').catch(() => undefined);
      throw storageError(error);
    }
  });
}

export function saveSourceHandle(id: string, fileHandle: FileSystemFileHandle): Promise<AnalysisRecord> {
  return withTransaction(['analyses'], 'readwrite', async (tx) => {
    const analyses = tx.objectStore('analyses');
    const record = await readActive(analyses, id);
    record.fileHandle = fileHandle;
    await request(analyses.put(record));
    return record;
  });
}

export function setStoredOriginal(id: string, original: File | null): Promise<AnalysisRecord> {
  return withBrowserLock(assetLock(id), async () => {
    const current = await getAnalysisRecord(id);
    if (current.keepsOriginal === Boolean(original)) return current;

    const save = () => withTransaction(['analyses', 'pendingMedia'], 'readwrite', async (tx) => {
      const analyses = tx.objectStore('analyses');
      const record = await readActive(analyses, id);
      record.keepsOriginal = Boolean(original);
      await request(analyses.put(record));
      if (original) {
        await request(tx.objectStore('pendingMedia').delete(id));
      } else {
        await request(tx.objectStore('pendingMedia').put({ id, kind: 'original', createdAt: Date.now() } satisfies PendingMedia));
      }
      return record;
    });

    if (!original) {
      const updated = await save();
      await cleanupMedia(id, 'original').catch(() => undefined);
      return updated;
    }

    await setPendingMedia(id, 'original');
    try {
      const root = await getMediaRoot(true);
      const directory = await root.getDirectoryHandle(id, { create: true });
      await writeAsset(directory, 'original', original);
      return await save();
    } catch (error) {
      await cleanupMedia(id, 'original').catch(() => undefined);
      throw storageError(error);
    }
  });
}

export function removeAnalysis(id: string, permanent: boolean): Promise<void> {
  return withBrowserLock(assetLock(id), async () => {
    await withTransaction(['analyses', 'details', 'pendingMedia'], 'readwrite', async (tx) => {
      const analyses = tx.objectStore('analyses');
      if (!permanent) {
        const record = await readActive(analyses, id);
        record.deletedAt = new Date().toISOString();
        await request(analyses.put(record));
        return;
      }
      if (!(await request(analyses.getKey(id)))) throw analysisMissing(id);
      await Promise.all([
        request(analyses.delete(id)),
        request(tx.objectStore('details').delete(id)),
        request(tx.objectStore('pendingMedia').put({ id, kind: 'directory', createdAt: Date.now() } satisfies PendingMedia)),
      ]);
    });
    if (permanent) await cleanupMedia(id, 'directory').catch(() => undefined);
  });
}

function sortGroups(groups: AnalysisGroup[]): AnalysisGroup[] {
  return groups.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export function readGroups(): Promise<AnalysisGroup[]> {
  return withTransaction(['groups'], 'readonly', async (tx) => (
    sortGroups((await request(tx.objectStore('groups').getAll())) as AnalysisGroup[])
  ));
}

export function addGroup(name: string, color?: string | null): Promise<AnalysisGroup> {
  if (!name.trim()) throw new ApiError('Group name is required', 400, 'INVALID_GROUP_NAME');
  return withTransaction(['groups'], 'readwrite', async (tx) => {
    const store = tx.objectStore('groups');
    const groups = (await request(store.getAll())) as AnalysisGroup[];
    const now = new Date().toISOString();
    const group: AnalysisGroup = {
      id: crypto.randomUUID(),
      name: name.trim(),
      color: color?.trim() || null,
      sortOrder: groups.reduce((maximum, group) => Math.max(maximum, group.sortOrder), -1) + 1,
      createdAt: now,
      updatedAt: now,
    };
    await request(store.add(group));
    return group;
  });
}

export function editGroup(id: string, patch: GroupPatch): Promise<AnalysisGroup> {
  if (patch.name !== undefined && !patch.name.trim()) throw new ApiError('Group name is required', 400, 'INVALID_GROUP_NAME');
  return withTransaction(['groups'], 'readwrite', async (tx) => {
    const store = tx.objectStore('groups');
    const group = (await request(store.get(id))) as AnalysisGroup | undefined;
    if (!group) throw groupMissing(id);
    if (patch.name !== undefined) group.name = patch.name.trim();
    if (patch.color !== undefined) group.color = patch.color?.trim() || null;
    if (typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)) group.sortOrder = Math.round(patch.sortOrder);
    group.updatedAt = new Date().toISOString();
    await request(store.put(group));
    return group;
  });
}

export function removeGroup(id: string): Promise<void> {
  return withTransaction(['groups', 'analyses'], 'readwrite', async (tx) => {
    const groups = tx.objectStore('groups');
    const analyses = tx.objectStore('analyses');
    if (!(await request(groups.getKey(id)))) throw groupMissing(id);
    const records = (await request(analyses.getAll())) as AnalysisRecord[];
    const changes = records.filter((record) => record.summary.groupId === id).map((record) => {
      record.summary.groupId = null;
      return request(analyses.put(record));
    });
    await Promise.all([...changes, request(groups.delete(id))]);
  });
}

export function sortGroupRecords(orderedIds: string[]): Promise<AnalysisGroup[]> {
  return withTransaction(['groups'], 'readwrite', async (tx) => {
    const store = tx.objectStore('groups');
    const groups = sortGroups((await request(store.getAll())) as AnalysisGroup[]);
    const byId = new Map(groups.map((group) => [group.id, group]));
    const newOrder = new Set([...orderedIds, ...byId.keys()]);
    const updatedAt = new Date().toISOString();
    const order: AnalysisGroup[] = [];
    for (const id of newOrder) {
      const group = byId.get(id);
      if (group) order.push({ ...group, sortOrder: order.length, updatedAt });
    }
    await Promise.all(order.map((group) => request(store.put(group))));
    return order;
  });
}

export function assignGroups(ids: string[], groupId: string | null): Promise<void> {
  return withTransaction(['groups', 'analyses'], 'readwrite', async (tx) => {
    const groups = tx.objectStore('groups');
    const analyses = tx.objectStore('analyses');
    const normalizedGroupId = groupId?.trim() || null;
    if (normalizedGroupId && !(await request(groups.getKey(normalizedGroupId)))) throw groupMissing(normalizedGroupId);
    await Promise.all(Array.from(new Set(ids), async (id) => {
      const record = (await request(analyses.get(id))) as AnalysisRecord | undefined;
      if (record && !record.deletedAt) {
        record.summary = { ...record.summary, groupId: normalizedGroupId, updatedAt: nextUpdateTime(record.summary.updatedAt) };
        await request(analyses.put(record));
      }
    }));
  });
}

export function readJobs(): Promise<AnalysisJobEvent[]> {
  return withTransaction(['jobs'], 'readonly', async (tx) => (
    (await request(tx.objectStore('jobs').getAll())) as AnalysisJobEvent[]
  ));
}

export function readJob(id: string): Promise<AnalysisJobEvent | undefined> {
  return withTransaction(['jobs'], 'readonly', async (tx) => (
    (await request(tx.objectStore('jobs').get(id))) as AnalysisJobEvent | undefined
  ));
}

export function writeJob(event: AnalysisJobEvent): Promise<void> {
  return withTransaction(['jobs'], 'readwrite', async (tx) => {
    await request(tx.objectStore('jobs').put(event));
  });
}

export function removeJob(id: string): Promise<void> {
  return withTransaction(['jobs'], 'readwrite', async (tx) => {
    await request(tx.objectStore('jobs').delete(id));
  });
}
