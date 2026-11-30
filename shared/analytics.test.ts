import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
  buildShots,
  computePacingCurve,
  computeShotMetrics,
  extractAutoCutFrames,
  frameAtTime,
  formatDuration,
  formatTimecode,
} from './analytics.js';
import type { CutDetectionConfig, ManualCutEdits } from './types.js';

describe('extractAutoCutFrames', () => {
  it('returns empty array for too-short or below-threshold sequences', () => {
    expect(extractAutoCutFrames([], 0.5)).toEqual([]);
    expect(extractAutoCutFrames([0.9], 0.5)).toEqual([]);
    expect(extractAutoCutFrames([0.9, 0.9], 0.5)).toEqual([]);
    expect(extractAutoCutFrames([0.1, 0.2, 0.49, 0.3, 0.1], 0.5)).toEqual([]);
  });

  it('picks local peak frame in each contiguous run above threshold', () => {
    const probs = [0.05, 0.1, 0.55, 0.88, 0.62, 0.1, 0.5, 0.92, 0.92, 0.3, 0.05];
    expect(extractAutoCutFrames(probs, 0.5)).toEqual([3, 7]);
  });

  it('ignores peaks at frame 0 and last frame', () => {
    const probs = [0.95, 0.6, 0.1, 0.8, 0.1, 0.6, 0.99];
    // Run [0,1] peaks at 0 -> ignored; run [3] peaks at 3 -> kept; run [5,6] peaks at 6 -> ignored
    expect(extractAutoCutFrames(probs, 0.5)).toEqual([3]);
  });

  it('handles NaN / non-finite entries safely without breaking runs', () => {
    const probs = [0.1, Number.NaN, 0.7, 0.9, 0.2, Number.POSITIVE_INFINITY, 0.1];
    expect(extractAutoCutFrames(probs, 0.5)).toEqual([3]);
  });

  it('responds dynamically to threshold changes', () => {
    const probs = [0.0, 0.1, 0.35, 0.1, 0.75, 0.1, 0.95, 0.0];
    expect(extractAutoCutFrames(probs, 0.8)).toEqual([6]);
    expect(extractAutoCutFrames(probs, 0.5)).toEqual([4, 6]);
    expect(extractAutoCutFrames(probs, 0.3)).toEqual([2, 4, 6]);
  });
});

