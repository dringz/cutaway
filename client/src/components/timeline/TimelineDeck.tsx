import { frameAtTime } from '@shared/analytics';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ShotSegment } from '@shared/types';
import { DEFAULT_CUT_CONFIG } from '@shared/analytics';
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { downloadFrame } from '@/lib/downloadFrame';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore, type TimelineLaneKey } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { HoverPreview, type HoverState } from './HoverPreview';
import {
  GUTTER_WIDTH,
  LANE_ORDER,
  RULER_HEIGHT,
  getLaneRowHeight,
} from './lanePresets';
import { Playhead } from './Playhead';
import { TimelineGutter } from './TimelineGutter';
import { TimelineToolbar } from './TimelineToolbar';
import { findShotAtTimeBinary, useTimelineGeometry } from './useTimelineGeometry';
import { AudioLane } from './lanes/AudioLane';
import { ColorLane } from './lanes/ColorLane';
import { DetectionLane } from './lanes/DetectionLane';
import { PacingLane } from './lanes/PacingLane';
import { RulerLane } from './lanes/RulerLane';
import { ShotsLane } from './lanes/ShotsLane';
import { StructureLane } from './lanes/StructureLane';

export function TimelineDeck(): React.JSX.Element {
  const { t } = useTranslation(['timeline', 'menu']);

  const analysis = useAnalysisStore((s) => s.analysis);
  const shots = useAnalysisStore((s) => s.shots);
  const metrics = useAnalysisStore((s) => s.metrics);
  const pacingCurve = useAnalysisStore((s) => s.pacingCurve);
  const highlightedBucketId = useAnalysisStore((s) => s.highlightedBucketId);

  const timelinePreset = usePrefsStore((s) => s.timelinePreset);
  const timelineHoverMode = usePrefsStore((s) => s.timelineHoverMode);
  const visibleLanes = usePrefsStore((s) => s.visibleLanes);
  const laneHeights = usePrefsStore((s) => s.laneHeights);
  const pacingMetric = usePrefsStore((s) => s.pacingMetric);

  const [hover, setHover] = useState<HoverState | null>(null);
  const [firstLaneTop, setFirstLaneTop] = useState<number>(0);
  const [isDraggingThreshold, setIsDraggingThreshold] = useState(false);
  const [isEditingStructure, setIsEditingStructure] = useState(false);
  const [openMenusCount, setOpenMenusCount] = useState(0);
  const [contextPoint, setContextPoint] = useState<{
    timeSec: number;
    frame: number;
    hasCutNear: boolean;
  }>({ timeSec: 0, frame: 1, hasCutNear: false });

  const deckContainerRef = useRef<HTMLDivElement | null>(null);
  const firstLaneAnchorRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);
  const panDragRef = useRef<{ startX: number; startScrollLeft: number } | null>(null);

  const safeDuration = analysis && analysis.durationSec > 0 ? analysis.durationSec : 1;
  const safeFps = analysis && analysis.fps > 0 ? analysis.fps : 30;
  const totalFrames = analysis ? analysis.totalFrames : 1;
  const threshold = analysis
    ? Math.max(0.05, Math.min(0.95, analysis.config.threshold))
    : DEFAULT_CUT_CONFIG.threshold;

  const {
    scrollContainerRef,
    tracksAreaRef,
    zoom,
    trackWidth,
    visibleStartX,
    visibleEndX,
    rulerTicks,
    timeToX,
    clientXToTime,
    zoomIn,
    zoomOut,
    zoomFit,
    zoomToShot,
    handleScroll,
  } = useTimelineGeometry(safeDuration, analysis?.id ?? null);

  // Max audio RMS computed once per analysis for AudioLane & HoverPreview
  const maxAudioRms = useMemo(() => {
    if (!analysis || !analysis.audio.hasAudio || analysis.audio.rms.length === 0) {
      return 1;
    }
    const rms = analysis.audio.rms;
    let peak = 0;
    for (let i = 0; i < rms.length; i += 1) {
      if (rms[i] > peak) peak = rms[i];
    }
    return peak > 1e-6 ? peak : 1;
  }, [analysis]);

  // Manual cut frames shown as triangular markers on RulerLane
  const manualCutFrames = useMemo(() => {
    const out: number[] = [];
    for (let i = 1; i < shots.length; i += 1) {
      if (shots[i].isManualStart) {
        out.push(shots[i].startFrame);
      }
    }
    return out;
  }, [shots]);

  const activeBucket = useMemo(() => {
    if (!highlightedBucketId || !metrics) return null;
    return metrics.histogram.find((b) => b.id === highlightedBucketId) ?? null;
  }, [highlightedBucketId, metrics]);

  // Store action callbacks (stable references so memoized lanes never re-render needlessly)
  const handleSeek = useCallback(
    (timeSec: number, autoPlay = false) => {
      usePlaybackStore.getState().seek(timeSec, { duration: safeDuration, autoPlay });
    },
    [safeDuration],
  );

  const handleSeekSimple = useCallback(
    (timeSec: number) => {
      usePlaybackStore.getState().seek(timeSec, { duration: safeDuration, autoPlay: false });
    },
    [safeDuration],
  );

  const handleSelectShot = useCallback(
    (shot: ShotSegment, autoPlay = false) => {
      usePlaybackStore.getState().seek(shot.startSec, { duration: safeDuration, autoPlay });
    },
    [safeDuration],
  );

  const handleLoopShot = useCallback(
    (shot: ShotSegment) => {
      const playback = usePlaybackStore.getState();
      playback.seek(shot.startSec, { duration: safeDuration, autoPlay: true });
      playback.setLoopActiveShot(true);
    },
    [safeDuration],
  );

  const handleEditNote = useCallback(
    (shot: ShotSegment) => {
      usePlaybackStore.getState().seek(shot.startSec, { duration: safeDuration, autoPlay: false });
      usePrefsStore.getState().setShowInspector(true);
      useUIStore.getState().setEditingNoteShotIndex(shot.index);
    },
    [safeDuration],
  );

  const handleToggleCutAtFrame = useCallback((frame: number) => {
    useAnalysisStore.getState().toggleCutAtFrame(frame);
  }, []);

  const handleAddCutAtFrame = useCallback((frame: number) => {
    useAnalysisStore.getState().addCutAtFrame(frame);
  }, []);

  const handleRemoveCutAtFrame = useCallback((frame: number) => {
    useAnalysisStore.getState().removeCutAtFrame(frame);
  }, []);

  const handleMergeWithNextShot = useCallback((shotIndex: number) => {
    useAnalysisStore.getState().mergeWithNextShot(shotIndex);
  }, []);

  const handleDeleteShotStartCut = useCallback((shotIndex: number) => {
    useAnalysisStore.getState().deleteShotStartCut(shotIndex);
  }, []);

  const handleBeginThresholdGesture = useCallback(() => {
    useAnalysisStore.getState().beginDocGesture({
      labelKey: 'common:undoAction.threshold',
    });
  }, []);

  const handleChangeThreshold = useCallback((nextThreshold: number) => {
    useAnalysisStore.getState().updateConfig({ threshold: nextThreshold });
  }, []);

  const handleEndThresholdGesture = useCallback(() => {
    useAnalysisStore.getState().endDocGesture();
  }, []);

  const handleResetThreshold = useCallback(() => {
    useAnalysisStore.getState().updateConfig({ threshold: DEFAULT_CUT_CONFIG.threshold });
  }, []);

  const handleChangePacingWindow = useCallback((windowSec: number) => {
    useAnalysisStore.getState().updateConfig({ pacingWindowSec: windowSec });
  }, []);

  const handleAddStructureSegment = useCallback(
    (startSec: number, endSec: number, text?: string) => {
      return useAnalysisStore.getState().addStructureSegment(startSec, endSec, text);
    },
    [],
  );

  const handleUpdateStructureSegment = useCallback(
    (
      id: string,
      patch: Partial<{ startSec: number; endSec: number; text: string }>,
    ) => {
      useAnalysisStore.getState().updateStructureSegment(id, patch);
    },
    [],
  );

  const handleDeleteStructureSegment = useCallback((id: string) => {
    useAnalysisStore.getState().deleteStructureSegment(id);
  }, []);

  const handleBeginStructureGesture = useCallback((labelKey: string, focusTime?: number) => {
    useAnalysisStore.getState().beginDocGesture({ labelKey, focusTime });
  }, []);

  const handleEndStructureGesture = useCallback(() => {
    useAnalysisStore.getState().endDocGesture();
  }, []);

  const handleFilterSameBucket = useCallback(
    (shot: ShotSegment) => {
      if (!metrics) return;
      const bucket = metrics.histogram.find(
        (b) => shot.durationSec >= b.minSec && shot.durationSec < b.maxSec,
      );
      if (bucket) {
        useAnalysisStore.getState().toggleHighlightedBucket(bucket.id);
      }
    },
    [metrics],
  );

  const handleCopyText = useCallback((text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
  }, []);

  const handleSaveMidpointFrame = useCallback(
    (shot: ShotSegment) => {
      if (!analysis) return;
      const midTime = (shot.startSec + shot.endSec) / 2;
      const safeTitle = analysis.title
        .replace(/[^a-zA-Z0-9\u4e00-\u9fff-_]+/g, '_')
        .slice(0, 48);
      void downloadFrame(analysis.id, midTime, `${safeTitle || 'cutscope'}-shot-${shot.index}.jpg`);
    },
    [analysis],
  );

  // Scrubbing pointer handlers shared across non-shot lanes
  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const t = clientXToTime(e.clientX);
      if (e.shiftKey) {
        const frame = Math.max(1, Math.min(totalFrames - 1, frameAtTime(t, safeFps, analysis?.frameTimesSec)));
        useAnalysisStore.getState().toggleCutAtFrame(frame);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      isScrubbingRef.current = true;
      handleSeek(t, false);
    },
    [clientXToTime, totalFrames, safeFps, analysis?.frameTimesSec, handleSeek],
  );

  const updateFirstLaneTop = useCallback(() => {
    const laneEl = firstLaneAnchorRef.current;
    if (!laneEl) return;
    const laneTop = laneEl.getBoundingClientRect().top;
    const scrollEl = scrollContainerRef.current;
    const clampedTop = scrollEl
      ? Math.max(scrollEl.getBoundingClientRect().top, laneTop)
      : laneTop;
    const nextTop = Math.round(clampedTop);
    setFirstLaneTop((prev) => (prev === nextTop ? prev : nextTop));
  }, [scrollContainerRef]);

  useEffect(() => {
    updateFirstLaneTop();
    const deckEl = deckContainerRef.current;
    const laneEl = firstLaneAnchorRef.current;
    const scrollEl = scrollContainerRef.current;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        updateFirstLaneTop();
      });
      if (deckEl) ro.observe(deckEl);
      if (laneEl) ro.observe(laneEl);
    }

    const handleWindowResize = () => updateFirstLaneTop();
    window.addEventListener('resize', handleWindowResize);
    scrollEl?.addEventListener('scroll', updateFirstLaneTop, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', handleWindowResize);
      scrollEl?.removeEventListener('scroll', updateFirstLaneTop);
    };
  }, [updateFirstLaneTop, scrollContainerRef, analysis?.id, visibleLanes]);

  const handleTrackPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const t = clientXToTime(e.clientX);
      updateFirstLaneTop();
      setHover({ timeSec: t, clientX: e.clientX, clientY: e.clientY });
      if (isScrubbingRef.current) {
        handleSeek(t, false);
      }
    },
    [clientXToTime, handleSeek, updateFirstLaneTop],
  );

  const handleTrackPointerUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    isScrubbingRef.current = false;
    const tracksEl = tracksAreaRef.current;
    if (tracksEl) {
      const rect = tracksEl.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        setHover(null);
      }
    }
  }, [tracksAreaRef]);

  const handleTracksMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isDraggingThreshold) return;
      const t = clientXToTime(e.clientX);
      updateFirstLaneTop();
      setHover({ timeSec: t, clientX: e.clientX, clientY: e.clientY });
    },
    [clientXToTime, isDraggingThreshold, updateFirstLaneTop],
  );

  const handleTracksMouseLeave = useCallback(() => {
    if (!isScrubbingRef.current) {
      setHover(null);
    }
  }, []);

  // Blank space below lanes: controls playhead on click/drag without showing HoverPreview
  const handleBlankPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const t = clientXToTime(e.clientX);
      setHover(null);
      if (e.shiftKey) {
        const frame = Math.max(1, Math.min(totalFrames - 1, frameAtTime(t, safeFps, analysis?.frameTimesSec)));
        useAnalysisStore.getState().toggleCutAtFrame(frame);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      isScrubbingRef.current = true;
      handleSeek(t, false);
    },
    [clientXToTime, totalFrames, safeFps, analysis?.frameTimesSec, handleSeek],
  );

  const handleBlankPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (isScrubbingRef.current) {
        const t = clientXToTime(e.clientX);
        handleSeek(t, false);
      }
    },
    [clientXToTime, handleSeek],
  );

  const handleBlankPointerUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    isScrubbingRef.current = false;
  }, []);

  const captureContextPoint = useCallback(
    (clientX: number) => {
      const timeSec = clientXToTime(clientX);
      const frame = Math.max(1, Math.min(totalFrames - 1, frameAtTime(timeSec, safeFps, analysis?.frameTimesSec)));
      const hasCutNear = shots.some((s) => s.index > 1 && Math.abs(s.startFrame - frame) <= 2);
      setContextPoint({ timeSec, frame, hasCutNear });
    },
    [clientXToTime, totalFrames, safeFps, analysis?.frameTimesSec, shots],
  );

  const handleContextMenuOpenChange = useCallback((open: boolean) => {
    setOpenMenusCount((prev) => Math.max(0, prev + (open ? 1 : -1)));
    if (open) {
      setHover(null);
    }
  }, []);

  const handleZoomToCurrentShot = useCallback(() => {
    const playheadTime = usePlaybackStore.getState().currentTime;
    const targetShot =
      findShotAtTimeBinary(shots, playheadTime) ??
      findShotAtTimeBinary(shots, contextPoint.timeSec);
    if (targetShot) {
      zoomToShot(targetShot);
    }
  }, [shots, contextPoint.timeSec, zoomToShot]);

  const renderGeneralMenuItems = useCallback(() => {
    return (
      <>
        <ContextMenuItem onSelect={() => handleSeek(contextPoint.timeSec, true)}>
          {t('menu:context.playFromHere')}
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (contextPoint.hasCutNear) {
              handleRemoveCutAtFrame(contextPoint.frame);
            } else {
              handleAddCutAtFrame(contextPoint.frame);
            }
          }}
        >
          {contextPoint.hasCutNear
            ? t('menu:context.removeCutHere')
            : t('menu:context.addCutHere')}
        </ContextMenuItem>

        <ContextMenuSeparator />

        <ContextMenuItem disabled={shots.length === 0} onSelect={handleZoomToCurrentShot}>
          {t('menu:context.zoomToShot')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={zoomFit}>{t('menu:context.fitWidth')}</ContextMenuItem>

        <ContextMenuSub>
          <ContextMenuSubTrigger>{t('menu:submenus.lanes')}</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {LANE_ORDER.map((lane: TimelineLaneKey) => (
              <ContextMenuCheckboxItem
                key={lane}
                checked={visibleLanes[lane]}
                onSelect={(e) => {
                  e.preventDefault();
                  usePrefsStore.getState().toggleLaneVisible(lane);
                }}
              >
                {t(`timeline:lanes.${lane}`)}
              </ContextMenuCheckboxItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      </>
    );
  }, [
    contextPoint,
    handleSeek,
    handleRemoveCutAtFrame,
    handleAddCutAtFrame,
    shots.length,
    handleZoomToCurrentShot,
    zoomFit,
    visibleLanes,
    t,
  ]);

  // Middle-mouse or Alt+Left drag horizontal pan when zoomed
  const handleScrollAreaPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const isMiddle = e.button === 1;
      const isAltDrag = e.button === 0 && e.altKey;
      if (!isMiddle && !isAltDrag) return;
      const scrollEl = scrollContainerRef.current;
      if (!scrollEl || scrollEl.scrollWidth <= scrollEl.clientWidth) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        startX: e.clientX,
        startScrollLeft: scrollEl.scrollLeft,
      };
    },
    [scrollContainerRef],
  );

  const handleScrollAreaPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pan = panDragRef.current;
      const scrollEl = scrollContainerRef.current;
      if (!pan || !scrollEl) return;
      e.stopPropagation();
      scrollEl.scrollLeft = Math.max(0, pan.startScrollLeft - (e.clientX - pan.startX));
    },
    [scrollContainerRef],
  );

  const handleScrollAreaPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panDragRef.current = null;
  }, []);

  if (!analysis) {
    return <div className="flex h-full w-full flex-col bg-surface-1" />;
  }

  const hoverX =
    hover && !isDraggingThreshold && !isEditingStructure && openMenusCount === 0
      ? timeToX(hover.timeSec)
      : null;
  const structureRowHeight = getLaneRowHeight('structure', laneHeights.structure);
  const shotsRowHeight = getLaneRowHeight('shots', laneHeights.shots);
  const pacingRowHeight = getLaneRowHeight('pacing', laneHeights.pacing);
  const audioRowHeight = getLaneRowHeight('audio', laneHeights.audio);
  const detectionRowHeight = getLaneRowHeight('detection', laneHeights.detection);
  const colorStripHeight = Math.max(8, Math.min(40, Math.round(laneHeights.color)));
  const colorRowHeight = getLaneRowHeight('color', laneHeights.color);

  const wrapGeneralContextMenu = (node: React.ReactElement) => (
    <ContextMenu onOpenChange={handleContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          className="shrink-0"
          onContextMenu={(e: React.MouseEvent) => captureContextPoint(e.clientX)}
        >
          {node}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{renderGeneralMenuItems()}</ContextMenuContent>
    </ContextMenu>
  );

  return (
    <div
      ref={deckContainerRef}
      className="flex h-full w-full flex-col overflow-hidden rounded-lg bg-surface-1 text-fg-1 select-none"
    >
      {/* Timeline Toolbar (44px comfortable / 36px compact) */}
      <TimelineToolbar
        timelinePreset={timelinePreset}
        visibleLanes={visibleLanes}
        pacingMetric={pacingMetric}
        pacingWindowSec={analysis.config.pacingWindowSec}
        zoom={zoom}
        onChangePacingWindow={handleChangePacingWindow}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onZoomFit={zoomFit}
      />

      {/* Scrollable Multi-Lane Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onPointerDownCapture={handleScrollAreaPointerDown}
        onPointerMove={handleScrollAreaPointerMove}
        onPointerUp={handleScrollAreaPointerUp}
        onPointerCancel={handleScrollAreaPointerUp}
        className={`relative min-h-0 flex-1 overflow-y-auto bg-surface-1 ${
          zoom > 1 ? 'overflow-x-auto' : 'overflow-x-hidden'
        }`}
      >
        <div className="flex min-h-full min-w-full" style={{ width: GUTTER_WIDTH + trackWidth }}>
          {/* Sticky 96px Left Gutter */}
          <TimelineGutter visibleLanes={visibleLanes} laneHeights={laneHeights} />

          {/* Synchronized Tracks Stack */}
          <div
            ref={tracksAreaRef}
            className="relative flex min-h-full shrink-0 flex-col"
            style={{ width: trackWidth }}
          >
            {/* Active Lanes Stack (hovering lanes shows HoverPreview) */}
            <div
              onMouseMove={handleTracksMouseMove}
              onMouseLeave={handleTracksMouseLeave}
              className="flex shrink-0 flex-col"
            >
              {/* Row 0: Ruler Lane (always visible) */}
              {wrapGeneralContextMenu(
                <RulerLane
                  frameTimesSec={analysis?.frameTimesSec}
                  trackWidth={trackWidth}
                  safeDuration={safeDuration}
                  safeFps={safeFps}
                  rulerTicks={rulerTicks}
                  manualCutFrames={manualCutFrames}
                  onPointerDown={handleTrackPointerDown}
                  onPointerMove={handleTrackPointerMove}
                  onPointerUp={handleTrackPointerUp}
                  onSeekToSec={handleSeekSimple}
                />,
              )}

              {/* Lanes stack anchored directly below RulerLane for HoverPreview positioning */}
              <div ref={firstLaneAnchorRef} className="flex shrink-0 flex-col">
                {/* Row 1: Structure Lane (single-track non-overlapping section labels, cut-snapping) */}
                {visibleLanes.structure && (
                  <StructureLane
                    segments={analysis.structure ?? []}
                    shots={shots}
                    safeDuration={safeDuration}
                    safeFps={safeFps}
                    trackWidth={trackWidth}
                    height={structureRowHeight}
                    clientXToTime={clientXToTime}
                    onSeekToSec={handleSeekSimple}
                    onAddSegment={handleAddStructureSegment}
                    onUpdateSegment={handleUpdateStructureSegment}
                    onDeleteSegment={handleDeleteStructureSegment}
                    onBeginGesture={handleBeginStructureGesture}
                    onEndGesture={handleEndStructureGesture}
                    onInteractingChange={setIsEditingStructure}
                    onCaptureContextPoint={captureContextPoint}
                    onContextMenuOpenChange={handleContextMenuOpenChange}
                    renderGeneralMenuItems={renderGeneralMenuItems}
                  />
                )}

                {/* Row 2: Shots Lane (primary visual focus, virtualized) */}
                {visibleLanes.shots && (
                  <ShotsLane
                    frameTimesSec={analysis?.frameTimesSec}
                    sprite={analysis.sprite}
                    barcode={analysis.barcode}
                    shots={shots}
                    notes={analysis.notes}
                    safeDuration={safeDuration}
                    safeFps={safeFps}
                    totalFrames={totalFrames}
                    trackWidth={trackWidth}
                    height={shotsRowHeight}
                    visibleStartX={visibleStartX}
                    visibleEndX={visibleEndX}
                    activeBucket={activeBucket}
                    clientXToTime={clientXToTime}
                    onSelectShot={handleSelectShot}
                    onLoopShot={handleLoopShot}
                    onEditNote={handleEditNote}
                    onToggleCutAtFrame={handleToggleCutAtFrame}
                    onAddCutAtFrame={handleAddCutAtFrame}
                    onRemoveCutAtFrame={handleRemoveCutAtFrame}
                    onMergeWithNextShot={handleMergeWithNextShot}
                    onDeleteShotStartCut={handleDeleteShotStartCut}
                    onFilterSameBucket={handleFilterSameBucket}
                    onCopyText={handleCopyText}
                    onSaveMidpointFrame={handleSaveMidpointFrame}
                    onCaptureContextPoint={captureContextPoint}
                    onContextMenuOpenChange={handleContextMenuOpenChange}
                    renderGeneralMenuItems={renderGeneralMenuItems}
                  />
                )}

                {/* Row 2: Pacing Lane */}
                {visibleLanes.pacing &&
                  wrapGeneralContextMenu(
                    <PacingLane
                      pacingCurve={pacingCurve}
                      curveMode={pacingMetric}
                      safeDuration={safeDuration}
                      trackWidth={trackWidth}
                      height={pacingRowHeight}
                      onPointerDown={handleTrackPointerDown}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={handleTrackPointerUp}
                    />,
                  )}

                {/* Row 3: Audio Lane */}
                {visibleLanes.audio &&
                  wrapGeneralContextMenu(
                    <AudioLane
                      audio={analysis.audio}
                      maxAudioRms={maxAudioRms}
                      trackWidth={trackWidth}
                      height={audioRowHeight}
                      onPointerDown={handleTrackPointerDown}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={handleTrackPointerUp}
                    />,
                  )}

                {/* Row 4: Detection Lane (Canvas + draggable threshold line) */}
                {visibleLanes.detection && (
                  <DetectionLane
                    predictions={analysis.predictions}
                    frameTimesSec={analysis.frameTimesSec}
                    threshold={threshold}
                    trackWidth={trackWidth}
                    height={detectionRowHeight}
                    onPointerDown={handleTrackPointerDown}
                    onPointerMove={handleTrackPointerMove}
                    onPointerUp={handleTrackPointerUp}
                    onBeginThresholdGesture={handleBeginThresholdGesture}
                    onChangeThreshold={handleChangeThreshold}
                    onEndThresholdGesture={handleEndThresholdGesture}
                    onResetThreshold={handleResetThreshold}
                    onDraggingThresholdChange={setIsDraggingThreshold}
                    onCaptureContextPoint={captureContextPoint}
                    onContextMenuOpenChange={handleContextMenuOpenChange}
                    renderGeneralMenuItems={renderGeneralMenuItems}
                  />
                )}

                {/* Row 5: Color Barcode Lane (Canvas) */}
                {visibleLanes.color &&
                  wrapGeneralContextMenu(
                    <ColorLane
                      barcode={analysis.barcode}
                      trackWidth={trackWidth}
                      stripHeight={colorStripHeight}
                      rowHeight={colorRowHeight}
                      onPointerDown={handleTrackPointerDown}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={handleTrackPointerUp}
                    />,
                  )}
              </div>
            </div>

            {/* Blank scrub space below lanes: scrubs playhead without triggering HoverPreview */}
            <ContextMenu onOpenChange={handleContextMenuOpenChange}>
              <ContextMenuTrigger asChild>
                <div
                  onContextMenu={(e: React.MouseEvent) => captureContextPoint(e.clientX)}
                  onMouseEnter={() => {
                    if (!isScrubbingRef.current) setHover(null);
                  }}
                  onPointerDown={handleBlankPointerDown}
                  onPointerMove={handleBlankPointerMove}
                  onPointerUp={handleBlankPointerUp}
                  onPointerCancel={handleBlankPointerUp}
                  className="flex-1 bg-surface-1"
                  style={{ width: trackWidth }}
                />
              </ContextMenuTrigger>
              <ContextMenuContent>{renderGeneralMenuItems()}</ContextMenuContent>
            </ContextMenu>

            {/* Subtle Hover Crosshair Hairline */}
            {hoverX !== null && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-fg-3/40"
                style={{ transform: `translateX(${hoverX.toFixed(2)}px)` }}
              />
            )}

            {/* Isolated Playhead & Active Shot Band Overlay (ONLY currentTime subscriber!) */}
            <Playhead
              shots={shots}
              safeDuration={safeDuration}
              trackWidth={trackWidth}
              rulerHeight={RULER_HEIGHT}
            />
          </div>
        </div>
      </div>

      {/* Floating Hover Preview Card */}
      <HoverPreview
        hover={!isDraggingThreshold && !isEditingStructure && openMenusCount === 0 ? hover : null}
        analysis={analysis}
        shots={shots}
        pacingCurve={pacingCurve}
        curveMode={pacingMetric}
        visibleLanes={visibleLanes}
        safeDuration={safeDuration}
        safeFps={safeFps}
        threshold={threshold}
        maxAudioRms={maxAudioRms}
        hoverMode={timelineHoverMode}
        anchorTop={firstLaneTop}
      />
    </div>
  );
}
