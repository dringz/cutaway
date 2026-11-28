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
  | 'error';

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

export interface AnalysisSummary {
  id: string;
  title: string;
  sourceType: AnalysisSourceType;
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

export type AnalysisDetail = AnalysisSummary & {
  videoPath: string;
  predictions: number[];
  config: CutDetectionConfig;
  manualEdits: ManualCutEdits;
  notes: Record<string, string>;
  audio: AudioEnvelope;
  barcode: ColorBarcodeBin[];
  sprite: SpriteManifest;
};

export interface AnalysisJobEvent {
  jobId: string;
  stage: AnalysisJobStage;
  progress: number;
  message: string;
  analysisId?: string;
  error?: string;
}

export interface ModelStatus {
  ready: boolean;
  path: string;
  sizeBytes?: number;
  downloading: boolean;
  progress?: number;
  error?: string;
}

export interface UpdateAnalysisPatch {
  title?: string;
  config?: Partial<CutDetectionConfig>;
  manualEdits?: ManualCutEdits;
  notes?: Record<string, string>;
}
