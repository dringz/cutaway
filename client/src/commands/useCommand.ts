import { useCallback, useMemo } from 'react';
import { useAnalysisStore } from '@/state/analysisStore';
import { useHistoryStore } from '@/state/historyStore';
import { usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { COMMANDS, COMMAND_MAP, getCommandContext } from './definitions';
import { formatShortcut } from './formatShortcut';
import type { Command, CommandCategory, CommandContext } from './types';

export interface BoundCommand {
  command: Command;
  enabled: boolean;
  checked: boolean;
  shortcutText: string;
  run: (args?: unknown) => void;
}

/**
 * Reactive command context subscribed to the stores that drive command
 * availability (`when`) and checked states (`checked`). Intentionally does
 * NOT subscribe to `currentTime` so menus and toolbars do not re-render every frame.
 */
export function useCommandContext(): CommandContext {
  const analysis = useAnalysisStore((s) => s.analysis);
  const activeId = useAnalysisStore((s) => s.activeId);
  const shots = useAnalysisStore((s) => s.shots);
  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const playbackRate = usePlaybackStore((s) => s.playbackRate);
  const loopActiveShot = usePlaybackStore((s) => s.loopActiveShot);
  const viewMode = usePrefsStore((s) => s.viewMode);
  const showLibrary = usePrefsStore((s) => s.showLibrary);
  const showInspector = usePrefsStore((s) => s.showInspector);
  const density = usePrefsStore((s) => s.density);
  const theme = usePrefsStore((s) => s.theme);
  const pointerCursor = usePrefsStore((s) => s.pointerCursor);
  const language = usePrefsStore((s) => s.language);
  const timelinePreset = usePrefsStore((s) => s.timelinePreset);
  const history = useHistoryStore((s) => s.history);
  const activePage = useUIStore((s) => s.activePage);
  const importOpen = useUIStore((s) => s.importOpen);
  const shortcutsOpen = useUIStore((s) => s.shortcutsOpen);
  const aboutOpen = useUIStore((s) => s.aboutOpen);
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen);
  const onboardingOpen = useUIStore((s) => s.onboardingOpen);

  return useMemo<CommandContext>(() => {
    const historyApi = useHistoryStore.getState();
    // Reference `history` so memo recomputes whenever undo/redo stacks change
    void history;
    return {
      activePage,
      analysis,
      activeId,
      shots,
      currentTime: usePlaybackStore.getState().currentTime,
      isPlaying,
      playbackRate,
      loopActiveShot,
      viewMode,
      showLibrary,
      showInspector,
      density,
      theme,
      pointerCursor,
      language,
      timelinePreset,
      canUndo: historyApi.canUndo(activeId),
      canRedo: historyApi.canRedo(activeId),
      undoMeta: historyApi.peekUndo(activeId),
      redoMeta: historyApi.peekRedo(activeId),
      hasModalOpen:
        importOpen || shortcutsOpen || aboutOpen || commandPaletteOpen || onboardingOpen,
    };
  }, [
    activePage,
    analysis,
    activeId,
    shots,
    isPlaying,
    playbackRate,
    loopActiveShot,
    viewMode,
    showLibrary,
    showInspector,
    density,
    theme,
    pointerCursor,
    language,
    timelinePreset,
    history,
    importOpen,
    shortcutsOpen,
    aboutOpen,
    commandPaletteOpen,
    onboardingOpen,
  ]);
}

export function useCommand(id: string): {
  command: Command | undefined;
  enabled: boolean;
  checked: boolean;
  shortcutText: string;
  run: (args?: unknown) => void;
} {
  const ctx = useCommandContext();
  const command = COMMAND_MAP.get(id);

  const enabled = command ? (command.when ? command.when(ctx) : true) : false;
  const checked = command && command.checked ? command.checked(ctx) : false;
  const shortcutText = command?.shortcut ? formatShortcut(command.shortcut) : '';

  const run = useCallback(
    (args?: unknown) => {
      const cmd = COMMAND_MAP.get(id);
      if (!cmd) return;
      const freshCtx = getCommandContext();
      if (cmd.when && !cmd.when(freshCtx)) return;
      void cmd.run(freshCtx, args);
    },
    [id],
  );

  return { command, enabled, checked, shortcutText, run };
}

export function useCommandList(category?: CommandCategory): BoundCommand[] {
  const ctx = useCommandContext();

  return useMemo(() => {
    const filtered = category ? COMMANDS.filter((c) => c.category === category) : COMMANDS;
    return filtered.map((command) => ({
      command,
      enabled: command.when ? command.when(ctx) : true,
      checked: command.checked ? command.checked(ctx) : false,
      shortcutText: command.shortcut ? formatShortcut(command.shortcut) : '',
      run: (args?: unknown) => {
        const freshCtx = getCommandContext();
        if (command.when && !command.when(freshCtx)) return;
        void command.run(freshCtx, args);
      },
    }));
  }, [category, ctx]);
}
