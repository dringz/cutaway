import React, { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { EyeOff } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  usePrefsStore,
  type LaneHeights,
  type TimelineLaneKey,
  type VisibleLanes,
} from '@/state/prefsStore';
import {
  GUTTER_WIDTH,
  LANE_DEFINITIONS,
  LANE_ORDER,
  RULER_HEIGHT,
  getLaneRowHeight,
} from './lanePresets';

export interface TimelineGutterProps {
  visibleLanes: VisibleLanes;
  laneHeights: LaneHeights;
}

interface ResizeDragState {
  lane: TimelineLaneKey;
  startY: number;
  startHeight: number;
}

export const TimelineGutter = React.memo(function TimelineGutter({
  visibleLanes,
  laneHeights,
}: TimelineGutterProps): React.JSX.Element {
  const { t } = useTranslation(['timeline']);
  const toggleLaneVisible = usePrefsStore((s) => s.toggleLaneVisible);
  const setLaneHeight = usePrefsStore((s) => s.setLaneHeight);

  const dragRef = useRef<ResizeDragState | null>(null);

  const handleResizePointerDown = useCallback(
    (lane: TimelineLaneKey, e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        lane,
        startY: e.clientY,
        startHeight: laneHeights[lane],
      };
    },
    [laneHeights],
  );

  const handleResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      e.stopPropagation();
      const def = LANE_DEFINITIONS[drag.lane];
      const deltaY = e.clientY - drag.startY;
      const nextHeight = Math.max(
        def.minHeight,
        Math.min(def.maxHeight, Math.round(drag.startHeight + deltaY)),
      );
      setLaneHeight(drag.lane, nextHeight);
    },
    [setLaneHeight],
  );

  const handleResizePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  }, []);

  return (
    <div
      className="sticky left-0 z-20 flex shrink-0 flex-col border-r border-line bg-surface-1"
      style={{ width: GUTTER_WIDTH }}
    >
      {/* Ruler gutter cell */}
      <div
        className="flex shrink-0 items-center border-b border-line px-2.5 text-[11px] font-medium text-fg-3"
        style={{ height: RULER_HEIGHT }}
      >
        <span className="truncate">{t('timeline:lanes.ruler')}</span>
      </div>

      {/* Visible lane gutter rows */}
      {LANE_ORDER.map((lane) => {
        if (!visibleLanes[lane]) return null;
        const def = LANE_DEFINITIONS[lane];
        const Icon = def.icon;
        const rowHeight = getLaneRowHeight(lane, laneHeights[lane]);
        const laneLabel = t(`timeline:lanes.${lane}`);

        return (
          <div
            key={lane}
            className="group/gutter relative flex shrink-0 items-center gap-1.5 border-b border-line px-2.5 transition-colors hover:bg-surface-2/60"
            style={{ height: rowHeight }}
          >
            <Icon className={`h-3.5 w-3.5 shrink-0 ${def.iconClassName}`} strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate text-[12px] leading-none text-fg-2">
              {laneLabel}
            </span>

            {/* Hover visibility toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => toggleLaneVisible(lane)}
                  aria-label={t('timeline:lanes.toggleVisibility', { lane: laneLabel })}
                  className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-fg-3 opacity-0 transition-opacity hover:bg-surface-3 hover:text-fg-1 focus-visible:opacity-100 group-hover/gutter:opacity-100"
                >
                  <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t('timeline:lanes.toggleVisibility', { lane: laneLabel })}
              </TooltipContent>
            </Tooltip>

            {/* Subtle vertical drag handle on bottom border to resize lane height */}
            <div
              role="separator"
              aria-orientation="horizontal"
              onPointerDown={(e) => handleResizePointerDown(lane, e)}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              onDoubleClick={() => setLaneHeight(lane, def.defaultHeight)}
              className="group/resize absolute inset-x-0 -bottom-[3px] z-10 flex h-[6px] cursor-row-resize items-center"
            >
              <span className="h-[2px] w-full bg-transparent transition-colors group-hover/resize:bg-accent/70" />
            </div>
          </div>
        );
      })}
    </div>
  );
});
