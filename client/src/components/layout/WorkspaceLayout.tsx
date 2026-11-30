import { isStaticWeb } from '@/lib/runtime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Group,
  Panel,
  Separator,
  type GroupImperativeHandle,
  type Layout,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import { AlertTriangle, Download, Film, HardDrive, Loader2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { TopBar } from '@/components/TopBar';
import { ActivityRail } from '@/components/layout/ActivityRail';
import { LibraryPage } from '@/components/library/LibraryPage';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { LibrarySidebar } from '@/components/LibrarySidebar';
import { InspectorPanel } from '@/components/InspectorPanel';
import { VideoStage } from '@/components/VideoStage';
import { StoryboardGrid } from '@/components/StoryboardGrid';
import { TimelineDeck } from '@/components/TimelineDeck';
import { JobProgressView } from '@/components/jobs/JobProgressView';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

function WorkspaceSkeleton(): React.JSX.Element {
  return (
    <div className="flex h-full w-full flex-col gap-[var(--panel-gap)]">
      <div className="flex min-h-0 flex-1 gap-[var(--panel-gap)]">
        <div className="flex-1 rounded-lg bg-surface-1 p-4">
          <div className="h-full w-full animate-pulse rounded-md bg-surface-2/60" />
        </div>
        <div className="hidden w-[40%] rounded-lg bg-surface-1 p-4 md:block">
          <div className="grid h-full grid-cols-2 gap-3">
            <div className="animate-pulse rounded-md bg-surface-2/60" />
            <div className="animate-pulse rounded-md bg-surface-2/60" />
            <div className="animate-pulse rounded-md bg-surface-2/60" />
            <div className="animate-pulse rounded-md bg-surface-2/60" />
          </div>
        </div>
      </div>
      <div className="h-[40%] rounded-lg bg-surface-1 p-4">
        <div className="h-full w-full animate-pulse rounded-md bg-surface-2/60" />
      </div>
    </div>
  );
}

function EmptyWorkspace(): React.JSX.Element {
  const { t } = useTranslation(['import', 'common']);
  const ffmpegOk = useAnalysisStore((s) => s.ffmpegOk);
  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const triggerModelDownload = useAnalysisStore((s) => s.triggerModelDownload);
  const openImport = useUIStore((s) => s.openImport);

  const showFfmpegWarning = !isStaticWeb && ffmpegOk === false;
  const showModelWarning = !isStaticWeb && modelStatus !== null && !modelStatus.ready;
  const downloadPct = Math.round(modelStatus?.progress ?? 0);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border border-line bg-surface-1 p-8">
      <div className="flex w-full max-w-lg flex-col items-center gap-6">
        {/* Clean Dropzone Card */}
        <div
          onClick={() => openImport('upload')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openImport('upload');
            }
          }}
          className="flex w-full cursor-pointer flex-col items-center rounded-lg border border-dashed border-line-strong bg-surface-2/40 px-8 py-12 text-center transition-colors hover:border-accent/60 hover:bg-surface-2/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Film className="h-6 w-6" strokeWidth={1.75} />
          </div>

          <h2 className="text-[16px] font-semibold tracking-tight text-fg-1">
            {t('import:emptyStateTitle')}
          </h2>
          <p className="mt-2 max-w-sm text-[13px] text-fg-2">
            {t('import:emptyStateSubtitle')}
          </p>

          <div
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              variant="primary"
              size="md"
              onClick={() => openImport('upload')}
            >
              <Upload className="h-4 w-4" strokeWidth={1.75} />
              <span>{isStaticWeb ? t('common:web.choose') : t('import:uploadTab')}</span>
            </Button>
            {!isStaticWeb && <Button
              variant="outline"
              size="md"
              onClick={() => openImport('local-path')}
            >
              <HardDrive className="h-4 w-4" strokeWidth={1.75} />
              <span>{t('import:localPathTab')}</span>
            </Button>}
          </div>
        </div>

        {/* Conditional Environment Warning Banner (only shown if FFmpeg missing or Model not ready) */}
        {(showFfmpegWarning || showModelWarning) && (
          <div className="w-full space-y-2.5">
            {showFfmpegWarning && (
              <div className="flex items-center gap-3 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-[13px] text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>{t('import:envWarningFfmpeg')}</span>
              </div>
            )}

            {showModelWarning && modelStatus && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-strong bg-surface-2 px-4 py-3 text-[13px]">
                <div className="flex min-w-0 items-center gap-2.5 text-fg-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
                  <span>{t('import:envWarningModel')}</span>
                </div>
                {modelStatus.downloading ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[12px] tabular-nums text-accent">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      {t('import:downloadingModel')} {downloadPct}%
                    </span>
                  </span>
                ) : (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => void triggerModelDownload()}
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t('import:downloadModel')}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function WorkspaceLayout(): React.JSX.Element {
  const { t } = useTranslation(['common', 'errors', 'menu']);
  const frameExportFailed = useUIStore((s) => s.frameExportFailed);
  const setFrameExportFailed = useUIStore((s) => s.setFrameExportFailed);
  const analysis = useAnalysisStore((s) => s.analysis);
  const summaries = useAnalysisStore((s) => s.summaries);
  const libraryLoading = useAnalysisStore((s) => s.libraryLoading);
  const showPendingProgress = useAnalysisStore((s) => s.showPendingProgress);
  const selectedJobId = useAnalysisStore((s) => s.selectedJobId);
  const activePage = useUIStore((s) => s.activePage);

  const viewMode = usePrefsStore((s) => s.viewMode);
  const showLibrary = usePrefsStore((s) => s.showLibrary);
  const showInspector = usePrefsStore((s) => s.showInspector);
  const workbenchSplit = usePrefsStore((s) => s.workbenchSplit);
  const librarySize = usePrefsStore((s) => s.librarySize);
  const inspectorSize = usePrefsStore((s) => s.inspectorSize);
  const timelineSize = usePrefsStore((s) => s.timelineSize);
  const setWorkbenchSplit = usePrefsStore((s) => s.setWorkbenchSplit);
  const setLibrarySize = usePrefsStore((s) => s.setLibrarySize);
  const setInspectorSize = usePrefsStore((s) => s.setInspectorSize);
  const setTimelineSize = usePrefsStore((s) => s.setTimelineSize);

  const libraryPanelRef = React.useRef<PanelImperativeHandle | null>(null);
  const inspectorPanelRef = React.useRef<PanelImperativeHandle | null>(null);
  const upperGroupRef = React.useRef<GroupImperativeHandle | null>(null);
  const videoPanelRef = React.useRef<PanelImperativeHandle | null>(null);
  const storyboardPanelRef = React.useRef<PanelImperativeHandle | null>(null);

  // Brief flex-grow transition ONLY during programmatic mode switches (never during pointer drags)
  const [isModeTransitioning, setIsModeTransitioning] = React.useState(false);
  const prevViewModeRef = React.useRef(viewMode);

  // Pause video playback if user inspects an active job progress view or switches away from workspace
  React.useEffect(() => {
    if ((selectedJobId || activePage !== 'workspace') && usePlaybackStore.getState().isPlaying) {
      usePlaybackStore.getState().pause();
    }
  }, [selectedJobId, activePage]);

  const hasAnalysis = analysis !== null;

  // Imperatively expand / collapse video & storyboard panels on viewMode switch without unmounting <VideoStage />
  React.useEffect(() => {
    if (!hasAnalysis) return;

    const group = upperGroupRef.current;
    const videoPanel = videoPanelRef.current;
    const sbPanel = storyboardPanelRef.current;
    if (!group || !videoPanel || !sbPanel) return;

    const modeChanged = prevViewModeRef.current !== viewMode;
    prevViewModeRef.current = viewMode;

    let timer: number | undefined;
    if (modeChanged) {
      setIsModeTransitioning(true);
      timer = window.setTimeout(() => {
        setIsModeTransitioning(false);
      }, 200);
    }

    if (viewMode === 'workbench') {
      const split = Math.max(25, Math.min(75, usePrefsStore.getState().workbenchSplit));
      if (videoPanel.isCollapsed()) videoPanel.expand();
      if (sbPanel.isCollapsed()) sbPanel.expand();
      group.setLayout({
        'video-stage': split,
        'storyboard-split': 100 - split,
      });
    } else if (viewMode === 'monitor') {
      if (videoPanel.isCollapsed()) videoPanel.expand();
      sbPanel.collapse();
      group.setLayout({
        'video-stage': 100,
        'storyboard-split': 0,
      });
    } else if (viewMode === 'storyboard') {
      if (sbPanel.isCollapsed()) sbPanel.expand();
      videoPanel.collapse();
      group.setLayout({
        'video-stage': 0,
        'storyboard-split': 100,
      });
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [viewMode, hasAnalysis]);

  const handleOuterLayoutChanged = React.useCallback(
    (_layout: Layout, meta: { isUserInteraction: boolean }) => {
      if (!meta.isUserInteraction) return;
      const libPx = libraryPanelRef.current?.getSize().inPixels;
      if (libPx && libPx >= 200) {
        setLibrarySize(Math.round(libPx));
      }
      const inspPx = inspectorPanelRef.current?.getSize().inPixels;
      if (inspPx && inspPx >= 240) {
        setInspectorSize(Math.round(inspPx));
      }
    },
    [setLibrarySize, setInspectorSize],
  );

  const handleUpperLayoutChanged = React.useCallback(
    (layout: Layout, meta: { isUserInteraction: boolean }) => {
      if (!meta.isUserInteraction) return;
      if (usePrefsStore.getState().viewMode !== 'workbench') return;
      const videoPct = layout['video-stage'];
      if (typeof videoPct === 'number' && videoPct >= 25 && videoPct <= 75) {
        setWorkbenchSplit(Math.round(videoPct));
      }
    },
    [setWorkbenchSplit],
  );

  const handleVerticalLayoutChanged = React.useCallback(
    (layout: Layout, meta: { isUserInteraction: boolean }) => {
      if (!meta.isUserInteraction) return;
      const tlPct = layout['timeline-deck'];
      if (typeof tlPct === 'number' && tlPct >= 20 && tlPct <= 68) {
        setTimelineSize(Math.round(tlPct));
      }
    },
    [setTimelineSize],
  );

  // Initial panel percentages for first mount matching persisted viewMode
  const clampedSplit = Math.max(25, Math.min(75, workbenchSplit));
  const initialVideoSize =
    viewMode === 'monitor' ? '100%' : viewMode === 'storyboard' ? '0%' : `${clampedSplit}%`;
  const initialStoryboardSize =
    viewMode === 'storyboard' ? '100%' : viewMode === 'monitor' ? '0%' : `${100 - clampedSplit}%`;
  const clampedTimeline = Math.max(22, Math.min(65, timelineSize));

  const showSkeleton = !hasAnalysis && !selectedJobId && (libraryLoading || summaries.length > 0);
  const showEmpty = !hasAnalysis && !selectedJobId && !libraryLoading && summaries.length === 0;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-app">
      <TopBar />
      <Dialog open={frameExportFailed} onOpenChange={setFrameExportFailed}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('menu:context.saveCurrentFrame')}</DialogTitle>
            <DialogDescription>{t('errors:FRAME_EXTRACT_FAILED')}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end">
            <Button variant="primary" size="md" onClick={() => setFrameExportFailed(false)}>
              {t('common:close')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ActivityRail />

        <main className="min-h-0 min-w-0 flex-1 pb-[var(--panel-gap)] pr-[var(--panel-gap)]">
          {activePage === 'library' ? (
            <LibraryPage />
          ) : activePage === 'settings' ? (
            <SettingsPage />
          ) : (
            <Group
              orientation="horizontal"
              className="h-full w-full"
              onLayoutChanged={handleOuterLayoutChanged}
            >
          {/* Slot 0: Library Sidebar */}
          {showLibrary && (
            <>
              <Panel
                id="library"
                panelRef={libraryPanelRef}
                defaultSize={librarySize}
                minSize={220}
                maxSize={380}
                groupResizeBehavior="preserve-pixel-size"
                className="overflow-hidden rounded-lg border border-line bg-surface-1"
              >
                <LibrarySidebar />
              </Panel>
              <Separator className="studio-separator" />
            </>
          )}

          {/* Slot 1: Center Workspace (stable slot key so toggling sidebars never remounts <VideoStage />) */}
          <Panel key="canvas" id="canvas" minSize="40%">
            <div className="relative h-full w-full min-h-0">
              {/* SWR 200ms-delayed indeterminate progress strip */}
              {showPendingProgress && (
                <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-[2px] overflow-hidden rounded-t-lg bg-accent/20">
                  <div className="h-full w-full animate-pulse bg-gradient-to-r from-transparent via-accent to-transparent" />
                </div>
              )}

              {showSkeleton && <WorkspaceSkeleton />}

              {showEmpty && <EmptyWorkspace />}

              {/* Single Permanent Video + Storyboard + Timeline Tree */}
              {hasAnalysis && (
                <div
                  className={cn(
                    'h-full w-full',
                    selectedJobId && 'invisible pointer-events-none',
                  )}
                >
                  <Group
                    orientation="vertical"
                    className="h-full w-full"
                    onLayoutChanged={handleVerticalLayoutChanged}
                  >
                    <Panel
                      id="upper-deck"
                      defaultSize={`${100 - clampedTimeline}%`}
                      minSize="28%"
                    >
                      <Group
                        orientation="horizontal"
                        groupRef={upperGroupRef}
                        className="h-full w-full"
                        onLayoutChanged={handleUpperLayoutChanged}
                      >
                        <Panel
                          id="video-stage"
                          panelRef={videoPanelRef}
                          defaultSize={initialVideoSize}
                          minSize="25%"
                          collapsible
                          collapsedSize={0}
                          style={{
                            overflow: viewMode === 'storyboard' ? 'visible' : 'hidden',
                          }}
                          className={cn(
                            'rounded-lg bg-surface-1',
                            viewMode !== 'storyboard' && 'border border-line',
                            isModeTransitioning && 'transition-[flex-grow] duration-[180ms] ease-out',
                          )}
                        >
                          <VideoStage floatingMini={viewMode === 'storyboard'} />
                        </Panel>

                        <Separator
                          className={cn(
                            'studio-separator',
                            viewMode !== 'workbench' && 'pointer-events-none !w-0 opacity-0',
                          )}
                        />

                        <Panel
                          id="storyboard-split"
                          panelRef={storyboardPanelRef}
                          defaultSize={initialStoryboardSize}
                          minSize="25%"
                          collapsible
                          collapsedSize={0}
                          className={cn(
                            'overflow-hidden rounded-lg bg-surface-1',
                            viewMode !== 'monitor' && 'border border-line',
                            isModeTransitioning && 'transition-[flex-grow] duration-[180ms] ease-out',
                          )}
                        >
                          <StoryboardGrid />
                        </Panel>
                      </Group>
                    </Panel>

                    <Separator className="studio-separator" />

                    <Panel
                      id="timeline-deck"
                      defaultSize={`${clampedTimeline}%`}
                      minSize="22%"
                      maxSize="65%"
                      className="overflow-hidden rounded-lg border border-line bg-surface-1"
                    >
                      <TimelineDeck />
                    </Panel>
                  </Group>
                </div>
              )}

              {/* Active Job Live Preview Overlay (does not unmount VideoStage underneath) */}
              {selectedJobId && (
                <div className="absolute inset-0 z-20 overflow-hidden rounded-lg border border-line bg-surface-1">
                  <JobProgressView jobId={selectedJobId} />
                </div>
              )}
            </div>
          </Panel>

          {/* Slot 2: Inspector Panel */}
          {showInspector && hasAnalysis && !selectedJobId && (
            <>
              <Separator className="studio-separator" />
              <Panel
                id="inspector"
                panelRef={inspectorPanelRef}
                defaultSize={inspectorSize}
                minSize={260}
                maxSize={420}
                groupResizeBehavior="preserve-pixel-size"
                className="overflow-hidden rounded-lg border border-line bg-surface-1"
              >
                <InspectorPanel />
              </Panel>
            </>
          )}
            </Group>
          )}
        </main>
      </div>
    </div>
  );
}
