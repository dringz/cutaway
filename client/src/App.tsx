import { isStaticWeb } from '@/lib/runtime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Film } from 'lucide-react';
import { executeCommand } from '@/commands/definitions';
import { useNativeMenuSync } from '@/hooks/useNativeMenuSync';
import { onMenuCommand } from '@/lib/desktop';
import { useAnalysisStore } from '@/state/analysisStore';
import { isJobActive, useJobsStore } from '@/state/jobsStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { WorkspaceLayout } from '@/components/layout/WorkspaceLayout';
import { ImportDialog } from '@/components/ImportDialog';
import { ShortcutsDialog } from '@/components/ShortcutsDialog';
import { CommandPalette } from '@/components/CommandPalette';
import { AboutDialog } from '@/components/AboutDialog';
import { OnboardingDialog } from '@/components/OnboardingDialog';

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;

function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

export function App(): React.JSX.Element {
  const { t, i18n } = useTranslation(['common', 'import']);

  const analysisTitle = useAnalysisStore((s) => s.analysis?.title ?? null);
  const jobs = useJobsStore((s) => s.jobs);
  const jobOrder = useJobsStore((s) => s.order);
  const importOpen = useUIStore((s) => s.importOpen);

  const [windowDragOver, setWindowDragOver] = React.useState(false);

  // Sync macOS native menu state & handle native menu command dispatch
  useNativeMenuSync();

  React.useEffect(() => {
    return onMenuCommand((commandId) => {
      if (commandId.startsWith('recent:')) {
        const id = commandId.slice('recent:'.length);
        if (!id) return;
        useUIStore.getState().setActivePage('workspace');
        void useAnalysisStore.getState().selectAnalysis(id);
        return;
      }
      if (commandId === 'help.runtimeStatus') {
        useUIStore.getState().setAboutOpen(true);
        return;
      }
      executeCommand(commandId);
    });
  }, []);

  // Auto-open onboarding tour on first launch
  React.useEffect(() => {
    if (!usePrefsStore.getState().onboardingCompleted) {
      useUIStore.getState().setOnboardingOpen(true);
    }
  }, []);

  // Bootstrap initial health, library, most recent analysis, and global jobs SSE
  React.useEffect(() => {
    let cancelled = false;

    const analysisStore = useAnalysisStore.getState();
    void analysisStore.fetchHealth();

    void analysisStore
      .refreshLibrary()
      .then((items) => {
        if (cancelled || items.length === 0) return;
        if (useAnalysisStore.getState().activeId) return;
        const newest = [...items].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )[0];
        if (newest) {
          void useAnalysisStore.getState().selectAnalysis(newest.id);
        }
      })
      .catch(() => {
        // Ignore offline boot error
      });

    const disconnectJobs = useJobsStore.getState().initJobs();
    let libraryRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const syncBrowserLibrary = () => {
      clearTimeout(libraryRefreshTimer);
      libraryRefreshTimer = setTimeout(() => {
        void useAnalysisStore.getState().refreshBrowserLibrary().catch(() => undefined);
      }, 100);
    };
    if (isStaticWeb) {
      window.addEventListener('cutaway-library-change', syncBrowserLibrary);
      window.addEventListener('focus', syncBrowserLibrary);
    }

    return () => {
      cancelled = true;
      disconnectJobs();
      if (isStaticWeb) {
        clearTimeout(libraryRefreshTimer);
        window.removeEventListener('cutaway-library-change', syncBrowserLibrary);
        window.removeEventListener('focus', syncBrowserLibrary);
      }
    };
  }, []);

  // Sync browser document title with active analysis and running job progress
  const activeJobProgress = React.useMemo(() => {
    for (const id of jobOrder) {
      const job = jobs[id];
      if (job && isJobActive(job)) {
        return Math.max(0, Math.min(100, Math.round(job.progress)));
      }
    }
    return null;
  }, [jobs, jobOrder]);

  React.useEffect(() => {
    if (activeJobProgress !== null) {
      if (analysisTitle) {
        document.title = t('common:documentTitleProgress', {
          pct: activeJobProgress,
          title: analysisTitle,
        });
      } else {
        document.title = t('common:documentTitleProgressIdle', {
          pct: activeJobProgress,
        });
      }
    } else if (analysisTitle) {
      document.title = t('common:documentTitle', { title: analysisTitle });
    } else {
      document.title = t('common:appName');
    }
  }, [analysisTitle, activeJobProgress, t, i18n.language]);

  // Global window drag-and-drop for single or multiple video files
  const handleWindowDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (importOpen) return;
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!windowDragOver) setWindowDragOver(true);
    }
  };

  const handleWindowDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setWindowDragOver(false);
  };

  const handleWindowDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setWindowDragOver(false);
    if (importOpen) return;
    const videoFiles = Array.from(e.dataTransfer.files).filter(isVideoFile);
    if (videoFiles.length === 0) return;
    e.preventDefault();
    if (isStaticWeb) useUIStore.getState().openImport('upload', videoFiles);
    else useJobsStore.getState().enqueueUploadFiles(videoFiles);
  };

  return (
    <div
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-app text-fg-1 select-none"
    >
      <WorkspaceLayout />

      <ImportDialog />
      <ShortcutsDialog />
      <CommandPalette />
      <AboutDialog />
      <OnboardingDialog />

      {/* Pro-app native drag-and-drop viewport frame + compact studio status bar */}
      {windowDragOver && (
        <div className="pointer-events-none fixed inset-2 z-50 rounded-lg border-[1.5px] border-accent/80 bg-accent/[0.03] transition-opacity duration-100">
          <div className="fixed left-1/2 top-14 -translate-x-1/2">
            <div
              data-state="open"
              className="inline-flex items-center gap-2.5 rounded-md border border-line-strong bg-menu-bg/95 px-3.5 py-2 text-[12.5px] font-medium text-fg-1 shadow-[0_6px_20px_rgba(0,0,0,0.14)] backdrop-blur-md cs-menu-motion"
            >
              <Film className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} />
              <span className="whitespace-nowrap">{isStaticWeb ? t('common:web.dropToImport') : t('import:dropOverlayTitle')}</span>
              <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-line-strong" />
              <span className="whitespace-nowrap font-mono text-[11px] font-normal tracking-wide text-fg-3">
                {isStaticWeb ? t('common:web.formats') : t('common:dropFormats')}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
