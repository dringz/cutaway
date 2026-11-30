import { startTransition } from 'react';
import { create } from 'zustand';
import {
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
  buildShots,
  computePacingCurve,
  computeShotMetrics,
  extractAutoCutFrames,
  formatTimecode,
  normalizeStructureSegments,
} from '@shared/analytics';
import type {
  AnalysisDetail,
  AnalysisDoc,
  AnalysisGroup,
  AnalysisSummary,
  CutDetectionConfig,
  ModelStatus,
  PacingPoint,
  ShotMetrics,
  ShotSegment,
  StructureSegment,
  UpdateAnalysisPatch,
} from '@shared/types';
import {
  batchAssignGroup,
  createGroup as apiCreateGroup,
  deleteAnalysis,
  deleteGroup as apiDeleteGroup,
  downloadModel,
  getAnalysis,
  getHealth,
  getModelStatus,
  listAnalyses,
  listGroups,
  patchAnalysis,
  reorderGroups as apiReorderGroups,
  restoreAnalysis,
  updateGroup as apiUpdateGroup,
} from '@/lib/api';
import { analysisCache, preloadImage } from '@/lib/analysisCache';
import { areDocsEqual, cloneAnalysisDoc, type HistoryEntry } from '@/lib/history';
import { isStaticWeb } from '@/lib/runtime';
import { useHistoryStore } from './historyStore';
import { usePlaybackStore } from './playbackStore';
import { usePrefsStore } from './prefsStore';

const CUT_MATCH_TOLERANCE = 2;
const PATCH_DEBOUNCE_MS = 450;
const PENDING_PROGRESS_DELAY_MS = 200;
const SPRITE_PRELOAD_TIMEOUT_MS = 300;
const SAVED_BADGE_HOLD_MS = 1800;

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface CommitDocMeta {
  labelKey: string;
  labelParams?: Record<string, string | number>;
  mergeKey?: string;
  focusTime?: number;
}

export interface GestureMeta {
  labelKey: string;
  labelParams?: Record<string, string | number>;
  focusTime?: number;
}

export interface AnalysisStore {
  activeId: string | null;
  pendingId: string | null;
  showPendingProgress: boolean;
  analysis: AnalysisDetail | null;
  shots: ShotSegment[];
  metrics: ShotMetrics | null;
  pacingCurve: PacingPoint[];
  summaries: AnalysisSummary[];
  groups: AnalysisGroup[];
  libraryLoading: boolean;
  highlightedBucketId: string | null;
  saveState: SaveState;
  saveError: string | null;
  newlyCompletedIds: string[];
  selectedJobId: string | null;
  ffmpegOk: boolean | null;
  modelStatus: ModelStatus | null;
  dataDir: string | null;

  fetchHealth: () => Promise<void>;
  refreshModelStatus: () => Promise<ModelStatus | null>;
  triggerModelDownload: () => Promise<void>;
  refreshLibrary: () => Promise<AnalysisSummary[]>;
  refreshBrowserLibrary: () => Promise<void>;
  refreshGroups: () => Promise<AnalysisGroup[]>;
  createGroup: (name: string, color?: string | null) => Promise<AnalysisGroup>;
  renameGroup: (id: string, name: string) => Promise<AnalysisGroup>;
  updateGroupColor: (id: string, color: string | null) => Promise<AnalysisGroup>;
  deleteGroup: (id: string) => Promise<void>;
  reorderGroups: (orderedIds: string[]) => Promise<void>;
  moveAnalysesToGroup: (ids: string[], groupId: string | null) => Promise<void>;
  selectAnalysis: (id: string) => Promise<void>;
  setSelectedJobId: (jobId: string | null) => void;
  markNewlyCompleted: (analysisId: string) => void;
  clearNewlyCompleted: (analysisId: string) => void;
  setHighlightedBucketId: (bucketId: string | null) => void;
  toggleHighlightedBucket: (bucketId: string) => void;

  commitDoc: (
    mutator: (doc: AnalysisDoc, detail: AnalysisDetail) => AnalysisDoc,
    meta: CommitDocMeta,
  ) => void;
  beginDocGesture: (meta: GestureMeta) => void;
  endDocGesture: () => void;
  flushPendingPatch: (keepalive?: boolean) => Promise<void>;

  deleteAnalysisById: (id: string) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: () => boolean;
  canRedo: () => boolean;
  getUndoMeta: () => HistoryEntry | null;
  getRedoMeta: () => HistoryEntry | null;

  toggleCutAtFrame: (rawFrame: number) => void;
  addCutAtFrame: (rawFrame: number) => void;
  removeCutAtFrame: (rawFrame: number) => void;
  mergeWithNextShot: (shotIndex: number) => void;
  deleteShotStartCut: (shotIndex: number) => void;
  renameAnalysis: (title: string) => void;
  setShotNote: (shotIndex: number, note: string) => void;
  updateConfig: (
    partial: Partial<CutDetectionConfig>,
    metaOverride?: Partial<CommitDocMeta>,
  ) => void;
  resetManualEdits: () => void;
  resetConfig: () => void;
  addStructureSegment: (
    startSec: number,
    endSec: number,
    text?: string,
  ) => StructureSegment | null;
  updateStructureSegment: (
    id: string,
    patch: Partial<Pick<StructureSegment, 'startSec' | 'endSec' | 'text'>>,
    metaOverride?: Partial<CommitDocMeta>,
  ) => void;
  deleteStructureSegment: (id: string) => void;
}

