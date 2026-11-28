import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export type LanguagePref = 'system' | 'en' | 'zh-CN';
export type DensityPref = 'comfortable' | 'compact';
export type ThemePref = 'paper' | 'mist' | 'graphite' | 'obsidian';
export type ViewMode = 'workbench' | 'storyboard' | 'monitor';
export type TimelinePreset = 'overview' | 'pacing' | 'review' | 'all' | 'custom';
export type TimelineLaneKey = 'shots' | 'pacing' | 'audio' | 'detection' | 'color';
export type VisibleLanes = Record<TimelineLaneKey, boolean>;
export type LaneHeights = Record<TimelineLaneKey, number>;
export type PacingMetric = 'cpm' | 'asl';
export type StoryboardPreviewMode = 'midpoint' | 'start' | 'scrub';
export type StoryboardDensity = 'compact' | 'normal' | 'large';

export interface InspectorCollapsedState {
  moreStats: boolean;
  detectionParams: boolean;
  shotDetails: boolean;
  sourceFile: boolean;
}

export type InspectorSectionKey = keyof InspectorCollapsedState;

export const PREFS_STORAGE_KEY = 'cutscope.prefs.v1';
export const MAX_RECENT_ANALYSES = 8;

export const TIMELINE_PRESET_LANES: Record<Exclude<TimelinePreset, 'custom'>, VisibleLanes> = {
  overview: { shots: true, pacing: true, audio: false, detection: false, color: true },
  pacing: { shots: true, pacing: true, audio: true, detection: false, color: false },
  review: { shots: true, pacing: false, audio: false, detection: true, color: false },
  all: { shots: true, pacing: true, audio: true, detection: true, color: true },
};

export const DEFAULT_LANE_HEIGHTS: LaneHeights = {
  shots: 72,
  pacing: 56,
  audio: 40,
  detection: 48,
  color: 10,
};

export const DEFAULT_INSPECTOR_COLLAPSED: InspectorCollapsedState = {
  moreStats: true,
  detectionParams: true,
  shotDetails: true,
  sourceFile: true,
};

export interface PrefsData {
  language: LanguagePref;
  density: DensityPref;
  theme: ThemePref;
  pointerCursor: boolean;
  viewMode: ViewMode;
  showLibrary: boolean;
  showInspector: boolean;
  workbenchSplit: number;
  librarySize: number;
  inspectorSize: number;
  timelineSize: number;
  timelinePreset: TimelinePreset;
  visibleLanes: VisibleLanes;
  laneHeights: LaneHeights;
  pacingMetric: PacingMetric;
  storyboardPreviewMode: StoryboardPreviewMode;
  storyboardDensity: StoryboardDensity;
  storyboardColorByDuration: boolean;
  inspectorCollapsed: InspectorCollapsedState;
  recentAnalysisIds: string[];
}

export interface PrefsStore extends PrefsData {
  setLanguage: (language: LanguagePref) => void;
  setDensity: (density: DensityPref) => void;
  setTheme: (theme: ThemePref) => void;
  setPointerCursor: (enabled: boolean) => void;
  togglePointerCursor: () => void;
  setViewMode: (viewMode: ViewMode) => void;
  setShowLibrary: (show: boolean) => void;
  toggleLibrary: () => void;
  setShowInspector: (show: boolean) => void;
  toggleInspector: () => void;
  setWorkbenchSplit: (split: number) => void;
  setLibrarySize: (size: number) => void;
  setInspectorSize: (size: number) => void;
  setTimelineSize: (size: number) => void;
  setTimelinePreset: (preset: TimelinePreset) => void;
  setLaneVisible: (lane: TimelineLaneKey, visible: boolean) => void;
  toggleLaneVisible: (lane: TimelineLaneKey) => void;
  setLaneHeight: (lane: TimelineLaneKey, height: number) => void;
  setPacingMetric: (metric: PacingMetric) => void;
  setStoryboardPreviewMode: (mode: StoryboardPreviewMode) => void;
  setStoryboardDensity: (density: StoryboardDensity) => void;
  setStoryboardColorByDuration: (enabled: boolean) => void;
  toggleStoryboardColorByDuration: () => void;
  setInspectorSectionCollapsed: (section: InspectorSectionKey, collapsed: boolean) => void;
  toggleInspectorSection: (section: InspectorSectionKey) => void;
  pushRecentAnalysisId: (id: string) => void;
  removeRecentAnalysisId: (id: string) => void;
  resetPrefs: () => void;
}

