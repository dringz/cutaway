import { describe, expect, it } from 'vitest';
import type { AnalysisDoc, AnalysisSummary } from '@shared/types';
import {
  beginGesture,
  canRedo,
  canUndo,
  clearAnalysisHistory,
  commitDoc,
  createHistoryState,
  endGesture,
  peekRedo,
  peekUndo,
  recordDeleteAnalysis,
  redoHistory,
  undoHistory,
} from './history';

function makeDoc(overrides?: Partial<AnalysisDoc>): AnalysisDoc {
  return {
    title: 'Trailer A',
    config: {
      threshold: 0.5,
      minShotSec: 0.2,
      pacingWindowSec: 10,
      ...(overrides?.config ?? {}),
    },
    manualEdits: {
      addedFrames: overrides?.manualEdits?.addedFrames ?? [],
      removedFrames: overrides?.manualEdits?.removedFrames ?? [],
    },
    notes: { ...(overrides?.notes ?? {}) },
    structure: (overrides?.structure ?? []).map((s) => ({ ...s })),
    ...(overrides?.title !== undefined ? { title: overrides.title } : {}),
  };
}

function makeSummary(id: string, title: string): AnalysisSummary {
  return {
    id,
    title,
    groupId: null,
    sourceType: 'upload',
    durationSec: 120,
    fps: 24,
    width: 1920,
    height: 1080,
    totalFrames: 2880,
    shotCount: 40,
    asl: 3,
    cpm: 20,
    coverTimestampSec: 5,
    hasAudio: true,
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z',
  };
}

