export type AnalysisSourceType = 'upload' | 'local-path';

export type AnalysisJobStage =
  | 'queued'
  | 'probing'
  | 'model'
  | 'decoding'
  | 'inference'
  | 'audio'
  | 'sprites'
  | 'saving'
  | 'done'
  | 'error'
  | 'cancelled';

export interface CutDetectionConfig {
  threshold: number;
  minShotSec: number;
  pacingWindowSec: number;
}

export interface ManualCutEdits {
  addedFrames: number[];
  removedFrames: number[];
}

export interface SpriteManifest {
  url: string;
  columns: number;
  rows: number;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  intervalSec: number;
  fps: number;
}

export interface ColorBarcodeBin {
  t: number;
  r: number;
  g: number;
  b: number;
  luma: number;
}

export interface AudioEnvelope {
  hasAudio: boolean;
  sampleCount: number;
  rms: number[];
  peak: number[];
}

export interface ShotSegment {
  index: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  boundaryConfidence: number;
  isManualStart: boolean;
}

export interface ShotDurationBucket {
  id: string;
  label: string;
  minSec: number;
  maxSec: number;
  count: number;
  ratio: number;
}

export interface ShotMetrics {
  shotCount: number;
  asl: number;
  medianSl: number;
  minSl: number;
  maxSl: number;
  stdDevSl: number;
  cpm: number;
  histogram: ShotDurationBucket[];
}

export interface PacingPoint {
  t: number;
  cutsPerMin: number;
  rollingAsl: number;
  cutCount: number;
}

export interface AnalysisGroup {
  id: string;
  name: string;
  color?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface StorageDirInfo {
  id: string;
  path: string;
  isDefault: boolean;
  isPrimary: boolean;
  exists: boolean;
  analysisCount: number;
  createdAt: string;
}

export interface StorageDirsResponse {
  dirs: StorageDirInfo[];
  dbPath: string;
}

export interface AnalysisSummary {
  id: string;
  title: string;
  groupId: string | null;
  sourceType: AnalysisSourceType | 'browser-file';
  storageDir?: string | null;
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  totalFrames: number;
  shotCount: number;
  asl: number;
  cpm: number;
  coverTimestampSec: number;
  hasAudio: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StructureSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export type AnalysisDetail = AnalysisSummary & {
  videoPath: string;
  /** Frame presentation boundaries, including the end time, for timestamped media. */
  frameTimesSec?: number[];
  predictions: number[];
  config: CutDetectionConfig;
  manualEdits: ManualCutEdits;
  notes: Record<string, string>;
  structure: StructureSegment[];
  audio: AudioEnvelope;
  barcode: ColorBarcodeBin[];
  sprite: SpriteManifest;
};

export interface AnalysisJobPreview {
  coverUrl?: string;
  durationSec?: number;
  fps?: number;
  width?: number;
  height?: number;
  barcode?: ColorBarcodeBin[];
  spikes?: number[];
  cutsSoFar?: number;
}

export interface AnalysisJobEvent {
  jobId: string;
  stage: AnalysisJobStage;
  progress: number;
  message: string;
  messageKey?: string;
  params?: Record<string, string | number>;
  title?: string;
  queuePosition?: number;
  etaSec?: number;
  analysisId?: string;
  error?: string;
  errorCode?: string;
  warningCode?: 'WEB_ORIGINAL_COPY_QUOTA';
  createdAt?: string;
  updatedAt?: string;
  preview?: AnalysisJobPreview;
}

export interface ModelStatus {
  ready: boolean;
  path: string;
  sizeBytes?: number;
  downloading: boolean;
  progress?: number;
  error?: string;
}

export interface AnalysisDoc {
  title: string;
  config: CutDetectionConfig;
  manualEdits: ManualCutEdits;
  notes: Record<string, string>;
  structure: StructureSegment[];
}

export interface UpdateAnalysisPatch {
  title?: string;
  groupId?: string | null;
  config?: Partial<CutDetectionConfig>;
  manualEdits?: ManualCutEdits;
  notes?: Record<string, string>;
  structure?: StructureSegment[];
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  params?: Record<string, string | number>;
}
