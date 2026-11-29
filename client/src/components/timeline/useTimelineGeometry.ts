import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ShotSegment } from '@shared/types';
import { useUIStore, type TimelineZoomAction } from '@/state/uiStore';
import { GUTTER_WIDTH, MAX_ZOOM, MIN_ZOOM } from './lanePresets';

export interface RulerTickMajor {
  t: number;
  x: number;
  label: string;
}

export interface RulerTickMinor {
  x: number;
}

export interface RulerTicks {
  majors: RulerTickMajor[];
  minors: RulerTickMinor[];
}

export function formatRulerTick(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function chooseNiceCeiling(maxValue: number, minCeiling: number): number {
  const raw = Math.max(minCeiling, maxValue * 1.12);
  const candidates = [2, 4, 6, 8, 10, 15, 20, 30, 40, 50, 60, 80, 100, 120, 160, 200, 300];
  for (const c of candidates) {
    if (c >= raw) return c;
  }
  return Math.ceil(raw / 50) * 50;
}

export function buildSmoothCurvePath(
  points: ReadonlyArray<{ x: number; y: number }>,
  minY: number,
  maxY: number,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return d;
}

export function findShotAtTimeBinary(
  shots: readonly ShotSegment[],
  timeSec: number,
): ShotSegment | null {
  if (shots.length === 0) return null;
  let lo = 0;
  let hi = shots.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const shot = shots[mid];
    if (timeSec < shot.startSec) {
      hi = mid - 1;
    } else if (timeSec >= shot.endSec) {
      lo = mid + 1;
    } else {
      return shot;
    }
  }
  if (timeSec < shots[0].startSec) return shots[0];
  return shots[shots.length - 1];
}

const VIRTUAL_OVERSCAN_PX = 280;
const SCROLL_COMMIT_THRESHOLD_PX = 48;

export interface UseTimelineGeometryResult {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  tracksAreaRef: React.RefObject<HTMLDivElement | null>;
  zoom: number;
  viewportWidth: number;
  trackWidth: number;
  visibleStartX: number;
  visibleEndX: number;
  rulerTicks: RulerTicks;
  timeToX: (sec: number) => number;
  clientXToTime: (clientX: number) => number;
  applyZoom: (nextZoomRaw: number, anchorClientX?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomFit: () => void;
  zoomToShot: (shot: ShotSegment) => void;
  handleScroll: () => void;
}

export function useTimelineGeometry(
  safeDuration: number,
  analysisId: string | null,
): UseTimelineGeometryResult {
  const [zoom, setZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [committedScrollLeft, setCommittedScrollLeft] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const viewportWidthRef = useRef(viewportWidth);
  viewportWidthRef.current = viewportWidth;
  const lastCommittedScrollRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  // Reset zoom and scroll cleanly when switching to a different analysis
  useEffect(() => {
    setZoom(1);
    setCommittedScrollLeft(0);
    lastCommittedScrollRef.current = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = 0;
    }
  }, [analysisId]);

  // Measure visible scroll viewport width for 1x fit-to-width scaling
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const available = Math.max(120, Math.floor(el.clientWidth) - GUTTER_WIDTH);
      setViewportWidth((prev) => (prev === available ? prev : available));
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [analysisId]);

  const trackWidth = Math.max(viewportWidth, Math.round(viewportWidth * zoom));

  const timeToX = useCallback(
    (sec: number) => (Math.max(0, Math.min(safeDuration, sec)) / safeDuration) * trackWidth,
    [safeDuration, trackWidth],
  );

  const clientXToTime = useCallback(
    (clientX: number) => {
      const tracksEl = tracksAreaRef.current;
      if (!tracksEl) return 0;
      const rect = tracksEl.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * safeDuration;
    },
    [safeDuration],
  );

