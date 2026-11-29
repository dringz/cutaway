import type { AnalysisDoc, AnalysisSummary, StructureSegment } from '@shared/types';

export const DEFAULT_MAX_HISTORY = 100;
export const DEFAULT_MERGE_WINDOW_MS = 1500;

export interface DocHistoryEntry {
  kind: 'doc';
  analysisId: string;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  before: AnalysisDoc;
  after: AnalysisDoc;
  mergeKey?: string;
  focusTime?: number;
  ts: number;
  seq: number;
}

export interface DeleteAnalysisHistoryEntry {
  kind: 'delete-analysis';
  analysisId: string;
  title: string;
  summary: AnalysisSummary;
  labelKey: 'common:undoAction.deleteAnalysis';
  labelParams: { title: string };
  ts: number;
  seq: number;
}

export type HistoryEntry = DocHistoryEntry | DeleteAnalysisHistoryEntry;

export interface HistoryStack<T> {
  past: T[];
  future: T[];
}

export interface ActiveGesture {
  analysisId: string;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  before: AnalysisDoc;
  focusTime?: number;
  startedAt: number;
  hasMutated: boolean;
}

export interface HistoryState {
  perAnalysis: Record<string, HistoryStack<DocHistoryEntry>>;
  library: HistoryStack<DeleteAnalysisHistoryEntry>;
  activeGesture: ActiveGesture | null;
  nextSeq: number;
  maxEntries: number;
}

export interface BeginGestureInput {
  analysisId: string;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  before: AnalysisDoc;
  focusTime?: number;
  now?: number;
}

export interface CommitDocInput {
  analysisId: string;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  before: AnalysisDoc;
  after: AnalysisDoc;
  mergeKey?: string;
  focusTime?: number;
  now?: number;
  mergeWindowMs?: number;
}

export interface RecordDeleteAnalysisInput {
  analysisId: string;
  title: string;
  summary: AnalysisSummary;
  now?: number;
}

export function cloneAnalysisDoc(doc: AnalysisDoc): AnalysisDoc {
  return {
    title: doc.title,
    config: {
      threshold: doc.config.threshold,
      minShotSec: doc.config.minShotSec,
      pacingWindowSec: doc.config.pacingWindowSec,
    },
    manualEdits: {
      addedFrames: [...doc.manualEdits.addedFrames],
      removedFrames: [...doc.manualEdits.removedFrames],
    },
    notes: { ...doc.notes },
    structure: (doc.structure ?? []).map((seg) => ({
      id: seg.id,
      startSec: seg.startSec,
      endSec: seg.endSec,
      text: seg.text,
    })),
  };
}

function areStructureSegmentsEqual(
  a: readonly StructureSegment[],
  b: readonly StructureSegment[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].id !== b[i].id ||
      a[i].startSec !== b[i].startSec ||
      a[i].endSec !== b[i].endSec ||
      a[i].text !== b[i].text
    ) {
      return false;
    }
  }
  return true;
}

function areNumberArraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areNotesEqual(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export function areDocsEqual(a: AnalysisDoc, b: AnalysisDoc): boolean {
  return (
    a.title === b.title &&
    a.config.threshold === b.config.threshold &&
    a.config.minShotSec === b.config.minShotSec &&
    a.config.pacingWindowSec === b.config.pacingWindowSec &&
    areNumberArraysEqual(a.manualEdits.addedFrames, b.manualEdits.addedFrames) &&
    areNumberArraysEqual(a.manualEdits.removedFrames, b.manualEdits.removedFrames) &&
    areNotesEqual(a.notes, b.notes) &&
    areStructureSegmentsEqual(a.structure ?? [], b.structure ?? [])
  );
}

export function createHistoryState(maxEntries = DEFAULT_MAX_HISTORY): HistoryState {
  return {
    perAnalysis: {},
    library: { past: [], future: [] },
    activeGesture: null,
    nextSeq: 1,
    maxEntries: Math.max(1, maxEntries),
  };
}

function trimPast<T>(past: T[], maxEntries: number): T[] {
  if (past.length <= maxEntries) return past;
  return past.slice(past.length - maxEntries);
}

function getAnalysisStack(
  state: HistoryState,
  analysisId: string,
): HistoryStack<DocHistoryEntry> {
  return state.perAnalysis[analysisId] ?? { past: [], future: [] };
}

export function beginGesture(state: HistoryState, input: BeginGestureInput): HistoryState {
  const baseState = state.activeGesture ? endGesture(state) : state;
  return {
    ...baseState,
    activeGesture: {
      analysisId: input.analysisId,
      labelKey: input.labelKey,
      labelParams: input.labelParams ? { ...input.labelParams } : undefined,
      before: cloneAnalysisDoc(input.before),
      focusTime: input.focusTime,
      startedAt: input.now ?? Date.now(),
      hasMutated: false,
    },
  };
}

export function endGesture(state: HistoryState): HistoryState {
  const gesture = state.activeGesture;
  if (!gesture) return state;

  if (!gesture.hasMutated) {
    return {
      ...state,
      activeGesture: null,
    };
  }

  // If the gesture ended back at its exact starting state, drop the no-op entry
  const stack = getAnalysisStack(state, gesture.analysisId);
  const top = stack.past[stack.past.length - 1];
  if (top && areDocsEqual(top.before, top.after)) {
    return {
      ...state,
      perAnalysis: {
        ...state.perAnalysis,
        [gesture.analysisId]: {
          ...stack,
          past: stack.past.slice(0, -1),
        },
      },
      activeGesture: null,
    };
  }

  return {
    ...state,
    activeGesture: null,
  };
}

export function commitDoc(state: HistoryState, input: CommitDocInput): HistoryState {
  const now = input.now ?? Date.now();
  const mergeWindowMs = input.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS;

  // Close an orphaned gesture belonging to a different analysis
  const workingState =
    state.activeGesture && state.activeGesture.analysisId !== input.analysisId
      ? endGesture(state)
      : state;

  const stack = getAnalysisStack(workingState, input.analysisId);
  const gesture = workingState.activeGesture;

  // Active gesture path: coalesce all mutations into a single entry
  if (gesture && gesture.analysisId === input.analysisId) {
    const afterClone = cloneAnalysisDoc(input.after);
    if (!gesture.hasMutated) {
      if (areDocsEqual(gesture.before, afterClone)) {
        return workingState;
      }
      const entry: DocHistoryEntry = {
        kind: 'doc',
        analysisId: input.analysisId,
        labelKey: gesture.labelKey || input.labelKey,
        labelParams: input.labelParams ?? gesture.labelParams,
        before: cloneAnalysisDoc(gesture.before),
        after: afterClone,
        focusTime: input.focusTime ?? gesture.focusTime,
        ts: now,
        seq: workingState.nextSeq,
      };
      const nextPast = trimPast([...stack.past, entry], workingState.maxEntries);
      return {
        ...workingState,
        perAnalysis: {
          ...workingState.perAnalysis,
          [input.analysisId]: {
            past: nextPast,
            future: [],
          },
        },
        library: {
          ...workingState.library,
          future: [],
        },
        activeGesture: {
          ...gesture,
          hasMutated: true,
        },
        nextSeq: workingState.nextSeq + 1,
      };
    }

    // Gesture already pushed an entry: update the top entry in place
    if (stack.past.length > 0) {
      const top = stack.past[stack.past.length - 1];
      const updatedTop: DocHistoryEntry = {
        ...top,
        after: afterClone,
        labelParams: input.labelParams ?? top.labelParams,
        focusTime: input.focusTime ?? top.focusTime,
        ts: now,
      };
      return {
        ...workingState,
        perAnalysis: {
          ...workingState.perAnalysis,
          [input.analysisId]: {
            past: [...stack.past.slice(0, -1), updatedTop],
            future: [],
          },
        },
      };
    }
  }

  const beforeClone = cloneAnalysisDoc(input.before);
  const afterClone = cloneAnalysisDoc(input.after);
  if (areDocsEqual(beforeClone, afterClone)) {
    return workingState;
  }

  // Time-window merge path (e.g. shot note typing within 1.5s)
  const prevTop = stack.past[stack.past.length - 1];
  const latestLibraryPast = workingState.library.past[workingState.library.past.length - 1];
  const hasNewerLibraryEntry =
    latestLibraryPast !== undefined &&
    prevTop !== undefined &&
    latestLibraryPast.seq > prevTop.seq;

  if (
    input.mergeKey &&
    prevTop &&
    prevTop.mergeKey === input.mergeKey &&
    !hasNewerLibraryEntry &&
    now - prevTop.ts <= mergeWindowMs
  ) {
    const mergedEntry: DocHistoryEntry = {
      ...prevTop,
      after: afterClone,
      labelParams: input.labelParams ?? prevTop.labelParams,
      focusTime: input.focusTime ?? prevTop.focusTime,
      ts: now,
    };
    return {
      ...workingState,
      perAnalysis: {
        ...workingState.perAnalysis,
        [input.analysisId]: {
          past: [...stack.past.slice(0, -1), mergedEntry],
          future: [],
        },
      },
      library: {
        ...workingState.library,
        future: [],
      },
    };
  }

  const entry: DocHistoryEntry = {
    kind: 'doc',
    analysisId: input.analysisId,
    labelKey: input.labelKey,
    labelParams: input.labelParams ? { ...input.labelParams } : undefined,
    before: beforeClone,
    after: afterClone,
    mergeKey: input.mergeKey,
    focusTime: input.focusTime,
    ts: now,
    seq: workingState.nextSeq,
  };

  const nextPast = trimPast([...stack.past, entry], workingState.maxEntries);

  return {
    ...workingState,
    perAnalysis: {
      ...workingState.perAnalysis,
      [input.analysisId]: {
        past: nextPast,
        future: [],
      },
    },
    library: {
      ...workingState.library,
      future: [],
    },
    nextSeq: workingState.nextSeq + 1,
  };
}

export function recordDeleteAnalysis(
  state: HistoryState,
  input: RecordDeleteAnalysisInput,
): HistoryState {
  const workingState = state.activeGesture ? endGesture(state) : state;
  const entry: DeleteAnalysisHistoryEntry = {
    kind: 'delete-analysis',
    analysisId: input.analysisId,
    title: input.title,
    summary: { ...input.summary },
    labelKey: 'common:undoAction.deleteAnalysis',
    labelParams: { title: input.title },
    ts: input.now ?? Date.now(),
    seq: workingState.nextSeq,
  };

  const nextLibraryPast = trimPast([...workingState.library.past, entry], workingState.maxEntries);

  return {
    ...workingState,
    library: {
      past: nextLibraryPast,
      future: [],
    },
    nextSeq: workingState.nextSeq + 1,
  };
}

/**
 * Resolves the next undoable entry across the active analysis stack and the
 * global library stack by choosing whichever top entry has the higher `seq`.
 */
export function peekUndo(state: HistoryState, activeAnalysisId: string | null): HistoryEntry | null {
  const docPast = activeAnalysisId ? (state.perAnalysis[activeAnalysisId]?.past ?? []) : [];
  const docTop = docPast[docPast.length - 1] ?? null;
  const libTop = state.library.past[state.library.past.length - 1] ?? null;

  if (docTop && libTop) {
    return docTop.seq >= libTop.seq ? docTop : libTop;
  }
  return docTop ?? libTop;
}

/**
 * Resolves the next redoable entry across the active analysis stack and the
 * global library stack. Future entries replay in forward chronological order,
 * so the entry with the smaller `seq` goes first.
 */
export function peekRedo(state: HistoryState, activeAnalysisId: string | null): HistoryEntry | null {
  const docFuture = activeAnalysisId ? (state.perAnalysis[activeAnalysisId]?.future ?? []) : [];
  const docTop = docFuture[docFuture.length - 1] ?? null;
  const libTop = state.library.future[state.library.future.length - 1] ?? null;

  if (docTop && libTop) {
    return docTop.seq <= libTop.seq ? docTop : libTop;
  }
  return docTop ?? libTop;
}

export function canUndo(state: HistoryState, activeAnalysisId: string | null): boolean {
  return peekUndo(state, activeAnalysisId) !== null;
}

export function canRedo(state: HistoryState, activeAnalysisId: string | null): boolean {
  return peekRedo(state, activeAnalysisId) !== null;
}

export function undoHistory(
  state: HistoryState,
  activeAnalysisId: string | null,
): { state: HistoryState; entry: HistoryEntry | null } {
  const workingState = state.activeGesture ? endGesture(state) : state;
  const target = peekUndo(workingState, activeAnalysisId);
  if (!target) {
    return { state: workingState, entry: null };
  }

  if (target.kind === 'delete-analysis') {
    const nextPast = workingState.library.past.slice(0, -1);
    const nextFuture = [...workingState.library.future, target];
    return {
      state: {
        ...workingState,
        library: {
          past: nextPast,
          future: nextFuture,
        },
      },
      entry: target,
    };
  }

  const stack = getAnalysisStack(workingState, target.analysisId);
  const nextPast = stack.past.slice(0, -1);
  const nextFuture = [...stack.future, target];

  return {
    state: {
      ...workingState,
      perAnalysis: {
        ...workingState.perAnalysis,
        [target.analysisId]: {
          past: nextPast,
          future: nextFuture,
        },
      },
    },
    entry: target,
  };
}

export function redoHistory(
  state: HistoryState,
  activeAnalysisId: string | null,
): { state: HistoryState; entry: HistoryEntry | null } {
  const workingState = state.activeGesture ? endGesture(state) : state;
  const target = peekRedo(workingState, activeAnalysisId);
  if (!target) {
    return { state: workingState, entry: null };
  }

  if (target.kind === 'delete-analysis') {
    const nextFuture = workingState.library.future.slice(0, -1);
    const nextPast = trimPast([...workingState.library.past, target], workingState.maxEntries);
    return {
      state: {
        ...workingState,
        library: {
          past: nextPast,
          future: nextFuture,
        },
      },
      entry: target,
    };
  }

  const stack = getAnalysisStack(workingState, target.analysisId);
  const nextFuture = stack.future.slice(0, -1);
  const nextPast = trimPast([...stack.past, target], workingState.maxEntries);

  return {
    state: {
      ...workingState,
      perAnalysis: {
        ...workingState.perAnalysis,
        [target.analysisId]: {
          past: nextPast,
          future: nextFuture,
        },
      },
    },
    entry: target,
  };
}

export function clearAnalysisHistory(state: HistoryState, analysisId: string): HistoryState {
  const workingState =
    state.activeGesture?.analysisId === analysisId ? { ...state, activeGesture: null } : state;
  if (!(analysisId in workingState.perAnalysis)) {
    return workingState;
  }
  const nextPerAnalysis = { ...workingState.perAnalysis };
  delete nextPerAnalysis[analysisId];
  return {
    ...workingState,
    perAnalysis: nextPerAnalysis,
  };
}

export function clearAllHistory(state: HistoryState): HistoryState {
  return createHistoryState(state.maxEntries);
}
