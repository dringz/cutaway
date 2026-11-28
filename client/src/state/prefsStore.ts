import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { syncElectronTitleBarOverlay } from '@/lib/desktop';

export type LanguagePref = 'system' | 'en' | 'zh-CN';
export type DensityPref = 'comfortable' | 'compact';
export type ThemePref =
  | 'paper'
  | 'mist'
  | 'graphite'
  | 'obsidian'
  | 'paper-neutral'
  | 'mist-neutral'
  | 'graphite-neutral'
  | 'obsidian-neutral';
export type ViewMode = 'workbench' | 'storyboard' | 'monitor';
export type StartupPage = 'workspace' | 'library';
export type TimelinePreset = 'overview' | 'pacing' | 'review' | 'all' | 'custom';
export type TimelineLaneKey = 'shots' | 'pacing' | 'audio' | 'detection' | 'color';
export type VisibleLanes = Record<TimelineLaneKey, boolean>;
export type LaneHeights = Record<TimelineLaneKey, number>;
export type PacingMetric = 'cpm' | 'asl';
export type StoryboardPreviewMode = 'midpoint' | 'start' | 'scrub';
export type StoryboardDensity = 'compact' | 'normal' | 'large';
export type TimelineHoverMode = 'anchored' | 'cursor';
export type TimecodeDisplayMode = 'tc' | 'frames' | 'seconds';
export type AutoOpenBehavior = 'never' | 'when-idle' | 'always';
export type LibraryViewMode = 'grid' | 'list';

export interface InspectorCollapsedState {
  moreStats: boolean;
  detectionParams: boolean;
  shotDetails: boolean;
  sourceFile: boolean;
}

export type InspectorSectionKey = keyof InspectorCollapsedState;

export const PREFS_STORAGE_KEY = 'cutaway.prefs.v1';
export const LEGACY_PREFS_STORAGE_KEY = 'cutscope.prefs.v1';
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
  startupPage: StartupPage;
  viewMode: ViewMode;
  showLibrary: boolean;
  showInspector: boolean;
  workbenchSplit: number;
  librarySize: number;
  inspectorSize: number;
  timelineSize: number;
  timelinePreset: TimelinePreset;
  timelineHoverMode: TimelineHoverMode;
  visibleLanes: VisibleLanes;
  laneHeights: LaneHeights;
  pacingMetric: PacingMetric;
  storyboardPreviewMode: StoryboardPreviewMode;
  storyboardDensity: StoryboardDensity;
  storyboardColorByDuration: boolean;
  defaultTimecodeMode: TimecodeDisplayMode;
  defaultPlaybackRate: number;
  defaultCutThreshold: number;
  defaultMinShotSec: number;
  defaultPacingWindowSec: number;
  autoOpenOnComplete: AutoOpenBehavior;
  desktopNotifications: boolean;
  libraryViewMode: LibraryViewMode;
  showLibraryPageInspector: boolean;
  collapsedGroupIds: string[];
  inspectorCollapsed: InspectorCollapsedState;
  recentAnalysisIds: string[];
}

export interface PrefsStore extends PrefsData {
  setLanguage: (language: LanguagePref) => void;
  setDensity: (density: DensityPref) => void;
  setTheme: (theme: ThemePref) => void;
  setPointerCursor: (enabled: boolean) => void;
  togglePointerCursor: () => void;
  setStartupPage: (page: StartupPage) => void;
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
  setTimelineHoverMode: (mode: TimelineHoverMode) => void;
  setLaneVisible: (lane: TimelineLaneKey, visible: boolean) => void;
  toggleLaneVisible: (lane: TimelineLaneKey) => void;
  setLaneHeight: (lane: TimelineLaneKey, height: number) => void;
  setPacingMetric: (metric: PacingMetric) => void;
  setStoryboardPreviewMode: (mode: StoryboardPreviewMode) => void;
  setStoryboardDensity: (density: StoryboardDensity) => void;
  setStoryboardColorByDuration: (enabled: boolean) => void;
  toggleStoryboardColorByDuration: () => void;
  setDefaultTimecodeMode: (mode: TimecodeDisplayMode) => void;
  setDefaultPlaybackRate: (rate: number) => void;
  setDefaultCutThreshold: (threshold: number) => void;
  setDefaultMinShotSec: (seconds: number) => void;
  setDefaultPacingWindowSec: (seconds: number) => void;
  setAutoOpenOnComplete: (behavior: AutoOpenBehavior) => void;
  setDesktopNotifications: (enabled: boolean) => void;
  setLibraryViewMode: (mode: LibraryViewMode) => void;
  setShowLibraryPageInspector: (show: boolean) => void;
  toggleLibraryPageInspector: () => void;
  setCollapsedGroupIds: (ids: string[]) => void;
  toggleGroupCollapsed: (groupId: string) => void;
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
  startupPage: 'workspace',
  viewMode: 'workbench',
  showLibrary: true,
  showInspector: true,
  workbenchSplit: 60,
  librarySize: 288,
  inspectorSize: 320,
  timelineSize: 44,
  timelinePreset: 'overview',
  timelineHoverMode: 'anchored',
  visibleLanes: { ...TIMELINE_PRESET_LANES.overview },
  laneHeights: { ...DEFAULT_LANE_HEIGHTS },
  pacingMetric: 'cpm',
  storyboardPreviewMode: 'scrub',
  storyboardDensity: 'normal',
  storyboardColorByDuration: false,
  defaultTimecodeMode: 'tc',
  defaultPlaybackRate: 1,
  defaultCutThreshold: 0.5,
  defaultMinShotSec: 0.25,
  defaultPacingWindowSec: 10,
  autoOpenOnComplete: 'when-idle',
  desktopNotifications: true,
  libraryViewMode: 'grid',
  showLibraryPageInspector: true,
  collapsedGroupIds: [],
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
    const ls = window.localStorage;
    return {
      getItem: (name: string) => {
        const current = ls.getItem(name);
        if (current !== null) return current;
        if (name === PREFS_STORAGE_KEY) {
          const legacy = ls.getItem(LEGACY_PREFS_STORAGE_KEY);
          if (legacy !== null) {
            try {
              ls.setItem(name, legacy);
            } catch {
              // Ignore storage quota errors during migration
            }
            return legacy;
          }
        }
        return null;
      },
      setItem: (name: string, value: string) => {
        ls.setItem(name, value);
      },
      removeItem: (name: string) => {
        ls.removeItem(name);
      },
    };
  }
  return noopStorage;
}

