import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AnalysisDetail } from '../shared/types.js';
import {
  addStorageDir,
  DEFAULT_STORAGE_DIR_ID,
  deleteAnalysis,
  getAnalysis,
  getAnalysisDirInRoot,
  getDb,
  getPrimaryStorageDir,
  insertAnalysis,
  listStorageDirs,
  removeStorageDir,
  resetDefaultDb,
  resolveAnalysisDir,
  setPrimaryStorageDir,
  StorageDirError,
} from './db.js';
import { createApp } from './index.js';

function makeDummyAnalysis(id: string, storageDir?: string | null): AnalysisDetail {
  const now = new Date().toISOString();
  return {
    id,
    title: `Trailer ${id}`,
    groupId: null,
    sourceType: 'local-path',
    storageDir,
    videoPath: `/tmp/${id}.mp4`,
    durationSec: 12,
    fps: 24,
    width: 1920,
    height: 1080,
    totalFrames: 288,
    shotCount: 3,
    asl: 4,
    cpm: 15,
    coverTimestampSec: 1,
    hasAudio: false,
    createdAt: now,
    updatedAt: now,
    predictions: [0, 0.1, 0.9],
    config: { threshold: 0.5, minShotSec: 0.25, pacingWindowSec: 10 },
    manualEdits: { addedFrames: [], removedFrames: [] },
    notes: {},
    audio: { hasAudio: false, sampleCount: 0, rms: [], peak: [] },
    barcode: [],
    sprite: {
      url: `/api/analyses/${id}/sprite`,
      columns: 1,
      rows: 1,
      frameWidth: 160,
      frameHeight: 90,
      frameCount: 1,
      intervalSec: 1,
      fps: 1,
    },
  };
}

