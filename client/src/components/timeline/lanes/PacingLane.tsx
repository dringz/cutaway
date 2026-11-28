import React, { useId, useMemo, useState } from 'react';
import type { PacingPoint } from '@shared/types';
import type { PacingMetric } from '@/state/prefsStore';
import { buildSmoothCurvePath, chooseNiceCeiling } from '../useTimelineGeometry';

export interface PacingLaneProps {
  pacingCurve: readonly PacingPoint[];
  curveMode: PacingMetric;
  safeDuration: number;
  trackWidth: number;
  height: number;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
}

const PAD_TOP = 6;
const PAD_BOTTOM = 6;

export const PacingLane = React.memo(function PacingLane({
  pacingCurve,
  curveMode,
  safeDuration,
  trackWidth,
  height,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: PacingLaneProps): React.JSX.Element {
  const [isHovered, setIsHovered] = useState(false);
  const gradientId = useId();

  const plotHeight = Math.max(8, height - PAD_TOP - PAD_BOTTOM);
  const midGridY = PAD_TOP + plotHeight * 0.5;

  const geom = useMemo(() => {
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
      const y = PAD_TOP + (1 - norm) * plotHeight;
      return { x, y };
    });

    const linePath = buildSmoothCurvePath(pts, PAD_TOP, PAD_TOP + plotHeight);
    const first = pts[0];
    const last = pts[pts.length - 1];
    const baseY = PAD_TOP + plotHeight;
    const areaPath = `${linePath} L ${last.x.toFixed(2)} ${baseY.toFixed(2)} L ${first.x.toFixed(2)} ${baseY.toFixed(2)} Z`;

    return { linePath, areaPath, maxVal };
  }, [pacingCurve, curveMode, safeDuration, trackWidth, plotHeight]);

  const maxLabel =
    curveMode === 'cpm' ? `${Math.round(geom.maxVal)}` : `${geom.maxVal.toFixed(1)}s`;
  const midLabel =
    curveMode === 'cpm'
      ? `${Math.round(geom.maxVal / 2)}`
      : `${(geom.maxVal / 2).toFixed(1)}s`;

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative shrink-0 cursor-crosshair border-b border-line bg-surface-1/60"
      style={{ height, width: trackWidth }}
    >
      <svg width={trackWidth} height={height} className="block overflow-hidden">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-viz-pacing)" stopOpacity={0.16} />
            <stop offset="100%" stopColor="var(--color-viz-pacing)" stopOpacity={0.01} />
          </linearGradient>
        </defs>

        {/* Single 50% gridline */}
        <line
          x1={0}
          x2={trackWidth}
          y1={midGridY}
          y2={midGridY}
          stroke="var(--color-line)"
          strokeWidth={1}
        />

        {/* Subtle gradient fill */}
        {geom.areaPath && <path d={geom.areaPath} fill={`url(#${gradientId})`} />}

        {/* Clean single-color curve */}
        {geom.linePath && (
          <path
            d={geom.linePath}
            fill="none"
            stroke="var(--color-viz-pacing)"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
      </svg>

      {/* Y-axis numeric labels shown ONLY on lane hover, pinned to visible left edge */}
      {isHovered && (
        <div className="pointer-events-none absolute inset-0 flex">
          <div className="sticky left-1.5 flex h-full flex-col justify-between py-1 font-mono text-[11px] leading-none tabular-nums text-fg-3">
            <span className="rounded-[3px] bg-surface-1/85 px-1">{maxLabel}</span>
            {height >= 50 && (
              <span className="rounded-[3px] bg-surface-1/85 px-1">{midLabel}</span>
            )}
            <span className="rounded-[3px] bg-surface-1/85 px-1">0</span>
          </div>
        </div>
      )}
    </div>
  );
});
