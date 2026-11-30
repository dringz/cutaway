import { runtimeCapabilities } from '@/lib/runtime';
import { frameAtTime } from '@shared/analytics';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Columns2,
  Command as CommandIcon,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  FolderPlus,
  Gauge,
  Globe,
  HardDrive,
  Info,
  Keyboard,
  LayoutGrid,
  List,
  Maximize2,
  Monitor,
  MousePointerClick,
  Palette,
  PanelLeft,
  PanelRight,
  Pencil,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { DEFAULT_CUT_CONFIG } from '@shared/analytics';
import { downloadShotsCsv, downloadShotsJson } from '@/lib/exportShots';
import { useAnalysisStore } from '@/state/analysisStore';
import { useHistoryStore } from '@/state/historyStore';
import { usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import type { Command, CommandContext } from './types';

const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;

export function getCommandContext(): CommandContext {
  const analysisState = useAnalysisStore.getState();
  const playbackState = usePlaybackStore.getState();
  const prefsState = usePrefsStore.getState();
  const historyState = useHistoryStore.getState();
  const uiState = useUIStore.getState();

  const activeId = analysisState.activeId;

  return {
    activePage: uiState.activePage,
    analysis: analysisState.analysis,
    activeId,
    shots: analysisState.shots,
    currentTime: playbackState.currentTime,
    isPlaying: playbackState.isPlaying,
    playbackRate: playbackState.playbackRate,
    loopActiveShot: playbackState.loopActiveShot,
    viewMode: prefsState.viewMode,
    showLibrary: prefsState.showLibrary,
    showInspector: prefsState.showInspector,
    density: prefsState.density,
    theme: prefsState.theme,
    pointerCursor: prefsState.pointerCursor,
    language: prefsState.language,
    timelinePreset: prefsState.timelinePreset,
    canUndo: historyState.canUndo(activeId),
    canRedo: historyState.canRedo(activeId),
    undoMeta: historyState.peekUndo(activeId),
    redoMeta: historyState.peekRedo(activeId),
    hasModalOpen:
      uiState.importOpen ||
      uiState.shortcutsOpen ||
      uiState.aboutOpen ||
      uiState.commandPaletteOpen ||
      uiState.onboardingOpen,
  };
}

const rateCommands: Command[] = PLAYBACK_RATES.map((rate) => ({
  id: `playback.rate.${rate}`,
  category: 'playback',
  titleKey: 'menu:commands.rate',
  titleParams: { rate: String(rate) },
  icon: Gauge,
  when: (ctx) => ctx.analysis !== null,
  checked: (ctx) => Math.abs(ctx.playbackRate - rate) < 0.01,
  run: () => {
    usePlaybackStore.getState().setPlaybackRate(rate);
  },
}));

const allCommands: readonly Command[] = [
  // File
  {
    id: 'file.import',
    category: 'file',
    titleKey: 'menu:commands.import',
    icon: FolderOpen,
    shortcut: 'Mod+O',
    allowInInput: true,
    run: () => {
      useUIStore.getState().openImport('upload');
    },
  },
  {
    id: 'file.importLocalPath',
    category: 'file',
    titleKey: 'menu:commands.importLocalPath',
    icon: HardDrive,
    shortcut: 'Mod+Shift+O',
    allowInInput: true,
    run: () => {
      useUIStore.getState().openImport('local-path');
    },
  },
  {
    id: 'library.newGroup',
    category: 'file',
    titleKey: 'menu:commands.newGroup',
    icon: FolderPlus,
    when: (ctx) => ctx.activePage === 'library',
    run: () => {
      useUIStore.getState().triggerNewGroup();
    },
  },
  {
    id: 'file.rename',
    category: 'file',
    titleKey: 'menu:commands.rename',
    icon: Pencil,
    shortcut: 'F2',
    when: (ctx) => ctx.analysis !== null,
    run: () => {
      useUIStore.getState().triggerRenameTitle();
    },
  },
  {
    id: 'file.exportCsv',
    category: 'file',
    titleKey: 'menu:commands.exportCsv',
    icon: FileSpreadsheet,
    when: (ctx) => ctx.analysis !== null && ctx.shots.length > 0,
    run: (ctx) => {
      if (!ctx.analysis) return;
      downloadShotsCsv(ctx.analysis, ctx.shots);
    },
  },
  {
    id: 'file.exportJson',
    category: 'file',
    titleKey: 'menu:commands.exportJson',
    icon: FileJson,
    when: (ctx) => ctx.analysis !== null && ctx.shots.length > 0,
    run: (ctx) => {
      if (!ctx.analysis) return;
      downloadShotsJson(ctx.analysis, ctx.shots);
    },
  },
  {
    id: 'file.deleteAnalysis',
    category: 'file',
    titleKey: 'menu:commands.deleteAnalysis',
    icon: Trash2,
    when: (ctx) => ctx.analysis !== null,
    run: async (ctx) => {
      if (!ctx.analysis) return;
      await useAnalysisStore.getState().deleteAnalysisById(ctx.analysis.id);
    },
  },

  // Edit
  {
    id: 'edit.undo',
    category: 'edit',
    titleKey: 'menu:commands.undo',
    icon: Undo2,
    shortcut: 'Mod+Z',
    when: (ctx) => ctx.canUndo,
    run: async () => {
      await useAnalysisStore.getState().undo();
    },
  },
  {
    id: 'edit.redo',
    category: 'edit',
    titleKey: 'menu:commands.redo',
    icon: Redo2,
    shortcut: 'Mod+Shift+Z',
    altShortcuts: ['Ctrl+Y'],
    when: (ctx) => ctx.canRedo,
    run: async () => {
      await useAnalysisStore.getState().redo();
    },
  },
  {
    id: 'edit.toggleCut',
    category: 'edit',
    titleKey: 'menu:commands.toggleCut',
    icon: Scissors,
    shortcut: 'C',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: (ctx) => {
      if (!ctx.analysis) return;
      const frame = frameAtTime(ctx.currentTime, ctx.analysis.fps, ctx.analysis.frameTimesSec);
      useAnalysisStore.getState().toggleCutAtFrame(frame);
    },
  },
  {
    id: 'edit.resetManualEdits',
    category: 'edit',
    titleKey: 'menu:commands.resetManualEdits',
    icon: RotateCcw,
    when: (ctx) =>
      ctx.analysis !== null &&
      (ctx.analysis.manualEdits.addedFrames.length > 0 ||
        ctx.analysis.manualEdits.removedFrames.length > 0),
    run: () => {
      useAnalysisStore.getState().resetManualEdits();
    },
  },
  {
    id: 'edit.resetConfig',
    category: 'edit',
    titleKey: 'menu:commands.resetConfig',
    icon: SlidersHorizontal,
    when: (ctx) =>
      ctx.analysis !== null &&
      (ctx.analysis.config.threshold !== DEFAULT_CUT_CONFIG.threshold ||
        ctx.analysis.config.minShotSec !== DEFAULT_CUT_CONFIG.minShotSec ||
        ctx.analysis.config.pacingWindowSec !== DEFAULT_CUT_CONFIG.pacingWindowSec),
    run: () => {
      useAnalysisStore.getState().resetConfig();
    },
  },

  // Navigation & View
  {
    id: 'nav.workspace',
    category: 'view',
    titleKey: 'menu:commands.navWorkspace',
    icon: Clapperboard,
    shortcut: 'Mod+1',
    allowInInput: true,
    checked: (ctx) => ctx.activePage === 'workspace',
    run: () => {
      useUIStore.getState().setActivePage('workspace');
    },
  },
  {
    id: 'nav.library',
    category: 'view',
    titleKey: 'menu:commands.navLibrary',
    icon: LayoutGrid,
    shortcut: 'Mod+2',
    allowInInput: true,
    checked: (ctx) => ctx.activePage === 'library',
    run: () => {
      useUIStore.getState().setActivePage('library');
    },
  },
  {
    id: 'nav.settings',
    category: 'view',
    titleKey: 'menu:commands.navSettings',
    icon: Settings,
    shortcut: 'Mod+,',
    allowInInput: true,
    checked: (ctx) => ctx.activePage === 'settings',
    run: () => {
      useUIStore.getState().toggleSettingsPage();
    },
  },
  {
    id: 'view.mode.workbench',
    category: 'view',
    titleKey: 'menu:commands.modeWorkbench',
    icon: Columns2,
    shortcut: '1',
    when: (ctx) => ctx.activePage === 'workspace',
    checked: (ctx) => ctx.viewMode === 'workbench',
    run: () => {
      usePrefsStore.getState().setViewMode('workbench');
    },
  },
  {
    id: 'view.mode.storyboard',
    category: 'view',
    titleKey: 'menu:commands.modeStoryboard',
    icon: LayoutGrid,
    shortcut: '2',
    when: (ctx) => ctx.activePage === 'workspace',
    checked: (ctx) => ctx.viewMode === 'storyboard',
    run: () => {
      usePrefsStore.getState().setViewMode('storyboard');
    },
  },
  {
    id: 'view.mode.monitor',
    category: 'view',
    titleKey: 'menu:commands.modeMonitor',
    icon: Monitor,
    shortcut: '3',
    when: (ctx) => ctx.activePage === 'workspace',
    checked: (ctx) => ctx.viewMode === 'monitor',
    run: () => {
      usePrefsStore.getState().setViewMode('monitor');
    },
  },
  {
    id: 'library.viewMode.grid',
    category: 'view',
    titleKey: 'menu:commands.libraryViewGrid',
    icon: LayoutGrid,
    when: (ctx) => ctx.activePage === 'library',
    checked: () => usePrefsStore.getState().libraryViewMode === 'grid',
    run: () => {
      usePrefsStore.getState().setLibraryViewMode('grid');
    },
  },
  {
    id: 'library.viewMode.list',
    category: 'view',
    titleKey: 'menu:commands.libraryViewList',
    icon: List,
    when: (ctx) => ctx.activePage === 'library',
    checked: () => usePrefsStore.getState().libraryViewMode === 'list',
    run: () => {
      usePrefsStore.getState().setLibraryViewMode('list');
    },
  },
  {
    id: 'view.toggleLibrary',
    category: 'view',
    titleKey: 'menu:commands.toggleLibrary',
    icon: PanelLeft,
    shortcut: 'Mod+B',
    allowInInput: true,
    when: (ctx) => ctx.activePage === 'workspace',
    checked: (ctx) => ctx.showLibrary,
    run: () => {
      usePrefsStore.getState().toggleLibrary();
    },
  },
  {
    id: 'view.toggleInspector',
    category: 'view',
    titleKey: 'menu:commands.toggleInspector',
    icon: PanelRight,
    shortcut: 'Mod+Alt+B',
    allowInInput: true,
    when: (ctx) => ctx.activePage === 'workspace' || ctx.activePage === 'library',
    checked: (ctx) =>
      ctx.activePage === 'library'
        ? usePrefsStore.getState().showLibraryPageInspector
        : ctx.showInspector,
    run: (ctx) => {
      if (ctx.activePage === 'library') {
        usePrefsStore.getState().toggleLibraryPageInspector();
      } else {
        usePrefsStore.getState().toggleInspector();
      }
    },
  },
  {
    id: 'view.focusLibrarySearch',
    category: 'view',
    titleKey: 'menu:commands.focusLibrarySearch',
    icon: Search,
    shortcut: 'Mod+F',
    allowInInput: true,
    when: (ctx) => ctx.activePage === 'workspace',
    run: () => {
      const prefs = usePrefsStore.getState();
      if (!prefs.showLibrary) {
        prefs.setShowLibrary(true);
      }
      useUIStore.getState().focusLibrarySearch();
    },
  },
  {
    id: 'view.timeline.preset.overview',
    category: 'view',
    titleKey: 'menu:commands.timelinePresetOverview',
    checked: (ctx) => ctx.timelinePreset === 'overview',
    run: () => {
      usePrefsStore.getState().setTimelinePreset('overview');
    },
  },
  {
    id: 'view.timeline.preset.pacing',
    category: 'view',
    titleKey: 'menu:commands.timelinePresetPacing',
    checked: (ctx) => ctx.timelinePreset === 'pacing',
    run: () => {
      usePrefsStore.getState().setTimelinePreset('pacing');
    },
  },
  {
    id: 'view.timeline.preset.review',
    category: 'view',
    titleKey: 'menu:commands.timelinePresetReview',
    checked: (ctx) => ctx.timelinePreset === 'review',
    run: () => {
      usePrefsStore.getState().setTimelinePreset('review');
    },
  },
  {
    id: 'view.timeline.preset.all',
    category: 'view',
    titleKey: 'menu:commands.timelinePresetAll',
    checked: (ctx) => ctx.timelinePreset === 'all',
    run: () => {
      usePrefsStore.getState().setTimelinePreset('all');
    },
  },
  {
    id: 'view.timeline.zoomIn',
    category: 'view',
    titleKey: 'menu:commands.timelineZoomIn',
    icon: ZoomIn,
    shortcut: '=',
    altShortcuts: ['+'],
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: () => {
      useUIStore.getState().dispatchTimelineZoom({ type: 'in' });
    },
  },
  {
    id: 'view.timeline.zoomOut',
    category: 'view',
    titleKey: 'menu:commands.timelineZoomOut',
    icon: ZoomOut,
    shortcut: '-',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: () => {
      useUIStore.getState().dispatchTimelineZoom({ type: 'out' });
    },
  },
  {
    id: 'view.timeline.zoomFit',
    category: 'view',
    titleKey: 'menu:commands.timelineZoomFit',
    icon: Maximize2,
    shortcut: '0',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: () => {
      useUIStore.getState().dispatchTimelineZoom({ type: 'fit' });
    },
  },
  {
    id: 'view.uiZoomIn',
    category: 'view',
    titleKey: 'menu:commands.uiZoomIn',
    icon: ZoomIn,
    shortcut: 'Mod+=',
    altShortcuts: ['Mod++'],
    allowInInput: true,
    run: () => {
      usePrefsStore.getState().stepUiZoom(1);
    },
  },
  {
    id: 'view.uiZoomOut',
    category: 'view',
    titleKey: 'menu:commands.uiZoomOut',
    icon: ZoomOut,
    shortcut: 'Mod+-',
    allowInInput: true,
    run: () => {
      usePrefsStore.getState().stepUiZoom(-1);
    },
  },
  {
    id: 'view.uiZoomReset',
    category: 'view',
    titleKey: 'menu:commands.uiZoomReset',
    icon: Maximize2,
    shortcut: 'Mod+0',
    allowInInput: true,
    run: () => {
      usePrefsStore.getState().resetUiZoom();
    },
  },
  {
    id: 'view.density.comfortable',
    category: 'view',
    titleKey: 'menu:commands.densityComfortable',
    checked: (ctx) => ctx.density === 'comfortable',
    run: () => {
      usePrefsStore.getState().setDensity('comfortable');
    },
  },
  {
    id: 'view.density.compact',
    category: 'view',
    titleKey: 'menu:commands.densityCompact',
    checked: (ctx) => ctx.density === 'compact',
    run: () => {
      usePrefsStore.getState().setDensity('compact');
    },
  },
  {
    id: 'view.theme.paper',
    category: 'view',
    titleKey: 'menu:commands.themePaper',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'paper',
    run: () => {
      usePrefsStore.getState().setTheme('paper');
    },
  },
  {
    id: 'view.theme.mist',
    category: 'view',
    titleKey: 'menu:commands.themeMist',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'mist',
    run: () => {
      usePrefsStore.getState().setTheme('mist');
    },
  },
  {
    id: 'view.theme.graphite',
    category: 'view',
    titleKey: 'menu:commands.themeGraphite',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'graphite',
    run: () => {
      usePrefsStore.getState().setTheme('graphite');
    },
  },
  {
    id: 'view.theme.obsidian',
    category: 'view',
    titleKey: 'menu:commands.themeObsidian',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'obsidian',
    run: () => {
      usePrefsStore.getState().setTheme('obsidian');
    },
  },
  {
    id: 'view.theme.paper-neutral',
    category: 'view',
    titleKey: 'menu:commands.themePaperNeutral',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'paper-neutral',
    run: () => {
      usePrefsStore.getState().setTheme('paper-neutral');
    },
  },
  {
    id: 'view.theme.mist-neutral',
    category: 'view',
    titleKey: 'menu:commands.themeMistNeutral',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'mist-neutral',
    run: () => {
      usePrefsStore.getState().setTheme('mist-neutral');
    },
  },
  {
    id: 'view.theme.graphite-neutral',
    category: 'view',
    titleKey: 'menu:commands.themeGraphiteNeutral',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'graphite-neutral',
    run: () => {
      usePrefsStore.getState().setTheme('graphite-neutral');
    },
  },
  {
    id: 'view.theme.obsidian-neutral',
    category: 'view',
    titleKey: 'menu:commands.themeObsidianNeutral',
    icon: Palette,
    checked: (ctx) => ctx.theme === 'obsidian-neutral',
    run: () => {
      usePrefsStore.getState().setTheme('obsidian-neutral');
    },
  },
  {
    id: 'view.togglePointerCursor',
    category: 'view',
    titleKey: 'menu:commands.togglePointerCursor',
    icon: MousePointerClick,
    checked: (ctx) => ctx.pointerCursor,
    run: () => {
      usePrefsStore.getState().togglePointerCursor();
    },
  },
  {
    id: 'view.lang.system',
    category: 'view',
    titleKey: 'menu:commands.langSystem',
    icon: Globe,
    checked: (ctx) => ctx.language === 'system',
    run: () => {
      usePrefsStore.getState().setLanguage('system');
    },
  },
  {
    id: 'view.lang.zh-CN',
    category: 'view',
    titleKey: 'menu:commands.langZhCN',
    icon: Globe,
    checked: (ctx) => ctx.language === 'zh-CN',
    run: () => {
      usePrefsStore.getState().setLanguage('zh-CN');
    },
  },
  {
    id: 'view.lang.en',
    category: 'view',
    titleKey: 'menu:commands.langEn',
    icon: Globe,
    checked: (ctx) => ctx.language === 'en',
    run: () => {
      usePrefsStore.getState().setLanguage('en');
    },
  },
  {
    id: 'view.commandPalette',
    category: 'view',
    titleKey: 'menu:commands.commandPalette',
    icon: CommandIcon,
    shortcut: 'Mod+K',
    allowInInput: true,
    allowWhenModalOpen: true,
    run: () => {
      useUIStore.getState().toggleCommandPalette();
    },
  },

  // Playback
  {
    id: 'playback.toggle',
    category: 'playback',
    titleKey: 'menu:commands.playbackToggle',
    icon: Play,
    shortcut: 'Space',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: () => {
      usePlaybackStore.getState().togglePlay();
    },
  },
  {
    id: 'playback.prevCut',
    category: 'playback',
    titleKey: 'menu:commands.prevCut',
    icon: SkipBack,
    shortcut: '[',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null && ctx.shots.length > 0,
    run: (ctx) => {
      usePlaybackStore.getState().jumpCut(-1, ctx.shots);
    },
  },
  {
    id: 'playback.nextCut',
    category: 'playback',
    titleKey: 'menu:commands.nextCut',
    icon: SkipForward,
    shortcut: ']',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null && ctx.shots.length > 0,
    run: (ctx) => {
      usePlaybackStore.getState().jumpCut(1, ctx.shots);
    },
  },
  {
    id: 'playback.stepBack',
    category: 'playback',
    titleKey: 'menu:commands.stepBack',
    icon: ChevronLeft,
    shortcut: 'ArrowLeft',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: (ctx) => {
      if (!ctx.analysis) return;
      usePlaybackStore.getState().stepFrame(-1, ctx.analysis.fps, ctx.analysis.durationSec, ctx.analysis.frameTimesSec);
    },
  },
  {
    id: 'playback.stepForward',
    category: 'playback',
    titleKey: 'menu:commands.stepForward',
    icon: ChevronRight,
    shortcut: 'ArrowRight',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    run: (ctx) => {
      if (!ctx.analysis) return;
      usePlaybackStore.getState().stepFrame(1, ctx.analysis.fps, ctx.analysis.durationSec, ctx.analysis.frameTimesSec);
    },
  },
  {
    id: 'playback.toggleLoop',
    category: 'playback',
    titleKey: 'menu:commands.toggleLoop',
    icon: Repeat,
    shortcut: 'L',
    when: (ctx) => ctx.activePage === 'workspace' && ctx.analysis !== null,
    checked: (ctx) => ctx.loopActiveShot,
    run: () => {
      usePlaybackStore.getState().toggleLoop();
    },
  },
  ...rateCommands,

  // Help
  {
    id: 'help.shortcuts',
    category: 'help',
    titleKey: 'menu:commands.shortcuts',
    icon: Keyboard,
    shortcut: '?',
    run: () => {
      useUIStore.getState().toggleShortcuts();
    },
  },
  {
    id: 'help.onboarding',
    category: 'help',
    titleKey: 'menu:commands.onboarding',
    icon: Sparkles,
    run: () => {
      useUIStore.getState().setOnboardingOpen(true);
    },
  },
  {
    id: 'help.about',
    category: 'help',
    titleKey: 'menu:commands.about',
    icon: Info,
    run: () => {
      useUIStore.getState().setAboutOpen(true);
    },
  },
];

export const COMMANDS = runtimeCapabilities.importByPath
  ? allCommands
  : allCommands.filter(command => command.id !== 'file.importLocalPath');

export const COMMAND_MAP: ReadonlyMap<string, Command> = new Map(
  COMMANDS.map((cmd) => [cmd.id, cmd]),
);

const COMMAND_ALIASES: Readonly<Record<string, string>> = {
  'library.view.grid': 'library.viewMode.grid',
  'library.view.list': 'library.viewMode.list',
  'library.toggleInspector': 'view.toggleInspector',
};

export function getCommandById(id: string): Command | undefined {
  return COMMAND_MAP.get(COMMAND_ALIASES[id] ?? id);
}

export function executeCommand(id: string, args?: unknown): boolean {
  const cmd = getCommandById(id);
  if (!cmd) return false;
  const ctx = getCommandContext();
  if (cmd.when && !cmd.when(ctx)) return false;
  void cmd.run(ctx, args);
  return true;
}
