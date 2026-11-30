import { runtimeCapabilities } from '@/lib/runtime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { executeCommand, getCommandById } from '@/commands/definitions';
import { formatShortcut, isMac } from '@/commands/formatShortcut';
import { useCommandContext } from '@/commands/useCommand';
import type { HistoryEntry } from '@/lib/history';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from '@/components/ui/menubar';

const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;

function translateHistoryAction(
  entry: HistoryEntry | null,
  t: (key: string, params?: Record<string, string | number>) => string,
): string | null {
  if (!entry) return null;
  const translated = t(entry.labelKey, entry.labelParams);
  return translated || null;
}

function dispatchLibraryModKey(key: string): void {
  if (typeof window === 'undefined') return;
  const mac = isMac();
  // Defer past Radix menu close focus restoration so the page listener handles it cleanly
  requestAnimationFrame(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        ctrlKey: !mac,
        metaKey: mac,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

export function AppMenubar(): React.JSX.Element {
  const { t } = useTranslation(['menu', 'common']);
  const ctx = useCommandContext();

  const summaries = useAnalysisStore((s) => s.summaries);
  const activeId = useAnalysisStore((s) => s.activeId);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);
  const recentAnalysisIds = usePrefsStore((s) => s.recentAnalysisIds);
  const showLibraryPageInspector = usePrefsStore((s) => s.showLibraryPageInspector);
  const libraryViewMode = usePrefsStore((s) => s.libraryViewMode);
  const setAboutOpen = useUIStore((s) => s.setAboutOpen);
  const setActivePage = useUIStore((s) => s.setActivePage);
  const previousPage = useUIStore((s) => s.previousPage);

  const recentItems = React.useMemo(() => {
    const byId = new Map(summaries.map((item) => [item.id, item]));
    return recentAnalysisIds
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [recentAnalysisIds, summaries]);

  const rawT = t as unknown as (key: string, params?: Record<string, string | number>) => string;

  const isEnabled = (id: string): boolean => {
    const cmd = getCommandById(id);
    if (!cmd) return false;
    return cmd.when ? cmd.when(ctx) : true;
  };

  const shortcutFor = (id: string): string => {
    const cmd = getCommandById(id);
    return cmd?.shortcut ? formatShortcut(cmd.shortcut) : '';
  };

  const undoActionText = translateHistoryAction(ctx.undoMeta, rawT);
  const redoActionText = translateHistoryAction(ctx.redoMeta, rawT);

  const undoLabel =
    ctx.canUndo && undoActionText
      ? t('menu:commands.undoNamed', { action: undoActionText })
      : t('menu:commands.undo');

  const redoLabel =
    ctx.canRedo && redoActionText
      ? t('menu:commands.redoNamed', { action: redoActionText })
      : t('menu:commands.redo');

  const isWorkspace = ctx.activePage === 'workspace';
  const isLibrary = ctx.activePage === 'library';
  const isSettings = ctx.activePage === 'settings';

  return (
    <Menubar>
      {/* File */}
      <MenubarMenu>
        <MenubarTrigger>{t('menu:file')}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => executeCommand('file.import')}>
            <span>{t('menu:commands.import')}</span>
            <MenubarShortcut>{shortcutFor('file.import')}</MenubarShortcut>
          </MenubarItem>
          {runtimeCapabilities.importByPath && <MenubarItem onSelect={() => executeCommand('file.importLocalPath')}>
            <span>{t('menu:commands.importLocalPath')}</span>
            <MenubarShortcut>{shortcutFor('file.importLocalPath')}</MenubarShortcut>
          </MenubarItem>}

          {!isSettings && (
            <MenubarSub>
              <MenubarSubTrigger>{t('menu:submenus.recent')}</MenubarSubTrigger>
              <MenubarSubContent>
                {recentItems.length === 0 ? (
                  <MenubarItem disabled>{t('menu:submenus.noRecent')}</MenubarItem>
                ) : (
                  recentItems.map((item) => (
                    <MenubarItem
                      key={item.id}
                      onSelect={() => {
                        setActivePage('workspace');
                        void selectAnalysis(item.id);
                      }}
                    >
                      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                        {item.id === activeId && (
                          <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                        )}
                      </span>
                      <span className="max-w-[220px] truncate">{item.title}</span>
                    </MenubarItem>
                  ))
                )}
              </MenubarSubContent>
            </MenubarSub>
          )}

          {isWorkspace && (
            <>
              <MenubarSeparator />

              <MenubarItem
                disabled={!isEnabled('file.rename')}
                onSelect={() => executeCommand('file.rename')}
              >
                <span>{t('menu:commands.rename')}</span>
                <MenubarShortcut>{shortcutFor('file.rename')}</MenubarShortcut>
              </MenubarItem>

              <MenubarSub>
                <MenubarSubTrigger disabled={!isEnabled('file.exportCsv')}>
                  {t('menu:submenus.export')}
                </MenubarSubTrigger>
                <MenubarSubContent>
                  <MenubarItem
                    disabled={!isEnabled('file.exportCsv')}
                    onSelect={() => executeCommand('file.exportCsv')}
                  >
                    {t('menu:commands.exportCsv')}
                  </MenubarItem>
                  <MenubarItem
                    disabled={!isEnabled('file.exportJson')}
                    onSelect={() => executeCommand('file.exportJson')}
                  >
                    {t('menu:commands.exportJson')}
                  </MenubarItem>
                </MenubarSubContent>
              </MenubarSub>

              <MenubarSeparator />

              <MenubarItem onSelect={() => executeCommand('nav.settings')}>
                <span>{t('menu:commands.navSettings')}</span>
                <MenubarShortcut>{shortcutFor('nav.settings')}</MenubarShortcut>
              </MenubarItem>

              <MenubarSeparator />

              <MenubarItem
                destructive
                disabled={!isEnabled('file.deleteAnalysis')}
                onSelect={() => executeCommand('file.deleteAnalysis')}
              >
                <span>{t('menu:commands.deleteAnalysis')}</span>
              </MenubarItem>
            </>
          )}

          {isLibrary && (
            <>
              <MenubarSeparator />

              <MenubarItem onSelect={() => executeCommand('library.newGroup')}>
                <span>{t('menu:commands.newGroup')}</span>
              </MenubarItem>

              <MenubarSeparator />

              <MenubarItem onSelect={() => executeCommand('nav.settings')}>
                <span>{t('menu:commands.navSettings')}</span>
                <MenubarShortcut>{shortcutFor('nav.settings')}</MenubarShortcut>
              </MenubarItem>
            </>
          )}

          {isSettings && (
            <>
              <MenubarSeparator />

              <MenubarItem onSelect={() => setActivePage(previousPage)}>
                <span>
                  {previousPage === 'library'
                    ? t('menu:commands.backToLibrary')
                    : t('menu:commands.backToWorkspace')}
                </span>
                <MenubarShortcut>{shortcutFor('nav.settings')}</MenubarShortcut>
              </MenubarItem>
            </>
          )}
        </MenubarContent>
      </MenubarMenu>

      {/* Edit (Workspace & Library) */}
      {isWorkspace && (
        <MenubarMenu>
          <MenubarTrigger>{t('menu:edit')}</MenubarTrigger>
          <MenubarContent>
            <MenubarItem
              disabled={!ctx.canUndo}
              onSelect={() => executeCommand('edit.undo')}
            >
              <span className="max-w-[200px] truncate">{undoLabel}</span>
              <MenubarShortcut>{shortcutFor('edit.undo')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              disabled={!ctx.canRedo}
              onSelect={() => executeCommand('edit.redo')}
            >
              <span className="max-w-[200px] truncate">{redoLabel}</span>
              <MenubarShortcut>{shortcutFor('edit.redo')}</MenubarShortcut>
            </MenubarItem>

            <MenubarSeparator />

            <MenubarItem
              disabled={!isEnabled('edit.toggleCut')}
              onSelect={() => executeCommand('edit.toggleCut')}
            >
              <span>{t('menu:commands.toggleCut')}</span>
              <MenubarShortcut>{shortcutFor('edit.toggleCut')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              disabled={!isEnabled('edit.resetManualEdits')}
              onSelect={() => executeCommand('edit.resetManualEdits')}
            >
              <span>{t('menu:commands.resetManualEdits')}</span>
            </MenubarItem>
            <MenubarItem
              disabled={!isEnabled('edit.resetConfig')}
              onSelect={() => executeCommand('edit.resetConfig')}
            >
              <span>{t('menu:commands.resetConfig')}</span>
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
      )}

      {isLibrary && (
        <MenubarMenu>
          <MenubarTrigger>{t('menu:edit')}</MenubarTrigger>
          <MenubarContent>
            <MenubarItem onSelect={() => dispatchLibraryModKey('f')}>
              <span>{t('menu:commands.focusLibrarySearch')}</span>
              <MenubarShortcut>{formatShortcut('Mod+F')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem onSelect={() => dispatchLibraryModKey('a')}>
              <span>{t('menu:commands.selectAll')}</span>
              <MenubarShortcut>{formatShortcut('Mod+A')}</MenubarShortcut>
            </MenubarItem>
          </MenubarContent>
        </MenubarMenu>
      )}

      {/* View */}
      <MenubarMenu>
        <MenubarTrigger>{t('menu:view')}</MenubarTrigger>
        <MenubarContent>
          <MenubarRadioGroup
            value={ctx.activePage}
            onValueChange={(value) => {
              if (value === 'workspace') {
                executeCommand('nav.workspace');
              } else if (value === 'library') {
                executeCommand('nav.library');
              }
            }}
          >
            <MenubarRadioItem value="workspace">
              <span>{t('menu:commands.navWorkspace')}</span>
              <MenubarShortcut>{shortcutFor('nav.workspace')}</MenubarShortcut>
            </MenubarRadioItem>
            <MenubarRadioItem value="library">
              <span>{t('menu:commands.navLibrary')}</span>
              <MenubarShortcut>{shortcutFor('nav.library')}</MenubarShortcut>
            </MenubarRadioItem>
          </MenubarRadioGroup>

          {isWorkspace && (
            <>
              <MenubarSeparator />

              <MenubarRadioGroup
                value={ctx.viewMode}
                onValueChange={(value) => {
                  executeCommand(`view.mode.${value}`);
                }}
              >
                <MenubarRadioItem value="workbench">
                  <span>{t('menu:commands.modeWorkbench')}</span>
                  <MenubarShortcut>{shortcutFor('view.mode.workbench')}</MenubarShortcut>
                </MenubarRadioItem>
                <MenubarRadioItem value="storyboard">
                  <span>{t('menu:commands.modeStoryboard')}</span>
                  <MenubarShortcut>{shortcutFor('view.mode.storyboard')}</MenubarShortcut>
                </MenubarRadioItem>
                <MenubarRadioItem value="monitor">
                  <span>{t('menu:commands.modeMonitor')}</span>
                  <MenubarShortcut>{shortcutFor('view.mode.monitor')}</MenubarShortcut>
                </MenubarRadioItem>
              </MenubarRadioGroup>

              <MenubarSeparator />

              <MenubarCheckboxItem
                checked={ctx.showLibrary}
                onCheckedChange={() => executeCommand('view.toggleLibrary')}
              >
                <span>{t('menu:commands.toggleLibrary')}</span>
                <MenubarShortcut>{shortcutFor('view.toggleLibrary')}</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarCheckboxItem
                checked={ctx.showInspector}
                onCheckedChange={() => executeCommand('view.toggleInspector')}
              >
                <span>{t('menu:commands.toggleInspector')}</span>
                <MenubarShortcut>{shortcutFor('view.toggleInspector')}</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarItem inset onSelect={() => executeCommand('view.focusLibrarySearch')}>
                <span>{t('menu:commands.focusLibrarySearch')}</span>
                <MenubarShortcut>{shortcutFor('view.focusLibrarySearch')}</MenubarShortcut>
              </MenubarItem>

              <MenubarSub>
                <MenubarSubTrigger inset>{t('menu:submenus.timelineFocus')}</MenubarSubTrigger>
                <MenubarSubContent>
                  <MenubarRadioGroup
                    value={ctx.timelinePreset}
                    onValueChange={(value) => {
                      executeCommand(`view.timeline.preset.${value}`);
                    }}
                  >
                    <MenubarRadioItem value="overview">
                      {t('menu:commands.timelinePresetOverview')}
                    </MenubarRadioItem>
                    <MenubarRadioItem value="pacing">
                      {t('menu:commands.timelinePresetPacing')}
                    </MenubarRadioItem>
                    <MenubarRadioItem value="review">
                      {t('menu:commands.timelinePresetReview')}
                    </MenubarRadioItem>
                    <MenubarRadioItem value="all">
                      {t('menu:commands.timelinePresetAll')}
                    </MenubarRadioItem>
                  </MenubarRadioGroup>
                </MenubarSubContent>
              </MenubarSub>

              <MenubarSub>
                <MenubarSubTrigger inset disabled={!isEnabled('view.timeline.zoomIn')}>
                  {t('menu:submenus.timelineZoom')}
                </MenubarSubTrigger>
                <MenubarSubContent>
                  <MenubarItem
                    disabled={!isEnabled('view.timeline.zoomIn')}
                    onSelect={() => executeCommand('view.timeline.zoomIn')}
                  >
                    <span>{t('menu:commands.timelineZoomIn')}</span>
                    <MenubarShortcut>{shortcutFor('view.timeline.zoomIn')}</MenubarShortcut>
                  </MenubarItem>
                  <MenubarItem
                    disabled={!isEnabled('view.timeline.zoomOut')}
                    onSelect={() => executeCommand('view.timeline.zoomOut')}
                  >
                    <span>{t('menu:commands.timelineZoomOut')}</span>
                    <MenubarShortcut>{shortcutFor('view.timeline.zoomOut')}</MenubarShortcut>
                  </MenubarItem>
                  <MenubarItem
                    disabled={!isEnabled('view.timeline.zoomFit')}
                    onSelect={() => executeCommand('view.timeline.zoomFit')}
                  >
                    <span>{t('menu:commands.timelineZoomFit')}</span>
                    <MenubarShortcut>{shortcutFor('view.timeline.zoomFit')}</MenubarShortcut>
                  </MenubarItem>
                </MenubarSubContent>
              </MenubarSub>
            </>
          )}

          {isLibrary && (
            <>
              <MenubarSeparator />

              <MenubarRadioGroup
                value={libraryViewMode}
                onValueChange={(value) => {
                  executeCommand(`library.viewMode.${value}`);
                }}
              >
                <MenubarRadioItem value="grid">
                  <span>{t('menu:commands.libraryViewGrid')}</span>
                </MenubarRadioItem>
                <MenubarRadioItem value="list">
                  <span>{t('menu:commands.libraryViewList')}</span>
                </MenubarRadioItem>
              </MenubarRadioGroup>

              <MenubarSeparator />

              <MenubarCheckboxItem
                checked={showLibraryPageInspector}
                onCheckedChange={() => executeCommand('view.toggleInspector')}
              >
                <span>{t('menu:commands.toggleInspector')}</span>
                <MenubarShortcut>{shortcutFor('view.toggleInspector')}</MenubarShortcut>
              </MenubarCheckboxItem>
            </>
          )}

          <MenubarSeparator />

          <MenubarItem inset onSelect={() => executeCommand('view.uiZoomIn')}>
            <span>{t('menu:commands.uiZoomIn')}</span>
            <MenubarShortcut>{shortcutFor('view.uiZoomIn')}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem inset onSelect={() => executeCommand('view.uiZoomOut')}>
            <span>{t('menu:commands.uiZoomOut')}</span>
            <MenubarShortcut>{shortcutFor('view.uiZoomOut')}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem inset onSelect={() => executeCommand('view.uiZoomReset')}>
            <span>{t('menu:commands.uiZoomReset')}</span>
            <MenubarShortcut>{shortcutFor('view.uiZoomReset')}</MenubarShortcut>
          </MenubarItem>

          <MenubarSeparator />

          <MenubarItem inset onSelect={() => executeCommand('view.commandPalette')}>
            <span>{t('menu:commands.commandPalette')}</span>
            <MenubarShortcut>{shortcutFor('view.commandPalette')}</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      {/* Playback (Workspace ONLY — hidden on Library & Settings) */}
      {isWorkspace && (
        <MenubarMenu>
          <MenubarTrigger>{t('menu:playback')}</MenubarTrigger>
          <MenubarContent>
            <MenubarItem
              inset
              disabled={!isEnabled('playback.toggle')}
              onSelect={() => executeCommand('playback.toggle')}
            >
              <span>{t('menu:commands.playbackToggle')}</span>
              <MenubarShortcut>{shortcutFor('playback.toggle')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              inset
              disabled={!isEnabled('playback.prevCut')}
              onSelect={() => executeCommand('playback.prevCut')}
            >
              <span>{t('menu:commands.prevCut')}</span>
              <MenubarShortcut>{shortcutFor('playback.prevCut')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              inset
              disabled={!isEnabled('playback.nextCut')}
              onSelect={() => executeCommand('playback.nextCut')}
            >
              <span>{t('menu:commands.nextCut')}</span>
              <MenubarShortcut>{shortcutFor('playback.nextCut')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              inset
              disabled={!isEnabled('playback.stepBack')}
              onSelect={() => executeCommand('playback.stepBack')}
            >
              <span>{t('menu:commands.stepBack')}</span>
              <MenubarShortcut>{shortcutFor('playback.stepBack')}</MenubarShortcut>
            </MenubarItem>
            <MenubarItem
              inset
              disabled={!isEnabled('playback.stepForward')}
              onSelect={() => executeCommand('playback.stepForward')}
            >
              <span>{t('menu:commands.stepForward')}</span>
              <MenubarShortcut>{shortcutFor('playback.stepForward')}</MenubarShortcut>
            </MenubarItem>

            <MenubarSeparator />

            <MenubarCheckboxItem
              disabled={!isEnabled('playback.toggleLoop')}
              checked={ctx.loopActiveShot}
              onCheckedChange={() => executeCommand('playback.toggleLoop')}
            >
              <span>{t('menu:commands.toggleLoop')}</span>
              <MenubarShortcut>{shortcutFor('playback.toggleLoop')}</MenubarShortcut>
            </MenubarCheckboxItem>

            <MenubarSub>
              <MenubarSubTrigger inset disabled={ctx.analysis === null}>
                {t('menu:submenus.playbackRate')}
              </MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarRadioGroup
                  value={String(ctx.playbackRate)}
                  onValueChange={(value) => {
                    executeCommand(`playback.rate.${value}`);
                  }}
                >
                  {PLAYBACK_RATES.map((rate) => (
                    <MenubarRadioItem key={rate} value={String(rate)}>
                      {t('menu:commands.rate', { rate: String(rate) })}
                    </MenubarRadioItem>
                  ))}
                </MenubarRadioGroup>
              </MenubarSubContent>
            </MenubarSub>
          </MenubarContent>
        </MenubarMenu>
      )}

      {/* Help */}
      <MenubarMenu>
        <MenubarTrigger>{t('menu:help')}</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => executeCommand('help.shortcuts')}>
            <span>{t('menu:commands.shortcuts')}</span>
            <MenubarShortcut>{shortcutFor('help.shortcuts')}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onSelect={() => executeCommand('help.onboarding')}>
            <span>{t('menu:commands.onboarding')}</span>
          </MenubarItem>
          <MenubarItem onSelect={() => setAboutOpen(true)}>
            <span>{t('menu:commands.runtimeStatus')}</span>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onSelect={() => executeCommand('help.about')}>
            <span>{t('menu:commands.about')}</span>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
  );
}
