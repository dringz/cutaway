import * as React from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import {
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Loader2,
  Upload,
} from 'lucide-react';
import type {
  AnalysisDetail,
  AnalysisSummary,
  ModelStatus,
  ShotSegment,
  UpdateAnalysisPatch,
} from '@shared/types';
import {
  DEFAULT_CUT_CONFIG,
  EMPTY_MANUAL_EDITS,
  buildShots,
  computePacingCurve,
  computeShotMetrics,
  extractAutoCutFrames,
} from '@shared/analytics';
import {
  deleteAnalysis,
  downloadModel,
  getAnalysis,
  getHealth,
  getModelStatus,
  listAnalyses,
  patchAnalysis,
} from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { TopBar, type ViewMode } from '@/components/TopBar';
import { LibrarySidebar } from '@/components/LibrarySidebar';
import { ImportDialog } from '@/components/ImportDialog';
import { InspectorPanel } from '@/components/InspectorPanel';
import { VideoStage } from '@/components/VideoStage';
import { TimelineDeck } from '@/components/TimelineDeck';
import { StoryboardGrid } from '@/components/StoryboardGrid';

const CUT_MATCH_TOLERANCE = 2;
const PATCH_DEBOUNCE_MS = 450;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;

function findShotAtTime(shots: ShotSegment[], timeSec: number): ShotSegment | null {
  if (shots.length === 0) return null;
  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i];
    if (timeSec < shot.endSec - 1e-4 || i === shots.length - 1) {
      return shot;
    }
  }
  return shots[0];
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function App(): React.JSX.Element {
  // Library & active analysis state
  const [summaries, setSummaries] = React.useState<AnalysisSummary[]>([]);
  const [libraryLoading, setLibraryLoading] = React.useState(true);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [analysis, setAnalysis] = React.useState<AnalysisDetail | null>(null);
  const [analysisLoading, setAnalysisLoading] = React.useState(false);

  // Health & TransNetV2 model status
  const [ffmpegOk, setFfmpegOk] = React.useState<boolean | null>(null);
  const [modelStatus, setModelStatus] = React.useState<ModelStatus | null>(null);

  // Layout & View mode
  const [viewMode, setViewMode] = React.useState<ViewMode>('workbench');
  const [showLibrary, setShowLibrary] = React.useState(true);
  const [showInspector, setShowInspector] = React.useState(true);
  const [importOpen, setImportOpen] = React.useState(false);
  const [importInitialTab, setImportInitialTab] = React.useState<'upload' | 'local-path'>('upload');
  const [pendingDropFile, setPendingDropFile] = React.useState<File | null>(null);
  const [windowDragOver, setWindowDragOver] = React.useState(false);

  // Playback & interaction state
  const [currentTime, setCurrentTime] = React.useState(0);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [playbackRate, setPlaybackRate] = React.useState(1);
  const [loopActiveShot, setLoopActiveShot] = React.useState(false);
  const [highlightedBucketId, setHighlightedBucketId] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const pendingPatchRef = React.useRef<{ id: string; patch: UpdateAnalysisPatch } | null>(null);
  const patchTimerRef = React.useRef<number | null>(null);
  const savedIndicatorTimerRef = React.useRef<number | null>(null);
  const modelPollTimerRef = React.useRef<number | null>(null);

  // Pure real-time analytics recomputed in memory
  const shots = React.useMemo<ShotSegment[]>(() => {
    if (!analysis) return [];
    return buildShots(
      analysis.totalFrames,
      analysis.fps,
      analysis.predictions,
      analysis.config,
      analysis.manualEdits,
    );
  }, [analysis]);

  const metrics = React.useMemo(() => {
    if (!analysis) return null;
    return computeShotMetrics(shots, analysis.durationSec);
  }, [shots, analysis]);

  const pacingCurve = React.useMemo(() => {
    if (!analysis) return [];
    return computePacingCurve(shots, analysis.durationSec, analysis.config.pacingWindowSec, 180);
  }, [shots, analysis]);

  const activeShot = React.useMemo(() => findShotAtTime(shots, currentTime), [shots, currentTime]);
  const activeShotIndex = activeShot?.index ?? null;

  // Flush any pending debounced PATCH immediately
  const flushPendingPatch = React.useCallback(async () => {
    if (patchTimerRef.current !== null) {
      window.clearTimeout(patchTimerRef.current);
      patchTimerRef.current = null;
    }
    const pending = pendingPatchRef.current;
    if (!pending) return;
    pendingPatchRef.current = null;

    setSaveState('saving');
    try {
      await patchAnalysis(pending.id, pending.patch);
      setSaveState('saved');
      if (savedIndicatorTimerRef.current !== null) {
        window.clearTimeout(savedIndicatorTimerRef.current);
      }
      savedIndicatorTimerRef.current = window.setTimeout(() => {
        setSaveState('idle');
      }, 1800);
    } catch {
      setSaveState('error');
    }
  }, []);

  const schedulePatch = React.useCallback(
    (id: string, partial: UpdateAnalysisPatch) => {
      if (pendingPatchRef.current && pendingPatchRef.current.id !== id) {
        void flushPendingPatch();
      }

      const prev = pendingPatchRef.current?.patch ?? {};
      const merged: UpdateAnalysisPatch = {
        ...prev,
        ...partial,
        config: partial.config ? { ...(prev.config ?? {}), ...partial.config } : prev.config,
      };
      pendingPatchRef.current = { id, patch: merged };

      if (patchTimerRef.current !== null) {
        window.clearTimeout(patchTimerRef.current);
      }
      patchTimerRef.current = window.setTimeout(() => {
        void flushPendingPatch();
      }, PATCH_DEBOUNCE_MS);
    },
    [flushPendingPatch],
  );

  // Sync live metrics into sidebar summary list whenever shots/title change
  React.useEffect(() => {
    if (!analysis || !metrics) return;
    setSummaries((prev) =>
      prev.map((item) =>
        item.id === analysis.id
          ? {
              ...item,
              title: analysis.title,
              shotCount: metrics.shotCount,
              asl: metrics.asl,
              cpm: metrics.cpm,
            }
          : item,
      ),
    );
  }, [analysis?.id, analysis?.title, metrics?.shotCount, metrics?.asl, metrics?.cpm]);

  const loadAnalysisDetail = React.useCallback(
    async (id: string) => {
      await flushPendingPatch();
      setActiveId(id);
      setAnalysisLoading(true);
      setIsPlaying(false);
      setCurrentTime(0);
      setHighlightedBucketId(null);
      setLoopActiveShot(false);
      setSaveState('idle');
      try {
        const detail = await getAnalysis(id);
        setAnalysis(detail);
      } finally {
        setAnalysisLoading(false);
      }
    },
    [flushPendingPatch],
  );

  const refreshLibrary = React.useCallback(async (): Promise<AnalysisSummary[]> => {
    setLibraryLoading(true);
    try {
      const items = await listAnalyses();
      setSummaries(items);
      return items;
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  // Initial mount: check health/model + load library & open most recent analysis
  React.useEffect(() => {
    let cancelled = false;

    void getHealth()
      .then((health) => {
        if (cancelled) return;
        setFfmpegOk(health.ffmpeg);
        setModelStatus(health.model);
      })
      .catch(() => {
        // Ignore offline boot error
      });

    void refreshLibrary().then((items) => {
      if (cancelled || items.length === 0) return;
      const newest = [...items].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )[0];
      if (newest) {
        void loadAnalysisDetail(newest.id);
      }
    });

    return () => {
      cancelled = true;
      if (patchTimerRef.current !== null) window.clearTimeout(patchTimerRef.current);
      if (savedIndicatorTimerRef.current !== null) window.clearTimeout(savedIndicatorTimerRef.current);
      if (modelPollTimerRef.current !== null) window.clearInterval(modelPollTimerRef.current);
    };
  }, [refreshLibrary, loadAnalysisDetail]);

  // Poll model status while downloading
  React.useEffect(() => {
    if (modelStatus?.downloading) {
      if (modelPollTimerRef.current !== null) {
        window.clearInterval(modelPollTimerRef.current);
      }
      modelPollTimerRef.current = window.setInterval(() => {
        void getModelStatus()
          .then((status) => {
            setModelStatus(status);
            if (!status.downloading && modelPollTimerRef.current !== null) {
              window.clearInterval(modelPollTimerRef.current);
              modelPollTimerRef.current = null;
            }
          })
          .catch(() => {});
      }, 800);
    }
    return () => {
      if (!modelStatus?.downloading && modelPollTimerRef.current !== null) {
        window.clearInterval(modelPollTimerRef.current);
        modelPollTimerRef.current = null;
      }
    };
  }, [modelStatus?.downloading]);

  const handleDownloadModel = React.useCallback(() => {
    setModelStatus((prev) => ({
      ready: false,
      path: prev?.path ?? './data/models/transnetv2.onnx',
      downloading: true,
      progress: prev?.progress ?? 0,
    }));
    void downloadModel()
      .then((status) => setModelStatus(status))
      .catch((err) => {
        setModelStatus((prev) => ({
          ready: false,
          path: prev?.path ?? './data/models/transnetv2.onnx',
          downloading: false,
          error: err instanceof Error ? err.message : 'Download failed',
        }));
      });
  }, []);

  const handleDeleteAnalysis = React.useCallback(
    async (id: string) => {
      await deleteAnalysis(id);
      const remaining = summaries.filter((item) => item.id !== id);
      setSummaries(remaining);
      if (activeId === id) {
        pendingPatchRef.current = null;
        if (remaining.length > 0) {
          await loadAnalysisDetail(remaining[0].id);
        } else {
          setActiveId(null);
          setAnalysis(null);
        }
      }
    },
    [summaries, activeId, loadAnalysisDetail],
  );

  const handleAnalysisComplete = React.useCallback(
    async (newId: string) => {
      await refreshLibrary();
      void getModelStatus()
        .then(setModelStatus)
        .catch(() => {});
      await loadAnalysisDetail(newId);
    },
    [refreshLibrary, loadAnalysisDetail],
  );

  // Seeking & Playback controls
  const handleSeek = React.useCallback(
    (timeSec: number, autoPlay?: boolean) => {
      const clamped = analysis
        ? Math.max(0, Math.min(analysis.durationSec, timeSec))
        : Math.max(0, timeSec);
      setCurrentTime(clamped);
      const video = videoRef.current;
      if (video) {
        video.currentTime = clamped;
        if (autoPlay) {
          void video.play().catch(() => {});
          setIsPlaying(true);
        }
      } else if (autoPlay) {
        setIsPlaying(true);
      }
    },
    [analysis],
  );

  const handlePlayStateChange = React.useCallback((playing: boolean) => {
    const video = videoRef.current;
    if (video) {
      if (playing) {
        void video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
    setIsPlaying(playing);
  }, []);

  const handlePlaybackRateChange = React.useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  }, []);

  const handleSelectShot = React.useCallback(
    (shot: ShotSegment, autoPlay?: boolean) => {
      handleSeek(shot.startSec + 0.001, autoPlay);
    },
    [handleSeek],
  );

  const handleStepCut = React.useCallback(
    (direction: -1 | 1) => {
      if (shots.length === 0) return;
      const curIdx = activeShot ? activeShot.index - 1 : 0;
      if (direction === -1) {
        // If > 0.25s into current shot, jump to start of current shot; else previous shot
        const curShot = shots[curIdx];
        if (curShot && currentTime - curShot.startSec > 0.25) {
          handleSeek(curShot.startSec);
        } else {
          const prevIdx = Math.max(0, curIdx - 1);
          handleSeek(shots[prevIdx].startSec);
        }
      } else {
        const nextIdx = Math.min(shots.length - 1, curIdx + 1);
        handleSeek(shots[nextIdx].startSec);
      }
    },
    [shots, activeShot, currentTime, handleSeek],
  );

  const handleStepFrame = React.useCallback(
    (deltaFrames: number) => {
      if (!analysis || analysis.fps <= 0) return;
      handlePlayStateChange(false);
      const frameDuration = 1 / analysis.fps;
      handleSeek(currentTime + deltaFrames * frameDuration);
    },
    [analysis, currentTime, handlePlayStateChange, handleSeek],
  );

  // Real-time cut detection & manual edit mutations
  const handleRenameTitle = React.useCallback(
    (title: string) => {
      if (!analysis) return;
      setAnalysis((prev) => (prev ? { ...prev, title } : prev));
      schedulePatch(analysis.id, { title });
    },
    [analysis, schedulePatch],
  );

  const handleChangeThreshold = React.useCallback(
    (threshold: number) => {
      if (!analysis) return;
      setAnalysis((prev) =>
        prev ? { ...prev, config: { ...prev.config, threshold } } : prev,
      );
      schedulePatch(analysis.id, { config: { threshold } });
    },
    [analysis, schedulePatch],
  );

  const handleChangeMinShotSec = React.useCallback(
    (minShotSec: number) => {
      if (!analysis) return;
      setAnalysis((prev) =>
        prev ? { ...prev, config: { ...prev.config, minShotSec } } : prev,
      );
      schedulePatch(analysis.id, { config: { minShotSec } });
    },
    [analysis, schedulePatch],
  );

  const handleChangePacingWindow = React.useCallback(
    (pacingWindowSec: number) => {
      if (!analysis) return;
      setAnalysis((prev) =>
        prev ? { ...prev, config: { ...prev.config, pacingWindowSec } } : prev,
      );
      schedulePatch(analysis.id, { config: { pacingWindowSec } });
    },
    [analysis, schedulePatch],
  );

  const handleResetDetectionConfig = React.useCallback(() => {
    if (!analysis) return;
    const nextConfig = {
      ...analysis.config,
      threshold: DEFAULT_CUT_CONFIG.threshold,
      minShotSec: DEFAULT_CUT_CONFIG.minShotSec,
    };
    setAnalysis((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    schedulePatch(analysis.id, {
      config: {
        threshold: DEFAULT_CUT_CONFIG.threshold,
        minShotSec: DEFAULT_CUT_CONFIG.minShotSec,
      },
    });
  }, [analysis, schedulePatch]);

  const handleToggleCutAtFrame = React.useCallback(
    (rawFrame: number) => {
      if (!analysis || analysis.totalFrames <= 2) return;
      const frame = Math.max(1, Math.min(analysis.totalFrames - 1, Math.round(rawFrame)));

      const prevAdded = analysis.manualEdits.addedFrames;
      const prevRemoved = analysis.manualEdits.removedFrames;
      const autoFrames = extractAutoCutFrames(analysis.predictions, analysis.config.threshold);

      let nextAdded = [...prevAdded];
      let nextRemoved = [...prevRemoved];

      const matchingAddedIdx = nextAdded.findIndex(
        (f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE,
      );

      if (matchingAddedIdx !== -1) {
        // Remove an existing manual cut
        nextAdded.splice(matchingAddedIdx, 1);
      } else {
        const matchingAuto = autoFrames.find(
          (f) => Math.abs(f - frame) <= CUT_MATCH_TOLERANCE,
        );
        if (matchingAuto !== undefined) {
          const removedIdx = nextRemoved.findIndex(
            (r) => Math.abs(r - matchingAuto) <= CUT_MATCH_TOLERANCE,
          );
          if (removedIdx !== -1) {
            // Restore previously suppressed auto cut
            nextRemoved.splice(removedIdx, 1);
          } else {
            // Suppress auto cut
            nextRemoved.push(matchingAuto);
          }
        } else {
          // Add new manual cut
          nextAdded.push(frame);
        }
      }

      nextAdded = Array.from(new Set(nextAdded)).sort((a, b) => a - b);
      nextRemoved = Array.from(new Set(nextRemoved)).sort((a, b) => a - b);

      const manualEdits = { addedFrames: nextAdded, removedFrames: nextRemoved };
      setAnalysis((prev) => (prev ? { ...prev, manualEdits } : prev));
      schedulePatch(analysis.id, { manualEdits });
    },
    [analysis, schedulePatch],
  );

  const handleToggleCutAtCurrentFrame = React.useCallback(() => {
    if (!analysis) return;
    const frame = Math.round(currentTime * analysis.fps);
    handleToggleCutAtFrame(frame);
  }, [analysis, currentTime, handleToggleCutAtFrame]);

  const handleResetManualEdits = React.useCallback(() => {
    if (!analysis) return;
    const manualEdits = {
      addedFrames: [...EMPTY_MANUAL_EDITS.addedFrames],
      removedFrames: [...EMPTY_MANUAL_EDITS.removedFrames],
    };
    setAnalysis((prev) => (prev ? { ...prev, manualEdits } : prev));
    schedulePatch(analysis.id, { manualEdits });
  }, [analysis, schedulePatch]);

  const handleChangeShotNote = React.useCallback(
    (shotIndex: number, note: string) => {
      if (!analysis) return;
      const key = String(shotIndex);
      const nextNotes = { ...analysis.notes };
      if (note.length === 0) {
        delete nextNotes[key];
      } else {
        nextNotes[key] = note;
      }
      setAnalysis((prev) => (prev ? { ...prev, notes: nextNotes } : prev));
      schedulePatch(analysis.id, { notes: nextNotes });
    },
    [analysis, schedulePatch],
  );

  const handleToggleBucket = React.useCallback((bucketId: string) => {
    setHighlightedBucketId((prev) => (prev === bucketId ? null : bucketId));
  }, []);

  const handleDropVideoFile = React.useCallback((file: File) => {
    setPendingDropFile(file);
    setImportOpen(true);
  }, []);

  // Global NLE keyboard shortcuts
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (importOpen || !analysis) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      switch (e.key) {
        case ' ': {
          e.preventDefault();
          handlePlayStateChange(!isPlaying);
          break;
        }
        case '[': {
          e.preventDefault();
          handleStepCut(-1);
          break;
        }
        case ']': {
          e.preventDefault();
          handleStepCut(1);
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          handleStepFrame(-1);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          handleStepFrame(1);
          break;
        }
        case 'c':
        case 'C': {
          e.preventDefault();
          handleToggleCutAtCurrentFrame();
          break;
        }
        case 'l':
        case 'L': {
          e.preventDefault();
          setLoopActiveShot((prev) => !prev);
          break;
        }
        case '1': {
          e.preventDefault();
          setViewMode('workbench');
          break;
        }
        case '2': {
          e.preventDefault();
          setViewMode('storyboard');
          break;
        }
        case '3': {
          e.preventDefault();
          setViewMode('monitor');
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    importOpen,
    analysis,
    isPlaying,
    handlePlayStateChange,
    handleStepCut,
    handleStepFrame,
    handleToggleCutAtCurrentFrame,
  ]);

  // Global window file drop handler
  const handleWindowDragOver = (e: React.DragEvent) => {
    if (importOpen) return;
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      if (!windowDragOver) setWindowDragOver(true);
    }
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setWindowDragOver(false);
  };

  const handleWindowDrop = (e: React.DragEvent) => {
    setWindowDragOver(false);
    if (importOpen) return;
    const file = Array.from(e.dataTransfer.files).find(
      (f) => f.type.startsWith('video/') || VIDEO_EXT_RE.test(f.name),
    );
    if (file) {
      e.preventDefault();
      handleDropVideoFile(file);
    }
  };

  return (
    <div
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#0E0E10] text-[#ECECEF] select-none"
    >
      <TopBar
        analysis={analysis}
        shotCount={shots.length}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        showLibrary={showLibrary}
        onToggleLibrary={() => setShowLibrary((v) => !v)}
        showInspector={showInspector}
        onToggleInspector={() => setShowInspector((v) => !v)}
        modelStatus={modelStatus}
        onDownloadModel={handleDownloadModel}
        onOpenImport={() => {
          setPendingDropFile(null);
          setImportOpen(true);
        }}
        onRenameTitle={handleRenameTitle}
        saveState={saveState}
      />

      {/* Main Studio Shell */}
      <div className="min-h-0 flex-1">
        <Group orientation="horizontal" className="h-full w-full">
          {showLibrary && (
            <>
              <Panel
                id="library"
                defaultSize={252}
                minSize={210}
                maxSize={360}
                groupResizeBehavior="preserve-pixel-size"
              >
                <LibrarySidebar
                  items={summaries}
                  activeId={activeId}
                  loading={libraryLoading}
                  onSelect={(id) => void loadAnalysisDetail(id)}
                  onDelete={handleDeleteAnalysis}
                  onOpenImport={() => {
                    setPendingDropFile(null);
                    setImportOpen(true);
                  }}
                  onDropVideoFile={handleDropVideoFile}
                />
              </Panel>
              <Separator className="studio-separator" />
            </>
          )}

          {/* Center Canvas */}
          <Panel id="canvas" minSize="40%">
            {analysisLoading ? (
              <div className="flex h-full items-center justify-center bg-[#0E0E10]">
                <div className="flex items-center gap-2 text-[12px] text-[#9A9AA4]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F59E0B]" />
                  <span>Loading trailer analysis…</span>
                </div>
              </div>
            ) : analysis ? (
              <Group orientation="vertical" className="h-full w-full">
                {/* Upper Deck: VideoStage / StoryboardGrid */}
                <Panel id="upper-deck" defaultSize="56%" minSize="26%">
                  {viewMode === 'workbench' && (
                    <Group orientation="horizontal" className="h-full w-full">
                      <Panel id="video-stage" defaultSize="52%" minSize="30%">
                        <VideoStage
                          analysis={analysis}
                          shots={shots}
                          activeShot={activeShot}
                          currentTime={currentTime}
                          isPlaying={isPlaying}
                          playbackRate={playbackRate}
                          loopActiveShot={loopActiveShot}
                          videoRef={videoRef}
                          onTimeUpdate={setCurrentTime}
                          onPlayStateChange={handlePlayStateChange}
                          onPlaybackRateChange={handlePlaybackRateChange}
                          onToggleLoopShot={() => setLoopActiveShot((v) => !v)}
                          onStepCut={handleStepCut}
                          onStepFrame={handleStepFrame}
                          onToggleCutAtCurrentFrame={handleToggleCutAtCurrentFrame}
                          onSeek={(t) => handleSeek(t)}
                        />
                      </Panel>
                      <Separator className="studio-separator" />
                      <Panel id="storyboard-split" defaultSize="48%" minSize="26%">
                        <StoryboardGrid
                          analysis={analysis}
                          shots={shots}
                          activeShotIndex={activeShotIndex}
                          highlightedBucketId={highlightedBucketId}
                          onClearBucketFilter={() => setHighlightedBucketId(null)}
                          onSelectShot={handleSelectShot}
                        />
                      </Panel>
                    </Group>
                  )}

                  {viewMode === 'storyboard' && (
                    <StoryboardGrid
                      analysis={analysis}
                      shots={shots}
                      activeShotIndex={activeShotIndex}
                      highlightedBucketId={highlightedBucketId}
                      onClearBucketFilter={() => setHighlightedBucketId(null)}
                      onSelectShot={handleSelectShot}
                    />
                  )}

                  {viewMode === 'monitor' && (
                    <VideoStage
                      analysis={analysis}
                      shots={shots}
                      activeShot={activeShot}
                      currentTime={currentTime}
                      isPlaying={isPlaying}
                      playbackRate={playbackRate}
                      loopActiveShot={loopActiveShot}
                      videoRef={videoRef}
                      onTimeUpdate={setCurrentTime}
                      onPlayStateChange={handlePlayStateChange}
                      onPlaybackRateChange={handlePlaybackRateChange}
                      onToggleLoopShot={() => setLoopActiveShot((v) => !v)}
                      onStepCut={handleStepCut}
                      onStepFrame={handleStepFrame}
                      onToggleCutAtCurrentFrame={handleToggleCutAtCurrentFrame}
                      onSeek={(t) => handleSeek(t)}
                    />
                  )}
                </Panel>

                <Separator className="studio-separator" />

                {/* Lower Deck: Multi-Track Synced Timeline */}
                <Panel id="timeline-deck" defaultSize="44%" minSize="24%">
                  <TimelineDeck
                    analysis={analysis}
                    shots={shots}
                    pacingCurve={pacingCurve}
                    currentTime={currentTime}
                    activeShotIndex={activeShotIndex}
                    highlightedBucketId={highlightedBucketId}
                    onSeek={handleSeek}
                    onSelectShot={handleSelectShot}
                    onToggleCutAtFrame={handleToggleCutAtFrame}
                    onChangeThreshold={handleChangeThreshold}
                    onChangePacingWindow={handleChangePacingWindow}
                  />
                </Panel>
              </Group>
            ) : (
              /* Studio Empty Slate */
              <div className="flex h-full w-full items-center justify-center bg-[#0E0E10] p-6">
                <div className="w-full max-w-[480px] rounded-[6px] border border-[#2A2A30] bg-[#161618] p-5">
                  <div className="flex items-start justify-between gap-3 border-b border-[#2A2A30] pb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-[5px] border border-[#383840] bg-[#1E1E22]">
                        <Film className="h-4 w-4 text-[#F59E0B]" />
                      </div>
                      <div>
                        <h1 className="text-[14px] font-semibold tracking-tight text-[#ECECEF]">
                          CutScope Studio Workbench
                        </h1>
                        <p className="text-[12px] text-[#9A9AA4]">
                          Local TransNetV2 shot boundary &amp; pacing telemetry
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Runtime Readiness Strip */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#2A2A30] bg-[#121215] px-3 py-2 text-[11px]">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5 text-[#9A9AA4]">
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            ffmpegOk === false
                              ? 'bg-[#DC4C4C]'
                              : ffmpegOk === true
                                ? 'bg-[#22C55E]'
                                : 'bg-[#666670]',
                          )}
                        />
                        FFmpeg {ffmpegOk === false ? 'Missing' : ffmpegOk === true ? 'Ready' : 'Checking'}
                      </span>

                      <span className="text-[#2A2A30]">|</span>

                      <span className="inline-flex items-center gap-1.5 text-[#9A9AA4]">
                        {modelStatus?.ready ? (
                          <>
                            <CheckCircle2 className="h-3 w-3 text-[#4ADE80]" />
                            TransNetV2 Ready
                          </>
                        ) : modelStatus?.downloading ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin text-[#F59E0B]" />
                            Downloading {Math.round(modelStatus.progress ?? 0)}%
                          </>
                        ) : (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                            TransNetV2 Not Downloaded
                          </>
                        )}
                      </span>
                    </div>

                    {modelStatus && !modelStatus.ready && !modelStatus.downloading && (
                      <Button variant="outline" size="xs" onClick={handleDownloadModel}>
                        <Download className="h-3 w-3" />
                        Download
                      </Button>
                    )}
                  </div>

                  {/* Direct Drop / Import Slate */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setPendingDropFile(null);
                      setImportOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setPendingDropFile(null);
                        setImportOpen(true);
                      }
                    }}
                    className="mt-3 flex flex-col items-center justify-center gap-2 rounded-[5px] border border-dashed border-[#383840] bg-[#121215] px-4 py-8 text-center transition-colors hover:border-[#52525C] hover:bg-[#19191D] cursor-pointer"
                  >
                    <Upload className="h-5 w-5 text-[#9A9AA4]" />
                    <div className="text-[13px] font-medium text-[#ECECEF]">
                      Drop a game trailer here to analyze
                    </div>
                    <div className="text-[11px] text-[#666670]">
                      Supports MP4, MOV, WebM, MKV — upload or zero-copy local path
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDropFile(null);
                          setImportInitialTab('upload');
                          setImportOpen(true);
                        }}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Select Video
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDropFile(null);
                          setImportInitialTab('local-path');
                          setImportOpen(true);
                        }}
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        Local Path
                      </Button>
                    </div>
                  </div>

                  {/* Quick Workflow Hints */}
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#2A2A30] pt-3 text-[11px] text-[#9A9AA4]">
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#666670]">01 · Scrub</div>
                      <p className="mt-0.5 leading-snug">
                        Hover storyboard cards or timeline tracks for instant sprite preview.
                      </p>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#666670]">02 · Tune</div>
                      <p className="mt-0.5 leading-snug">
                        Adjust TransNetV2 threshold live without re-running inference.
                      </p>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[#666670]">03 · Edit</div>
                      <p className="mt-0.5 leading-snug">
                        Press <kbd className="font-mono text-[#ECECEF]">C</kbd> or Shift+Click to add/remove cuts.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Panel>

          {/* Right Inspector Panel */}
          {showInspector && analysis && metrics && (
            <>
              <Separator className="studio-separator" />
              <Panel
                id="inspector"
                defaultSize={296}
                minSize={256}
                maxSize={400}
                groupResizeBehavior="preserve-pixel-size"
              >
                <InspectorPanel
                  analysis={analysis}
                  metrics={metrics}
                  activeShot={activeShot}
                  highlightedBucketId={highlightedBucketId}
                  onToggleBucket={handleToggleBucket}
                  onChangeThreshold={handleChangeThreshold}
                  onChangeMinShotSec={handleChangeMinShotSec}
                  onResetManualEdits={handleResetManualEdits}
                  onResetDetectionConfig={handleResetDetectionConfig}
                  onChangeShotNote={handleChangeShotNote}
                />
              </Panel>
            </>
          )}
        </Group>
      </div>

      {/* Global Window Drop Overlay */}
      {windowDragOver && !importOpen && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#0E0E10]/80 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2 rounded-[6px] border border-dashed border-[#F59E0B] bg-[#161618] px-8 py-6">
            <Upload className="h-6 w-6 text-[#F59E0B]" />
            <span className="text-[13px] font-medium text-[#ECECEF]">
              Drop trailer video to open CutScope analyzer
            </span>
          </div>
        </div>
      )}

      <ImportDialog
        open={importOpen}
        onOpenChange={(next) => {
          setImportOpen(next);
          if (!next) {
            setPendingDropFile(null);
            setImportInitialTab('upload');
          }
        }}
        initialFile={pendingDropFile}
        initialTab={importInitialTab}
        modelStatus={modelStatus}
        onAnalysisComplete={handleAnalysisComplete}
      />
    </div>
  );
}
