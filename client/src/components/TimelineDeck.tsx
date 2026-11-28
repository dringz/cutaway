import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Maximize2,
  Palette,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnalysisDetail, PacingPoint, ShotSegment } from '@shared/types';
import { computeShotMetrics, formatDuration, formatTimecode } from '@shared/analytics';
import { getShotSampleTimestamps, getSpriteFrameStyle } from '../lib/sprite';

export interface TimelineDeckProps {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
  pacingCurve: PacingPoint[];
  currentTime: number;
  activeShotIndex: number | null;
  highlightedBucketId: string | null;
  onSeek: (timeSec: number, autoPlay?: boolean) => void;
  onSelectShot: (shot: ShotSegment, autoPlay?: boolean) => void;
  onToggleCutAtFrame: (frame: number) => void;
  onChangeThreshold: (threshold: number) => void;
  onChangePacingWindow: (windowSec: number) => void;
}

type CurveMode = 'cpm' | 'asl';

interface HoverState {
  timeSec: number;
  clientX: number;
  clientY: number;
}

const GUTTER_WIDTH = 56;
const RULER_HEIGHT = 22;
const BARCODE_HEIGHT = 18;
const CHART_HEIGHT = 122;
const FILMSTRIP_HEIGHT = 66;
const WINDOW_OPTIONS = [5, 10, 15] as const;

const PREVIEW_W = 192;
const PREVIEW_H = 108;