interface PendingPatch {
  id: string;
  patch: UpdateAnalysisPatch;
}

let selectSeq = 0;
let selectAbortController: AbortController | null = null;
let pendingProgressTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPatch: PendingPatch | null = null;
let patchTimer: ReturnType<typeof setTimeout> | null = null;
let savedBadgeTimer: ReturnType<typeof setTimeout> | null = null;
let modelPollTimer: ReturnType<typeof setInterval> | null = null;

function extractAnalysisDoc(detail: AnalysisDetail): AnalysisDoc {
  return cloneAnalysisDoc({
    title: detail.title,
    config: detail.config,
    manualEdits: detail.manualEdits,
    notes: detail.notes,
    structure: detail.structure ?? [],
  });
}

function applyAnalysisDoc(detail: AnalysisDetail, doc: AnalysisDoc): AnalysisDetail {
  const cloned = cloneAnalysisDoc(doc);
  return {
    ...detail,
    title: cloned.title,
    config: cloned.config,
    manualEdits: cloned.manualEdits,
    notes: cloned.notes,
    structure: cloned.structure,
  };
}

function diffDocPatch(prev: AnalysisDoc, next: AnalysisDoc): UpdateAnalysisPatch {
  const patch: UpdateAnalysisPatch = {};
  if (prev.title !== next.title) {
    patch.title = next.title;
  }
  const configPatch: Partial<CutDetectionConfig> = {};
  if (prev.config.threshold !== next.config.threshold) {
    configPatch.threshold = next.config.threshold;
  }
  if (prev.config.minShotSec !== next.config.minShotSec) {
    configPatch.minShotSec = next.config.minShotSec;
  }
  if (prev.config.pacingWindowSec !== next.config.pacingWindowSec) {
    configPatch.pacingWindowSec = next.config.pacingWindowSec;
  }
  if (Object.keys(configPatch).length > 0) {
    patch.config = configPatch;
  }
  if (
    prev.manualEdits.addedFrames.length !== next.manualEdits.addedFrames.length ||
    prev.manualEdits.removedFrames.length !== next.manualEdits.removedFrames.length ||
    prev.manualEdits.addedFrames.some((v, i) => v !== next.manualEdits.addedFrames[i]) ||
    prev.manualEdits.removedFrames.some((v, i) => v !== next.manualEdits.removedFrames[i])
  ) {
    patch.manualEdits = {
      addedFrames: [...next.manualEdits.addedFrames],
      removedFrames: [...next.manualEdits.removedFrames],
    };
  }
  const prevNoteKeys = Object.keys(prev.notes);
  const nextNoteKeys = Object.keys(next.notes);
  const notesChanged =
    prevNoteKeys.length !== nextNoteKeys.length ||
    prevNoteKeys.some((k) => prev.notes[k] !== next.notes[k]);
  if (notesChanged) {
    patch.notes = { ...next.notes };
  }
  const prevStruct = prev.structure ?? [];
  const nextStruct = next.structure ?? [];
  const structChanged =
    prevStruct.length !== nextStruct.length ||
    prevStruct.some(
      (s, i) =>
        s.id !== nextStruct[i].id ||
        s.startSec !== nextStruct[i].startSec ||
        s.endSec !== nextStruct[i].endSec ||
        s.text !== nextStruct[i].text,
    );
  if (structChanged) {
    patch.structure = nextStruct.map((s) => ({ ...s }));
  }
  return patch;
}

function deriveAnalytics(detail: AnalysisDetail | null): {
  shots: ShotSegment[];
  metrics: ShotMetrics | null;
  pacingCurve: PacingPoint[];
} {
  if (!detail) {
    return { shots: [], metrics: null, pacingCurve: [] };
  }
  const shots = buildShots(
    detail.totalFrames,
    detail.fps,
    detail.predictions,
    detail.config,
    detail.manualEdits,
    detail.frameTimesSec,
  );
  const metrics = computeShotMetrics(shots, detail.durationSec);
  const pacingCurve = computePacingCurve(
    shots,
    detail.durationSec,
    detail.config.pacingWindowSec,
    180,
  );
  return { shots, metrics, pacingCurve };
}

