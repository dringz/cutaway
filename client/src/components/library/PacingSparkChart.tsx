import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildShots,
  computePacingCurve,
  computeShotMetrics,
} from '@shared/analytics';
import type { AnalysisDetail, ColorBarcodeBin, PacingPoint } from '@shared/types';
import { getAnalysis } from '@/lib/api';
import { analysisCache } from '@/lib/analysisCache';
import { formatClockDuration } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import {
  buildSmoothCurvePath,
  chooseNiceCeiling,
} from '@/components/timeline/useTimelineGeometry';

export interface PacingSparkChartProps {
  analysisId: string;
  durationSec: number;
  fps: number;
  onDetailLoaded?: (detail: AnalysisDetail) => void;
}

const CHART_HEIGHT = 96;
const PAD_TOP = 10;
const PAD_BOTTOM = 10;
const PAD_X = 2;

function ColorBarcodeStrip({
  barcode,
}: {
  barcode: readonly ColorBarcodeBin[];
}): React.JSX.Element {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = React.useState(260);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.max(80, Math.floor(el.clientWidth));
      setWidth((prev) => (prev === next ? prev : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const height = 16;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.round(width * dpr));
    const bh = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const n = barcode.length;
    if (n === 0) return;

    if (n === 1) {
      const b = barcode[0];
      ctx.fillStyle = `rgb(${b.r}, ${b.g}, ${b.b})`;
      ctx.fillRect(0, 0, width, height);
      return;
    }

    const grad = ctx.createLinearGradient(0, 0, width, 0);
    const maxStops = Math.min(n, 240);
    for (let i = 0; i < maxStops; i += 1) {
      const ratio = maxStops === 1 ? 0 : i / (maxStops - 1);
      const idx = Math.min(n - 1, Math.round(ratio * (n - 1)));
      const b = barcode[idx];
      grad.addColorStop(ratio, `rgb(${b.r}, ${b.g}, ${b.b})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }, [barcode, width]);

  return (
    <div
      ref={containerRef}
      className="h-4 w-full overflow-hidden rounded-sm border border-line bg-surface-2"
    >
      {barcode.length > 0 && (
        <canvas ref={canvasRef} className="block h-4 w-full" />
      )}
    </div>
  );
}

function getInitialDetail(analysisId: string): AnalysisDetail | null {
  const cached = analysisCache.get(analysisId);
  if (cached) return cached;
  const active = useAnalysisStore.getState().analysis;
  if (active && active.id === analysisId) {
    analysisCache.set(active.id, active);
    return active;
  }
  return null;
}

export function PacingSparkChart({
  analysisId,
  durationSec,
  onDetailLoaded,
}: PacingSparkChartProps): React.JSX.Element {
  const { t } = useTranslation(['library', 'inspector']);
  const gradientId = React.useId();

  const [detail, setDetail] = React.useState<AnalysisDetail | null>(() =>
    getInitialDetail(analysisId),
  );
  const [loading, setLoading] = React.useState<boolean>(() => !getInitialDetail(analysisId));
  const [chartWidth, setChartWidth] = React.useState(268);
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);

  const chartBoxRef = React.useRef<HTMLDivElement>(null);
  const onDetailLoadedRef = React.useRef(onDetailLoaded);
  onDetailLoadedRef.current = onDetailLoaded;

  // Fetch & cache analysis detail with AbortController cleanup
  React.useEffect(() => {
    setHoverIdx(null);
    const initial = getInitialDetail(analysisId);
    if (initial) {
      setDetail(initial);
      setLoading(false);
      onDetailLoadedRef.current?.(initial);
      return;
    }

    setDetail(null);
    setLoading(true);
    const controller = new AbortController();

    void getAnalysis(analysisId, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        analysisCache.set(loaded.id, loaded);
        setDetail(loaded);
        setLoading(false);
        onDetailLoadedRef.current?.(loaded);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [analysisId]);

  // Measure SVG container width so strokes and labels stay razor sharp
  React.useEffect(() => {
    const el = chartBoxRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.max(140, Math.floor(el.clientWidth));
      setChartWidth((prev) => (prev === next ? prev : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  const derived = React.useMemo(() => {
    if (!detail) return null;
    const shots = buildShots(
      detail.totalFrames,
      detail.fps,
      detail.predictions,
      detail.config,
      detail.manualEdits,
      detail.frameTimesSec,
    );
    const metrics = computeShotMetrics(shots, detail.durationSec);
    const curve = computePacingCurve(
      shots,
      detail.durationSec,
      detail.config.pacingWindowSec,
      96,
    );
    return { shots, metrics, curve };
  }, [detail]);

  const geom = React.useMemo(() => {
    const curve: readonly PacingPoint[] = derived?.curve ?? [];
    const safeDuration =
      Number.isFinite(detail?.durationSec ?? durationSec) && (detail?.durationSec ?? durationSec) > 0
        ? (detail?.durationSec ?? durationSec)
        : 1;
    const plotW = Math.max(20, chartWidth - PAD_X * 2);
    const plotH = Math.max(16, CHART_HEIGHT - PAD_TOP - PAD_BOTTOM);

    if (curve.length === 0) {
      return {
        points: [] as Array<{ x: number; y: number; pt: PacingPoint }>,
        linePath: '',
        areaPath: '',
        maxVal: 20,
        avgCpm: 0,
        avgY: PAD_TOP + plotH,
        peakPoint: null as { x: number; y: number; pt: PacingPoint } | null,
      };
    }

    let peakVal = 0;
    let peakIdx = 0;
    for (let i = 0; i < curve.length; i += 1) {
      if (curve[i].cutsPerMin > peakVal) {
        peakVal = curve[i].cutsPerMin;
        peakIdx = i;
      }
    }

    const maxVal = chooseNiceCeiling(peakVal, 15);
    const points = curve.map((pt) => {
      const x = PAD_X + (Math.max(0, Math.min(safeDuration, pt.t)) / safeDuration) * plotW;
      const norm = Math.max(0, Math.min(1, pt.cutsPerMin / maxVal));
      const y = PAD_TOP + (1 - norm) * plotH;
      return { x, y, pt };
    });

    const linePath = buildSmoothCurvePath(points, PAD_TOP, PAD_TOP + plotH);
    const first = points[0];
    const last = points[points.length - 1];
    const baseY = PAD_TOP + plotH;
    const areaPath = `${linePath} L ${last.x.toFixed(2)} ${baseY.toFixed(2)} L ${first.x.toFixed(2)} ${baseY.toFixed(2)} Z`;

    const avgCpm = derived?.metrics.cpm ?? 0;
    const avgNorm = Math.max(0, Math.min(1, avgCpm / maxVal));
    const avgY = PAD_TOP + (1 - avgNorm) * plotH;
    const peakPoint = peakVal > 0 ? points[peakIdx] : null;

    return { points, linePath, areaPath, maxVal, avgCpm, avgY, peakPoint };
  }, [derived, detail?.durationSec, durationSec, chartWidth]);

  const maxBucketRatio = React.useMemo(() => {
    if (!derived) return 1;
    let max = 0;
    for (const bucket of derived.metrics.histogram) {
      if (bucket.ratio > max) max = bucket.ratio;
    }
    return max > 0 ? max : 1;
  }, [derived]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-24 animate-pulse rounded-sm bg-surface-2" />
            <div className="h-3 w-16 animate-pulse rounded-sm bg-surface-2" />
          </div>
          <div className="h-[96px] w-full animate-pulse rounded-md bg-surface-2/80" />
        </div>
        <div className="space-y-1.5">
          <div className="h-3 w-20 animate-pulse rounded-sm bg-surface-2" />
          <div className="h-4 w-full animate-pulse rounded-sm bg-surface-2/80" />
        </div>
        <div className="space-y-1.5">
          <div className="h-3 w-24 animate-pulse rounded-sm bg-surface-2" />
          {[0, 1, 2, 3, 4].map((n) => (
            <div key={n} className="h-5 w-full animate-pulse rounded-sm bg-surface-2/60" />
          ))}
        </div>
      </div>
    );
  }

  if (!detail || !derived) {
    return (
      <div className="rounded-md bg-surface-2 px-3 py-4 text-center text-[12px] text-fg-3">
        {t('library:inspector.noPacingData')}
      </div>
    );
  }

  const hovered = hoverIdx !== null ? geom.points[hoverIdx] ?? null : null;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (geom.points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const ratio = rect.width > 0 ? relX / rect.width : 0;
    const idx = Math.max(
      0,
      Math.min(geom.points.length - 1, Math.round(ratio * (geom.points.length - 1))),
    );
    setHoverIdx(idx);
  };

  return (
    <div className="space-y-4">
      {/* 1. Pacing Rhythm SVG Chart */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-fg-1">
            {t('library:inspector.pacingRhythm')}
          </h3>
          {geom.peakPoint && (
            <span className="font-mono text-[11px] tabular-nums text-fg-3">
              {t('library:inspector.pacingPeak', {
                value: geom.peakPoint.pt.cutsPerMin.toFixed(0),
              })}
            </span>
          )}
        </div>

        <div
          ref={chartBoxRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          className="relative overflow-hidden rounded-md border border-line bg-surface-2/65 cursor-crosshair"
          style={{ height: CHART_HEIGHT }}
        >
          <svg
            width={chartWidth}
            height={CHART_HEIGHT}
            className="block"
            role="img"
            aria-label={t('library:inspector.pacingRhythm')}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-viz-pacing)" stopOpacity={0.26} />
                <stop offset="100%" stopColor="var(--color-viz-pacing)" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            {/* Subtle horizontal gridlines */}
            {[0.25, 0.5, 0.75].map((frac) => {
              const y = PAD_TOP + plotH * frac;
              return (
                <line
                  key={frac}
                  x1={0}
                  x2={chartWidth}
                  y1={y}
                  y2={y}
                  stroke="var(--color-line)"
                  strokeWidth={1}
                />
              );
            })}

            {/* Average CPM dashed reference line */}
            {geom.avgCpm > 0 && (
              <line
                x1={0}
                x2={chartWidth}
                y1={geom.avgY}
                y2={geom.avgY}
                stroke="var(--color-fg-3)"
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}

            {/* Area fill */}
            {geom.areaPath && <path d={geom.areaPath} fill={`url(#${gradientId})`} />}

            {/* Smooth CPM curve */}
            {geom.linePath && (
              <path
                d={geom.linePath}
                fill="none"
                stroke="var(--color-viz-pacing)"
                strokeWidth={1.6}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Peak dot */}
            {geom.peakPoint && !hovered && (
              <circle
                cx={geom.peakPoint.x}
                cy={geom.peakPoint.y}
                r={3}
                fill="var(--color-viz-pacing)"
                stroke="var(--color-surface-1)"
                strokeWidth={1.5}
              />
            )}

            {/* Hover crosshair & point */}
            {hovered && (
              <>
                <line
                  x1={hovered.x}
                  x2={hovered.x}
                  y1={0}
                  y2={CHART_HEIGHT}
                  stroke="var(--color-accent)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                />
                <circle
                  cx={hovered.x}
                  cy={hovered.y}
                  r={3.5}
                  fill="var(--color-accent)"
                  stroke="var(--color-surface-1)"
                  strokeWidth={1.5}
                />
              </>
            )}
          </svg>

          {/* Subtle Average CPM inline label when not hovering */}
          {!hovered && geom.avgCpm > 0 && (
            <div
              className="pointer-events-none absolute right-1.5 rounded-[3px] bg-surface-1/85 px-1 font-mono text-[10px] leading-tight tabular-nums text-fg-3"
              style={{
                top: Math.max(4, Math.min(CHART_HEIGHT - 16, geom.avgY - 8)),
              }}
            >
              {t('library:inspector.pacingAvg', { value: geom.avgCpm.toFixed(1) })}
            </div>
          )}

          {/* Interactive Hover Readout Pill */}
          {hovered && (
            <div className="pointer-events-none absolute inset-x-1.5 top-1.5 flex justify-center">
              <div className="truncate rounded-sm border border-line-strong bg-menu-bg/95 px-2 py-0.5 font-mono text-[11px] tabular-nums text-fg-1 shadow-sm backdrop-blur-xs">
                {t('library:inspector.pacingTooltip', {
                  time: formatClockDuration(hovered.pt.t),
                  cpm: hovered.pt.cutsPerMin.toFixed(1),
                  asl: hovered.pt.rollingAsl.toFixed(1),
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Color Signature Barcode Strip */}
      {detail.barcode.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[12px] font-medium text-fg-2">
            {t('library:inspector.colorSignature')}
          </div>
          <ColorBarcodeStrip barcode={detail.barcode} />
        </div>
      )}

      {/* 3. Shot Duration Distribution Mini-bars */}
      <div className="space-y-1.5">
        <div className="text-[12px] font-medium text-fg-2">
          {t('library:inspector.shotDistribution')}
        </div>
        <div className="space-y-1">
          {derived.metrics.histogram.map((bucket) => {
            const widthPct =
              bucket.count > 0 ? Math.max(4, (bucket.ratio / maxBucketRatio) * 100) : 0;
            const pctLabel = Math.round(bucket.ratio * 100);
            return (
              <div
                key={bucket.id}
                className="flex items-center gap-2 py-0.5"
              >
                <span className="min-w-[46px] shrink-0 whitespace-nowrap font-mono text-[11.5px] tabular-nums text-fg-2">
                  {bucket.label}
                </span>
                <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-fg-3/70 transition-all duration-150"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <span className="min-w-[54px] shrink-0 whitespace-nowrap text-right font-mono text-[11.5px] tabular-nums">
                  <span className="text-fg-1">{bucket.count}</span>
                  <span className="ml-1 text-fg-3">{pctLabel}%</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