describe('buildShots', () => {
  it('uses presentation timestamps for variable-rate shot boundaries and seeking', () => {
    const times = [0, 0.05, 0.15, 0.4, 0.6];
    const shots = buildShots(4, 10, [0, 0, 0.95, 0], { ...DEFAULT_CUT_CONFIG, minShotSec: 0 }, EMPTY_MANUAL_EDITS, times);
    expect(shots.map(shot => [shot.startSec, shot.endSec])).toEqual([[0, 0.15], [0.15, 0.6]]);
    expect([0, 0.149, 0.15, 0.399, 0.4, 0.6].map(time => frameAtTime(time, 10, times))).toEqual([0, 1, 2, 2, 3, 3]);
    expect(frameAtTime(0.19, 10)).toBe(2);
  });

  it('returns empty array for invalid frame count or fps', () => {
    expect(buildShots(0, 30, [])).toEqual([]);
    expect(buildShots(-10, 30, [])).toEqual([]);
    expect(buildShots(100, 0, [])).toEqual([]);
    expect(buildShots(100, -24, [])).toEqual([]);
  });

  it('handles single-frame video', () => {
    const shots = buildShots(1, 25, [0.1]);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toEqual({
      index: 1,
      startFrame: 0,
      endFrame: 0,
      startSec: 0,
      endSec: 1 / 25,
      durationSec: 1 / 25,
      boundaryConfidence: 1,
      isManualStart: false,
    });
  });

  it('builds contiguous 1-based shots covering [0, totalFrames - 1]', () => {
    const totalFrames = 300; // 10s @ 30fps
    const probs = new Array<number>(totalFrames).fill(0.02);
    probs[60] = 0.85; // 2.0s
    probs[150] = 0.92; // 5.0s
    probs[240] = 0.78; // 8.0s

    const shots = buildShots(totalFrames, 30, probs, DEFAULT_CUT_CONFIG, EMPTY_MANUAL_EDITS);

    expect(shots).toHaveLength(4);
    expect(shots.map((s) => s.index)).toEqual([1, 2, 3, 4]);
    expect(shots[0]).toMatchObject({
      startFrame: 0,
      endFrame: 59,
      startSec: 0,
      endSec: 2,
      durationSec: 2,
      boundaryConfidence: 1,
      isManualStart: false,
    });
    expect(shots[1]).toMatchObject({
      startFrame: 60,
      endFrame: 149,
      startSec: 2,
      endSec: 5,
      durationSec: 3,
      boundaryConfidence: 0.85,
      isManualStart: false,
    });
    expect(shots[2]).toMatchObject({
      startFrame: 150,
      endFrame: 239,
      startSec: 5,
      endSec: 8,
      durationSec: 3,
      boundaryConfidence: 0.92,
      isManualStart: false,
    });
    expect(shots[3]).toMatchObject({
      startFrame: 240,
      endFrame: 299,
      startSec: 8,
      endSec: 10,
      durationSec: 2,
      boundaryConfidence: 0.78,
      isManualStart: false,
    });
  });

  it('removes auto cuts within +/-2 frames of removedFrames', () => {
    const totalFrames = 300;
    const probs = new Array<number>(totalFrames).fill(0.01);
    probs[60] = 0.9;
    probs[150] = 0.9;
    probs[240] = 0.9;

    const edits: ManualCutEdits = {
      addedFrames: [],
      removedFrames: [58, 152, 237], // 58 within -2 of 60, 152 within +2 of 150, 237 is 3 away from 240 (kept)
    };

    const shots = buildShots(totalFrames, 30, probs, DEFAULT_CUT_CONFIG, edits);
    expect(shots.map((s) => s.startFrame)).toEqual([0, 240]);
  });

  it('merges addedFrames and marks them as manual starts', () => {
    const totalFrames = 300;
    const probs = new Array<number>(totalFrames).fill(0.05);
    probs[90] = 0.85;
    probs[180] = 0.22;

    const edits: ManualCutEdits = {
      addedFrames: [180, 0, 300, 90], // 0 and 300 out of interior range; 90 duplicates auto cut -> becomes manual
      removedFrames: [],
    };

    const shots = buildShots(totalFrames, 30, probs, DEFAULT_CUT_CONFIG, edits);
    expect(shots.map((s) => s.startFrame)).toEqual([0, 90, 180]);
    expect(shots[0].isManualStart).toBe(false);
    expect(shots[1].isManualStart).toBe(true);
    expect(shots[1].boundaryConfidence).toBeCloseTo(0.85);
    expect(shots[2].isManualStart).toBe(true);
    expect(shots[2].boundaryConfidence).toBeCloseTo(0.22);
  });

  it('enforces minShotSec for auto cuts (both leading and trailing) while preserving manual cuts', () => {
    const totalFrames = 300; // 10s @ 30fps
    const probs = new Array<number>(totalFrames).fill(0.01);
    probs[10] = 0.9; // 0.33s from start -> filtered when minShotSec = 0.5
    probs[60] = 0.9; // 2.0s -> kept
    probs[70] = 0.9; // 0.33s after 60 -> filtered when minShotSec = 0.5
    probs[290] = 0.9; // 0.33s before end -> filtered when minShotSec = 0.5

    const config: CutDetectionConfig = {
      threshold: 0.5,
      minShotSec: 0.5,
      pacingWindowSec: 10,
    };
    const edits: ManualCutEdits = {
      addedFrames: [65], // 0.167s after 60 -> manual cut MUST be kept despite minShotSec
      removedFrames: [],
    };

    const shots = buildShots(totalFrames, 30, probs, config, edits);
    expect(shots.map((s) => s.startFrame)).toEqual([0, 60, 65]);
    expect(shots[1].isManualStart).toBe(false);
    expect(shots[2].isManualStart).toBe(true);
  });
});

