import { create } from 'zustand';
import {
  beginGesture as beginHistoryGesture,
  canRedo as canRedoHistory,
  canUndo as canUndoHistory,
  clearAllHistory,
  clearAnalysisHistory as clearAnalysisHistoryPure,
  commitDoc as commitHistoryDoc,
  createHistoryState,
  endGesture as endHistoryGesture,
  peekRedo as peekRedoHistory,
  peekUndo as peekUndoHistory,
  recordDeleteAnalysis as recordDeleteHistory,
  redoHistory,
  undoHistory,
  type BeginGestureInput,
  type CommitDocInput,
  type HistoryEntry,
  type HistoryState,
  type RecordDeleteAnalysisInput,
} from '@/lib/history';

export interface HistoryStore {
  history: HistoryState;
  beginGesture: (input: BeginGestureInput) => void;
  endGesture: () => void;
  commitDoc: (input: CommitDocInput) => void;
  recordDeleteAnalysis: (input: RecordDeleteAnalysisInput) => void;
  undo: (activeAnalysisId: string | null) => HistoryEntry | null;
  redo: (activeAnalysisId: string | null) => HistoryEntry | null;
  peekUndo: (activeAnalysisId: string | null) => HistoryEntry | null;
  peekRedo: (activeAnalysisId: string | null) => HistoryEntry | null;
  canUndo: (activeAnalysisId: string | null) => boolean;
  canRedo: (activeAnalysisId: string | null) => boolean;
  clearAnalysisHistory: (analysisId: string) => void;
  clearAll: () => void;
}

export const useHistoryStore = create<HistoryStore>((set, get) => ({
  history: createHistoryState(),

  beginGesture: (input) => {
    set((s) => ({ history: beginHistoryGesture(s.history, input) }));
  },

  endGesture: () => {
    set((s) => ({ history: endHistoryGesture(s.history) }));
  },

  commitDoc: (input) => {
    set((s) => ({ history: commitHistoryDoc(s.history, input) }));
  },

  recordDeleteAnalysis: (input) => {
    set((s) => ({ history: recordDeleteHistory(s.history, input) }));
  },

  undo: (activeAnalysisId) => {
    const result = undoHistory(get().history, activeAnalysisId);
    set({ history: result.state });
    return result.entry;
  },

  redo: (activeAnalysisId) => {
    const result = redoHistory(get().history, activeAnalysisId);
    set({ history: result.state });
    return result.entry;
  },

  peekUndo: (activeAnalysisId) => peekUndoHistory(get().history, activeAnalysisId),
  peekRedo: (activeAnalysisId) => peekRedoHistory(get().history, activeAnalysisId),
  canUndo: (activeAnalysisId) => canUndoHistory(get().history, activeAnalysisId),
  canRedo: (activeAnalysisId) => canRedoHistory(get().history, activeAnalysisId),

  clearAnalysisHistory: (analysisId) => {
    set((s) => ({ history: clearAnalysisHistoryPure(s.history, analysisId) }));
  },

  clearAll: () => {
    set((s) => ({ history: clearAllHistory(s.history) }));
  },
}));