export const usePrefsStore = create<PrefsStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFS,

      setLanguage: (language) => set({ language }),

      setDensity: (density) => {
        applyDensityToDom(density);
        syncElectronTitleBarOverlay(get().theme, density);
        set({ density });
      },

      setTheme: (theme) => {
        applyThemeToDom(theme);
        syncElectronTitleBarOverlay(theme, get().density);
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

      setStartupPage: (startupPage) => set({ startupPage }),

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

      setTimelineHoverMode: (timelineHoverMode) => set({ timelineHoverMode }),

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

      setDefaultTimecodeMode: (defaultTimecodeMode) => set({ defaultTimecodeMode }),
      setDefaultPlaybackRate: (defaultPlaybackRate) => set({ defaultPlaybackRate }),
      setDefaultCutThreshold: (defaultCutThreshold) =>
        set({ defaultCutThreshold: Math.max(0.05, Math.min(0.95, defaultCutThreshold)) }),
      setDefaultMinShotSec: (defaultMinShotSec) =>
        set({ defaultMinShotSec: Math.max(0.05, Math.min(5, defaultMinShotSec)) }),
      setDefaultPacingWindowSec: (defaultPacingWindowSec) =>
        set({ defaultPacingWindowSec: Math.max(2, Math.min(60, defaultPacingWindowSec)) }),
      setAutoOpenOnComplete: (autoOpenOnComplete) => set({ autoOpenOnComplete }),
      setDesktopNotifications: (desktopNotifications) => set({ desktopNotifications }),
      setLibraryViewMode: (libraryViewMode) => set({ libraryViewMode }),
      setShowLibraryPageInspector: (showLibraryPageInspector) => set({ showLibraryPageInspector }),
      toggleLibraryPageInspector: () =>
        set((s) => ({ showLibraryPageInspector: !s.showLibraryPageInspector })),
      setCollapsedGroupIds: (collapsedGroupIds) => set({ collapsedGroupIds }),
      toggleGroupCollapsed: (groupId) =>
        set((s) => {
          const exists = s.collapsedGroupIds.includes(groupId);
          return {
            collapsedGroupIds: exists
              ? s.collapsedGroupIds.filter((id) => id !== groupId)
              : [...s.collapsedGroupIds, groupId],
          };
        }),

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
        syncElectronTitleBarOverlay(DEFAULT_PREFS.theme, DEFAULT_PREFS.density);
        set({
          ...DEFAULT_PREFS,
          visibleLanes: { ...TIMELINE_PRESET_LANES.overview },
          laneHeights: { ...DEFAULT_LANE_HEIGHTS },
          collapsedGroupIds: [],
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
        startupPage: state.startupPage,
        viewMode: state.viewMode,
        showLibrary: state.showLibrary,
        showInspector: state.showInspector,
        workbenchSplit: state.workbenchSplit,
        librarySize: state.librarySize,
        inspectorSize: state.inspectorSize,
        timelineSize: state.timelineSize,
        timelinePreset: state.timelinePreset,
        timelineHoverMode: state.timelineHoverMode,
        visibleLanes: state.visibleLanes,
        laneHeights: state.laneHeights,
        pacingMetric: state.pacingMetric,
        storyboardPreviewMode: state.storyboardPreviewMode,
        storyboardDensity: state.storyboardDensity,
        storyboardColorByDuration: state.storyboardColorByDuration,
        defaultTimecodeMode: state.defaultTimecodeMode,
        defaultPlaybackRate: state.defaultPlaybackRate,
        defaultCutThreshold: state.defaultCutThreshold,
        defaultMinShotSec: state.defaultMinShotSec,
        defaultPacingWindowSec: state.defaultPacingWindowSec,
        autoOpenOnComplete: state.autoOpenOnComplete,
        desktopNotifications: state.desktopNotifications,
        libraryViewMode: state.libraryViewMode,
        showLibraryPageInspector: state.showLibraryPageInspector,
        collapsedGroupIds: state.collapsedGroupIds,
        inspectorCollapsed: state.inspectorCollapsed,
        recentAnalysisIds: state.recentAnalysisIds,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyDensityToDom(state.density);
          applyThemeToDom(state.theme);
          applyPointerCursorToDom(state.pointerCursor);
          syncElectronTitleBarOverlay(state.theme, state.density);
        }
      },
    },
  ),
);