  const applyZoom = useCallback(
    (nextZoomRaw: number, anchorClientX?: number) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoomRaw.toFixed(2))));
      const scrollEl = scrollContainerRef.current;
      const curViewportW = viewportWidthRef.current;
      const curZoom = zoomRef.current;

      if (!scrollEl) {
        setZoom(nextZoom);
        return;
      }

      const prevTrackW = Math.max(curViewportW, Math.round(curViewportW * curZoom));
      const nextTrackW = Math.max(curViewportW, Math.round(curViewportW * nextZoom));

      const rect = scrollEl.getBoundingClientRect();
      const pointerInViewport =
        anchorClientX !== undefined
          ? Math.max(0, anchorClientX - rect.left - GUTTER_WIDTH)
          : curViewportW / 2;

      const anchorRatio = (scrollEl.scrollLeft + pointerInViewport) / prevTrackW;
      setZoom(nextZoom);

      window.requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const targetScroll = Math.max(0, anchorRatio * nextTrackW - pointerInViewport);
        el.scrollLeft = targetScroll;
        lastCommittedScrollRef.current = targetScroll;
        setCommittedScrollLeft(targetScroll);
      });
    },
    [],
  );

  const zoomIn = useCallback(() => {
    applyZoom(zoomRef.current * 1.35);
  }, [applyZoom]);

  const zoomOut = useCallback(() => {
    applyZoom(zoomRef.current / 1.35);
  }, [applyZoom]);

  const zoomFit = useCallback(() => {
    applyZoom(1);
  }, [applyZoom]);

  const zoomToShot = useCallback(
    (shot: ShotSegment) => {
      if (safeDuration <= 0) return;
      const shotFrac = Math.max(0.01, shot.durationSec / safeDuration);
      const targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((0.55 / shotFrac).toFixed(2))));
      const curViewportW = viewportWidthRef.current;
      const nextTrackW = Math.max(curViewportW, Math.round(curViewportW * targetZoom));
      const shotMidSec = (shot.startSec + shot.endSec) / 2;
      const midX = (shotMidSec / safeDuration) * nextTrackW;

      setZoom(targetZoom);

      window.requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const targetScroll = Math.max(0, Math.min(nextTrackW - curViewportW, midX - curViewportW / 2));
        el.scrollLeft = targetScroll;
        lastCommittedScrollRef.current = targetScroll;
        setCommittedScrollLeft(targetScroll);
      });
    },
    [safeDuration],
  );

  // Register zoom handler with UI store so Menubar & keyboard shortcuts (=, -, 0) drive zoom
  useEffect(() => {
    const handler = (action: TimelineZoomAction) => {
      switch (action.type) {
        case 'in':
          zoomIn();
          break;
        case 'out':
          zoomOut();
          break;
        case 'fit':
          zoomFit();
          break;
        case 'toShot':
          zoomToShot(action.shot);
          break;
      }
    };
    useUIStore.getState().registerTimelineZoomHandler(handler);
    return () => {
      if (useUIStore.getState().timelineZoomHandler === handler) {
        useUIStore.getState().registerTimelineZoomHandler(null);
      }
    };
  }, [zoomIn, zoomOut, zoomFit, zoomToShot]);

  // Non-passive wheel listener: Ctrl/Cmd+Wheel zooms at pointer X; Shift+Wheel pans horizontally
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const onNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.25 : 0.8;
        applyZoom(zoomRef.current * factor, e.clientX);
        return;
      }

      if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && zoomRef.current > 1) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [applyZoom, analysisId]);

  const handleScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el) return;
      const next = el.scrollLeft;
      if (Math.abs(next - lastCommittedScrollRef.current) >= SCROLL_COMMIT_THRESHOLD_PX) {
        lastCommittedScrollRef.current = next;
        setCommittedScrollLeft(next);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // Virtualized X viewport bounds (with generous overscan buffer)
  const visibleStartX = Math.max(0, committedScrollLeft - VIRTUAL_OVERSCAN_PX);
  const visibleEndX = Math.min(trackWidth, committedScrollLeft + viewportWidth + VIRTUAL_OVERSCAN_PX);

  // Ruler major & minor ticks
  const rulerTicks = useMemo<RulerTicks>(() => {
    const pxPerSec = trackWidth / safeDuration;
    const stepCandidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    let majorStep = stepCandidates[stepCandidates.length - 1];
    for (const c of stepCandidates) {
      if (c * pxPerSec >= 72) {
        majorStep = c;
        break;
      }
    }
    const minorStep = majorStep >= 5 ? majorStep / 5 : majorStep / 2;

    const majors: RulerTickMajor[] = [];
    const minors: RulerTickMinor[] = [];

    for (let t = 0; t <= safeDuration + 0.0001; t += majorStep) {
      majors.push({
        t,
        x: (t / safeDuration) * trackWidth,
        label: majorStep < 1 ? `${t.toFixed(1)}s` : formatRulerTick(t),
      });
    }

    if (minorStep * pxPerSec >= 10) {
      for (let t = minorStep; t < safeDuration; t += minorStep) {
        const mod = t % majorStep;
        const isMajor = Math.abs(mod) < 1e-4 || Math.abs(mod - majorStep) < 1e-4;
        if (!isMajor) {
          minors.push({ x: (t / safeDuration) * trackWidth });
        }
      }
    }

    return { majors, minors };
  }, [trackWidth, safeDuration]);

  return {
    scrollContainerRef,
    tracksAreaRef,
    zoom,
    viewportWidth,
    trackWidth,
    visibleStartX,
    visibleEndX,
    rulerTicks,
    timeToX,
    clientXToTime,
    applyZoom,
    zoomIn,
    zoomOut,
    zoomFit,
    zoomToShot,
    handleScroll,
  };
}
