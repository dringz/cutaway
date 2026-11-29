import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useCommandContext } from '@/commands/useCommand';
import { setMenuLocale, syncNativeMenu, type NativeMenuSnapshot } from '@/lib/desktop';
import type { HistoryEntry } from '@/lib/history';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePrefsStore } from '@/state/prefsStore';

function translateHistoryAction(
  entry: HistoryEntry | null,
  t: (key: string, params?: Record<string, string | number>) => string,
): string | null {
  if (!entry) return null;
  const translated = t(entry.labelKey, entry.labelParams);
  return translated || null;
}

/**
 * Synchronizes the Electron macOS native application menu with reactive app state
 * (active page, workspace/library modes, inspector visibility, recent items, undo/redo,
 * zoom, and locale) without subscribing to 60fps `currentTime`.
 */
export function useNativeMenuSync(): void {
  const { t, i18n } = useTranslation(['menu', 'common']);
  const ctx = useCommandContext();

  const summaries = useAnalysisStore((s) => s.summaries);
  const activeId = useAnalysisStore((s) => s.activeId);

  const recentAnalysisIds = usePrefsStore((s) => s.recentAnalysisIds);
  const showLibraryPageInspector = usePrefsStore((s) => s.showLibraryPageInspector);
  const libraryViewMode = usePrefsStore((s) => s.libraryViewMode);
  const uiZoom = usePrefsStore((s) => s.uiZoom);
  const language = usePrefsStore((s) => s.language);

  const resolvedLocale = i18n.language;

  React.useEffect(() => {
    setMenuLocale(resolvedLocale);
  }, [resolvedLocale, language]);

  const recentItems = React.useMemo(() => {
    const byId = new Map(summaries.map((item) => [item.id, item]));
    return recentAnalysisIds
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => ({ id: item.id, title: item.title }));
  }, [recentAnalysisIds, summaries]);

  const rawT = t as unknown as (key: string, params?: Record<string, string | number>) => string;

  const undoLabel = React.useMemo(() => {
    if (!ctx.canUndo) return null;
    const action = translateHistoryAction(ctx.undoMeta, rawT);
    return action ? t('menu:commands.undoNamed', { action }) : t('menu:commands.undo');
  }, [ctx.canUndo, ctx.undoMeta, rawT, t]);

  const redoLabel = React.useMemo(() => {
    if (!ctx.canRedo) return null;
    const action = translateHistoryAction(ctx.redoMeta, rawT);
    return action ? t('menu:commands.redoNamed', { action }) : t('menu:commands.redo');
  }, [ctx.canRedo, ctx.redoMeta, rawT, t]);

  const snapshot = React.useMemo<NativeMenuSnapshot>(
    () => ({
      locale: resolvedLocale,
      activePage: ctx.activePage,
      viewMode: ctx.viewMode,
      showLibrary: ctx.showLibrary,
      showInspector: ctx.showInspector,
      showLibraryPageInspector,
      libraryViewMode,
      timelinePreset: ctx.timelinePreset,
      loopActiveShot: ctx.loopActiveShot,
      playbackRate: ctx.playbackRate,
      canUndo: ctx.canUndo,
      canRedo: ctx.canRedo,
      undoLabel,
      redoLabel,
      hasAnalysis: ctx.analysis !== null,
      uiZoom,
      recentItems,
      activeAnalysisId: activeId,
    }),
    [
      resolvedLocale,
      ctx.activePage,
      ctx.viewMode,
      ctx.showLibrary,
      ctx.showInspector,
      showLibraryPageInspector,
      libraryViewMode,
      ctx.timelinePreset,
      ctx.loopActiveShot,
      ctx.playbackRate,
      ctx.canUndo,
      ctx.canRedo,
      undoLabel,
      redoLabel,
      ctx.analysis,
      uiZoom,
      recentItems,
      activeId,
    ],
  );

  React.useEffect(() => {
    syncNativeMenu(snapshot);
  }, [snapshot]);
}
