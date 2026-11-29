import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
  normalizeStructureSegments,
} from '../shared/analytics.js';
import type {
  AnalysisDetail,
  AnalysisGroup,
  AnalysisSourceType,
  AnalysisSummary,
  AudioEnvelope,
  ColorBarcodeBin,
  CutDetectionConfig,
  ManualCutEdits,
  SpriteManifest,
  StorageDirInfo,
  StructureSegment,
  UpdateAnalysisPatch,
} from '../shared/types.js';

export const DEFAULT_STORAGE_DIR_ID = 'default';

export class StorageDirError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'StorageDirError';
    this.code = code;
    this.status = status;
  }
}

function normalizeStoragePathKey(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function getDataDir(): string {
  if (process.env.CUTAWAY_DATA_DIR) {
    return path.resolve(process.env.CUTAWAY_DATA_DIR);
  }
  if (process.env.CUTSCOPE_DATA_DIR) {
    return path.resolve(process.env.CUTSCOPE_DATA_DIR);
  }
  return path.resolve(process.cwd(), 'data');
}

export function getAnalysesDir(): string {
  return path.join(getDataDir(), 'analyses');
}

export function getAnalysisDirInRoot(rootDir: string, id: string): string {
  return path.join(path.resolve(rootDir), 'analyses', id);
}

export function getAnalysisDir(id: string): string {
  return getAnalysisDirInRoot(getDataDir(), id);
}

export function getDefaultDbPath(): string {
  const dataDir = getDataDir();
  const cutawayDb = path.join(dataDir, 'cutaway.db');
  const cutscopeDb = path.join(dataDir, 'cutscope.db');
  if (!fs.existsSync(cutawayDb) && fs.existsSync(cutscopeDb)) {
    return cutscopeDb;
  }
  return cutawayDb;
}

interface GroupRow {
  id: string;
  name: string;
  color: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface StorageDirRow {
  id: string;
  path: string;
  is_default: number;
  is_primary: number;
  created_at: string;
}

interface SummaryRow {
  id: string;
  title: string;
  group_id: string | null;
  source_type: string;
  storage_dir: string | null;
  duration_sec: number;
  fps: number;
  width: number;
  height: number;
  total_frames: number;
  shot_count: number;
  asl: number;
  cpm: number;
  cover_timestamp_sec: number;
  has_audio: number;
  created_at: string;
  updated_at: string;
}

interface DetailRow extends SummaryRow {
  video_path: string;
  predictions_json: string;
  config_json: string;
  manual_edits_json: string;
  notes_json: string;
  structure_json?: string | null;
  audio_json: string;
  barcode_json: string;
  sprite_json: string;
}

function roundPredictions(predictions: number[]): number[] {
  const out = new Array<number>(predictions.length);
  for (let i = 0; i < predictions.length; i += 1) {
    const v = predictions[i];
    out[i] = Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0;
  }
  return out;
}

function mapGroupRow(row: GroupRow): AnalysisGroup {
  return {
    id: row.id,
    name: row.name,
    color: row.color ?? null,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSummaryRow(row: SummaryRow): AnalysisSummary {
  return {
    id: row.id,
    title: row.title,
    groupId: row.group_id ?? null,
    sourceType: (row.source_type === 'local-path' ? 'local-path' : 'upload') as AnalysisSourceType,
    storageDir: row.storage_dir ?? null,
    durationSec: row.duration_sec,
    fps: row.fps,
    width: row.width,
    height: row.height,
    totalFrames: row.total_frames,
    shotCount: row.shot_count,
    asl: row.asl,
    cpm: row.cpm,
    coverTimestampSec: row.cover_timestamp_sec,
    hasAudio: Boolean(row.has_audio),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDetailRow(row: DetailRow): AnalysisDetail {
  return {
    ...mapSummaryRow(row),
    videoPath: row.video_path,
    predictions: JSON.parse(row.predictions_json) as number[],
    config: {
      ...DEFAULT_CUT_CONFIG,
      ...(JSON.parse(row.config_json) as Partial<CutDetectionConfig>),
    },
    manualEdits: {
      ...EMPTY_MANUAL_EDITS,
      ...(JSON.parse(row.manual_edits_json) as Partial<ManualCutEdits>),
    },
    notes: JSON.parse(row.notes_json) as Record<string, string>,
    structure: (() => {
      try {
        const parsed = row.structure_json
          ? (JSON.parse(row.structure_json) as StructureSegment[])
          : [];
        return normalizeStructureSegments(parsed, row.duration_sec);
      } catch {
        return [];
      }
    })(),
    audio: JSON.parse(row.audio_json) as AudioEnvelope,
    barcode: JSON.parse(row.barcode_json) as ColorBarcodeBin[],
    sprite: JSON.parse(row.sprite_json) as SpriteManifest,
  };
}

export class CutScopeDatabase {
  private readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath = getDefaultDbPath()) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS storage_dirs (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        is_default INTEGER NOT NULL DEFAULT 0,
        is_primary INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS analyses (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
        source_type TEXT NOT NULL,
        video_path TEXT NOT NULL,
        storage_dir TEXT,
        duration_sec REAL NOT NULL,
        fps REAL NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        total_frames INTEGER NOT NULL,
        shot_count INTEGER NOT NULL,
        asl REAL NOT NULL,
        cpm REAL NOT NULL,
        cover_timestamp_sec REAL NOT NULL,
        has_audio INTEGER NOT NULL,
        predictions_json TEXT NOT NULL,
        config_json TEXT NOT NULL,
        manual_edits_json TEXT NOT NULL,
        notes_json TEXT NOT NULL,
        structure_json TEXT NOT NULL DEFAULT '[]',
        audio_json TEXT NOT NULL,
        barcode_json TEXT NOT NULL,
        sprite_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses(created_at DESC);
    `);

    // Safe migrations for existing SQLite databases created before newer columns existed
    const columns = this.db.prepare('PRAGMA table_info(analyses)').all() as Array<{ name: string }>;
    if (!columns.some((col) => col.name === 'deleted_at')) {
      this.db.exec('ALTER TABLE analyses ADD COLUMN deleted_at TEXT;');
    }
    if (!columns.some((col) => col.name === 'group_id')) {
      this.db.exec('ALTER TABLE analyses ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE SET NULL;');
    }
    if (!columns.some((col) => col.name === 'storage_dir')) {
      this.db.exec('ALTER TABLE analyses ADD COLUMN storage_dir TEXT;');
    }
    if (!columns.some((col) => col.name === 'structure_json')) {
      this.db.exec("ALTER TABLE analyses ADD COLUMN structure_json TEXT NOT NULL DEFAULT '[]';");
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_analyses_group_id ON analyses(group_id);');

    this.ensureDefaultStorageDir();
  }

  private ensureDefaultStorageDir(): void {
    const defaultPath = getDataDir();
    const defaultKey = normalizeStoragePathKey(defaultPath);
    const nowIso = new Date().toISOString();

    const rows = this.db
      .prepare('SELECT id, path, is_default, is_primary, created_at FROM storage_dirs')
      .all() as unknown as StorageDirRow[];

    const defaultRow = rows.find((r) => r.id === DEFAULT_STORAGE_DIR_ID || Boolean(r.is_default));
    const hasPrimary = rows.some((r) => Boolean(r.is_primary));

    if (!defaultRow) {
      const samePathRow = rows.find((r) => normalizeStoragePathKey(r.path) === defaultKey);
      if (samePathRow) {
        this.db.exec('BEGIN');
        try {
          this.db.prepare('DELETE FROM storage_dirs WHERE id = ?').run(samePathRow.id);
          this.db
            .prepare(
              `INSERT INTO storage_dirs (id, path, is_default, is_primary, created_at)
               VALUES (?, ?, 1, ?, ?)`,
            )
            .run(
              DEFAULT_STORAGE_DIR_ID,
              defaultPath,
              samePathRow.is_primary || !hasPrimary ? 1 : 0,
              samePathRow.created_at || nowIso,
            );
          this.db.exec('COMMIT');
        } catch (err) {
          this.db.exec('ROLLBACK');
          throw err;
        }
      } else {
        this.db
          .prepare(
            `INSERT INTO storage_dirs (id, path, is_default, is_primary, created_at)
             VALUES (?, ?, 1, ?, ?)`,
          )
          .run(DEFAULT_STORAGE_DIR_ID, defaultPath, hasPrimary ? 0 : 1, nowIso);
      }
    } else if (defaultRow.path !== defaultPath) {
      const duplicate = rows.find(
        (r) => r.id !== defaultRow.id && normalizeStoragePathKey(r.path) === defaultKey,
      );
      this.db.exec('BEGIN');
      try {
        if (duplicate) {
          this.db.prepare('DELETE FROM storage_dirs WHERE id = ?').run(duplicate.id);
        }
        this.db
          .prepare('UPDATE storage_dirs SET path = ? WHERE id = ?')
          .run(defaultPath, defaultRow.id);
        if (duplicate?.is_primary) {
          this.db.prepare('UPDATE storage_dirs SET is_primary = 0').run();
          this.db
            .prepare('UPDATE storage_dirs SET is_primary = 1 WHERE id = ?')
            .run(defaultRow.id);
        }
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }

    const primaryCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM storage_dirs WHERE is_primary = 1')
      .get() as unknown as { cnt: number } | undefined;
    if (!primaryCountRow || Number(primaryCountRow.cnt) === 0) {
      this.db
        .prepare('UPDATE storage_dirs SET is_primary = 1 WHERE id = ? OR is_default = 1')
        .run(DEFAULT_STORAGE_DIR_ID);
    }
  }

  private getAnalysisCountByStorageKey(): Map<string, number> {
    const defaultKey = normalizeStoragePathKey(getDataDir());
    const counts = new Map<string, number>();
    const rows = this.db
      .prepare(
        `SELECT storage_dir, COUNT(*) AS cnt
         FROM analyses
         WHERE deleted_at IS NULL
         GROUP BY storage_dir`,
      )
      .all() as unknown as Array<{ storage_dir: string | null; cnt: number }>;

    for (const row of rows) {
      const key =
        typeof row.storage_dir === 'string' && row.storage_dir.trim().length > 0
          ? normalizeStoragePathKey(row.storage_dir)
          : defaultKey;
      counts.set(key, (counts.get(key) ?? 0) + Number(row.cnt));
    }
    return counts;
  }

  private mapStorageDirRow(row: StorageDirRow, counts: Map<string, number>): StorageDirInfo {
    let exists = false;
    try {
      exists = fs.existsSync(row.path) && fs.statSync(row.path).isDirectory();
    } catch {
      exists = false;
    }
    const key = normalizeStoragePathKey(row.path);
    return {
      id: row.id,
      path: row.path,
      isDefault: Boolean(row.is_default),
      isPrimary: Boolean(row.is_primary),
      exists,
      analysisCount: counts.get(key) ?? 0,
      createdAt: row.created_at,
    };
  }

  listStorageDirs(): StorageDirInfo[] {
    this.ensureDefaultStorageDir();
    const rows = this.db
      .prepare(
        `SELECT id, path, is_default, is_primary, created_at
         FROM storage_dirs
         ORDER BY is_default DESC, created_at ASC`,
      )
      .all() as unknown as StorageDirRow[];
    const counts = this.getAnalysisCountByStorageKey();
    return rows.map((row) => this.mapStorageDirRow(row, counts));
  }

  getPrimaryStorageDir(): StorageDirInfo {
    const dirs = this.listStorageDirs();
    return dirs.find((d) => d.isPrimary) ?? dirs.find((d) => d.isDefault) ?? dirs[0];
  }

  addStorageDir(dirPath: string, makePrimary = false): StorageDirInfo {
    if (typeof dirPath !== 'string' || dirPath.trim().length === 0) {
      throw new StorageDirError('Storage directory path is required', 'INVALID_STORAGE_DIR', 400);
    }

    const resolved = path.resolve(dirPath.trim());
    try {
      if (fs.existsSync(resolved)) {
        const stat = fs.statSync(resolved);
        if (!stat.isDirectory()) {
          throw new StorageDirError(
            `Path is not a directory: ${resolved}`,
            'STORAGE_DIR_NOT_DIRECTORY',
            400,
          );
        }
      } else {
        fs.mkdirSync(resolved, { recursive: true });
      }
      fs.accessSync(resolved, fs.constants.R_OK | fs.constants.W_OK);
    } catch (err) {
      if (err instanceof StorageDirError) throw err;
      throw new StorageDirError(
        `Storage directory is not readable or writable: ${resolved}`,
        'STORAGE_DIR_UNWRITABLE',
        400,
      );
    }

    this.ensureDefaultStorageDir();
    const targetKey = normalizeStoragePathKey(resolved);
    const existingRows = this.db
      .prepare('SELECT id, path, is_default, is_primary, created_at FROM storage_dirs')
      .all() as unknown as StorageDirRow[];

    const existing = existingRows.find((r) => normalizeStoragePathKey(r.path) === targetKey);
    if (existing) {
      if (makePrimary && !existing.is_primary) {
        const updated = this.setPrimaryStorageDir(existing.id);
        if (updated) return updated;
      }
      const counts = this.getAnalysisCountByStorageKey();
      return this.mapStorageDirRow(existing, counts);
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      if (makePrimary) {
        this.db.prepare('UPDATE storage_dirs SET is_primary = 0').run();
      }
      this.db
        .prepare(
          `INSERT INTO storage_dirs (id, path, is_default, is_primary, created_at)
           VALUES (?, ?, 0, ?, ?)`,
        )
        .run(id, resolved, makePrimary ? 1 : 0, nowIso);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const counts = this.getAnalysisCountByStorageKey();
    return this.mapStorageDirRow(
      {
        id,
        path: resolved,
        is_default: 0,
        is_primary: makePrimary ? 1 : 0,
        created_at: nowIso,
      },
      counts,
    );
  }

  setPrimaryStorageDir(id: string): StorageDirInfo | null {
    this.ensureDefaultStorageDir();
    const existing = this.db
      .prepare('SELECT id, path, is_default, is_primary, created_at FROM storage_dirs WHERE id = ?')
      .get(id) as unknown as StorageDirRow | undefined;
    if (!existing) return null;

    this.db.exec('BEGIN');
    try {
      this.db.prepare('UPDATE storage_dirs SET is_primary = 0').run();
      this.db.prepare('UPDATE storage_dirs SET is_primary = 1 WHERE id = ?').run(id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const counts = this.getAnalysisCountByStorageKey();
    return this.mapStorageDirRow({ ...existing, is_primary: 1 }, counts);
  }

  removeStorageDir(id: string): boolean {
    this.ensureDefaultStorageDir();
    const existing = this.db
      .prepare('SELECT id, path, is_default, is_primary, created_at FROM storage_dirs WHERE id = ?')
      .get(id) as unknown as StorageDirRow | undefined;
    if (!existing) return false;

    if (existing.is_default || existing.id === DEFAULT_STORAGE_DIR_ID) {
      throw new StorageDirError(
        'The default data directory cannot be removed',
        'CANNOT_REMOVE_DEFAULT_DIR',
        400,
      );
    }

    this.db.exec('BEGIN');
    try {
      const result = this.db.prepare('DELETE FROM storage_dirs WHERE id = ?').run(id);
      if (existing.is_primary) {
        this.db.prepare('UPDATE storage_dirs SET is_primary = 0').run();
        this.db
          .prepare('UPDATE storage_dirs SET is_primary = 1 WHERE id = ? OR is_default = 1')
          .run(DEFAULT_STORAGE_DIR_ID);
      }
      this.db.exec('COMMIT');
      return Number(result.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Resolves the on-disk artifacts directory (`<storageRoot>/analyses/<id>`) for an analysis.
   * Lookup order:
   *  1. `inFlightDir` (storage root directory for an active job before DB insert)
   *  2. `analyses.storage_dir` in SQLite (including soft-deleted rows)
   *  3. Default `getDataDir()`
   */
  resolveAnalysisDir(id: string, inFlightDir?: string | null): string {
    if (typeof inFlightDir === 'string' && inFlightDir.trim().length > 0) {
      return getAnalysisDirInRoot(inFlightDir.trim(), id);
    }
    const row = this.db
      .prepare('SELECT storage_dir FROM analyses WHERE id = ?')
      .get(id) as unknown as { storage_dir: string | null } | undefined;
    if (row && typeof row.storage_dir === 'string' && row.storage_dir.trim().length > 0) {
      return getAnalysisDirInRoot(row.storage_dir.trim(), id);
    }
    return getAnalysisDirInRoot(getDataDir(), id);
  }

  listGroups(): AnalysisGroup[] {
    const stmt = this.db.prepare(`
      SELECT id, name, color, sort_order, created_at, updated_at
      FROM groups
      ORDER BY sort_order ASC, created_at ASC
    `);
    const rows = stmt.all() as unknown as GroupRow[];
    return rows.map(mapGroupRow);
  }

  getGroup(id: string): AnalysisGroup | null {
    const stmt = this.db.prepare(`
      SELECT id, name, color, sort_order, created_at, updated_at
      FROM groups
      WHERE id = ?
    `);
    const row = stmt.get(id) as unknown as GroupRow | undefined;
    return row ? mapGroupRow(row) : null;
  }

  createGroup(name: string, color?: string | null): AnalysisGroup {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Group name cannot be empty');
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const normalizedColor = typeof color === 'string' && color.trim().length > 0 ? color.trim() : null;
    const orderRow = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM groups')
      .get() as unknown as { next_order: number } | undefined;
    const sortOrder = typeof orderRow?.next_order === 'number' ? orderRow.next_order : 0;

    this.db
      .prepare(
        `
        INSERT INTO groups (id, name, color, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, trimmed, normalizedColor, sortOrder, nowIso, nowIso);

    return {
      id,
      name: trimmed,
      color: normalizedColor,
      sortOrder,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  updateGroup(
    id: string,
    patch: { name?: string; color?: string | null; sortOrder?: number },
  ): AnalysisGroup | null {
    const existing = this.getGroup(id);
    if (!existing) return null;

    const nextName =
      typeof patch.name === 'string' && patch.name.trim().length > 0
        ? patch.name.trim()
        : existing.name;

    let nextColor: string | null = existing.color ?? null;
    if (patch.color !== undefined) {
      nextColor =
        typeof patch.color === 'string' && patch.color.trim().length > 0
          ? patch.color.trim()
          : null;
    }

    const nextSortOrder =
      typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)
        ? Math.round(patch.sortOrder)
        : existing.sortOrder;

    const updatedAt = new Date().toISOString();

    this.db
      .prepare(
        `
        UPDATE groups
        SET name = ?, color = ?, sort_order = ?, updated_at = ?
        WHERE id = ?
      `,
      )
      .run(nextName, nextColor, nextSortOrder, updatedAt, id);

    return {
      ...existing,
      name: nextName,
      color: nextColor,
      sortOrder: nextSortOrder,
      updatedAt,
    };
  }

  deleteGroup(id: string): boolean {
    this.db.exec('BEGIN');
    try {
      this.db.prepare('UPDATE analyses SET group_id = NULL WHERE group_id = ?').run(id);
      const result = this.db.prepare('DELETE FROM groups WHERE id = ?').run(id);
      this.db.exec('COMMIT');
      return Number(result.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  reorderGroups(orderedIds: string[]): AnalysisGroup[] {
    const existing = this.listGroups();
    const existingSet = new Set(existing.map((g) => g.id));
    const finalOrder: string[] = [];
    const seen = new Set<string>();

    for (const id of orderedIds) {
      if (typeof id === 'string' && existingSet.has(id) && !seen.has(id)) {
        seen.add(id);
        finalOrder.push(id);
      }
    }
    for (const group of existing) {
      if (!seen.has(group.id)) {
        seen.add(group.id);
        finalOrder.push(group.id);
      }
    }

    const updatedAt = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      const stmt = this.db.prepare(
        'UPDATE groups SET sort_order = ?, updated_at = ? WHERE id = ?',
      );
      for (let i = 0; i < finalOrder.length; i += 1) {
        stmt.run(i, updatedAt, finalOrder[i]);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.listGroups();
  }

  assignAnalysesGroup(analysisIds: string[], groupId: string | null): number {
    const uniqueIds = Array.from(
      new Set(analysisIds.filter((id) => typeof id === 'string' && id.trim().length > 0)),
    );
    if (uniqueIds.length === 0) return 0;

    const targetGroupId =
      typeof groupId === 'string' && groupId.trim().length > 0 ? groupId.trim() : null;
    const updatedAt = new Date().toISOString();

    let totalChanges = 0;
    this.db.exec('BEGIN');
    try {
      const stmt = this.db.prepare(
        'UPDATE analyses SET group_id = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
      );
      for (const analysisId of uniqueIds) {
        const res = stmt.run(targetGroupId, updatedAt, analysisId);
        totalChanges += Number(res.changes);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return totalChanges;
  }

  listAnalyses(): AnalysisSummary[] {
    const stmt = this.db.prepare(`
      SELECT
        id, title, group_id, source_type, storage_dir, duration_sec, fps, width, height, total_frames,
        shot_count, asl, cpm, cover_timestamp_sec, has_audio, created_at, updated_at
      FROM analyses
      WHERE deleted_at IS NULL
      ORDER BY created_at DESC
    `);
    const rows = stmt.all() as unknown as SummaryRow[];
    return rows.map(mapSummaryRow);
  }

  getAnalysis(id: string): AnalysisDetail | null {
    const stmt = this.db.prepare(`
      SELECT
        id, title, group_id, source_type, video_path, storage_dir, duration_sec, fps, width, height, total_frames,
        shot_count, asl, cpm, cover_timestamp_sec, has_audio,
        predictions_json, config_json, manual_edits_json, notes_json, structure_json,
        audio_json, barcode_json, sprite_json, created_at, updated_at
      FROM analyses
      WHERE id = ? AND deleted_at IS NULL
    `);
    const row = stmt.get(id) as unknown as DetailRow | undefined;
    if (!row) return null;
    return mapDetailRow(row);
  }

  insertAnalysis(detail: AnalysisDetail): AnalysisDetail {
    const roundedPredictions = roundPredictions(detail.predictions);
    const resolvedStorageDir =
      typeof detail.storageDir === 'string' && detail.storageDir.trim().length > 0
        ? path.resolve(detail.storageDir.trim())
        : getDataDir();
    const normalizedStructure = normalizeStructureSegments(
      detail.structure ?? [],
      detail.durationSec,
    );
    const saved: AnalysisDetail = {
      ...detail,
      groupId: detail.groupId ?? null,
      storageDir: resolvedStorageDir,
      predictions: roundedPredictions,
      structure: normalizedStructure,
    };

    const stmt = this.db.prepare(`
      INSERT INTO analyses (
        id, title, group_id, source_type, video_path, storage_dir, duration_sec, fps, width, height, total_frames,
        shot_count, asl, cpm, cover_timestamp_sec, has_audio,
        predictions_json, config_json, manual_edits_json, notes_json, structure_json,
        audio_json, barcode_json, sprite_json, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);

    stmt.run(
      saved.id,
      saved.title,
      saved.groupId,
      saved.sourceType,
      saved.videoPath,
      saved.storageDir ?? null,
      saved.durationSec,
      saved.fps,
      saved.width,
      saved.height,
      saved.totalFrames,
      saved.shotCount,
      saved.asl,
      saved.cpm,
      saved.coverTimestampSec,
      saved.hasAudio ? 1 : 0,
      JSON.stringify(saved.predictions),
      JSON.stringify(saved.config),
      JSON.stringify(saved.manualEdits),
      JSON.stringify(saved.notes),
      JSON.stringify(saved.structure),
      JSON.stringify(saved.audio),
      JSON.stringify(saved.barcode),
      JSON.stringify(saved.sprite),
      saved.createdAt,
      saved.updatedAt,
    );

    return saved;
  }

  updateAnalysis(id: string, patch: UpdateAnalysisPatch): AnalysisDetail | null {
    const existing = this.getAnalysis(id);
    if (!existing) return null;

    const nextTitle =
      typeof patch.title === 'string' && patch.title.trim().length > 0
        ? patch.title.trim()
        : existing.title;

    let nextGroupId: string | null = existing.groupId;
    if (patch.groupId !== undefined) {
      nextGroupId =
        typeof patch.groupId === 'string' && patch.groupId.trim().length > 0
          ? patch.groupId.trim()
          : null;
    }

    const nextConfig: CutDetectionConfig = {
      ...existing.config,
      ...(patch.config ?? {}),
    };

    const nextManualEdits: ManualCutEdits = patch.manualEdits
      ? {
          addedFrames: Array.isArray(patch.manualEdits.addedFrames)
            ? patch.manualEdits.addedFrames.filter((n) => Number.isFinite(n)).map((n) => Math.round(n))
            : existing.manualEdits.addedFrames,
          removedFrames: Array.isArray(patch.manualEdits.removedFrames)
            ? patch.manualEdits.removedFrames.filter((n) => Number.isFinite(n)).map((n) => Math.round(n))
            : existing.manualEdits.removedFrames,
        }
      : existing.manualEdits;

    const nextNotes: Record<string, string> = patch.notes ? { ...patch.notes } : existing.notes;
    const nextStructure: StructureSegment[] = Array.isArray(patch.structure)
      ? normalizeStructureSegments(patch.structure, existing.durationSec)
      : existing.structure;

    const shots = buildShots(
      existing.totalFrames,
      existing.fps,
      existing.predictions,
      nextConfig,
      nextManualEdits,
    );
    const metrics = computeShotMetrics(shots, existing.durationSec);
    const updatedAt = new Date().toISOString();

    const stmt = this.db.prepare(`
      UPDATE analyses
      SET
        title = ?,
        group_id = ?,
        shot_count = ?,
        asl = ?,
        cpm = ?,
        config_json = ?,
        manual_edits_json = ?,
        notes_json = ?,
        structure_json = ?,
        updated_at = ?
      WHERE id = ? AND deleted_at IS NULL
    `);

    stmt.run(
      nextTitle,
      nextGroupId,
      metrics.shotCount,
      metrics.asl,
      metrics.cpm,
      JSON.stringify(nextConfig),
      JSON.stringify(nextManualEdits),
      JSON.stringify(nextNotes),
      JSON.stringify(nextStructure),
      updatedAt,
      id,
    );

    return {
      ...existing,
      title: nextTitle,
      groupId: nextGroupId,
      shotCount: metrics.shotCount,
      asl: metrics.asl,
      cpm: metrics.cpm,
      config: nextConfig,
      manualEdits: nextManualEdits,
      notes: nextNotes,
      structure: nextStructure,
      updatedAt,
    };
  }

  deleteAnalysis(id: string, permanent = false): boolean {
    if (permanent) {
      const stmt = this.db.prepare('DELETE FROM analyses WHERE id = ?');
      const result = stmt.run(id);
      return Number(result.changes) > 0;
    }
    const deletedAt = new Date().toISOString();
    const stmt = this.db.prepare('UPDATE analyses SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
    const result = stmt.run(deletedAt, id);
    return Number(result.changes) > 0;
  }

  restoreAnalysis(id: string): AnalysisDetail | null {
    const stmt = this.db.prepare('UPDATE analyses SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL');
    const result = stmt.run(id);
    if (Number(result.changes) === 0) {
      return null;
    }
    return this.getAnalysis(id);
  }

  close(): void {
    this.db.close();
  }
}

let defaultDb: CutScopeDatabase | null = null;

export function getDb(): CutScopeDatabase {
  const targetPath = getDefaultDbPath();
  if (!defaultDb || defaultDb.dbPath !== targetPath) {
    if (defaultDb) {
      defaultDb.close();
    }
    defaultDb = new CutScopeDatabase(targetPath);
  }
  return defaultDb;
}

export function resetDefaultDb(): void {
  if (defaultDb) {
    defaultDb.close();
    defaultDb = null;
  }
}

export function listGroups(): AnalysisGroup[] {
  return getDb().listGroups();
}

export function getGroup(id: string): AnalysisGroup | null {
  return getDb().getGroup(id);
}

export function createGroup(name: string, color?: string | null): AnalysisGroup {
  return getDb().createGroup(name, color);
}

export function updateGroup(
  id: string,
  patch: { name?: string; color?: string | null; sortOrder?: number },
): AnalysisGroup | null {
  return getDb().updateGroup(id, patch);
}

export function deleteGroup(id: string): boolean {
  return getDb().deleteGroup(id);
}

export function reorderGroups(orderedIds: string[]): AnalysisGroup[] {
  return getDb().reorderGroups(orderedIds);
}

export function assignAnalysesGroup(analysisIds: string[], groupId: string | null): number {
  return getDb().assignAnalysesGroup(analysisIds, groupId);
}

export function listAnalyses(): AnalysisSummary[] {
  return getDb().listAnalyses();
}

export function getAnalysis(id: string): AnalysisDetail | null {
  return getDb().getAnalysis(id);
}

export function insertAnalysis(detail: AnalysisDetail): AnalysisDetail {
  return getDb().insertAnalysis(detail);
}

export function updateAnalysis(id: string, patch: UpdateAnalysisPatch): AnalysisDetail | null {
  return getDb().updateAnalysis(id, patch);
}

export function deleteAnalysis(id: string, permanent = false): boolean {
  return getDb().deleteAnalysis(id, permanent);
}

export function restoreAnalysis(id: string): AnalysisDetail | null {
  return getDb().restoreAnalysis(id);
}

export function listStorageDirs(): StorageDirInfo[] {
  return getDb().listStorageDirs();
}

export function getPrimaryStorageDir(): StorageDirInfo {
  return getDb().getPrimaryStorageDir();
}

export function addStorageDir(dirPath: string, makePrimary = false): StorageDirInfo {
  return getDb().addStorageDir(dirPath, makePrimary);
}

export function setPrimaryStorageDir(id: string): StorageDirInfo | null {
  return getDb().setPrimaryStorageDir(id);
}

export function removeStorageDir(id: string): boolean {
  return getDb().removeStorageDir(id);
}

export function resolveAnalysisDir(id: string, inFlightDir?: string | null): string {
  return getDb().resolveAnalysisDir(id, inFlightDir);
}