describe('computeShotMetrics', () => {
  it('returns zeroed metrics and 5 empty buckets for empty shot list', () => {
    const metrics = computeShotMetrics([], 60);
    expect(metrics.shotCount).toBe(0);
    expect(metrics.asl).toBe(0);
    expect(metrics.medianSl).toBe(0);
    expect(metrics.minSl).toBe(0);
    expect(metrics.maxSl).toBe(0);
    expect(metrics.stdDevSl).toBe(0);
    expect(metrics.cpm).toBe(0);
    expect(metrics.histogram).toHaveLength(5);
    expect(metrics.histogram.map((b) => b.label)).toEqual([
      '<0.5s',
      '0.5–1s',
      '1–2s',
      '2–4s',
      '4s+',
    ]);
    expect(metrics.histogram.every((b) => b.count === 0 && b.ratio === 0)).toBe(true);
  });

  it('computes exact ASL, median, min, max, stdDev, CPM, and histogram buckets', () => {
    // 5 shots with durations: 0.4, 0.8, 1.5, 2.5, 4.8 (sum = 10.0s, 4 cuts)
    const durations = [0.4, 0.8, 1.5, 2.5, 4.8];
    let t = 0;
    const shots = durations.map((d, i) => {
      const startSec = t;
      const endSec = t + d;
      t = endSec;
      return {
        index: i + 1,
        startFrame: Math.round(startSec * 30),
        endFrame: Math.round(endSec * 30) - 1,
        startSec,
        endSec,
        durationSec: d,
        boundaryConfidence: 0.9,
        isManualStart: false,
      };
    });

    const metrics = computeShotMetrics(shots, 10);

    expect(metrics.shotCount).toBe(5);
    expect(metrics.asl).toBeCloseTo(2.0, 6);
    expect(metrics.medianSl).toBeCloseTo(1.5, 6);
    expect(metrics.minSl).toBeCloseTo(0.4, 6);
    expect(metrics.maxSl).toBeCloseTo(4.8, 6);
    // Variance = ((1.6^2 + 1.2^2 + 0.5^2 + 0.5^2 + 2.8^2) / 5) = (2.56 + 1.44 + 0.25 + 0.25 + 7.84)/5 = 12.34/5 = 2.468
    expect(metrics.stdDevSl).toBeCloseTo(Math.sqrt(2.468), 6);
    // 4 cuts in 10s = 24 cuts/min
    expect(metrics.cpm).toBeCloseTo(24, 6);

    expect(metrics.histogram.map((b) => b.count)).toEqual([1, 1, 1, 1, 1]);
    expect(metrics.histogram.map((b) => b.ratio)).toEqual([0.2, 0.2, 0.2, 0.2, 0.2]);
  });

  it('computes median correctly for even shot count and 0 CPM for single shot', () => {
    const singleShot = buildShots(300, 30, new Array(300).fill(0));
    const singleMetrics = computeShotMetrics(singleShot, 10);
    expect(singleMetrics.shotCount).toBe(1);
    expect(singleMetrics.cpm).toBe(0);
    expect(singleMetrics.asl).toBeCloseTo(10, 6);
    expect(singleMetrics.stdDevSl).toBe(0);

    // 4 shots: durations 1, 2, 4, 5 -> median = (2 + 4) / 2 = 3
    const probs = new Array<number>(360).fill(0);
    probs[30] = 0.9; // 1s
    probs[90] = 0.9; // +2s = 3s
    probs[210] = 0.9; // +4s = 7s; remaining = 5s
    const fourShots = buildShots(360, 30, probs);
    const evenMetrics = computeShotMetrics(fourShots, 12);
    expect(evenMetrics.medianSl).toBeCloseTo(3, 6);
    expect(evenMetrics.cpm).toBeCloseTo(15, 6); // 3 cuts in 12s = 15 cpm
  });
});

