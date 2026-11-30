import type {
  CutDetectionConfig,
  ManualCutEdits,
  PacingPoint,
  ShotDurationBucket,
  ShotMetrics,
  ShotSegment,
  StructureSegment,
} from './types.js';

export const DEFAULT_CUT_CONFIG: CutDetectionConfig = {
  threshold: 0.5,
  minShotSec: 0.2,
  pacingWindowSec: 10,
};

export const EMPTY_MANUAL_EDITS: ManualCutEdits = {
  addedFrames: [],
  removedFrames: [],
};

const DURATION_BUCKET_DEFS: ReadonlyArray<{
  id: string;
  label: string;
  minSec: number;
  maxSec: number;
}> = [
  { id: 'lt-0.5', label: '<0.5s', minSec: 0, maxSec: 0.5 },
  { id: '0.5-1', label: '0.5–1s', minSec: 0.5, maxSec: 1 },
  { id: '1-2', label: '1–2s', minSec: 1, maxSec: 2 },
  { id: '2-4', label: '2–4s', minSec: 2, maxSec: 4 },
  { id: '4-plus', label: '4s+', minSec: 4, maxSec: Number.POSITIVE_INFINITY },
];

const REMOVED_FRAME_TOLERANCE = 2;
const FLOAT_EPSILON = 1e-9;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Finds contiguous runs where `probs[i] >= threshold` and selects the local peak frame
 * in each run. Ignores frames <= 0 and >= probs.length - 1.
 */
export function extractAutoCutFrames(probs: number[], threshold: number): number[] {
  const len = probs.length;
  if (len < 3) return [];

  const safeThreshold = Number.isFinite(threshold) ? threshold : DEFAULT_CUT_CONFIG.threshold;
  const cuts: number[] = [];

  let i = 0;
  while (i < len) {
    const val = probs[i];
    if (Number.isFinite(val) && val >= safeThreshold) {
      let peakIdx = i;
      let peakVal = val;
      i += 1;

      while (i < len) {
        const nextVal = probs[i];
        if (!Number.isFinite(nextVal) || nextVal < safeThreshold) {
          break;
        }
        if (nextVal > peakVal) {
          peakVal = nextVal;
          peakIdx = i;
        }
        i += 1;
      }

      if (peakIdx > 0 && peakIdx < len - 1) {
        cuts.push(peakIdx);
      }
    } else {
      i += 1;
    }
  }

  return cuts;
}

interface CandidateCut {
  frame: number;
  isManual: boolean;
  confidence: number;
}

