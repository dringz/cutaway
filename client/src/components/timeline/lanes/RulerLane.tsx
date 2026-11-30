import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatTimecode } from '@shared/analytics';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { RULER_HEIGHT } from '../lanePresets';
import type { RulerTicks } from '../useTimelineGeometry';

export interface RulerLaneProps {
  trackWidth: number;
  safeDuration: number;
  frameTimesSec?: readonly number[];
  safeFps: number;
  rulerTicks: RulerTicks;
  manualCutFrames: readonly number[];
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onSeekToSec: (timeSec: number) => void;
}

export const RulerLane = React.memo(function RulerLane({
  trackWidth,
  safeDuration,
  frameTimesSec,
  safeFps,
  rulerTicks,
  manualCutFrames,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onSeekToSec,
}: RulerLaneProps): React.JSX.Element {
  const { t } = useTranslation(['timeline']);

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative shrink-0 cursor-ew-resize overflow-hidden border-b border-line bg-surface-1"
      style={{ height: RULER_HEIGHT, width: trackWidth }}
    >
      {/* Minor ticks */}
      {rulerTicks.minors.map((m, idx) => (
        <div
          key={idx}
          className="pointer-events-none absolute bottom-0 h-1.5 w-px bg-line-strong"
          style={{ left: m.x }}
        />
      ))}

      {/* Major ticks + 11px Mono tabular-nums labels */}
      {rulerTicks.majors.map((m, idx) => {
        const nearRightEdge = m.x > trackWidth - 44;
        return (
          <div
            key={idx}
            className="pointer-events-none absolute top-0 bottom-0 flex items-end"
            style={{ left: m.x }}
          >
            <div className="h-2.5 w-px bg-fg-3/50" />
            <span
              className={
                nearRightEdge
                  ? 'mb-1 -translate-x-full pr-1.5 font-mono text-[11px] leading-none whitespace-nowrap tabular-nums text-fg-3'
                  : 'mb-1 ml-1 font-mono text-[11px] leading-none whitespace-nowrap tabular-nums text-fg-3'
              }
            >
              {m.label}
            </span>
          </div>
        );
      })}

      {/* Manual cut triangular markers along ruler bottom edge */}
      {manualCutFrames.map((frame) => {
        const cutSec = frameTimesSec?.[frame] ?? frame / safeFps;
        const x = (Math.max(0, Math.min(safeDuration, cutSec)) / safeDuration) * trackWidth;
        const markerLabel = `${t('timeline:manualCut')} · ${formatTimecode(cutSec, safeFps)}`;
        return (
          <Tooltip key={frame}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={markerLabel}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSeekToSec(cutSec);
                }}
                className="absolute bottom-0 z-10 flex h-2.5 w-2.5 -translate-x-1/2 cursor-pointer items-end justify-center opacity-85 transition-opacity hover:opacity-100"
                style={{ left: x }}
              >
                <svg width="7" height="6" viewBox="0 0 7 6" className="block" aria-hidden="true">
                  <polygon points="3.5,0 7,6 0,6" fill="var(--color-cut)" />
                </svg>
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {markerLabel}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
});