describe('computePacingCurve', () => {
  it('returns empty array for invalid duration or sampleCount', () => {
    expect(computePacingCurve([], 0, 10, 50)).toEqual([]);
    expect(computePacingCurve([], 10, 10, 0)).toEqual([]);
  });

  it('maintains steady CPM at boundaries using edge-clamped effectiveWindow', () => {
    // 30s video with cuts every 1.0s (at t = 1, 2, ..., 29) -> steady ~60 cpm
    const fps = 30;
    const totalFrames = 30 * fps;
    const probs = new Array<number>(totalFrames).fill(0);
    for (let sec = 1; sec < 30; sec += 1) {
      probs[sec * fps] = 0.95;
    }
    const shots = buildShots(totalFrames, fps, probs);
    const curve = computePacingCurve(shots, 30, 10, 31); // t = 0, 1, 2, ..., 30

    expect(curve).toHaveLength(31);
    expect(curve[0].t).toBeCloseTo(0);
    expect(curve[30].t).toBeCloseTo(30);

    // At t = 0, window is [0, 5] -> effectiveWindow = 5s, cuts at 1,2,3,4,5 (5 cuts) -> 60 cpm!
    expect(curve[0].cutCount).toBe(5);
    expect(curve[0].cutsPerMin).toBeCloseTo(60, 5);

    // At t = 15, window is [10, 20] -> effectiveWindow = 10s, cuts at 10..20 (11 cuts) -> 66 cpm
    expect(curve[15].cutsPerMin).toBeGreaterThanOrEqual(60);

    // At t = 30, window is [25, 30] -> effectiveWindow = 5s, cuts at 25,26,27,28,29 (5 cuts) -> 60 cpm!
    expect(curve[30].cutCount).toBe(5);
    expect(curve[30].cutsPerMin).toBeCloseTo(60, 5);
  });

  it('reflects pacing surge from slow intro to fast climax', () => {
    // 20s video: no cuts in [0, 10s), cuts every 0.5s in [10s, 20s)
    const fps = 30;
    const totalFrames = 20 * fps;
    const probs = new Array<number>(totalFrames).fill(0);
    for (let f = 10 * fps; f < totalFrames; f += 15) {
      probs[f] = 0.9;
    }
    const shots = buildShots(totalFrames, fps, probs);
    const curve = computePacingCurve(shots, 20, 6, 21); // t = 0..20

    const introPoint = curve[2]; // t = 2s, window [0, 5] -> 0 cuts
    const climaxPoint = curve[15]; // t = 15s, window [12, 18] -> ~13 cuts

    expect(introPoint.cutCount).toBe(0);
    expect(introPoint.cutsPerMin).toBe(0);
    expect(introPoint.rollingAsl).toBeGreaterThan(climaxPoint.rollingAsl);
    expect(climaxPoint.cutsPerMin).toBeGreaterThan(100);
  });
});

describe('formatTimecode and formatDuration', () => {
  it('formats MM:SS.ff and HH:MM:SS.ff accurately', () => {
    expect(formatTimecode(0, 30)).toBe('00:00.00');
    expect(formatTimecode(-3.2, 30)).toBe('00:00.00');
    expect(formatTimecode(Number.NaN, 30)).toBe('00:00.00');
    expect(formatTimecode(1.5, 30)).toBe('00:01.15');
    expect(formatTimecode(65.5, 24)).toBe('01:05.12');
    expect(formatTimecode(3661.25, 24)).toBe('01:01:01.06');
    expect(formatTimecode(59 / 30, 30)).toBe('00:01.29');
    expect(formatTimecode(60 / 30, 30)).toBe('00:02.00');
  });

  it('handles frame rollover cleanly without producing frame == fps', () => {
    expect(formatTimecode(0.99999999, 30)).toBe('00:01.00');
    expect(formatTimecode(59.99999999, 30)).toBe('01:00.00');
  });

  it('formats durations consistently', () => {
    expect(formatDuration(2.143)).toBe('2.14s');
    expect(formatDuration(0.42)).toBe('0.42s');
    expect(formatDuration(0)).toBe('0.00s');
    expect(formatDuration(-1)).toBe('0.00s');
    expect(formatDuration(Number.NaN)).toBe('0.00s');
  });
});
