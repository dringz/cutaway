import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildShots,
  computeShotMetrics,
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
} from '../shared/analytics.js';
import type {
  AnalysisDetail,
  AnalysisSourceType,
  AnalysisSummary,
  AudioEnvelope,
  ColorBarcodeBin,
  CutDetectionConfig,
  ManualCutEdits,
  SpriteManifest,
  UpdateAnalysisPatch,
} from '../shared/types.js';

export function getDataDir(): string {
  if (process.env.CUTSCOPE_DATA_DIR) {
    return path.resolve(process.env.CUTSCOPE_DATA_DIR);
  }
  return path.resolve(process.cwd(), 'data');
}

export function getAnalysesDir(): string {
  return path.join(getDataDir(), 'analyses');
}

export function getAnalysisDir(id: string): string {
  return path.join(getAnalysesDir(), id);
}

export function getDefaultDbPath(): string {
  return path.join(getDataDir(), 'cutscope.db');
}

interface SummaryRow {
  id: string;
  title: string;
  source_type: string;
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

function mapSummaryRow(row: SummaryRow): AnalysisSummary {
  return {
    id: row.id,
    title: row.title,
    sourceType: (row.source_type === 'local-path' ? 'local-path' : 'upload') as AnalysisSourceType,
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
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS analyses (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        source_type TEXT NOT NULL,
        video_path TEXT NOT NULL,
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
        audio_json TEXT NOT NULL,
        barcode_json TEXT NOT NULL,
        sprite_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses(created_at DESC);
    `);

    // Safe migration for existing SQLite databases created before deleted_at existed
    const columns = this.db.prepare('PRAGMA table_info(analyses)').all() as Array<{ name: string }>;
    if (!columns.some((col) => col.name === 'deleted_at')) {
      this.db.exec('ALTER TABLE analyses ADD COLUMN deleted_at TEXT;');
    }
  }

  listAnalyses(): AnalysisSummary[] {
    const stmt = this.db.prepare(`
      SELECT
        id, title, source_type, duration_sec, fps, width, height, total_frames,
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
        id, title, source_type, video_path, duration_sec, fps, width, height, total_frames,
        shot_count, asl, cpm, cover_timestamp_sec, has_audio,
        predictions_json, config_json, manual_edits_json, notes_json,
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
    const saved: AnalysisDetail = {
      ...detail,
      predictions: roundedPredictions,
    };

    const stmt = this.db.prepare(`
      INSERT INTO analyses (
        id, title, source_type, video_path, duration_sec, fps, width, height, total_frames,
        shot_count, asl, cpm, cover_timestamp_sec, has_audio,
        predictions_json, config_json, manual_edits_json, notes_json,
        audio_json, barcode_json, sprite_json, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);

    stmt.run(
      saved.id,
      saved.title,
      saved.sourceType,
      saved.videoPath,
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
        shot_count = ?,
        asl = ?,
        cpm = ?,
        config_json = ?,
        manual_edits_json = ?,
        notes_json = ?,
        updated_at = ?
      WHERE id = ? AND deleted_at IS NULL
    `);

    stmt.run(
      nextTitle,
      metrics.shotCount,
      metrics.asl,
      metrics.cpm,
      JSON.stringify(nextConfig),
      JSON.stringify(nextManualEdits),
      JSON.stringify(nextNotes),
      updatedAt,
      id,
    );

    return {
      ...existing,
      title: nextTitle,
      shotCount: metrics.shotCount,
      asl: metrics.asl,
      cpm: metrics.cpm,
      config: nextConfig,
      manualEdits: nextManualEdits,
      notes: nextNotes,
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
