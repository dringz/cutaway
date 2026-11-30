import { describe, expect, it } from 'vitest';
import { DEFAULT_CUT_CONFIG, EMPTY_MANUAL_EDITS } from '@shared/analytics';
import type { AnalysisDetail } from '@shared/types';
import { identifyFile, matchesSource, updateAnalysisDetail } from './storage';

describe('browser file identity', () => {
  it('matches renamed copies and rejects changes outside the first hashing chunk', async () => {
    const firstChunk = new Uint8Array(4 * 1024 * 1024).fill(16);
    const original = new File([firstChunk, 'tail'], 'original.mp4', { lastModified: 1 });
    const renamed = new File([firstChunk, 'tail'], 'renamed.mp4', { lastModified: 2 });
    const modified = new File([firstChunk, 'TAIL'], 'original.mp4', { lastModified: 1 });
    const identity = await identifyFile(original);

    expect(identity.name).toBe('original.mp4');
    expect(await matchesSource(renamed, identity)).toBe(true);
    expect(await matchesSource(modified, identity)).toBe(false);
  });

  it('honors cancellation before hashing a selected file', async () => {
    const file = new File(['video data'], 'trailer.mp4');
    const controller = new AbortController();
    controller.abort();
    await expect(identifyFile(file, controller.signal)).rejects.toHaveProperty('name', 'AbortError');
  });
});

describe('browser analysis edits', () => {
  it('updates the library metrics from the saved edits and retains analysis assets', () => {
    const original: AnalysisDetail = {
      id: 'analysis', title: 'Original', groupId: null, sourceType: 'upload', videoPath: 'trailer.mp4',
      durationSec: 2, fps: 10, width: 160, height: 90, totalFrames: 20, shotCount: 1, asl: 2, cpm: 0,
      coverTimestampSec: 0, hasAudio: false, createdAt: '2026-01-01', updatedAt: '2026-01-01',
      predictions: Array<number>(20).fill(0), config: DEFAULT_CUT_CONFIG, manualEdits: EMPTY_MANUAL_EDITS,
      notes: {}, structure: [], audio: { hasAudio: false, sampleCount: 0, rms: [], peak: [] }, barcode: [],
      sprite: { url: '', columns: 1, rows: 1, frameWidth: 160, frameHeight: 90, frameCount: 1, intervalSec: 2, fps: 0.5 },
    };
    const edited = updateAnalysisDetail(original, {
      title: '  Revised  ', groupId: '  group  ', config: { threshold: 0.4 },
      manualEdits: { addedFrames: [9.8, Number.NaN], removedFrames: [] },
      notes: { '0': 'Study this cut' },
      structure: [{ id: 'opening', startSec: 0, endSec: 3, text: 'Opening' }],
    });

    expect(edited).toMatchObject({
      title: 'Revised', groupId: 'group', shotCount: 2, asl: 1, cpm: 30,
      config: { ...DEFAULT_CUT_CONFIG, threshold: 0.4 },
      manualEdits: { addedFrames: [10], removedFrames: [] },
      notes: { '0': 'Study this cut' },
      structure: [{ id: 'opening', startSec: 0, endSec: 2, text: 'Opening' }],
    });
    expect(edited.sprite).toBe(original.sprite);
    expect(edited.predictions).toBe(original.predictions);
    expect(original.manualEdits).toEqual(EMPTY_MANUAL_EDITS);

    const frameTimesSec = Array.from({ length: 21 }, (_, frame) => 2 * (frame / 20) ** 3);
    const predictions = original.predictions.map((_, frame) => frame === 11 ? 0.9 : 0);
    const cutOptions = { config: { minShotSec: 0.8 } };
    expect(updateAnalysisDetail({ ...original, predictions }, cutOptions).shotCount).toBe(2);
    expect(updateAnalysisDetail({ ...original, predictions, frameTimesSec }, cutOptions).shotCount).toBe(1);
  });
});