export function frameAtTime(time: number, fps: number, times?: readonly number[]): number {
  if (!times || times.length < 2) return Math.round(time * fps);
  let low = 0;
  let high = times.length - 2;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (times[mid] <= time + 1e-7) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * Builds contiguous 1-based ShotSegment[] covering [0, totalFrames - 1].
 * - Merges auto cuts minus `removedFrames` within +/-2 frames, plus `addedFrames`.
 * - Enforces `config.minShotSec` for non-manual cuts (both from previous boundary and before video end).
 * - Manual added cuts are always preserved.
 */
export function buildShots(
  totalFrames: number,
  fps: number,
  probs: number[],
  config: CutDetectionConfig = DEFAULT_CUT_CONFIG,
  manualEdits: ManualCutEdits = EMPTY_MANUAL_EDITS,
  frameTimesSec?: readonly number[],
): ShotSegment[] {
  if (!Number.isFinite(totalFrames) || totalFrames <= 0 || !Number.isFinite(fps) || fps <= 0) {
    return [];
  }

  const safeTotalFrames = Math.max(1, Math.round(totalFrames));
  const timeAt = (frame: number) => frameTimesSec?.[frame] ?? frame / fps;
  if (safeTotalFrames === 1) {
    const frameDur = timeAt(1);
    return [
      {
        index: 1,
        startFrame: 0,
        endFrame: 0,
        startSec: 0,
        endSec: frameDur,
        durationSec: frameDur,
        boundaryConfidence: 1,
        isManualStart: false,
      },
    ];
  }

  const minShotSec = Number.isFinite(config.minShotSec) ? Math.max(0, config.minShotSec) : 0;

  const removedFrames = (manualEdits?.removedFrames ?? [])
    .filter((f) => Number.isFinite(f))
    .map((f) => Math.round(f));

  const addedFrameSet = new Set<number>();
  for (const f of manualEdits?.addedFrames ?? []) {
    if (!Number.isFinite(f)) continue;
    const frame = Math.round(f);
    if (frame >= 1 && frame <= safeTotalFrames - 1) {
      addedFrameSet.add(frame);
    }
  }

  const autoFrames = extractAutoCutFrames(probs, config.threshold).filter(
    (frame) =>
      frame >= 1 &&
      frame <= safeTotalFrames - 1 &&
      !removedFrames.some((r) => Math.abs(frame - r) <= REMOVED_FRAME_TOLERANCE),
  );

  const candidateMap = new Map<number, CandidateCut>();
  for (const frame of autoFrames) {
    candidateMap.set(frame, {
      frame,
      isManual: false,
      confidence: clamp01(probs[frame] ?? 0),
    });
  }

  for (const frame of addedFrameSet) {
    const modelProb = frame < probs.length ? probs[frame] : undefined;
    candidateMap.set(frame, {
      frame,
      isManual: true,
      confidence: modelProb !== undefined && Number.isFinite(modelProb) ? clamp01(modelProb) : 1,
    });
  }

  const sortedCandidates = Array.from(candidateMap.values()).sort((a, b) => a.frame - b.frame);

  const accepted: CandidateCut[] = [];
  let lastBoundaryFrame = 0;

  for (const cut of sortedCandidates) {
    if (cut.isManual) {
      accepted.push(cut);
      lastBoundaryFrame = cut.frame;
      continue;
    }

    const prevDurationSec = timeAt(cut.frame) - timeAt(lastBoundaryFrame);
    const remainingDurationSec = timeAt(safeTotalFrames) - timeAt(cut.frame);
    if (
      prevDurationSec + FLOAT_EPSILON >= minShotSec &&
      remainingDurationSec + FLOAT_EPSILON >= minShotSec
    ) {
      accepted.push(cut);
      lastBoundaryFrame = cut.frame;
    }
  }

  const boundaries: CandidateCut[] = [
    { frame: 0, isManual: false, confidence: 1 },
    ...accepted,
  ];

  const shots: ShotSegment[] = new Array(boundaries.length);
  for (let i = 0; i < boundaries.length; i += 1) {
    const startFrame = boundaries[i].frame;
    const endFrame = i + 1 < boundaries.length ? boundaries[i + 1].frame - 1 : safeTotalFrames - 1;
    const startSec = timeAt(startFrame);
    const endSec = timeAt(endFrame + 1);
    const durationSec = frameTimesSec ? endSec - startSec : (endFrame - startFrame + 1) / fps;

    shots[i] = {
      index: i + 1,
      startFrame,
      endFrame,
      startSec,
      endSec,
      durationSec,
      boundaryConfidence: boundaries[i].confidence,
      isManualStart: boundaries[i].isManual,
    };
  }

  return shots;
}

/**
 * Computes aggregate shot length statistics and 5-bucket duration histogram.
 */
export function computeShotMetrics(shots: ShotSegment[], durationSec: number): ShotMetrics {
  const counts = new Array<number>(DURATION_BUCKET_DEFS.length).fill(0);
  const shotCount = shots.length;

  if (shotCount === 0) {
    return {
      shotCount: 0,
      asl: 0,
      medianSl: 0,
      minSl: 0,
      maxSl: 0,
      stdDevSl: 0,
      cpm: 0,
      histogram: DURATION_BUCKET_DEFS.map((b) => ({
        ...b,
        count: 0,
        ratio: 0,
      })),
    };
  }

  const durations = new Array<number>(shotCount);
  let sum = 0;

  for (let i = 0; i < shotCount; i += 1) {
    const d = Math.max(0, shots[i].durationSec);
    durations[i] = d;
    sum += d;

    for (let b = 0; b < DURATION_BUCKET_DEFS.length; b += 1) {
      const def = DURATION_BUCKET_DEFS[b];
      if (d >= def.minSec && d < def.maxSec) {
        counts[b] += 1;
        break;
      }
    }
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const asl = sum / shotCount;
  const mid = Math.floor(shotCount / 2);
  const medianSl = shotCount % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const minSl = sorted[0];
  const maxSl = sorted[shotCount - 1];

  let sqDiffSum = 0;
  for (let i = 0; i < shotCount; i += 1) {
    const diff = durations[i] - asl;
    sqDiffSum += diff * diff;
  }
  const stdDevSl = Math.sqrt(sqDiffSum / shotCount);

  const effectiveDuration =
    Number.isFinite(durationSec) && durationSec > 0 ? durationSec : sum;
  const cutCount = Math.max(0, shotCount - 1);
  const cpm = effectiveDuration > 0 ? (cutCount / effectiveDuration) * 60 : 0;

  const histogram: ShotDurationBucket[] = DURATION_BUCKET_DEFS.map((def, idx) => ({
    ...def,
    count: counts[idx],
    ratio: counts[idx] / shotCount,
  }));

  return {
    shotCount,
    asl,
    medianSl,
    minSl,
    maxSl,
    stdDevSl,
    cpm,
    histogram,
  };
}

/**
 * Computes a sliding-window pacing curve (cuts/min and rolling ASL) centered at each sample `t`.
 * Uses edge-clamped effective window width (`Math.max(0.5, endW - startW)`) so boundaries
 * do not artificially drop.
 */
export function computePacingCurve(
  shots: ShotSegment[],
  durationSec: number,
  windowSec: number,
  sampleCount = 180,
): PacingPoint[] {
  if (
    !Number.isFinite(durationSec) ||
    durationSec <= 0 ||
    !Number.isFinite(sampleCount) ||
    sampleCount <= 0
  ) {
    return [];
  }

  const safeSamples = Math.max(1, Math.round(sampleCount));
  const safeWindow =
    Number.isFinite(windowSec) && windowSec > 0
      ? Math.max(0.5, windowSec)
      : DEFAULT_CUT_CONFIG.pacingWindowSec;
  const halfWindow = safeWindow / 2;

  const cutTimes: number[] = [];
  for (let i = 1; i < shots.length; i += 1) {
    cutTimes.push(shots[i].startSec);
  }
  cutTimes.sort((a, b) => a - b);

  const points: PacingPoint[] = new Array(safeSamples);
  const hasShots = shots.length > 0;
  let left = 0;
  let right = 0;

  for (let i = 0; i < safeSamples; i += 1) {
    const t = safeSamples === 1 ? durationSec / 2 : (i / (safeSamples - 1)) * durationSec;
    const startW = Math.max(0, t - halfWindow);
    const endW = Math.min(durationSec, t + halfWindow);
    const effectiveWindow = Math.max(0.5, endW - startW);

    while (left < cutTimes.length && cutTimes[left] < startW - FLOAT_EPSILON) {
      left += 1;
    }
    while (right < cutTimes.length && cutTimes[right] <= endW + FLOAT_EPSILON) {
      right += 1;
    }

    const cutCount = Math.max(0, right - left);
    const cutsPerMin = (cutCount / effectiveWindow) * 60;
    const rollingAsl = hasShots ? effectiveWindow / (cutCount + 1) : 0;

    points[i] = {
      t,
      cutsPerMin,
      rollingAsl,
      cutCount,
    };
  }

  return points;
}

/**
 * Formats seconds as `MM:SS.ff` (or `HH:MM:SS.ff` when >= 1 hour).
 */
export function formatTimecode(seconds: number, fps = 30): string {
  const safeSec = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const maxFramesPerSec = Math.max(1, Math.round(safeFps));

  let wholeSeconds = Math.floor(safeSec);
  const fractionalSec = safeSec - wholeSeconds;
  let frames = Math.floor(fractionalSec * safeFps + 1e-6);

  if (frames >= maxFramesPerSec) {
    wholeSeconds += 1;
    frames = 0;
  }

  const secs = wholeSeconds % 60;
  const totalMinutes = Math.floor(wholeSeconds / 60);
  const mins = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  const ff = String(frames).padStart(2, '0');

  if (hours > 0) {
    const hh = String(hours).padStart(2, '0');
    return `${hh}:${mm}:${ss}.${ff}`;
  }

  return `${mm}:${ss}.${ff}`;
}

/**
 * Formats shot duration or ASL as a compact second value, e.g. `2.14s`, `0.42s`.
 */
export function formatDuration(seconds: number): string {
  const safeSec = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return `${safeSec.toFixed(2)}s`;
}

export const MIN_STRUCTURE_SEGMENT_SEC = 0.05;

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Normalizes single-track structure segments so they are sorted chronologically,
 * clamped to `[0, durationSec]`, and strictly non-overlapping.
 */
export function normalizeStructureSegments(
  segments: readonly StructureSegment[],
  durationSec: number,
): StructureSegment[] {
  const maxDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (!Array.isArray(segments) || segments.length === 0 || maxDur <= 0) {
    return [];
  }

  const sanitized: StructureSegment[] = [];
  const seenIds = new Set<string>();

  for (const raw of segments) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : '';
    if (!id || seenIds.has(id)) continue;
    const rawStart = Number(raw.startSec);
    const rawEnd = Number(raw.endSec);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;

    const startSec = roundSec(Math.max(0, Math.min(maxDur, rawStart)));
    const endSec = roundSec(Math.max(0, Math.min(maxDur, rawEnd)));
    if (endSec - startSec < MIN_STRUCTURE_SEGMENT_SEC) continue;

    seenIds.add(id);
    sanitized.push({
      id,
      startSec,
      endSec,
      text: typeof raw.text === 'string' ? raw.text : '',
    });
  }

  sanitized.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const nonOverlapping: StructureSegment[] = [];
  let cursor = 0;
  for (const seg of sanitized) {
    const startSec = roundSec(Math.max(cursor, seg.startSec));
    const endSec = roundSec(Math.min(maxDur, seg.endSec));
    if (endSec - startSec < MIN_STRUCTURE_SEGMENT_SEC) {
      continue;
    }
    nonOverlapping.push({
      ...seg,
      startSec,
      endSec,
    });
    cursor = endSec;
  }

  return nonOverlapping;
}

/**
 * Binary-searches sorted non-overlapping structure segments for the segment active at `timeSec`.
 */
export function findStructureAtTime(
  segments: readonly StructureSegment[],
  timeSec: number,
): StructureSegment | null {
  if (segments.length === 0 || !Number.isFinite(timeSec)) return null;
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (timeSec < seg.startSec - 1e-4) {
      hi = mid - 1;
    } else if (timeSec >= seg.endSec - 1e-4) {
      lo = mid + 1;
    } else {
      return seg;
    }
  }
  return null;
}
