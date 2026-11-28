import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { useAnalysisStore } from '@/state/analysisStore';
import { isJobActive, useJobsStore } from '@/state/jobsStore';
import { useUIStore } from '@/state/uiStore';
import { WorkspaceLayout } from '@/components/layout/WorkspaceLayout';
import { ImportDialog } from '@/components/ImportDialog';
import { ShortcutsDialog } from '@/components/ShortcutsDialog';
import { CommandPalette } from '@/components/CommandPalette';
import { AboutDialog } from '@/components/AboutDialog';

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

    return () => {
      cancelled = true;
      disconnectJobs();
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
    useJobsStore.getState().enqueueUploadFiles(videoFiles);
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

      {/* Full-window drag-and-drop overlay */}
      {windowDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-app/80 p-6 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-accent bg-surface-1 px-12 py-10 text-center shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Upload className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <p className="text-[16px] font-semibold text-fg-1">
              {t('import:dropOverlayTitle')}
            </p>
            <p className="text-[13px] text-fg-2">
              {t('import:dropOverlaySubtitle')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