const DEFAULT_PREFS: PrefsData = {
  language: 'system',
  density: 'comfortable',
  theme: 'obsidian',
  pointerCursor: false,
  viewMode: 'workbench',
  showLibrary: true,
  showInspector: true,
  workbenchSplit: 60,
  librarySize: 288,
  inspectorSize: 320,
  timelineSize: 44,
  timelinePreset: 'overview',
  visibleLanes: { ...TIMELINE_PRESET_LANES.overview },
  laneHeights: { ...DEFAULT_LANE_HEIGHTS },
  pacingMetric: 'cpm',
  storyboardPreviewMode: 'midpoint',
  storyboardDensity: 'normal',
  storyboardColorByDuration: false,
  inspectorCollapsed: { ...DEFAULT_INSPECTOR_COLLAPSED },
  recentAnalysisIds: [],
};

export function applyDensityToDom(density: DensityPref): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = density;
}

export function applyThemeToDom(theme: ThemePref): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
}

export function applyPointerCursorToDom(pointerCursor: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.pointerCursor = pointerCursor ? 'true' : 'false';
}

function detectMatchingPreset(lanes: VisibleLanes): TimelinePreset {
  const presets: Array<Exclude<TimelinePreset, 'custom'>> = ['overview', 'pacing', 'review', 'all'];
  for (const preset of presets) {
    const target = TIMELINE_PRESET_LANES[preset];
    if (
      lanes.shots === target.shots &&
      lanes.pacing === target.pacing &&
      lanes.audio === target.audio &&
      lanes.detection === target.detection &&
      lanes.color === target.color
    ) {
      return preset;
    }
  }
  return 'custom';
}

const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

function getSafeStorage(): StateStorage {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return noopStorage;
}