describe('multi-directory storage', () => {
  let tmpRoot: string;
  let defaultDataDir: string;
  let originalDataDirEnv: string | undefined;

  beforeEach(() => {
    originalDataDirEnv = process.env.CUTAWAY_DATA_DIR;
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cutaway-storage-test-'));
    defaultDataDir = path.join(tmpRoot, 'default-data');
    fs.mkdirSync(defaultDataDir, { recursive: true });
    process.env.CUTAWAY_DATA_DIR = defaultDataDir;
    resetDefaultDb();
  });

  afterEach(() => {
    resetDefaultDb();
    if (originalDataDirEnv === undefined) {
      delete process.env.CUTAWAY_DATA_DIR;
    } else {
      process.env.CUTAWAY_DATA_DIR = originalDataDirEnv;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('seeds the default storage directory on database initialization', () => {
    const dirs = listStorageDirs();
    expect(dirs).toHaveLength(1);
    expect(dirs[0]).toMatchObject({
      id: DEFAULT_STORAGE_DIR_ID,
      path: path.resolve(defaultDataDir),
      isDefault: true,
      isPrimary: true,
      exists: true,
      analysisCount: 0,
    });

    const primary = getPrimaryStorageDir();
    expect(primary.id).toBe(DEFAULT_STORAGE_DIR_ID);
    expect(primary.path).toBe(path.resolve(defaultDataDir));
  });

  it('adds new storage directories and switches primary cleanly', () => {
    const extraDirA = path.join(tmpRoot, 'extra-a');
    const extraDirB = path.join(tmpRoot, 'extra-b');

    const addedA = addStorageDir(extraDirA, false);
    expect(addedA.isDefault).toBe(false);
    expect(addedA.isPrimary).toBe(false);
    expect(addedA.exists).toBe(true);
    expect(fs.existsSync(extraDirA)).toBe(true);
    expect(getPrimaryStorageDir().id).toBe(DEFAULT_STORAGE_DIR_ID);

    const addedB = addStorageDir(extraDirB, true);
    expect(addedB.isDefault).toBe(false);
    expect(addedB.isPrimary).toBe(true);
    expect(getPrimaryStorageDir().id).toBe(addedB.id);

    const dirsAfterAdd = listStorageDirs();
    expect(dirsAfterAdd).toHaveLength(3);
    expect(dirsAfterAdd.filter((d) => d.isPrimary)).toHaveLength(1);

    const switched = setPrimaryStorageDir(addedA.id);
    expect(switched?.id).toBe(addedA.id);
    expect(switched?.isPrimary).toBe(true);
    expect(getPrimaryStorageDir().id).toBe(addedA.id);

    // Reject adding a regular file as a storage directory
    const filePath = path.join(tmpRoot, 'not-a-dir.txt');
    fs.writeFileSync(filePath, 'hello', 'utf8');
    expect(() => addStorageDir(filePath)).toThrow(StorageDirError);
  });

  it('removes a non-default primary dir, promotes default to primary, and preserves disk files & analysis resolution', () => {
    const extraDir = path.join(tmpRoot, 'archive-drive');
    const added = addStorageDir(extraDir, true);
    expect(getPrimaryStorageDir().id).toBe(added.id);

    const analysisId = 'analysis-in-extra';
    const artifactDir = getAnalysisDirInRoot(extraDir, analysisId);
    fs.mkdirSync(artifactDir, { recursive: true });
    const markerFile = path.join(artifactDir, 'cover.webp');
    fs.writeFileSync(markerFile, 'mock-webp');

    insertAnalysis(makeDummyAnalysis(analysisId, extraDir));

    // Verify analysis count reflects the stored analysis
    const beforeRemove = listStorageDirs();
    const extraInfo = beforeRemove.find((d) => d.id === added.id);
    expect(extraInfo?.analysisCount).toBe(1);

    // Remove the non-default primary directory
    const removed = removeStorageDir(added.id);
    expect(removed).toBe(true);

    // Default directory is promoted back to primary
    const dirsAfter = listStorageDirs();
    expect(dirsAfter).toHaveLength(1);
    expect(dirsAfter[0].id).toBe(DEFAULT_STORAGE_DIR_ID);
    expect(dirsAfter[0].isPrimary).toBe(true);
    expect(getPrimaryStorageDir().id).toBe(DEFAULT_STORAGE_DIR_ID);

    // Disk files and DB row are completely intact
    expect(fs.existsSync(markerFile)).toBe(true);
    const saved = getAnalysis(analysisId);
    expect(saved).not.toBeNull();
    expect(saved?.storageDir).toBe(path.resolve(extraDir));

    // Resolution still points to the analysis's original storage root even after dir removal
    expect(resolveAnalysisDir(analysisId)).toBe(artifactDir);

    // Soft-deleted analyses still resolve to their original storage root for permanent cleanup
    expect(deleteAnalysis(analysisId, false)).toBe(true);
    expect(getAnalysis(analysisId)).toBeNull();
    expect(resolveAnalysisDir(analysisId)).toBe(artifactDir);
  });

  it('prefers inFlightDir over DB lookup and falls back to default data dir', () => {
    const inFlightRoot = path.join(tmpRoot, 'in-flight-root');
    const analysisId = 'pending-job-1';

    expect(resolveAnalysisDir(analysisId, inFlightRoot)).toBe(
      getAnalysisDirInRoot(inFlightRoot, analysisId),
    );
    expect(resolveAnalysisDir('unknown-analysis')).toBe(
      getAnalysisDirInRoot(defaultDataDir, 'unknown-analysis'),
    );
  });

  it('rejects removing the default storage directory', () => {
    expect(() => removeStorageDir(DEFAULT_STORAGE_DIR_ID)).toThrow(StorageDirError);
    try {
      removeStorageDir(DEFAULT_STORAGE_DIR_ID);
    } catch (err) {
      expect(err).toBeInstanceOf(StorageDirError);
      expect((err as StorageDirError).code).toBe('CANNOT_REMOVE_DEFAULT_DIR');
    }
    expect(listStorageDirs()).toHaveLength(1);
  });

  it('exposes /api/storage-dirs HTTP endpoints cleanly', async () => {
    const app = createApp();
    const extraDir = path.join(tmpRoot, 'http-extra');

    const resList1 = await app.request('/api/storage-dirs');
    expect(resList1.status).toBe(200);
    const body1 = (await resList1.json()) as {
      dirs: Array<{ id: string; isDefault: boolean; isPrimary: boolean }>;
      dbPath: string;
    };
    expect(body1.dirs).toHaveLength(1);
    expect(body1.dbPath).toBe(getDb().dbPath);

    const resPost = await app.request('/api/storage-dirs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: extraDir, makePrimary: false }),
    });
    expect(resPost.status).toBe(201);
    const bodyPost = (await resPost.json()) as {
      item: { id: string; path: string; isPrimary: boolean };
      dirs: Array<{ id: string }>;
    };
    expect(bodyPost.item.path).toBe(path.resolve(extraDir));
    expect(bodyPost.item.isPrimary).toBe(false);
    expect(bodyPost.dirs).toHaveLength(2);

    const resPatch = await app.request(`/api/storage-dirs/${bodyPost.item.id}/primary`, {
      method: 'PATCH',
    });
    expect(resPatch.status).toBe(200);
    const bodyPatch = (await resPatch.json()) as {
      item: { id: string; isPrimary: boolean };
    };
    expect(bodyPatch.item.isPrimary).toBe(true);

    const resDelDefault = await app.request(`/api/storage-dirs/${DEFAULT_STORAGE_DIR_ID}`, {
      method: 'DELETE',
    });
    expect(resDelDefault.status).toBe(400);

    const resDelExtra = await app.request(`/api/storage-dirs/${bodyPost.item.id}`, {
      method: 'DELETE',
    });
    expect(resDelExtra.status).toBe(200);
    const bodyDelExtra = (await resDelExtra.json()) as {
      ok: boolean;
      dirs: Array<{ id: string; isPrimary: boolean }>;
    };
    expect(bodyDelExtra.ok).toBe(true);
    expect(bodyDelExtra.dirs).toHaveLength(1);
    expect(bodyDelExtra.dirs[0].id).toBe(DEFAULT_STORAGE_DIR_ID);
    expect(bodyDelExtra.dirs[0].isPrimary).toBe(true);
  });
});