function detailToSummary(detail: AnalysisDetail, metrics?: ShotMetrics | null): AnalysisSummary {
  return {
    id: detail.id,
    title: detail.title,
    groupId: detail.groupId ?? null,
    sourceType: detail.sourceType,
    durationSec: detail.durationSec,
    fps: detail.fps,
    width: detail.width,
    height: detail.height,
    totalFrames: detail.totalFrames,
    shotCount: metrics?.shotCount ?? detail.shotCount,
    asl: metrics?.asl ?? detail.asl,
    cpm: metrics?.cpm ?? detail.cpm,
    coverTimestampSec: detail.coverTimestampSec,
    hasAudio: detail.hasAudio,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

function syncSummaryList(
  summaries: AnalysisSummary[],
  detail: AnalysisDetail,
  metrics: ShotMetrics | null,
): AnalysisSummary[] {
  let found = false;
  const next = summaries.map((item) => {
    if (item.id !== detail.id) return item;
    found = true;
    return {
      ...item,
      title: detail.title,
      groupId: detail.groupId ?? null,
      shotCount: metrics?.shotCount ?? item.shotCount,
      asl: metrics?.asl ?? item.asl,
      cpm: metrics?.cpm ?? item.cpm,
    };
  });
  return found ? next : summaries;
}

function clearPendingProgressTimer(): void {
  if (pendingProgressTimer !== null) {
    clearTimeout(pendingProgressTimer);
    pendingProgressTimer = null;
  }
}

function clearPatchTimer(): void {
  if (patchTimer !== null) {
    clearTimeout(patchTimer);
    patchTimer = null;
  }
}

function clearSavedBadgeTimer(): void {
  if (savedBadgeTimer !== null) {
    clearTimeout(savedBadgeTimer);
    savedBadgeTimer = null;
  }
}

function clearModelPollTimer(): void {
  if (modelPollTimer !== null) {
    clearInterval(modelPollTimer);
    modelPollTimer = null;
  }
}

export const useAnalysisStore = create<AnalysisStore>((set, get) => {
  let browserLibraryRefresh = 0;
  let browserSaveSequence = 0;

  const schedulePatch = (id: string, partial: UpdateAnalysisPatch) => {
    if (Object.keys(partial).length === 0) return;

    if (pendingPatch && pendingPatch.id !== id) {
      void get().flushPendingPatch(false);
    }

    const prev = pendingPatch?.patch ?? {};
    const merged: UpdateAnalysisPatch = {
      ...prev,
      ...partial,
      config: partial.config ? { ...(prev.config ?? {}), ...partial.config } : prev.config,
    };
    pendingPatch = { id, patch: merged };

    clearPatchTimer();
    patchTimer = setTimeout(() => {
      patchTimer = null;
      void get().flushPendingPatch(false);
    }, PATCH_DEBOUNCE_MS);
  };

  const commitLoadedDetail = (detail: AnalysisDetail) => {
    const derived = deriveAnalytics(detail);
    startTransition(() => {
      set((s) => ({
        activeId: detail.id,
        pendingId: null,
        showPendingProgress: false,
        analysis: detail,
        shots: derived.shots,
        metrics: derived.metrics,
        pacingCurve: derived.pacingCurve,
        summaries: syncSummaryList(s.summaries, detail, derived.metrics),
        highlightedBucketId: null,
        saveState: 'idle',
        saveError: null,
        newlyCompletedIds: s.newlyCompletedIds.filter((item) => item !== detail.id),
        selectedJobId: null,
      }));
    });
    usePlaybackStore.getState().resetForAnalysis();
    usePrefsStore.getState().pushRecentAnalysisId(detail.id);
  };

  const applyDocToActive = (nextDoc: AnalysisDoc, patch: UpdateAnalysisPatch) => {
    const current = get().analysis;
    if (!current) return;
    const nextDetail = applyAnalysisDoc(current, nextDoc);
    analysisCache.set(nextDetail.id, nextDetail);
    const derived = deriveAnalytics(nextDetail);
    set((s) => ({
      analysis: nextDetail,
      shots: derived.shots,
      metrics: derived.metrics,
      pacingCurve: derived.pacingCurve,
      summaries: syncSummaryList(s.summaries, nextDetail, derived.metrics),
    }));
    schedulePatch(nextDetail.id, patch);
  };

  const applyPersistedBrowserDetail = (detail: AnalysisDetail) => {
    analysisCache.set(detail.id, detail);
    const derived = deriveAnalytics(detail);
    set((s) => ({
      analysis: detail,
      shots: derived.shots,
      metrics: derived.metrics,
      pacingCurve: derived.pacingCurve,
      summaries: syncSummaryList(s.summaries, detail, derived.metrics).map((summary) => (
        summary.id === detail.id ? { ...summary, updatedAt: detail.updatedAt } : summary
      )),
    }));
  };

  const removeFromLocalState = (id: string) => {
    analysisCache.delete(id);
    usePrefsStore.getState().removeRecentAnalysisId(id);

    if (pendingPatch?.id === id) {
      clearPatchTimer();
      pendingPatch = null;
    }

    const currentActiveId = get().activeId;
    const remaining = get().summaries.filter((item) => item.id !== id);

    set((s) => ({
      summaries: remaining,
      newlyCompletedIds: s.newlyCompletedIds.filter((item) => item !== id),
    }));

    if (currentActiveId === id) {
      if (remaining.length > 0) {
        void get().selectAnalysis(remaining[0].id);
      } else {
        selectSeq += 1;
        selectAbortController?.abort();
        selectAbortController = null;
        clearPendingProgressTimer();
        usePlaybackStore.getState().resetForAnalysis();
        set({
          activeId: null,
          pendingId: null,
          showPendingProgress: false,
          analysis: null,
          shots: [],
          metrics: null,
          pacingCurve: [],
          highlightedBucketId: null,
          saveState: 'idle',
          saveError: null,
        });
      }
    }
  };

  const startModelPolling = () => {
    clearModelPollTimer();
    modelPollTimer = setInterval(() => {
      void getModelStatus()
        .then((status) => {
          set({ modelStatus: status });
          if (!status.downloading) {
            clearModelPollTimer();
          }
        })
        .catch(() => {
          // Ignore transient polling failures
        });
    }, 800);
  };

  return {
    activeId: null,
    pendingId: null,
    showPendingProgress: false,
    analysis: null,
    shots: [],
    metrics: null,
    pacingCurve: [],
    summaries: [],
    groups: [],
    libraryLoading: true,
    highlightedBucketId: null,
    saveState: 'idle',
    saveError: null,
    newlyCompletedIds: [],
    selectedJobId: null,
    ffmpegOk: null,
    modelStatus: null,
    dataDir: null,

    fetchHealth: async () => {
      try {
        const health = await getHealth();
        set({
          ffmpegOk: health.ffmpeg,
          modelStatus: health.model,
          dataDir: health.dataDir ?? null,
        });
        if (health.model.downloading) {
          startModelPolling();
        }
      } catch {
        // Ignore offline boot error
      }
    },

    refreshModelStatus: async () => {
      try {
        const status = await getModelStatus();
        set({ modelStatus: status });
        if (status.downloading) {
          startModelPolling();
        } else {
          clearModelPollTimer();
        }
        return status;
      } catch {
        return null;
      }
    },

    triggerModelDownload: async () => {
      set((s) => ({
        modelStatus: {
          ready: false,
          path: s.modelStatus?.path ?? './data/models/transnetv2.onnx',
          downloading: true,
          progress: s.modelStatus?.progress ?? 0,
        },
      }));
      startModelPolling();
      try {
        const status = await downloadModel();
        set({ modelStatus: status });
        if (!status.downloading) {
          clearModelPollTimer();
        }
      } catch (err) {
        clearModelPollTimer();
        set((s) => ({
          modelStatus: {
            ready: false,
            path: s.modelStatus?.path ?? './data/models/transnetv2.onnx',
            downloading: false,
            error: err instanceof Error ? err.message : 'Download failed',
          },
        }));
      }
    },

    refreshLibrary: async () => {
      set({ libraryLoading: true });
      try {
        const [items, groups] = await Promise.all([
          listAnalyses(),
          listGroups().catch(() => get().groups),
        ]);
        set({ summaries: items, groups, libraryLoading: false });
        return items;
      } catch (err) {
        set({ libraryLoading: false });
        throw err;
      }
    },

    refreshBrowserLibrary: async () => {
      const sequence = ++browserLibraryRefresh;
      const previous = get().summaries;
      const items = await get().refreshLibrary();
      if (sequence !== browserLibraryRefresh) return;
      const latest = new Map(items.map((item) => [item.id, item]));
      for (const old of previous) {
        const next = latest.get(old.id);
        if (!next || old.updatedAt !== next.updatedAt || old.groupId !== next.groupId) {
          if (pendingPatch?.id !== old.id) analysisCache.delete(old.id);
        }
      }

      const { analysis, pendingId, saveState } = get();
      if (pendingId && !latest.has(pendingId)) {
        selectSeq += 1;
        selectAbortController?.abort();
        selectAbortController = null;
        clearPendingProgressTimer();
        set({ pendingId: null, showPendingProgress: false });
      }
      if (!analysis) return;
      const next = latest.get(analysis.id);
      if (!next) {
        removeFromLocalState(analysis.id);
        return;
      }
      if (next.updatedAt === analysis.updatedAt && next.groupId === analysis.groupId) return;
      if (pendingPatch?.id === analysis.id || saveState === 'saving' || useHistoryStore.getState().history.activeGesture) return;

      const detail = await getAnalysis(analysis.id);
      const current = get();
      if (sequence !== browserLibraryRefresh || current.analysis !== analysis || pendingPatch?.id === analysis.id || current.saveState === 'saving' || useHistoryStore.getState().history.activeGesture) return;
      if (!areDocsEqual(extractAnalysisDoc(analysis), extractAnalysisDoc(detail))) {
        useHistoryStore.getState().clearAnalysisHistory(analysis.id);
      }
      applyPersistedBrowserDetail(detail);
    },

    refreshGroups: async () => {
      const groups = await listGroups();
      set({ groups });
      return groups;
    },

    createGroup: async (name, color) => {
      const created = await apiCreateGroup(name, color);
      set((s) => ({
        groups: [...s.groups.filter((g) => g.id !== created.id), created].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        ),
      }));
      return created;
    },

    renameGroup: async (id, name) => {
      const updated = await apiUpdateGroup(id, { name });
      set((s) => ({
        groups: s.groups.map((g) => (g.id === id ? updated : g)),
      }));
      return updated;
    },

    updateGroupColor: async (id, color) => {
      const updated = await apiUpdateGroup(id, { color });
      set((s) => ({
        groups: s.groups.map((g) => (g.id === id ? updated : g)),
      }));
      return updated;
    },

    deleteGroup: async (id) => {
      await apiDeleteGroup(id);
      const affectedIds = get()
        .summaries.filter((item) => item.groupId === id)
        .map((item) => item.id);
      for (const affectedId of affectedIds) {
        if (analysisCache.has(affectedId)) {
          const cached = analysisCache.get(affectedId);
          if (cached && cached.groupId === id) {
            analysisCache.set(affectedId, { ...cached, groupId: null });
          }
        }
      }
      set((s) => ({
        groups: s.groups.filter((g) => g.id !== id),
        summaries: s.summaries.map((item) =>
          item.groupId === id ? { ...item, groupId: null } : item,
        ),
        analysis:
          s.analysis && s.analysis.groupId === id
            ? { ...s.analysis, groupId: null }
            : s.analysis,
      }));
    },

    reorderGroups: async (orderedIds) => {
      const prevGroups = get().groups;
      const byId = new Map(prevGroups.map((g) => [g.id, g]));
      const nextGroups: AnalysisGroup[] = [];
      const seen = new Set<string>();
      for (const id of orderedIds) {
        const g = byId.get(id);
        if (g && !seen.has(id)) {
          seen.add(id);
          nextGroups.push({ ...g, sortOrder: nextGroups.length });
        }
      }
      for (const g of prevGroups) {
        if (!seen.has(g.id)) {
          seen.add(g.id);
          nextGroups.push({ ...g, sortOrder: nextGroups.length });
        }
      }

      set({ groups: nextGroups });
      try {
        const serverGroups = await apiReorderGroups(orderedIds);
        set({ groups: serverGroups });
      } catch (err) {
        set({ groups: prevGroups });
        throw err;
      }
    },

    moveAnalysesToGroup: async (ids, groupId) => {
      const uniqueIds = Array.from(new Set(ids.filter((id) => Boolean(id))));
      if (uniqueIds.length === 0) return;

      const idSet = new Set(uniqueIds);
      const prevSummaries = get().summaries;
      const prevAnalysis = get().analysis;

      for (const id of uniqueIds) {
        if (analysisCache.has(id)) {
          const cached = analysisCache.get(id);
          if (cached) {
            analysisCache.set(id, { ...cached, groupId });
          }
        }
      }

      set((s) => ({
        summaries: s.summaries.map((item) =>
          idSet.has(item.id) ? { ...item, groupId } : item,
        ),
        analysis:
          s.analysis && idSet.has(s.analysis.id)
            ? { ...s.analysis, groupId }
            : s.analysis,
      }));

      try {
        await batchAssignGroup(uniqueIds, groupId);
      } catch (err) {
        for (const summary of prevSummaries) {
          if (idSet.has(summary.id) && analysisCache.has(summary.id)) {
            const cached = analysisCache.get(summary.id);
            if (cached) {
              analysisCache.set(summary.id, { ...cached, groupId: summary.groupId });
            }
          }
        }
        set({ summaries: prevSummaries, analysis: prevAnalysis });
        throw err;
      }
    },

    selectAnalysis: async (id) => {
      if (!id) return;

      // Flush edits for the previous analysis before switching
      if (pendingPatch && pendingPatch.id !== id) {
        await get().flushPendingPatch(false);
      }

      // Close any active gesture before switching analyses
      useHistoryStore.getState().endGesture();

      selectSeq += 1;
      const token = selectSeq;

      selectAbortController?.abort();
      selectAbortController = null;
      clearPendingProgressTimer();

      const cached = analysisCache.get(id);
      if (cached) {
        // Already cached: commit immediately without flicker
        commitLoadedDetail(cached);
        return;
      }

      // Stale-while-revalidate: keep showing previous analysis while fetching next
      set({
        pendingId: id,
        showPendingProgress: false,
        selectedJobId: null,
      });

      pendingProgressTimer = setTimeout(() => {
        pendingProgressTimer = null;
        if (selectSeq === token && get().pendingId === id) {
          set({ showPendingProgress: true });
        }
      }, PENDING_PROGRESS_DELAY_MS);

      const controller = new AbortController();
      selectAbortController = controller;

      try {
        const detail = await getAnalysis(id, controller.signal);
        if (selectSeq !== token) return;

        analysisCache.set(detail.id, detail);

        // Pre-decode sprite sheet (capped at 300ms) so Filmstrip/Storyboard paints cleanly
        await preloadImage(detail.sprite?.url, SPRITE_PRELOAD_TIMEOUT_MS);
        if (selectSeq !== token) return;

        clearPendingProgressTimer();
        if (selectAbortController === controller) {
          selectAbortController = null;
        }
        commitLoadedDetail(detail);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        if (selectSeq === token) {
          clearPendingProgressTimer();
          if (selectAbortController === controller) {
            selectAbortController = null;
          }
          set({ pendingId: null, showPendingProgress: false });
        }
      }
    },

    setSelectedJobId: (selectedJobId) => set({ selectedJobId }),

    markNewlyCompleted: (analysisId) =>
      set((s) => {
        if (s.activeId === analysisId || s.newlyCompletedIds.includes(analysisId)) {
          return s;
        }
        return { newlyCompletedIds: [...s.newlyCompletedIds, analysisId] };
      }),

    clearNewlyCompleted: (analysisId) =>
      set((s) => ({
        newlyCompletedIds: s.newlyCompletedIds.filter((item) => item !== analysisId),
      })),

    setHighlightedBucketId: (highlightedBucketId) => set({ highlightedBucketId }),
    toggleHighlightedBucket: (bucketId) =>
      set((s) => ({
        highlightedBucketId: s.highlightedBucketId === bucketId ? null : bucketId,
      })),

    flushPendingPatch: async (keepalive = false) => {
      clearPatchTimer();
      const currentPending = pendingPatch;
      if (!currentPending) return;
      pendingPatch = null;

      const browserSequence = isStaticWeb ? ++browserSaveSequence : 0;
      set({ saveState: 'saving', saveError: null });
      try {
        const saved = await patchAnalysis(currentPending.id, currentPending.patch, { keepalive });
        if (isStaticWeb && browserSequence !== browserSaveSequence) return;
        if (isStaticWeb && !pendingPatch && get().activeId === saved.id) applyPersistedBrowserDetail(saved);
        set({ saveState: 'saved', saveError: null });
        clearSavedBadgeTimer();
        savedBadgeTimer = setTimeout(() => {
          savedBadgeTimer = null;
          if (get().saveState === 'saved') {
            set({ saveState: 'idle' });
          }
        }, SAVED_BADGE_HOLD_MS);
      } catch (err) {
        if (isStaticWeb && browserSequence !== browserSaveSequence) return;
        set({
          saveState: 'error',
          saveError: err instanceof Error ? err.message : 'Failed to save changes',
        });
      }
    },

    beginDocGesture: (meta) => {
      const analysis = get().analysis;
      if (!analysis) return;
      useHistoryStore.getState().beginGesture({
        analysisId: analysis.id,
        labelKey: meta.labelKey,
        labelParams: meta.labelParams,
        before: extractAnalysisDoc(analysis),
        focusTime: meta.focusTime,
      });
    },

    endDocGesture: () => {
      useHistoryStore.getState().endGesture();
    },

    commitDoc: (mutator, meta) => {
      const analysis = get().analysis;
      if (!analysis) return;

      const before = extractAnalysisDoc(analysis);
      const after = mutator(cloneAnalysisDoc(before), analysis);
      if (areDocsEqual(before, after)) return;

      useHistoryStore.getState().commitDoc({
        analysisId: analysis.id,
        labelKey: meta.labelKey,
        labelParams: meta.labelParams,
        before,
        after,
        mergeKey: meta.mergeKey,
        focusTime: meta.focusTime,
      });

      applyDocToActive(after, diffDocPatch(before, after));
    },

    deleteAnalysisById: async (id) => {
      const { summaries, analysis } = get();
      const summary =
        summaries.find((item) => item.id === id) ??
        (analysis && analysis.id === id ? detailToSummary(analysis, get().metrics) : null);

      if (pendingPatch?.id === id) {
        clearPatchTimer();
        pendingPatch = null;
      }

      // Immediate soft-delete on server (NO Toast, NO 6s timer)
      await deleteAnalysis(id);

      if (summary) {
        useHistoryStore.getState().recordDeleteAnalysis({
          analysisId: id,
          title: summary.title,
          summary,
        });
      }

      removeFromLocalState(id);
    },

    undo: async () => {
      const activeId = get().activeId;
      const entry = useHistoryStore.getState().undo(activeId);
      if (!entry) return;

      if (entry.kind === 'doc') {
        const current = get().analysis;
        if (!current || current.id !== entry.analysisId) return;
        applyDocToActive(entry.before, diffDocPatch(entry.after, entry.before));
        if (entry.focusTime !== undefined) {
          const playback = usePlaybackStore.getState();
          playback.seek(entry.focusTime, { duration: current.durationSec });
          playback.flashPlayheadAt(entry.focusTime);
        }
        return;
      }

      // Restore soft-deleted analysis immediately
      try {
        const restored = await restoreAnalysis(entry.analysisId);
        analysisCache.set(restored.id, restored);
        const derived = deriveAnalytics(restored);
        const restoredSummary = detailToSummary(restored, derived.metrics);

        set((s) => {
          const withoutDup = s.summaries.filter((item) => item.id !== restored.id);
          const nextSummaries = [restoredSummary, ...withoutDup].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          );
          return { summaries: nextSummaries };
        });

        await get().selectAnalysis(restored.id);
      } catch (err) {
        set({
          saveState: 'error',
          saveError: err instanceof Error ? err.message : 'Failed to restore analysis',
        });
      }
    },

    redo: async () => {
      const activeId = get().activeId;
      const entry = useHistoryStore.getState().redo(activeId);
      if (!entry) return;

      if (entry.kind === 'doc') {
        const current = get().analysis;
        if (!current || current.id !== entry.analysisId) return;
        applyDocToActive(entry.after, diffDocPatch(entry.before, entry.after));
        if (entry.focusTime !== undefined) {
          const playback = usePlaybackStore.getState();
          playback.seek(entry.focusTime, { duration: current.durationSec });
          playback.flashPlayheadAt(entry.focusTime);
        }
        return;
      }

      // Soft-delete again on redo without recording a duplicate history entry
      try {
        await deleteAnalysis(entry.analysisId);
        removeFromLocalState(entry.analysisId);
      } catch (err) {
        set({
          saveState: 'error',
          saveError: err instanceof Error ? err.message : 'Failed to delete analysis',
        });
      }
    },

    canUndo: () => useHistoryStore.getState().canUndo(get().activeId),
    canRedo: () => useHistoryStore.getState().canRedo(get().activeId),
    getUndoMeta: () => useHistoryStore.getState().peekUndo(get().activeId),
    getRedoMeta: () => useHistoryStore.getState().peekRedo(get().activeId),

    toggleCutAtFrame: (rawFrame) => {
      const analysis = get().analysis;
      if (!analysis || analysis.totalFrames <= 2) return;

      const frame = Math.max(1, Math.min(analysis.totalFrames - 1, Math.round(rawFrame)));
      const autoFrames = extractAutoCutFrames(analysis.predictions, analysis.config.threshold);
      const focusTime = analysis.frameTimesSec?.[frame] ?? frame / analysis.fps;
      const tc = formatTimecode(focusTime, analysis.fps);

      const prevAdded = analysis.manualEdits.addedFrames;
      const prevRemoved = analysis.manualEdits.removedFrames;
      const matchingAddedIdx = prevAdded.findIndex(
        (f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE,
      );
      const matchingAuto = autoFrames.find((f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE);
      const matchingRemovedIdx =
        matchingAuto !== undefined
          ? prevRemoved.findIndex((r) => Math.abs(r - matchingAuto) <= CUT_MATCH_TOLERANCE)
          : -1;

      const isRemoving =
        matchingAddedIdx !== -1 || (matchingAuto !== undefined && matchingRemovedIdx === -1);

      get().commitDoc(
        (doc) => {
          let nextAdded = [...doc.manualEdits.addedFrames];
          let nextRemoved = [...doc.manualEdits.removedFrames];

          if (matchingAddedIdx !== -1) {
            nextAdded.splice(matchingAddedIdx, 1);
          } else if (matchingAuto !== undefined) {
            if (matchingRemovedIdx !== -1) {
              nextRemoved.splice(matchingRemovedIdx, 1);
            } else {
              nextRemoved.push(matchingAuto);
            }
          } else {
            nextAdded.push(frame);
          }

          nextAdded = Array.from(new Set(nextAdded)).sort((a, b) => a - b);
          nextRemoved = Array.from(new Set(nextRemoved)).sort((a, b) => a - b);

          return {
            ...doc,
            manualEdits: { addedFrames: nextAdded, removedFrames: nextRemoved },
          };
        },
        {
          labelKey: isRemoving ? 'common:undoAction.removeCut' : 'common:undoAction.addCut',
          labelParams: { time: tc },
          focusTime,
        },
      );
    },

    addCutAtFrame: (rawFrame) => {
      const analysis = get().analysis;
      if (!analysis || analysis.totalFrames <= 2) return;

      const frame = Math.max(1, Math.min(analysis.totalFrames - 1, Math.round(rawFrame)));
      const autoFrames = extractAutoCutFrames(analysis.predictions, analysis.config.threshold);
      const focusTime = analysis.frameTimesSec?.[frame] ?? frame / analysis.fps;
      const tc = formatTimecode(focusTime, analysis.fps);

      get().commitDoc(
        (doc) => {
          let nextAdded = [...doc.manualEdits.addedFrames];
          let nextRemoved = [...doc.manualEdits.removedFrames];

          const matchingAuto = autoFrames.find((f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE);
          if (matchingAuto !== undefined) {
            const removedIdx = nextRemoved.findIndex(
              (r) => Math.abs(r - matchingAuto) <= CUT_MATCH_TOLERANCE,
            );
            if (removedIdx !== -1) {
              nextRemoved.splice(removedIdx, 1);
            } else if (!nextAdded.some((f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE)) {
              // Auto cut is already active; nothing to change
              return doc;
            }
          } else if (!nextAdded.some((f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE)) {
            nextAdded.push(frame);
          }

          nextAdded = Array.from(new Set(nextAdded)).sort((a, b) => a - b);
          nextRemoved = Array.from(new Set(nextRemoved)).sort((a, b) => a - b);

          return {
            ...doc,
            manualEdits: { addedFrames: nextAdded, removedFrames: nextRemoved },
          };
        },
        {
          labelKey: 'common:undoAction.addCut',
          labelParams: { time: tc },
          focusTime,
        },
      );
    },

    removeCutAtFrame: (rawFrame) => {
      const analysis = get().analysis;
      if (!analysis || analysis.totalFrames <= 2) return;

      const frame = Math.max(1, Math.min(analysis.totalFrames - 1, Math.round(rawFrame)));
      const autoFrames = extractAutoCutFrames(analysis.predictions, analysis.config.threshold);
      const focusTime = analysis.frameTimesSec?.[frame] ?? frame / analysis.fps;
      const tc = formatTimecode(focusTime, analysis.fps);

      get().commitDoc(
        (doc) => {
          let nextAdded = doc.manualEdits.addedFrames.filter(
            (f) => Math.abs(f - frame) > CUT_MATCH_TOLERANCE,
          );
          let nextRemoved = [...doc.manualEdits.removedFrames];

          const matchingAuto = autoFrames.find((f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE);
          if (
            matchingAuto !== undefined &&
            !nextRemoved.some((r) => Math.abs(r - matchingAuto) <= CUT_MATCH_TOLERANCE)
          ) {
            nextRemoved.push(matchingAuto);
          }

          nextAdded = Array.from(new Set(nextAdded)).sort((a, b) => a - b);
          nextRemoved = Array.from(new Set(nextRemoved)).sort((a, b) => a - b);

          return {
            ...doc,
            manualEdits: { addedFrames: nextAdded, removedFrames: nextRemoved },
          };
        },
        {
          labelKey: 'common:undoAction.removeCut',
          labelParams: { time: tc },
          focusTime,
        },
      );
    },

    mergeWithNextShot: (shotIndex) => {
      const shots = get().shots;
      const nextShot = shots.find((s) => s.index === shotIndex + 1);
      if (!nextShot || nextShot.startFrame <= 0) return;
      get().removeCutAtFrame(nextShot.startFrame);
    },

    deleteShotStartCut: (shotIndex) => {
      if (shotIndex <= 1) return;
      const shot = get().shots.find((s) => s.index === shotIndex);
      if (!shot || shot.startFrame <= 0) return;
      get().removeCutAtFrame(shot.startFrame);
    },

    renameAnalysis: (rawTitle) => {
      const trimmed = rawTitle.trim();
      if (!trimmed) return;
      get().commitDoc(
        (doc) => ({
          ...doc,
          title: trimmed,
        }),
        {
          labelKey: 'common:undoAction.rename',
          labelParams: { title: trimmed },
        },
      );
    },

    setShotNote: (shotIndex, note) => {
      const shot = get().shots.find((s) => s.index === shotIndex);
      const key = String(shotIndex);
      get().commitDoc(
        (doc) => {
          const nextNotes = { ...doc.notes };
          if (note.length === 0) {
            delete nextNotes[key];
          } else {
            nextNotes[key] = note;
          }
          return {
            ...doc,
            notes: nextNotes,
          };
        },
        {
          labelKey: 'common:undoAction.editNote',
          labelParams: { shot: shotIndex },
          mergeKey: `note:${shotIndex}`,
          focusTime: shot?.startSec,
        },
      );
    },

    updateConfig: (partial, metaOverride) => {
      let defaultLabelKey = 'common:undoAction.pacingWindow';
      if (partial.threshold !== undefined) {
        defaultLabelKey = 'common:undoAction.threshold';
      } else if (partial.minShotSec !== undefined) {
        defaultLabelKey = 'common:undoAction.minShot';
      }

      get().commitDoc(
        (doc) => ({
          ...doc,
          config: {
            ...doc.config,
            ...partial,
          },
        }),
        {
          labelKey: metaOverride?.labelKey ?? defaultLabelKey,
          labelParams: metaOverride?.labelParams,
          mergeKey: metaOverride?.mergeKey,
          focusTime: metaOverride?.focusTime,
        },
      );
    },

    resetManualEdits: () => {
      get().commitDoc(
        (doc) => ({
          ...doc,
          manualEdits: {
            addedFrames: [...EMPTY_MANUAL_EDITS.addedFrames],
            removedFrames: [...EMPTY_MANUAL_EDITS.removedFrames],
          },
        }),
        {
          labelKey: 'common:undoAction.resetManualEdits',
        },
      );
    },

    resetConfig: () => {
      get().commitDoc(
        (doc) => ({
          ...doc,
          config: { ...DEFAULT_CUT_CONFIG },
        }),
        {
          labelKey: 'common:undoAction.resetConfig',
        },
      );
    },

    addStructureSegment: (startSec, endSec, text = '') => {
      const analysis = get().analysis;
      if (!analysis || analysis.durationSec <= 0) return null;
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const candidate: StructureSegment = {
        id,
        startSec,
        endSec,
        text,
      };
      let created: StructureSegment | null = null;
      get().commitDoc(
        (doc, detail) => {
          const next = normalizeStructureSegments(
            [...(doc.structure ?? []), candidate],
            detail.durationSec,
          );
          created = next.find((s) => s.id === id) ?? null;
          return {
            ...doc,
            structure: next,
          };
        },
        {
          labelKey: 'common:undoAction.addStructure',
          focusTime: startSec,
        },
      );
      return created;
    },

    updateStructureSegment: (id, patch, metaOverride) => {
      const analysis = get().analysis;
      if (!analysis) return;
      const existing = (analysis.structure ?? []).find((s) => s.id === id);
      if (!existing) return;

      const isTextOnly =
        patch.text !== undefined &&
        patch.startSec === undefined &&
        patch.endSec === undefined;

      get().commitDoc(
        (doc, detail) => {
          const updated = (doc.structure ?? []).map((seg) =>
            seg.id === id
              ? {
                  ...seg,
                  ...(patch.startSec !== undefined ? { startSec: patch.startSec } : {}),
                  ...(patch.endSec !== undefined ? { endSec: patch.endSec } : {}),
                  ...(patch.text !== undefined ? { text: patch.text } : {}),
                }
              : seg,
          );
          return {
            ...doc,
            structure: normalizeStructureSegments(updated, detail.durationSec),
          };
        },
        {
          labelKey: metaOverride?.labelKey ?? 'common:undoAction.editStructure',
          labelParams: metaOverride?.labelParams,
          mergeKey: metaOverride?.mergeKey ?? (isTextOnly ? `structure-text:${id}` : undefined),
          focusTime: metaOverride?.focusTime ?? patch.startSec ?? existing.startSec,
        },
      );
    },

    deleteStructureSegment: (id) => {
      const analysis = get().analysis;
      if (!analysis) return;
      const existing = (analysis.structure ?? []).find((s) => s.id === id);
      if (!existing) return;

      get().commitDoc(
        (doc) => ({
          ...doc,
          structure: (doc.structure ?? []).filter((seg) => seg.id !== id),
        }),
        {
          labelKey: 'common:undoAction.deleteStructure',
          focusTime: existing.startSec,
        },
      );
    },
  };
});

/**
 * Installs page-unload and tab-hidden listeners that flush any pending debounced
 * PATCH using `fetch(..., { keepalive: true })` so recent edits are never lost.
 */
export function installUnloadFlushHandlers(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const handleBeforeUnload = () => {
    void useAnalysisStore.getState().flushPendingPatch(true);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void useAnalysisStore.getState().flushPendingPatch(true);
    }
  };

  window.addEventListener('beforeunload', handleBeforeUnload);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    window.removeEventListener('beforeunload', handleBeforeUnload);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