export const usePrefsStore = create<PrefsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFS,

      setLanguage: (language) => set({ language }),

      setDensity: (density) => {
        applyDensityToDom(density);
        set({ density });
      },

      setTheme: (theme) => {
        applyThemeToDom(theme);
        set({ theme });
      },

      setPointerCursor: (pointerCursor) => {
        applyPointerCursorToDom(pointerCursor);
        set({ pointerCursor });
      },

      togglePointerCursor: () =>
        set((s) => {
          const next = !s.pointerCursor;
          applyPointerCursorToDom(next);
          return { pointerCursor: next };
        }),

      setViewMode: (viewMode) => set({ viewMode }),

      setShowLibrary: (showLibrary) => set({ showLibrary }),
      toggleLibrary: () => set((s) => ({ showLibrary: !s.showLibrary })),

      setShowInspector: (showInspector) => set({ showInspector }),
      toggleInspector: () => set((s) => ({ showInspector: !s.showInspector })),

      setWorkbenchSplit: (workbenchSplit) =>
        set({ workbenchSplit: Math.max(20, Math.min(80, workbenchSplit)) }),

      setLibrarySize: (librarySize) => set({ librarySize }),
      setInspectorSize: (inspectorSize) => set({ inspectorSize }),
      setTimelineSize: (timelineSize) => set({ timelineSize }),

      setTimelinePreset: (timelinePreset) =>
        set((s) => ({
          timelinePreset,
          visibleLanes:
            timelinePreset === 'custom'
              ? s.visibleLanes
              : { ...TIMELINE_PRESET_LANES[timelinePreset] },
        })),

      setLaneVisible: (lane, visible) =>
        set((s) => {
          const nextLanes: VisibleLanes = { ...s.visibleLanes, [lane]: visible };
          return {
            visibleLanes: nextLanes,
            timelinePreset: detectMatchingPreset(nextLanes),
          };
        }),

      toggleLaneVisible: (lane) =>
        set((s) => {
          const nextLanes: VisibleLanes = { ...s.visibleLanes, [lane]: !s.visibleLanes[lane] };
          return {
            visibleLanes: nextLanes,
            timelinePreset: detectMatchingPreset(nextLanes),
          };
        }),

      setLaneHeight: (lane, height) =>
        set((s) => ({
          laneHeights: {
            ...s.laneHeights,
            [lane]: Math.max(8, Math.min(240, Math.round(height))),
          },
        })),

      setPacingMetric: (pacingMetric) => set({ pacingMetric }),
      setStoryboardPreviewMode: (storyboardPreviewMode) => set({ storyboardPreviewMode }),
      setStoryboardDensity: (storyboardDensity) => set({ storyboardDensity }),
      setStoryboardColorByDuration: (storyboardColorByDuration) =>
        set({ storyboardColorByDuration }),
      toggleStoryboardColorByDuration: () =>
        set((s) => ({ storyboardColorByDuration: !s.storyboardColorByDuration })),

      setInspectorSectionCollapsed: (section, collapsed) =>
        set((s) => ({
          inspectorCollapsed: {
            ...s.inspectorCollapsed,
            [section]: collapsed,
          },
        })),

      toggleInspectorSection: (section) =>
        set((s) => ({
          inspectorCollapsed: {
            ...s.inspectorCollapsed,
            [section]: !s.inspectorCollapsed[section],
          },
        })),

      pushRecentAnalysisId: (id) =>
        set((s) => {
          const next = [id, ...s.recentAnalysisIds.filter((item) => item !== id)].slice(
            0,
            MAX_RECENT_ANALYSES,
          );
          return { recentAnalysisIds: next };
        }),

      removeRecentAnalysisId: (id) =>
        set((s) => ({
          recentAnalysisIds: s.recentAnalysisIds.filter((item) => item !== id),
        })),

      resetPrefs: () => {
        applyDensityToDom(DEFAULT_PREFS.density);
        applyThemeToDom(DEFAULT_PREFS.theme);
        applyPointerCursorToDom(DEFAULT_PREFS.pointerCursor);
        set({
          ...DEFAULT_PREFS,
          visibleLanes: { ...TIMELINE_PRESET_LANES.overview },
          laneHeights: { ...DEFAULT_LANE_HEIGHTS },
          inspectorCollapsed: { ...DEFAULT_INSPECTOR_COLLAPSED },
          recentAnalysisIds: [],
        });
      },
    }),
    {
      name: PREFS_STORAGE_KEY,
      storage: createJSONStorage(getSafeStorage),
      partialize: (state): PrefsData => ({
        language: state.language,
        density: state.density,
        theme: state.theme,
        pointerCursor: state.pointerCursor,
        viewMode: state.viewMode,
        showLibrary: state.showLibrary,
        showInspector: state.showInspector,
        workbenchSplit: state.workbenchSplit,
        librarySize: state.librarySize,
        inspectorSize: state.inspectorSize,
        timelineSize: state.timelineSize,
        timelinePreset: state.timelinePreset,
        visibleLanes: state.visibleLanes,
        laneHeights: state.laneHeights,
        pacingMetric: state.pacingMetric,
        storyboardPreviewMode: state.storyboardPreviewMode,
        storyboardDensity: state.storyboardDensity,
        storyboardColorByDuration: state.storyboardColorByDuration,
        inspectorCollapsed: state.inspectorCollapsed,
        recentAnalysisIds: state.recentAnalysisIds,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyDensityToDom(state.density);
          applyThemeToDom(state.theme);
          applyPointerCursorToDom(state.pointerCursor);
        }
      },
    },
  ),
);