function formatRulerTick(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function chooseNiceCeiling(maxValue: number, minCeiling: number): number {
  const raw = Math.max(minCeiling, maxValue * 1.12);
  const candidates = [2, 4, 6, 8, 10, 15, 20, 30, 40, 50, 60, 80, 100, 120, 160, 200, 300];
  for (const c of candidates) {
    if (c >= raw) return c;
  }
  return Math.ceil(raw / 50) * 50;
}

function buildSmoothCurvePath(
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

function findShotAtTime(shots: ShotSegment[], timeSec: number): ShotSegment | null {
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

function getShotEdgeColor(durationSec: number): string {
  if (durationSec < 1.0) return '#D97706'; // Rapid cuts: muted warm amber
  if (durationSec > 3.5) return '#64748B'; // Long takes: cool slate
  return '#52525B'; // Standard pacing: neutral zinc
}

export function TimelineDeck({
  analysis,
  shots,
  pacingCurve,
  currentTime,
  activeShotIndex,
  highlightedBucketId,
  onSeek,
  onSelectShot,
  onToggleCutAtFrame,
  onChangeThreshold,
  onChangePacingWindow,
}: TimelineDeckProps): React.JSX.Element {
  const [curveMode, setCurveMode] = useState<CurveMode>('cpm');
  const [showAudio, setShowAudio] = useState(true);
  const [showSpikes, setShowSpikes] = useState(true);
  const [showBarcode, setShowBarcode] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isDraggingThreshold, setIsDraggingThreshold] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

  const safeDuration = analysis.durationSec > 0 ? analysis.durationSec : 1;
  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const threshold = Math.max(0.05, Math.min(0.95, analysis.config.threshold));

  // Measure visible scroll viewport width for 1x fit-to-width scaling
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const available = Math.max(320, Math.floor(el.clientWidth - GUTTER_WIDTH));
      setViewportWidth(available);
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  // Zoom with scroll-anchor preservation
  const applyZoom = useCallback(
    (nextZoomRaw: number, anchorClientX?: number) => {
      const nextZoom = Math.max(1, Math.min(8, Number(nextZoomRaw.toFixed(2))));
      const scrollEl = scrollContainerRef.current;
      if (!scrollEl) {
        setZoom(nextZoom);
        return;
      }

      const prevTrackW = Math.max(viewportWidth, Math.round(viewportWidth * zoom));
      const nextTrackW = Math.max(viewportWidth, Math.round(viewportWidth * nextZoom));

      const rect = scrollEl.getBoundingClientRect();
      const pointerInViewport =
        anchorClientX !== undefined
          ? Math.max(0, anchorClientX - rect.left - GUTTER_WIDTH)
          : viewportWidth / 2;

      const anchorRatio = (scrollEl.scrollLeft + pointerInViewport) / prevTrackW;
      setZoom(nextZoom);

      window.requestAnimationFrame(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const targetScroll = anchorRatio * nextTrackW - pointerInViewport;
        el.scrollLeft = Math.max(0, targetScroll);
      });
    },
    [viewportWidth, zoom],
  );

  // Non-passive Ctrl/Cmd + Wheel listener so timeline zoom cleanly overrides browser page zoom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      applyZoom(zoom * factor, e.clientX);
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [zoom, applyZoom]);

  // Compute active duration bucket bounds so we match shared/analytics.ts verbatim
  const activeBucket = useMemo(() => {
    if (!highlightedBucketId) return null;
    const metrics = computeShotMetrics(shots, safeDuration);
    return metrics.histogram.find((b) => b.id === highlightedBucketId) ?? null;
  }, [highlightedBucketId, shots, safeDuration]);

  // Time ruler major & minor ticks
  const rulerTicks = useMemo(() => {
    const pxPerSec = trackWidth / safeDuration;
    const stepCandidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    let majorStep = stepCandidates[stepCandidates.length - 1];
    for (const c of stepCandidates) {
      if (c * pxPerSec >= 68) {
        majorStep = c;
        break;
      }
    }
    const minorStep = majorStep >= 5 ? majorStep / 5 : majorStep / 2;

    const majors: Array<{ t: number; x: number; label: string }> = [];
    const minors: Array<{ x: number }> = [];

    for (let t = 0; t <= safeDuration + 0.0001; t += majorStep) {
      majors.push({
        t,
        x: (t / safeDuration) * trackWidth,
        label: majorStep < 1 ? `${t.toFixed(1)}s` : formatRulerTick(t),
      });
    }

    if (minorStep * pxPerSec >= 10) {
      for (let t = minorStep; t < safeDuration; t += minorStep) {
        const isMajor = Math.abs(t % majorStep) < 1e-4 || Math.abs((t % majorStep) - majorStep) < 1e-4;
        if (!isMajor) {
          minors.push({ x: (t / safeDuration) * trackWidth });
        }
      }
    }

    return { majors, minors };
  }, [trackWidth, safeDuration]);

  // Pacing curve SVG path & Y scale
  const chartTopPad = 10;
  const chartBottomPad = 8;
  const chartPlotH = CHART_HEIGHT - chartTopPad - chartBottomPad;

  const pacingGeom = useMemo(() => {
    if (pacingCurve.length === 0) {
      return {
        linePath: '',
        areaPath: '',
        maxVal: curveMode === 'cpm' ? 60 : 6,
      };
    }

    const rawValues = pacingCurve.map((pt) =>
      curveMode === 'cpm' ? pt.cutsPerMin : pt.rollingAsl,
    );
    const peak = rawValues.reduce((acc, v) => (v > acc ? v : acc), 0);
    const maxVal = chooseNiceCeiling(peak, curveMode === 'cpm' ? 20 : 4);

    const pts = pacingCurve.map((pt, idx) => {
      const val = rawValues[idx];
      const x = (pt.t / safeDuration) * trackWidth;
      const norm = Math.max(0, Math.min(1, val / maxVal));
      const y = chartTopPad + (1 - norm) * chartPlotH;
      return { x, y };
    });

    const linePath = buildSmoothCurvePath(pts, chartTopPad, chartTopPad + chartPlotH);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const baseY = chartTopPad + chartPlotH;
    const areaPath = `${linePath} L ${last.x.toFixed(2)} ${baseY.toFixed(2)} L ${first.x.toFixed(2)} ${baseY.toFixed(2)} Z`;

    return { linePath, areaPath, maxVal };
  }, [pacingCurve, curveMode, safeDuration, trackWidth, chartPlotH]);

  // Audio RMS waveform path (anchored cleanly along bottom half of chart)
  const audioPaths = useMemo(() => {
    if (!showAudio || !analysis.audio.hasAudio || analysis.audio.rms.length === 0) {
      return null;
    }
    const rms = analysis.audio.rms;
    const n = rms.length;
    let maxRms = 0;
    for (let i = 0; i < n; i += 1) {
      if (rms[i] > maxRms) maxRms = rms[i];
    }
    const normDiv = maxRms > 1e-6 ? maxRms : 1;
    const baseY = CHART_HEIGHT - chartBottomPad;
    const maxWaveH = chartPlotH * 0.56;

    const strokeCoords: string[] = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const x = n === 1 ? trackWidth / 2 : (i / (n - 1)) * trackWidth;
      const amp = Math.max(0, Math.min(1, rms[i] / normDiv));
      const y = baseY - amp * maxWaveH;
      strokeCoords[i] = `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    const strokeD = strokeCoords.join(' ');
    const areaD = `${strokeD} L ${trackWidth.toFixed(1)} ${baseY.toFixed(1)} L 0 ${baseY.toFixed(1)} Z`;
    return { strokeD, areaD, maxRms: normDiv };
  }, [showAudio, analysis.audio, trackWidth, chartPlotH]);

  // TransNetV2 confidence spikes downsampled to local-max per pixel bin
  const spikeBins = useMemo(() => {
    if (!showSpikes || analysis.predictions.length === 0) return [];
    const preds = analysis.predictions;
    const total = preds.length;
    const binCount = Math.min(total, Math.max(160, Math.floor(trackWidth / 2)));
    const baseY = CHART_HEIGHT - chartBottomPad;
    const out: Array<{ x: number; yTop: number; prob: number }> = [];

    for (let b = 0; b < binCount; b += 1) {
      const startIdx = Math.floor((b / binCount) * total);
      const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) / binCount) * total));
      let peak = 0;
      for (let i = startIdx; i < endIdx && i < total; i += 1) {
        const v = preds[i];
        if (v > peak) peak = v;
      }
      if (peak >= 0.03) {
        const x = ((b + 0.5) / binCount) * trackWidth;
        const yTop = baseY - Math.min(1, peak) * chartPlotH;
        out.push({ x, yTop, prob: peak });
      }
    }
    return out;
  }, [showSpikes, analysis.predictions, trackWidth, chartPlotH]);

  const thresholdY = CHART_HEIGHT - chartBottomPad - threshold * chartPlotH;

  // Threshold vertical drag handler on the chart SVG
  const updateThresholdFromClientY = useCallback(
    (clientY: number) => {
      const svg = chartSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const localY = clientY - rect.top;
      const baseY = CHART_HEIGHT - chartBottomPad;
      const raw = (baseY - localY) / chartPlotH;
      const clamped = Math.max(0.05, Math.min(0.95, Math.round(raw * 100) / 100));
      onChangeThreshold(clamped);
    },
    [chartPlotH, onChangeThreshold],
  );

  // Pointer scrubbing on Ruler / Barcode / Chart
  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const t = clientXToTime(e.clientX);
      if (e.shiftKey) {
        const frame = Math.max(1, Math.min(analysis.totalFrames - 1, Math.round(t * safeFps)));
        onToggleCutAtFrame(frame);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsScrubbing(true);
      onSeek(t, false);
    },
    [clientXToTime, analysis.totalFrames, safeFps, onToggleCutAtFrame, onSeek],
  );

  const handleTrackPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const t = clientXToTime(e.clientX);
      setHover({ timeSec: t, clientX: e.clientX, clientY: e.clientY });
      if (isScrubbing) {
        onSeek(t, false);
      }
    },
    [clientXToTime, isScrubbing, onSeek],
  );

  const handleTrackPointerUp = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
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
  }, []);

  const handleTracksMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isDraggingThreshold) return;
      const t = clientXToTime(e.clientX);
      setHover({ timeSec: t, clientX: e.clientX, clientY: e.clientY });
    },
    [clientXToTime, isDraggingThreshold],
  );

  const handleTracksMouseLeave = useCallback(() => {
    if (!isScrubbing) {
      setHover(null);
    }
  }, [isScrubbing]);

  // Derived hover tooltip info (O(log N) lookup, zero buffering)
  const hoverInfo = useMemo(() => {
    if (!hover) return null;
    const t = hover.timeSec;
    const shot = findShotAtTime(shots, t);

    // Pacing point at hover time
    let cpm = 0;
    let rollingAsl = 0;
    if (pacingCurve.length > 0) {
      const idx = Math.max(
        0,
        Math.min(
          pacingCurve.length - 1,
          Math.round((t / safeDuration) * (pacingCurve.length - 1)),
        ),
      );
      cpm = pacingCurve[idx].cutsPerMin;
      rollingAsl = pacingCurve[idx].rollingAsl;
    }

    // Audio RMS energy normalized [0..1]
    let audioLevel = 0;
    if (analysis.audio.hasAudio && analysis.audio.rms.length > 0) {
      const rms = analysis.audio.rms;
      const idx = Math.max(
        0,
        Math.min(rms.length - 1, Math.round((t / safeDuration) * (rms.length - 1))),
      );
      const maxVal = audioPaths?.maxRms ?? 1;
      audioLevel = Math.max(0, Math.min(1, rms[idx] / maxVal));
    }

    // TransNetV2 frame confidence at hover time
    let prob = 0;
    if (analysis.predictions.length > 0) {
      const fIdx = Math.max(
        0,
        Math.min(analysis.predictions.length - 1, Math.round(t * safeFps)),
      );
      prob = analysis.predictions[fIdx] ?? 0;
    }

    // Viewport-clamped floating tooltip coordinates
    const cardW = PREVIEW_W + 10;
    const cardH = PREVIEW_H + 54;
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const left = Math.max(12, Math.min(winW - cardW - 12, hover.clientX - cardW / 2));
    const top = Math.max(12, hover.clientY - cardH - 22);

    return {
      t,
      shot,
      cpm,
      rollingAsl,
      audioLevel,
      prob,
      left,
      top,
    };
  }, [hover, shots, pacingCurve, safeDuration, analysis.audio, analysis.predictions, safeFps, audioPaths]);

  const playheadX = timeToX(currentTime);
  const hoverX = hover ? timeToX(hover.timeSec) : null;

  // Helper to sample fallback color from barcode for ultra-narrow shots
  const getBarcodeColorAt = useCallback(
    (sec: number): string => {
      const bins = analysis.barcode;
      if (!bins || bins.length === 0) return '#27272C';
      const idx = Math.max(
        0,
        Math.min(bins.length - 1, Math.floor((sec / safeDuration) * bins.length)),
      );
      const b = bins[idx];
      return `rgb(${b.r}, ${b.g}, ${b.b})`;
    },
    [analysis.barcode, safeDuration],
  );

  return (
    <div className="flex h-full w-full flex-col bg-[#0E0E10] text-[#ECECEF] select-none overflow-hidden">
      {/* Compact 32px Timeline Header Toolbar */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 bg-[#161618] border-b border-[#2A2A30] px-2.5 overflow-x-auto">
        {/* Left Controls: Curve Mode, Sliding Window, Layer Toggles */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Curve Mode Toggle */}
          <div className="flex items-center rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
            <button
              type="button"
              onClick={() => setCurveMode('cpm')}
              className={`h-5 rounded-[3px] px-2 text-[11px] leading-none transition-colors cursor-pointer ${
                curveMode === 'cpm'
                  ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                  : 'text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              Cut Freq (CPM)
            </button>
            <button
              type="button"
              onClick={() => setCurveMode('asl')}
              className={`h-5 rounded-[3px] px-2 text-[11px] leading-none transition-colors cursor-pointer ${
                curveMode === 'asl'
                  ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                  : 'text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              Rolling ASL (s)
            </button>
          </div>

          <span className="h-4 w-px bg-[#2A2A30]" />

          {/* Sliding Window Selector */}
          <div className="flex items-center gap-1">
            <span className="text-[10px] uppercase tracking-wider text-[#666670]">Win</span>
            <div className="flex items-center rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
              {WINDOW_OPTIONS.map((w) => {
                const active = Math.round(analysis.config.pacingWindowSec) === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onChangePacingWindow(w)}
                    className={`h-5 rounded-[3px] px-1.5 text-[10px] font-mono tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                        : 'text-[#666670] hover:text-[#9A9AA4]'
                    }`}
                  >
                    {w}s
                  </button>
                );
              })}
            </div>
          </div>

          <span className="h-4 w-px bg-[#2A2A30]" />

          {/* Layer Toggle Pills */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!analysis.audio.hasAudio}
              onClick={() => setShowAudio((v) => !v)}
              title={analysis.audio.hasAudio ? 'Toggle Audio RMS Waveform' : 'No audio track'}
              className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors ${
                !analysis.audio.hasAudio
                  ? 'border-[#2A2A30]/50 text-[#666670]/50 cursor-not-allowed'
                  : showAudio
                    ? 'border-[#383840] bg-[#27272C] text-[#ECECEF] cursor-pointer'
                    : 'border-transparent text-[#666670] hover:text-[#9A9AA4] cursor-pointer'
              }`}
            >
              <AudioWaveform className="h-3 w-3 text-[#9A9AA4]" />
              <span>Audio</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSpikes((v) => !v)}
              title="Toggle TransNetV2 Confidence Spikes & Threshold"
              className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors cursor-pointer ${
                showSpikes
                  ? 'border-[#DC4C4C]/40 bg-[#DC4C4C]/12 text-[#ECECEF]'
                  : 'border-transparent text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              <Activity className="h-3 w-3 text-[#DC4C4C]" />
              <span>Spikes</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBarcode((v) => !v)}
              title="Toggle Color & Luminance Barcode"
              className={`flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] transition-colors cursor-pointer ${
                showBarcode
                  ? 'border-[#383840] bg-[#27272C] text-[#ECECEF]'
                  : 'border-transparent text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              <Palette className="h-3 w-3 text-[#9A9AA4]" />
              <span>Barcode</span>
            </button>
          </div>
        </div>

        {/* Right Controls: Threshold readout + Zoom controls */}
        <div className="flex items-center gap-2 shrink-0">
          {showSpikes && (
            <span
              className="hidden xl:inline-flex items-center gap-1 rounded border border-[#2A2A30] bg-[#0E0E10] px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#9A9AA4]"
              title="Drag the crimson dashed line on the chart to adjust cut threshold"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#DC4C4C]" />
              TH {threshold.toFixed(2)}
            </span>
          )}

          <span className="hidden 2xl:inline text-[10px] text-[#666670]">
            Shift+Click cut · Ctrl+Wheel zoom
          </span>

          <div className="flex items-center gap-0.5 rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
            <button
              type="button"
              onClick={() => applyZoom(zoom / 1.35)}
              disabled={zoom <= 1}
              title="Zoom Out"
              className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] disabled:opacity-35 cursor-pointer"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="w-9 text-center text-[10px] font-mono tabular-nums text-[#ECECEF]">
              {zoom.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => applyZoom(zoom * 1.35)}
              disabled={zoom >= 8}
              title="Zoom In"
              className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] disabled:opacity-35 cursor-pointer"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => applyZoom(1)}
              title="Fit Timeline to Width"
              className="flex h-5 items-center gap-0.5 rounded-[3px] px-1.5 text-[10px] text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] cursor-pointer"
            >
              <Maximize2 className="h-2.5 w-2.5" />
              <span>Fit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable, Zoomable Multi-Track Area */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 min-h-0 overflow-x-auto overflow-y-auto bg-[#0E0E10]"
      >
        <div className="flex min-w-full" style={{ width: GUTTER_WIDTH + trackWidth }}>
          {/* Sticky Left Track Header Gutter */}
          <div
            className="sticky left-0 z-20 flex shrink-0 flex-col bg-[#161618] border-r border-[#2A2A30]"
            style={{ width: GUTTER_WIDTH }}
          >
            {/* Ruler Gutter */}
            <div
              className="flex items-center justify-center border-b border-[#2A2A30] text-[9px] font-mono uppercase tracking-wider text-[#666670]"
              style={{ height: RULER_HEIGHT }}
            >
              Time
            </div>

            {/* Barcode Gutter */}
            {showBarcode && (
              <div
                className="flex items-center justify-center border-b border-[#2A2A30] text-[9px] font-mono uppercase tracking-wider text-[#666670]"
                style={{ height: BARCODE_HEIGHT }}
              >
                Color
              </div>
            )}

            {/* Chart Y-Axis Gutter */}
            <div
              className="relative flex flex-col justify-between border-b border-[#2A2A30] px-1.5 py-2 text-right font-mono tabular-nums text-[9px] text-[#666670]"
              style={{ height: CHART_HEIGHT }}
            >
              <span>
                {curveMode === 'cpm'
                  ? `${Math.round(pacingGeom.maxVal)}`
                  : `${pacingGeom.maxVal.toFixed(1)}s`}
              </span>
              <span className="text-[8px] uppercase tracking-wider text-[#9A9AA4]">
                {curveMode === 'cpm' ? 'CPM' : 'ASL'}
              </span>
              <span>0</span>
            </div>

            {/* Filmstrip Gutter */}
            <div
              className="flex flex-col items-center justify-center gap-0.5 text-[9px] font-mono uppercase tracking-wider text-[#666670]"
              style={{ height: FILMSTRIP_HEIGHT }}
            >
              <span>Shots</span>
              <span className="tabular-nums text-[10px] text-[#9A9AA4]">{shots.length}</span>
            </div>
          </div>

          {/* Synchronized Tracks Canvas */}
          <div
            ref={tracksAreaRef}
            onMouseMove={handleTracksMouseMove}
            onMouseLeave={handleTracksMouseLeave}
            className="relative shrink-0"
            style={{ width: trackWidth }}
          >
            {/* Row 0: Time Ruler */}
            <div
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handleTrackPointerMove}
              onPointerUp={handleTrackPointerUp}
              className="relative border-b border-[#2A2A30] bg-[#131316] cursor-ew-resize overflow-hidden"
              style={{ height: RULER_HEIGHT }}
            >
              {rulerTicks.minors.map((m, idx) => (
                <div
                  key={idx}
                  className="absolute bottom-0 w-px h-1.5 bg-[#2A2A30]"
                  style={{ left: m.x }}
                />
              ))}
              {rulerTicks.majors.map((m, idx) => (
                <div
                  key={idx}
                  className="absolute top-0 bottom-0 flex items-end"
                  style={{ left: m.x }}
                >
                  <div className="h-2.5 w-px bg-[#383840]" />
                  <span className="ml-1 mb-1 text-[9px] font-mono tabular-nums text-[#666670] leading-none">
                    {m.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Track 1: Visual Color & Luminance Barcode */}
            {showBarcode && (
              <div
                onPointerDown={handleTrackPointerDown}
                onPointerMove={handleTrackPointerMove}
                onPointerUp={handleTrackPointerUp}
                className="relative border-b border-[#2A2A30] bg-[#0A0A0C] cursor-pointer overflow-hidden"
                style={{ height: BARCODE_HEIGHT }}
              >
                {analysis.barcode.length > 0 ? (
                  <svg
                    viewBox={`0 0 ${analysis.barcode.length} 1`}
                    preserveAspectRatio="none"
                    className="block h-full w-full"
                  >
                    {analysis.barcode.map((bin, idx) => (
                      <rect
                        key={idx}
                        x={idx}
                        y={0}
                        width={1.08}
                        height={1}
                        fill={`rgb(${bin.r},${bin.g},${bin.b})`}
                      />
                    ))}
                  </svg>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] text-[#666670]">
                    No color barcode data
                  </div>
                )}
              </div>
            )}

            {/* Track 2: Synced Cut Frequency Curve + Audio Waveform + TransNetV2 Spikes */}
            <div
              onPointerDown={handleTrackPointerDown}
              onPointerMove={handleTrackPointerMove}
              onPointerUp={handleTrackPointerUp}
              className="relative border-b border-[#2A2A30] bg-[#111114] cursor-crosshair overflow-hidden"
              style={{ height: CHART_HEIGHT }}
            >
              <svg
                ref={chartSvgRef}
                width={trackWidth}
                height={CHART_HEIGHT}
                className="block"
              >
                <defs>
                  <linearGradient id="cutscope-pacing-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#D4D4D8" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#D4D4D8" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id="cutscope-audio-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#71717A" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#52525B" stopOpacity="0.06" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
                {[0.25, 0.5, 0.75].map((ratio) => {
                  const y = chartTopPad + ratio * chartPlotH;
                  return (
                    <line
                      key={ratio}
                      x1={0}
                      x2={trackWidth}
                      y1={y}
                      y2={y}
                      stroke="#222228"
                      strokeWidth={1}
                    />
                  );
                })}

                {/* Audio RMS Waveform */}
                {audioPaths && (
                  <g>
                    <path d={audioPaths.areaD} fill="url(#cutscope-audio-fill)" />
                    <path
                      d={audioPaths.strokeD}
                      fill="none"
                      stroke="#71717A"
                      strokeWidth={0.9}
                      strokeOpacity={0.55}
                    />
                  </g>
                )}

                {/* TransNetV2 Confidence Spikes */}
                {showSpikes && spikeBins.length > 0 && (
                  <g>
                    {spikeBins.map((bin, idx) => {
                      const overThreshold = bin.prob >= threshold;
                      return (
                        <line
                          key={idx}
                          x1={bin.x}
                          x2={bin.x}
                          y1={CHART_HEIGHT - chartBottomPad}
                          y2={bin.yTop}
                          stroke="#DC4C4C"
                          strokeWidth={overThreshold ? 1.3 : 1}
                          strokeOpacity={overThreshold ? 0.65 : 0.25}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Pacing Curve Fill + Stroke */}
                {pacingGeom.areaPath && (
                  <path d={pacingGeom.areaPath} fill="url(#cutscope-pacing-fill)" />
                )}
                {pacingGeom.linePath && (
                  <path
                    d={pacingGeom.linePath}
                    fill="none"
                    stroke="#E4E4E7"
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {/* Interactive Draggable Threshold Reference Line */}
                {showSpikes && (
                  <g
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setIsDraggingThreshold(true);
                      updateThresholdFromClientY(e.clientY);
                    }}
                    onPointerMove={(e) => {
                      if (!isDraggingThreshold) return;
                      e.stopPropagation();
                      updateThresholdFromClientY(e.clientY);
                    }}
                    onPointerUp={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      setIsDraggingThreshold(false);
                    }}
                    className="cursor-ns-resize"
                  >
                    {/* Invisible generous vertical hit band */}
                    <line
                      x1={0}
                      x2={trackWidth}
                      y1={thresholdY}
                      y2={thresholdY}
                      stroke="transparent"
                      strokeWidth={10}
                    />
                    <line
                      x1={0}
                      x2={trackWidth}
                      y1={thresholdY}
                      y2={thresholdY}
                      stroke="#DC4C4C"
                      strokeWidth={1}
                      strokeDasharray="4 3"
                      strokeOpacity={isDraggingThreshold ? 1 : 0.78}
                    />
                    <rect
                      x={4}
                      y={Math.max(2, thresholdY - 8)}
                      width={42}
                      height={15}
                      rx={2}
                      fill="#161618"
                      stroke="#DC4C4C"
                      strokeOpacity={0.7}
                      strokeWidth={1}
                    />
                    <text
                      x={25}
                      y={Math.max(12.5, thresholdY + 2.5)}
                      textAnchor="middle"
                      fill="#FCA5A5"
                      fontSize={9}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {threshold.toFixed(2)}
                    </text>
                  </g>
                )}
              </svg>
            </div>

            {/* Track 3: Proportional Shot Filmstrip Track */}
            <div
              className="relative bg-[#0E0E10] overflow-hidden"
              style={{ height: FILMSTRIP_HEIGHT }}
            >
              {shots.map((shot) => {
                const left = (shot.startSec / safeDuration) * trackWidth;
                const width = Math.max(2, (shot.durationSec / safeDuration) * trackWidth);
                const isActive = activeShotIndex === shot.index;
                const matchesBucket = activeBucket
                  ? shot.durationSec >= activeBucket.minSec &&
                    shot.durationSec < activeBucket.maxSec
                  : true;
                const dimmed = activeBucket !== null && !matchesBucket;

                const shouldTileSprites = width >= 14 && analysis.sprite.frameCount > 0;
                const tileCount = shouldTileSprites
                  ? Math.max(1, Math.min(8, Math.round(width / 88)))
                  : 0;
                const tileTimestamps = shouldTileSprites
                  ? getShotSampleTimestamps(shot, tileCount)
                  : [];
                const tileWidth = tileCount > 0 ? width / tileCount : width;

                return (
                  <div
                    key={shot.index}
                    onClick={(e) => {
                      if (e.shiftKey) {
                        const t = clientXToTime(e.clientX);
                        const frame = Math.max(
                          1,
                          Math.min(analysis.totalFrames - 1, Math.round(t * safeFps)),
                        );
                        onToggleCutAtFrame(frame);
                        return;
                      }
                      onSelectShot(shot, false);
                    }}
                    onDoubleClick={() => onSelectShot(shot, true)}
                    className={`group/shot absolute top-0.5 bottom-0.5 overflow-hidden border-r border-[#0A0A0C] cursor-pointer transition-opacity ${
                      dimmed ? 'opacity-20' : 'opacity-100'
                    } ${
                      isActive
                        ? 'z-10 ring-1 ring-inset ring-[#F59E0B]'
                        : activeBucket && matchesBucket
                          ? 'ring-1 ring-inset ring-[#3B82F6]/70'
                          : 'hover:brightness-110'
                    }`}
                    style={{
                      left,
                      width,
                      backgroundColor: shouldTileSprites
                        ? '#121215'
                        : getBarcodeColorAt(shot.startSec),
                    }}
                  >
                    {/* Tiled Sprite Frames */}
                    {shouldTileSprites && (
                      <div className="flex h-full w-full">
                        {tileTimestamps.map((ts, idx) => (
                          <div
                            key={idx}
                            className="h-full shrink-0"
                            style={{
                              width: tileWidth,
                              ...getSpriteFrameStyle(
                                ts,
                                analysis.sprite,
                                tileWidth,
                                FILMSTRIP_HEIGHT - 4,
                              ),
                            }}
                          />
                        ))}
                      </div>
                    )}

                    {/* Top Pacing-Intensity Edge Bar */}
                    <div
                      className="pointer-events-none absolute top-0 left-0 right-0 h-[2px]"
                      style={{
                        backgroundColor: isActive
                          ? '#F59E0B'
                          : getShotEdgeColor(shot.durationSec),
                      }}
                    />

                    {/* Top/Bottom Vignette for Legible Overlays */}
                    {width >= 26 && (
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0A0A0C]/65 via-transparent to-[#0A0A0C]/80" />
                    )}

                    {/* Shot Index & Duration Labels */}
                    {width >= 32 && (
                      <div className="pointer-events-none absolute top-1 left-1 flex items-center gap-1 leading-none">
                        <span className="font-mono tabular-nums text-[9px] font-medium text-[#ECECEF] drop-shadow">
                          #{shot.index}
                        </span>
                        {shot.isManualStart && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#DC4C4C]" title="Manual cut" />
                        )}
                      </div>
                    )}
                    {width >= 42 && (
                      <span className="pointer-events-none absolute bottom-1 right-1 font-mono tabular-nums text-[9px] text-[#D4D4D8] leading-none drop-shadow">
                        {shot.durationSec.toFixed(1)}s
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Interactive Cut Seam Handles (Click to remove interior cut) */}
              {shots.slice(1).map((shot) => {
                const seamX = (shot.startSec / safeDuration) * trackWidth;
                return (
                  <button
                    key={`seam-${shot.startFrame}`}
                    type="button"
                    title={`Cut at F${shot.startFrame} (${formatTimecode(shot.startSec, safeFps)}) — Click to remove cut`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCutAtFrame(shot.startFrame);
                    }}
                    className="group/seam absolute top-0 bottom-0 z-[15] flex w-2 -translate-x-1/2 items-center justify-center cursor-pointer"
                    style={{ left: seamX }}
                  >
                    <span className="h-full w-px bg-transparent group-hover/seam:w-[2px] group-hover/seam:bg-[#DC4C4C] transition-all" />
                    <span className="absolute top-1 hidden h-3.5 w-3.5 items-center justify-center rounded-full bg-[#DC4C4C] text-[9px] font-bold text-white shadow group-hover/seam:flex">
                      ×
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Subtle Hover Crosshair Hairline across all tracks */}
            {hoverX !== null && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-[#9A9AA4]/45"
                style={{ left: hoverX }}
              />
            )}

            {/* Unified Playhead Line (#F59E0B) spanning Ruler + all Tracks */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30"
              style={{ left: playheadX }}
            >
              {/* Playhead Cap on Ruler */}
              <div
                className="absolute top-0 -translate-x-1/2"
                style={{
                  width: 0,
                  height: 0,
                  borderLeft: '5px solid transparent',
                  borderRight: '5px solid transparent',
                  borderTop: '7px solid #F59E0B',
                }}
              />
              {/* Vertical Hairline */}
              <div className="absolute top-0 bottom-0 -translate-x-1/2 w-[1.5px] bg-[#F59E0B] shadow-[0_0_6px_rgba(245,158,11,0.45)]" />
            </div>
          </div>
        </div>
      </div>

      {/* Zero-Lag Floating Sprite Hover Preview Card */}
      {hoverInfo && !isDraggingThreshold && (
        <div
          className="pointer-events-none fixed z-50 rounded-md border border-[#383840] bg-[#161618] shadow-2xl overflow-hidden"
          style={{
            left: hoverInfo.left,
            top: hoverInfo.top,
            width: PREVIEW_W + 2,
          }}
        >
          {/* Instant WebP Sprite Frame (192x108) */}
          <div
            className="relative"
            style={{
              width: PREVIEW_W,
              height: PREVIEW_H,
              ...getSpriteFrameStyle(hoverInfo.t, analysis.sprite, PREVIEW_W, PREVIEW_H),
            }}
          >
            <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-[#0A0A0C]/85 to-transparent px-2 py-1 text-[10px] font-mono tabular-nums">
              <span className="text-[#ECECEF] font-medium">
                {hoverInfo.shot ? `#${String(hoverInfo.shot.index).padStart(2, '0')}` : '--'}
                {hoverInfo.shot && (
                  <span className="ml-1 text-[#9A9AA4]">
                    {formatDuration(hoverInfo.shot.durationSec)}
                  </span>
                )}
              </span>
              <span className="text-[#F59E0B]">{formatTimecode(hoverInfo.t, safeFps)}</span>
            </div>
          </div>

          {/* Local Pacing + Audio Energy Micro-Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-[#2A2A30] bg-[#161618] px-2 py-1.5 text-[10px] font-mono tabular-nums">
            <div className="flex items-center gap-2">
              <span className="text-[#ECECEF]">
                {curveMode === 'cpm'
                  ? `${hoverInfo.cpm.toFixed(1)} cpm`
                  : `ASL ${hoverInfo.rollingAsl.toFixed(2)}s`}
              </span>
              {hoverInfo.prob >= 0.08 && (
                <span
                  className={
                    hoverInfo.prob >= threshold ? 'text-[#F87171]' : 'text-[#9A9AA4]'
                  }
                >
                  p={hoverInfo.prob.toFixed(2)}
                </span>
              )}
            </div>

            {analysis.audio.hasAudio && (
              <div className="flex items-center gap-1" title="Local Audio RMS">
                <span className="text-[9px] text-[#666670]">RMS</span>
                <div className="h-1.5 w-10 rounded-full bg-[#27272C] overflow-hidden">
                  <div
                    className="h-full bg-[#A1A1AA]"
                    style={{ width: `${Math.round(hoverInfo.audioLevel * 100)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
