import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Layers, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { formatShortcut } from '@/commands/formatShortcut';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  usePrefsStore,
  type PacingMetric,
  type TimelineLaneKey,
  type TimelinePreset,
  type VisibleLanes,
} from '@/state/prefsStore';
import {
  LANE_DEFINITIONS,
  LANE_ORDER,
  MAX_ZOOM,
  MIN_ZOOM,
  NAMED_PRESETS,
  WINDOW_OPTIONS,
} from './lanePresets';

export interface TimelineToolbarProps {
  timelinePreset: TimelinePreset;
  visibleLanes: VisibleLanes;
  pacingMetric: PacingMetric;
  pacingWindowSec: number;
  zoom: number;
  onChangePacingWindow: (windowSec: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
}

export const TimelineToolbar = React.memo(function TimelineToolbar({
  timelinePreset,
  visibleLanes,
  pacingMetric,
  pacingWindowSec,
  zoom,
  onChangePacingWindow,
  onZoomIn,
  onZoomOut,
  onZoomFit,
}: TimelineToolbarProps): React.JSX.Element {
  const { t } = useTranslation(['timeline', 'menu']);

  const setTimelinePreset = usePrefsStore((s) => s.setTimelinePreset);
  const toggleLaneVisible = usePrefsStore((s) => s.toggleLaneVisible);
  const setPacingMetric = usePrefsStore((s) => s.setPacingMetric);

  const presetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const windowTriggerRef = useRef<HTMLButtonElement | null>(null);

  const activeWindow = Math.round(pacingWindowSec);
  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-3 border-b border-line bg-surface-1 px-3">
      {/* Left: Focus Preset dropdown, [CPM | ASL] toggle, [Window 5/10/15s] dropdown */}
      <div className="flex min-w-0 items-center gap-2">
        <DropdownMenu
          onOpenChange={(open) => {
            if (!open) {
              presetTriggerRef.current?.blur();
            }
          }}
        >
          <DropdownMenuTrigger asChild>
            <button
              ref={presetTriggerRef}
              type="button"
              aria-label={t('timeline:presets.label')}
              className="inline-flex h-[var(--control-sm)] cursor-pointer items-center gap-1.5 rounded-sm bg-surface-2 px-2.5 text-[12px] font-medium text-fg-1 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Layers className="h-3.5 w-3.5 shrink-0 text-fg-2" strokeWidth={1.75} />
              <span className="truncate">{t(`timeline:presets.${timelinePreset}`)}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="min-w-[196px]"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
            }}
          >
            <DropdownMenuLabel>{t('timeline:presets.label')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={timelinePreset}
              onValueChange={(value) => {
                if (value !== 'custom') {
                  setTimelinePreset(value as Exclude<TimelinePreset, 'custom'>);
                }
              }}
            >
              {NAMED_PRESETS.map((preset) => (
                <DropdownMenuRadioItem key={preset} value={preset}>
                  {t(`timeline:presets.${preset}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>

            <DropdownMenuSeparator />

            <DropdownMenuLabel>{t('menu:submenus.lanes')}</DropdownMenuLabel>
            {LANE_ORDER.map((lane: TimelineLaneKey) => {
              const def = LANE_DEFINITIONS[lane];
              const Icon = def.icon;
              return (
                <DropdownMenuCheckboxItem
                  key={lane}
                  checked={visibleLanes[lane]}
                  onSelect={(e) => {
                    e.preventDefault();
                    toggleLaneVisible(lane);
                  }}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${def.iconClassName}`} strokeWidth={1.75} />
                  <span>{t(`timeline:lanes.${lane}`)}</span>
                </DropdownMenuCheckboxItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {visibleLanes.pacing && (
          <>
            {/* [CPM | ASL] Segmented Toggle */}
            <div
              role="group"
              aria-label={t('timeline:lanes.pacing')}
              className="inline-flex h-[var(--control-sm)] items-center rounded-sm bg-surface-2 p-0.5"
            >
              <button
                type="button"
                onClick={() => setPacingMetric('cpm')}
                className={`inline-flex h-full cursor-pointer items-center rounded-[4px] px-2.5 text-[12px] leading-none transition-colors ${
                  pacingMetric === 'cpm'
                    ? 'bg-surface-3 font-medium text-fg-1'
                    : 'text-fg-3 hover:text-fg-2'
                }`}
              >
                {t('timeline:metric.cpm')}
              </button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPacingMetric('asl')}
                    className={`inline-flex h-full cursor-pointer items-center rounded-[4px] px-2.5 text-[12px] leading-none transition-colors ${
                      pacingMetric === 'asl'
                        ? 'bg-surface-3 font-medium text-fg-1'
                        : 'text-fg-3 hover:text-fg-2'
                    }`}
                  >
                    {t('timeline:metric.aslShort')}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('timeline:metric.asl')}</TooltipContent>
              </Tooltip>
            </div>

            {/* Sliding Window Dropdown */}
            <DropdownMenu
              onOpenChange={(open) => {
                if (!open) {
                  windowTriggerRef.current?.blur();
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  ref={windowTriggerRef}
                  type="button"
                  aria-label={t('timeline:windowLabel')}
                  className="inline-flex h-[var(--control-sm)] cursor-pointer items-center gap-1.5 rounded-sm bg-surface-2 px-2.5 text-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <span className="tabular-nums">
                    {t('timeline:window', { sec: activeWindow })}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="min-w-[144px]"
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                }}
              >
                <DropdownMenuLabel>{t('timeline:windowLabel')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={String(activeWindow)}
                  onValueChange={(val) => {
                    const num = Number(val);
                    if (Number.isFinite(num) && num > 0) {
                      onChangePacingWindow(num);
                    }
                  }}
                >
                  {WINDOW_OPTIONS.map((sec) => (
                    <DropdownMenuRadioItem key={sec} value={String(sec)}>
                      <span className="tabular-nums">{t('timeline:window', { sec })}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>

      {/* Right: [- zoom% +] [Fit] */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="inline-flex h-[var(--control-sm)] items-center rounded-sm bg-surface-2 p-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onZoomOut}
                disabled={zoom <= MIN_ZOOM}
                aria-label={t('timeline:zoomOut')}
                className="inline-flex h-full w-6 cursor-pointer items-center justify-center rounded-[4px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 disabled:cursor-default disabled:text-fg-disabled"
              >
                <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{t('timeline:zoomOut')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">{formatShortcut('-')}</span>
            </TooltipContent>
          </Tooltip>
          <span className="w-11 text-center font-mono text-[11px] tabular-nums text-fg-1">
            {zoomPercent}%
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onZoomIn}
                disabled={zoom >= MAX_ZOOM}
                aria-label={t('timeline:zoomIn')}
                className="inline-flex h-full w-6 cursor-pointer items-center justify-center rounded-[4px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 disabled:cursor-default disabled:text-fg-disabled"
              >
                <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{t('timeline:zoomIn')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">{formatShortcut('=')}</span>
            </TooltipContent>
          </Tooltip>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onZoomFit}
              disabled={zoom <= MIN_ZOOM}
              aria-label={t('timeline:fit')}
              className="inline-flex h-[var(--control-sm)] cursor-pointer items-center gap-1 rounded-sm bg-surface-2 px-2.5 text-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 disabled:cursor-default disabled:text-fg-disabled"
            >
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{t('timeline:fit')}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <span>{t('timeline:fit')}</span>
            <span className="ml-2 font-mono text-[11px] text-fg-3">{formatShortcut('0')}</span>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
});