describe('history engine', () => {
  it('commits, undoes, and redoes doc changes cleanly', () => {
    let state = createHistoryState();
    const doc0 = makeDoc({ title: 'Initial' });
    const doc1 = makeDoc({ title: 'Renamed' });

    expect(canUndo(state, 'a1')).toBe(false);
    expect(canRedo(state, 'a1')).toBe(false);

    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: doc0,
      after: doc1,
      focusTime: 12.5,
      now: 1000,
    });

    expect(canUndo(state, 'a1')).toBe(true);
    expect(canRedo(state, 'a1')).toBe(false);
    expect(peekUndo(state, 'a1')?.labelKey).toBe('common:undoAction.rename');

    const undone = undoHistory(state, 'a1');
    state = undone.state;
    expect(undone.entry?.kind).toBe('doc');
    if (undone.entry?.kind === 'doc') {
      expect(undone.entry.before.title).toBe('Initial');
      expect(undone.entry.after.title).toBe('Renamed');
      expect(undone.entry.focusTime).toBe(12.5);
    }
    expect(canUndo(state, 'a1')).toBe(false);
    expect(canRedo(state, 'a1')).toBe(true);

    const redone = redoHistory(state, 'a1');
    state = redone.state;
    expect(redone.entry?.kind).toBe('doc');
    if (redone.entry?.kind === 'doc') {
      expect(redone.entry.after.title).toBe('Renamed');
    }
    expect(canUndo(state, 'a1')).toBe(true);
    expect(canRedo(state, 'a1')).toBe(false);
  });

  it('ignores no-op commits where before equals after', () => {
    let state = createHistoryState();
    const doc0 = makeDoc({ title: 'Same' });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: doc0,
      after: makeDoc({ title: 'Same' }),
    });
    expect(canUndo(state, 'a1')).toBe(false);
  });

  it('coalesces gesture drags into a single history entry with original before and final after', () => {
    let state = createHistoryState();
    const startDoc = makeDoc({ config: { threshold: 0.5, minShotSec: 0.2, pacingWindowSec: 10 } });

    state = beginGesture(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: startDoc,
      now: 1000,
    });

    const step1 = makeDoc({ config: { threshold: 0.55, minShotSec: 0.2, pacingWindowSec: 10 } });
    const step2 = makeDoc({ config: { threshold: 0.62, minShotSec: 0.2, pacingWindowSec: 10 } });
    const step3 = makeDoc({ config: { threshold: 0.75, minShotSec: 0.2, pacingWindowSec: 10 } });

    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: startDoc,
      after: step1,
      now: 1100,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: step1,
      after: step2,
      now: 1200,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: step2,
      after: step3,
      now: 1300,
    });
    state = endGesture(state);

    expect(state.perAnalysis['a1'].past).toHaveLength(1);
    const entry = state.perAnalysis['a1'].past[0];
    expect(entry.before.config.threshold).toBe(0.5);
    expect(entry.after.config.threshold).toBe(0.75);
  });

  it('drops a gesture entry if drag ends back at the starting value', () => {
    let state = createHistoryState();
    const startDoc = makeDoc({ config: { threshold: 0.5, minShotSec: 0.2, pacingWindowSec: 10 } });
    const midDoc = makeDoc({ config: { threshold: 0.7, minShotSec: 0.2, pacingWindowSec: 10 } });

    state = beginGesture(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: startDoc,
      now: 1000,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: startDoc,
      after: midDoc,
      now: 1100,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.threshold',
      before: midDoc,
      after: startDoc,
      now: 1200,
    });
    state = endGesture(state);

    expect(state.perAnalysis['a1'].past).toHaveLength(0);
    expect(canUndo(state, 'a1')).toBe(false);
  });

  it('merges consecutive commits with the same mergeKey within 1500ms and separates beyond 1500ms', () => {
    let state = createHistoryState();
    const d0 = makeDoc({ notes: {} });
    const d1 = makeDoc({ notes: { '1': 'H' } });
    const d2 = makeDoc({ notes: { '1': 'He' } });
    const d3 = makeDoc({ notes: { '1': 'Hello' } });
    const d4 = makeDoc({ notes: { '1': 'Hello!' } });

    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.editNote',
      before: d0,
      after: d1,
      mergeKey: 'note:1',
      now: 1000,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.editNote',
      before: d1,
      after: d2,
      mergeKey: 'note:1',
      now: 1800,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.editNote',
      before: d2,
      after: d3,
      mergeKey: 'note:1',
      now: 2900,
    });

    expect(state.perAnalysis['a1'].past).toHaveLength(1);
    expect(state.perAnalysis['a1'].past[0].before.notes).toEqual({});
    expect(state.perAnalysis['a1'].past[0].after.notes).toEqual({ '1': 'Hello' });

    // > 1500ms later starts a new entry
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.editNote',
      before: d3,
      after: d4,
      mergeKey: 'note:1',
      now: 5000,
    });

    expect(state.perAnalysis['a1'].past).toHaveLength(2);
    expect(state.perAnalysis['a1'].past[1].before.notes).toEqual({ '1': 'Hello' });
    expect(state.perAnalysis['a1'].past[1].after.notes).toEqual({ '1': 'Hello!' });
  });

  it('caps history at maxEntries (100 by default)', () => {
    let state = createHistoryState();
    let prev = makeDoc({ title: 'Title 0' });
    for (let i = 1; i <= 125; i += 1) {
      const next = makeDoc({ title: `Title ${i}` });
      state = commitDoc(state, {
        analysisId: 'a1',
        labelKey: 'common:undoAction.rename',
        before: prev,
        after: next,
        now: i * 1000,
      });
      prev = next;
    }

    expect(state.perAnalysis['a1'].past).toHaveLength(100);
    expect(state.perAnalysis['a1'].past[0].after.title).toBe('Title 26');
    expect(state.perAnalysis['a1'].past[99].after.title).toBe('Title 125');
  });

  it('clears future branch when a new commit is made after undo', () => {
    let state = createHistoryState();
    const d0 = makeDoc({ title: 'V0' });
    const d1 = makeDoc({ title: 'V1' });
    const d2 = makeDoc({ title: 'V2' });
    const d3 = makeDoc({ title: 'V3-branch' });

    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: d0,
      after: d1,
      now: 1000,
    });
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: d1,
      after: d2,
      now: 2000,
    });

    state = undoHistory(state, 'a1').state;
    expect(canRedo(state, 'a1')).toBe(true);

    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: d1,
      after: d3,
      now: 3000,
    });

    expect(canRedo(state, 'a1')).toBe(false);
    expect(state.perAnalysis['a1'].past).toHaveLength(2);
    expect(state.perAnalysis['a1'].past[1].after.title).toBe('V3-branch');
  });

  it('keeps per-analysis stacks isolated when switching analyses', () => {
    let state = createHistoryState();
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: makeDoc({ title: 'A1-old' }),
      after: makeDoc({ title: 'A1-new' }),
      now: 1000,
    });
    state = commitDoc(state, {
      analysisId: 'a2',
      labelKey: 'common:undoAction.rename',
      before: makeDoc({ title: 'A2-old' }),
      after: makeDoc({ title: 'A2-new' }),
      now: 2000,
    });

    const u1 = undoHistory(state, 'a1');
    state = u1.state;
    expect(u1.entry?.kind).toBe('doc');
    if (u1.entry?.kind === 'doc') {
      expect(u1.entry.analysisId).toBe('a1');
    }

    // a2 still has its own past entry untouched
    expect(canUndo(state, 'a1')).toBe(false);
    expect(canRedo(state, 'a1')).toBe(true);
    expect(canUndo(state, 'a2')).toBe(true);
    expect(canRedo(state, 'a2')).toBe(false);

    state = clearAnalysisHistory(state, 'a1');
    expect(canRedo(state, 'a1')).toBe(false);
    expect(canUndo(state, 'a2')).toBe(true);
  });

  it('orders undo and redo cleanly across doc edits and delete-analysis entries', () => {
    let state = createHistoryState();

    // seq 1: edit A1
    state = commitDoc(state, {
      analysisId: 'a1',
      labelKey: 'common:undoAction.rename',
      before: makeDoc({ title: 'A1' }),
      after: makeDoc({ title: 'A1 Edited' }),
      now: 1000,
    });

    // seq 2: delete A2
    state = recordDeleteAnalysis(state, {
      analysisId: 'a2',
      title: 'Trailer B',
      summary: makeSummary('a2', 'Trailer B'),
      now: 2000,
    });

    // Next undo while viewing a1 should undo the delete (seq 2 > seq 1)
    expect(peekUndo(state, 'a1')?.kind).toBe('delete-analysis');
    const firstUndo = undoHistory(state, 'a1');
    state = firstUndo.state;
    expect(firstUndo.entry?.kind).toBe('delete-analysis');
    if (firstUndo.entry?.kind === 'delete-analysis') {
      expect(firstUndo.entry.analysisId).toBe('a2');
      expect(firstUndo.entry.labelKey).toBe('common:undoAction.deleteAnalysis');
      expect(firstUndo.entry.labelParams).toEqual({ title: 'Trailer B' });
    }

    // Second undo should undo the doc edit on a1 (seq 1)
    const secondUndo = undoHistory(state, 'a1');
    state = secondUndo.state;
    expect(secondUndo.entry?.kind).toBe('doc');

    // Now redo replays in forward chronological order: seq 1 (doc) FIRST, then seq 2 (delete)
    expect(peekRedo(state, 'a1')?.kind).toBe('doc');
    const firstRedo = redoHistory(state, 'a1');
    state = firstRedo.state;
    expect(firstRedo.entry?.kind).toBe('doc');

    expect(peekRedo(state, 'a1')?.kind).toBe('delete-analysis');
    const secondRedo = redoHistory(state, 'a1');
    state = secondRedo.state;
    expect(secondRedo.entry?.kind).toBe('delete-analysis');
  });

  it('supports undoing delete-analysis even when activeAnalysisId is null', () => {
    let state = createHistoryState();
    state = recordDeleteAnalysis(state, {
      analysisId: 'only-one',
      title: 'Solo Trailer',
      summary: makeSummary('only-one', 'Solo Trailer'),
      now: 1000,
    });

    expect(canUndo(state, null)).toBe(true);
    const undone = undoHistory(state, null);
    state = undone.state;
    expect(undone.entry?.kind).toBe('delete-analysis');
    expect(canUndo(state, null)).toBe(false);
    expect(canRedo(state, null)).toBe(true);

    const redone = redoHistory(state, null);
    expect(redone.entry?.kind).toBe('delete-analysis');
  });
});
