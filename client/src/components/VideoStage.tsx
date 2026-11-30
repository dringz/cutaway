import { downloadFrame } from '@/lib/downloadFrame';
import { isStaticWeb, runtimeCapabilities } from '@/lib/runtime';
import { LocalMediaControls } from '@/components/WebRuntime';
import { frameAtTime } from '@shared/analytics';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Gauge,
  GripHorizontal,
  Layers,
  Loader2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Scissors,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AnalysisDetail, ShotSegment, StructureSegment } from '@shared/types';
import { findStructureAtTime, formatDuration, formatTimecode } from '@shared/analytics';
import { executeCommand } from '@/commands/definitions';
import { formatShortcut } from '@/commands/formatShortcut';
import { getCoverUrl, getVideoUrl } from '@/lib/api';
import { getSpriteFrameResponsiveStyle } from '@/lib/sprite';
import { cn } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { isJobActive, useJobsStore } from '@/state/jobsStore';
import { findShotAtTime, usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore } from '@/state/prefsStore';
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;
const MINI_WIDTH = 260;
const MINI_ESTIMATED_HEIGHT = 184;
const HUD_AUTO_HIDE_MS = 2000;

export interface VideoStageProps {
  floatingMini?: boolean;
}

function isFrameNearExistingCut(shots: ShotSegment[], currentFrame: number): boolean {
  if (currentFrame <= 0) return false;
  for (let i = 1; i < shots.length; i += 1) {
    if (Math.abs(shots[i].startFrame - currentFrame) <= 2) {
      return true;
    }
  }
  return false;
}

/**
 * Isolated bottom HUD subscribing to `currentTime` so the parent `<VideoStage>`
 * and `<video>` element do not re-render every animation frame.
 */
function VideoHud({
  analysis,
  shots,
  visible,
  onHudHoverChange,
}: {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
  visible: boolean;
  onHudHoverChange: (hovered: boolean) => void;
}): React.JSX.Element {
  const { t } = useTranslation(['player', 'common']);
  const currentTime = usePlaybackStore((s) => s.currentTime);
  const timecodeMode = usePlaybackStore((s) => s.timecodeMode);
  const cycleTimecodeMode = usePlaybackStore((s) => s.cycleTimecodeMode);

  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const currentFrame = Math.max(
    0,
    Math.min(Math.max(0, analysis.totalFrames - 1), frameAtTime(currentTime, safeFps, analysis?.frameTimesSec)),
  );
  const activeShot = React.useMemo(
    () => findShotAtTime(shots, currentTime),
    [shots, currentTime],
  );

  const activeShotNum = activeShot ? String(activeShot.index).padStart(2, '0') : '--';
  const totalShotLabel = String(shots.length).padStart(2, '0');

  const timeDisplay = React.useMemo(() => {
    if (timecodeMode === 'frames') {
      return `${currentFrame} / ${analysis.totalFrames}`;
    }
    if (timecodeMode === 'seconds') {
      return `${currentTime.toFixed(2)}${t('common:units.secondsShort')} / ${analysis.durationSec.toFixed(2)}${t('common:units.secondsShort')}`;
    }
    return `${formatTimecode(currentTime, safeFps)} / ${formatTimecode(analysis.durationSec, safeFps)}`;
  }, [timecodeMode, currentFrame, analysis.totalFrames, currentTime, analysis.durationSec, safeFps, t]);

  return (
    <div
      onPointerEnter={() => onHudHoverChange(true)}
      onPointerLeave={() => onHudHoverChange(false)}
      className={cn(
        'absolute bottom-3 left-1/2 z-10 flex max-w-[calc(100%-16px)] -translate-x-1/2 cursor-default items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-md border border-line-strong bg-menu-bg/90 px-2.5 py-1.5 shadow-lg backdrop-blur-md transition-opacity duration-200',
        visible ? 'opacity-100' : 'pointer-events-none opacity-0',
      )}
    >
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[12px] leading-none">
        <span className="shrink-0 whitespace-nowrap font-mono tabular-nums font-medium text-fg-1">
          {t('player:hudShot', { current: activeShotNum, total: totalShotLabel })}
        </span>
        {activeShot && (
          <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-fg-2">
            {formatDuration(activeShot.durationSec)}
          </span>
        )}
      </div>

      <span className="h-3 w-px shrink-0 bg-line-strong" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleTimecodeMode();
            }}
            className="shrink-0 whitespace-nowrap rounded-sm px-1.5 py-0.5 font-mono text-[12px] leading-none tabular-nums text-playhead transition-colors hover:bg-surface-3 cursor-pointer"
          >
            {timeDisplay}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">{t('player:displayMode.cycleHint')}</TooltipContent>
      </Tooltip>
    </div>
  );
}

/**
 * Isolated sprite fallback when source video cannot stream.
 */
function SpriteFallback({
  analysis,
  message,
}: {
  analysis: AnalysisDetail;
  message: string;
}): React.JSX.Element {
  const currentTime = usePlaybackStore((s) => s.currentTime);
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-stage p-6">
      <div
        className="relative aspect-video w-full max-w-[720px] overflow-hidden rounded-md border border-line-strong"
        style={getSpriteFrameResponsiveStyle(currentTime, analysis.sprite)}
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-1/85 px-4 text-center backdrop-blur-[2px]">
          <AlertTriangle className="h-5 w-5 text-warning" strokeWidth={1.75} />
          <p className="text-[13px] font-medium text-fg-1">{message}</p>
          <p className="max-w-full truncate font-mono text-[12px] text-fg-2">
            {analysis.videoPath}
          </p>
          {runtimeCapabilities.linkOriginalFile && <LocalMediaControls id={analysis.id} relinkOnly />}
        </div>
      </div>
    </div>
  );
}

/**
 * Isolated cut toggle button so only this button subscribes to `currentTime`
 * in the transport bar.
 */
function TransportCutButton({
  analysis,
  shots,
}: {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
}): React.JSX.Element {
  const { t } = useTranslation(['player']);
  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const isNearCut = usePlaybackStore((s) => {
    const frame = Math.max(
      0,
      Math.min(Math.max(0, analysis.totalFrames - 1), frameAtTime(s.currentTime, safeFps, analysis?.frameTimesSec)),
    );
    return isFrameNearExistingCut(shots, frame);
  });

  const label = isNearCut ? t('player:removeCut') : t('player:addCut');

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => executeCommand('edit.toggleCut')}
          aria-label={label}
          className={cn(
            'inline-flex h-[var(--control-md)] w-[var(--control-md)] shrink-0 items-center justify-center rounded-sm transition-colors cursor-pointer',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
            isNearCut
              ? 'bg-cut/14 text-cut hover:bg-cut/22'
              : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
          )}
        >
          <Scissors className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">
        <span>{label}</span>
        <span className="ml-2 font-mono text-[11px] text-fg-3">{formatShortcut('C')}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Isolated context menu content that evaluates cut proximity when rendered.
 */
function VideoContextMenuItems({
  analysis,
  shots,
}: {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
}): React.JSX.Element {
  const { t } = useTranslation(['menu']);
  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const loopActiveShot = usePlaybackStore((s) => s.loopActiveShot);
  const playbackRate = usePlaybackStore((s) => s.playbackRate);
  const currentTime = usePlaybackStore((s) => s.currentTime);

  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const currentFrame = Math.max(
    0,
    Math.min(Math.max(0, analysis.totalFrames - 1), frameAtTime(currentTime, safeFps, analysis?.frameTimesSec)),
  );
  const isNearCut = isFrameNearExistingCut(shots, currentFrame);

  const handleCopyTimecode = () => {
    const tc = formatTimecode(currentTime, safeFps);
    void navigator.clipboard?.writeText(tc).catch(() => {});
  };

  const handleSaveFrame = () => {
    const safeTitle = analysis.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'frame';
    void downloadFrame(analysis.id, currentTime, `${safeTitle}_${currentTime.toFixed(2)}s.jpg`);
  };

  return (
    <ContextMenuContent>
      <ContextMenuItem onSelect={() => executeCommand('playback.toggle')}>
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
        ) : (
          <Play className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
        )}
        <span>{t('menu:context.playPause')}</span>
        <ContextMenuShortcut>{formatShortcut('Space')}</ContextMenuShortcut>
      </ContextMenuItem>

      <ContextMenuCheckboxItem
        checked={loopActiveShot}
        onCheckedChange={() => executeCommand('playback.toggleLoop')}
        icon={<Repeat className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />}
      >
        <span>{t('menu:context.loopCurrentShot')}</span>
        <ContextMenuShortcut>{formatShortcut('L')}</ContextMenuShortcut>
      </ContextMenuCheckboxItem>

      <ContextMenuItem onSelect={() => executeCommand('edit.toggleCut')}>
        <Scissors className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
        <span>
          {isNearCut ? t('menu:context.removeCutHere') : t('menu:context.addCutHere')}
        </span>
        <ContextMenuShortcut>{formatShortcut('C')}</ContextMenuShortcut>
      </ContextMenuItem>

      <ContextMenuSeparator />

      <ContextMenuItem onSelect={handleCopyTimecode}>
        <Copy className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
        <span>{t('menu:context.copyTimecode')}</span>
      </ContextMenuItem>

      <ContextMenuItem onSelect={handleSaveFrame}>
        <Download className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
        <span>{t('menu:context.saveCurrentFrame')}</span>
      </ContextMenuItem>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Gauge className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:submenus.playbackRate')}</span>
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={String(playbackRate)}
            onValueChange={(value) => executeCommand(`playback.rate.${value}`)}
          >
            {PLAYBACK_RATES.map((rate) => (
              <ContextMenuRadioItem key={rate} value={String(rate)}>
                {t('menu:commands.rate', { rate: String(rate) })}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>
    </ContextMenuContent>
  );
}

/**
 * Performance-isolated Structure track caption overlay on the video stage.
 * Subscribes only to `currentTime` so scrubbing never re-renders VideoStage.
 */
function StructureStageOverlay({
  structure,
  visible,
}: {
  structure: readonly StructureSegment[];
  visible: boolean;
}): React.JSX.Element | null {
  const currentTime = usePlaybackStore((s) => s.currentTime);
  if (!visible || structure.length === 0) return null;

  const activeSeg = findStructureAtTime(structure, currentTime);
  const label = activeSeg?.text.trim();
  if (!label) return null;

  return (
    <div className="pointer-events-none absolute top-3 left-1/2 z-20 max-w-[82%] -translate-x-1/2 select-none">
      <div className="inline-flex max-w-full items-center gap-2 rounded-md bg-black/72 px-3 py-1 text-[12.5px] font-medium tracking-wide text-white/95 backdrop-blur-md ring-1 ring-white/12">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
        <span className="truncate">{label}</span>
      </div>
    </div>
  );
}

/**
 * 44px clean transport bar (no progress bar — timeline owns scrubbing).
 */
function TransportBar({
  analysis,
  shots,
}: {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
}): React.JSX.Element {
  const { t } = useTranslation(['player', 'menu']);

  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const playbackRate = usePlaybackStore((s) => s.playbackRate);
  const loopActiveShot = usePlaybackStore((s) => s.loopActiveShot);
  const volume = usePlaybackStore((s) => s.volume);
  const muted = usePlaybackStore((s) => s.muted);
  const setVolume = usePlaybackStore((s) => s.setVolume);
  const toggleMute = usePlaybackStore((s) => s.toggleMute);
  const setPlaybackRate = usePlaybackStore((s) => s.setPlaybackRate);

  const [volumeOpen, setVolumeOpen] = React.useState(false);
  const volumeCloseTimerRef = React.useRef<number | null>(null);

  const openVolumePopover = () => {
    if (volumeCloseTimerRef.current !== null) {
      window.clearTimeout(volumeCloseTimerRef.current);
      volumeCloseTimerRef.current = null;
    }
    setVolumeOpen(true);
  };

  const scheduleCloseVolumePopover = () => {
    if (volumeCloseTimerRef.current !== null) {
      window.clearTimeout(volumeCloseTimerRef.current);
    }
    volumeCloseTimerRef.current = window.setTimeout(() => {
      setVolumeOpen(false);
      volumeCloseTimerRef.current = null;
    }, 160);
  };

  React.useEffect(() => {
    return () => {
      if (volumeCloseTimerRef.current !== null) {
        window.clearTimeout(volumeCloseTimerRef.current);
      }
    };
  }, []);

  const iconBtnClass =
    'inline-flex h-[var(--control-md)] w-[var(--control-md)] shrink-0 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 cursor-pointer';

  const showStructureOverlay = usePrefsStore((s) => s.showStructureOverlay);
  const toggleStructureOverlay = usePrefsStore((s) => s.toggleStructureOverlay);
  const effectiveVolume = muted ? 0 : volume;

  return (
    <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-t border-line bg-surface-1 px-3">
      {/* Left: Transport & Cut Controls */}
      <div className="flex items-center gap-1">
        {/* Play / Pause */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => executeCommand('playback.toggle')}
              aria-label={isPlaying ? t('player:pause') : t('player:play')}
              className="inline-flex h-[var(--control-md)] w-[var(--control-md)] shrink-0 items-center justify-center rounded-sm bg-surface-2 text-fg-1 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" strokeWidth={1.75} />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" strokeWidth={1.75} />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{isPlaying ? t('player:pause') : t('player:play')}</span>
            <span className="ml-2 font-mono text-[11px] text-fg-3">
              {formatShortcut('Space')}
            </span>
          </TooltipContent>
        </Tooltip>

        {/* Prev / Next Cut */}
        <div className="ml-1 flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => executeCommand('playback.prevCut')}
                aria-label={t('player:prevCut')}
                className={iconBtnClass}
              >
                <SkipBack className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span>{t('player:prevCut')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut('[')}
              </span>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => executeCommand('playback.nextCut')}
                aria-label={t('player:nextCut')}
                className={iconBtnClass}
              >
                <SkipForward className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span>{t('player:nextCut')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut(']')}
              </span>
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Frame Step -1f / +1f */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => executeCommand('playback.stepBack')}
                aria-label={t('player:stepBack')}
                className={iconBtnClass}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span>{t('player:stepBack')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut('ArrowLeft')}
              </span>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => executeCommand('playback.stepForward')}
                aria-label={t('player:stepForward')}
                className={iconBtnClass}
              >
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span>{t('player:stepForward')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut('ArrowRight')}
              </span>
            </TooltipContent>
          </Tooltip>
        </div>

        <span className="mx-1.5 h-4 w-px bg-line-strong" />

        {/* Loop Active Shot */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => executeCommand('playback.toggleLoop')}
              aria-label={t('player:loopShot')}
              aria-pressed={loopActiveShot}
              className={cn(
                'inline-flex h-[var(--control-md)] w-[var(--control-md)] shrink-0 items-center justify-center rounded-sm transition-colors cursor-pointer',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                loopActiveShot
                  ? 'bg-accent-soft text-accent'
                  : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
              )}
            >
              <Repeat className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{t('player:loopShot')}</span>
            <span className="ml-2 font-mono text-[11px] text-fg-3">{formatShortcut('L')}</span>
          </TooltipContent>
        </Tooltip>

        {/* Toggle Cut at Current Frame */}
        <TransportCutButton analysis={analysis} shots={shots} />
      </div>

      {/* Right: Structure Overlay Toggle, Speed Dropdown & Hover Volume Popover */}
      <div className="flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={toggleStructureOverlay}
              aria-label={t('player:structureOverlay')}
              aria-pressed={showStructureOverlay}
              className={cn(
                'inline-flex h-[var(--control-md)] w-[var(--control-md)] shrink-0 items-center justify-center rounded-sm transition-colors cursor-pointer',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                showStructureOverlay
                  ? 'bg-accent-soft text-accent'
                  : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
              )}
            >
              <Layers className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{t('player:structureOverlay')}</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('player:speed')}
                  className="inline-flex h-[var(--control-md)] items-center gap-1 rounded-sm px-2 font-mono text-[12px] tabular-nums text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 cursor-pointer"
                >
                  <span>{t('menu:commands.rate', { rate: String(playbackRate) })}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">{t('player:speed')}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
            }}
          >
            <DropdownMenuRadioGroup
              value={String(playbackRate)}
              onValueChange={(value) => setPlaybackRate(Number(value))}
            >
              {PLAYBACK_RATES.map((rate) => (
                <DropdownMenuRadioItem key={rate} value={String(rate)}>
                  <span className="font-mono tabular-nums">
                    {t('menu:commands.rate', { rate: String(rate) })}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <Popover open={volumeOpen} onOpenChange={setVolumeOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              onClick={toggleMute}
              onPointerEnter={openVolumePopover}
              onPointerLeave={scheduleCloseVolumePopover}
              aria-label={muted || volume === 0 ? t('player:unmute') : t('player:mute')}
              className={iconBtnClass}
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4 text-fg-3" strokeWidth={1.75} />
              ) : (
                <Volume2 className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onPointerEnter={openVolumePopover}
            onPointerLeave={scheduleCloseVolumePopover}
            className="w-40 p-2.5"
          >
            <div className="flex items-center gap-2.5">
              <Slider
                value={[effectiveVolume]}
                min={0}
                max={1}
                step={0.02}
                aria-label={t('player:volume')}
                onValueChange={([val]) => {
                  if (typeof val === 'number') {
                    setVolume(val);
                  }
                }}
              />
              <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-fg-2">
                {Math.round(effectiveVolume * 100)}%
              </span>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

export function VideoStage({ floatingMini = false }: VideoStageProps): React.JSX.Element {
  const { t } = useTranslation(['player', 'common']);

  const analysis = useAnalysisStore((s) => s.analysis);
  const shots = useAnalysisStore((s) => s.shots);

  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const miniPlayerPos = usePlaybackStore((s) => s.miniPlayerPos);
  const miniPlayerDismissed = usePlaybackStore((s) => s.miniPlayerDismissed);
  const setMiniPlayerPos = usePlaybackStore((s) => s.setMiniPlayerPos);
  const setMiniPlayerDismissed = usePlaybackStore((s) => s.setMiniPlayerDismissed);
  const showStructureOverlay = usePrefsStore((s) => s.showStructureOverlay);
  const showInspector = usePrefsStore((s) => s.showInspector);
  const inspectorSize = usePrefsStore((s) => s.inspectorSize);
  const hasActiveJob = useJobsStore((s) => Object.values(s.jobs).some(isJobActive));

  const localVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const miniContainerRef = React.useRef<HTMLDivElement | null>(null);

  // Recovery guard refs so metadata reloads never reset playback timestamp to 0
  const currentTimeRef = React.useRef(0);
  const wasPlayingRef = React.useRef(false);
  const isRecoveringRef = React.useRef(false);
  const loopShotRef = React.useRef<ShotSegment | null>(null);

  const [videoError, setVideoError] = React.useState<string | null>(null);
  const [coverVisible, setCoverVisible] = React.useState(true);
  const [hudPointerActive, setHudPointerActive] = React.useState(false);
  const [hudHovered, setHudHovered] = React.useState(false);
  const [showBufferHint, setShowBufferHint] = React.useState(false);
  const hudTimerRef = React.useRef<number | null>(null);
  const bufferTimerRef = React.useRef<number | null>(null);
  const hasActiveJobRef = React.useRef(hasActiveJob);
  hasActiveJobRef.current = hasActiveJob;

  const clearBufferHint = React.useCallback(() => {
    if (bufferTimerRef.current !== null) {
      window.clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }
    setShowBufferHint(false);
  }, []);

  const scheduleBufferHint = React.useCallback(() => {
    if (!hasActiveJobRef.current) return;
    if (bufferTimerRef.current !== null) return;
    bufferTimerRef.current = window.setTimeout(() => {
      bufferTimerRef.current = null;
      if (Object.values(useJobsStore.getState().jobs).some(isJobActive)) {
        setShowBufferHint(true);
      }
    }, 350);
  }, []);

  React.useEffect(() => {
    if (!hasActiveJob) {
      clearBufferHint();
    }
  }, [hasActiveJob, clearBufferHint]);

  React.useEffect(() => {
    return () => {
      if (bufferTimerRef.current !== null) {
        window.clearTimeout(bufferTimerRef.current);
        bufferTimerRef.current = null;
      }
    };
  }, []);

  // Mini-player drag state
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const analysisId = analysis?.id ?? null;
  const [, refreshMedia] = React.useReducer((revision: number) => revision + 1, 0);
  React.useEffect(() => {
    if (!isStaticWeb) return;
    const refresh = () => { setVideoError(null); refreshMedia(); };
    window.addEventListener('cutaway-media-change', refresh);
    return () => window.removeEventListener('cutaway-media-change', refresh);
  }, []);
  const videoSrc = (analysisId && getVideoUrl(analysisId)) || undefined;
  const coverUrl = React.useMemo(
    () => (analysisId ? getCoverUrl(analysisId) : undefined),
    [analysisId],
  );

  // Register <video> element with playbackStore
  const handleVideoRef = React.useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    usePlaybackStore.getState().setVideoElement(el);
  }, []);

  // Track playbackStore state in refs without subscribing VideoStage to currentTime
  React.useEffect(() => {
    const unsubscribe = usePlaybackStore.subscribe((state, prev) => {
      currentTimeRef.current = state.currentTime;
      wasPlayingRef.current = state.isPlaying;
      if (state.loopActiveShot && !prev.loopActiveShot) {
        const currentShots = useAnalysisStore.getState().shots;
        loopShotRef.current = findShotAtTime(currentShots, state.currentTime);
      } else if (!state.loopActiveShot) {
        loopShotRef.current = null;
      } else if (Math.abs(state.currentTime - prev.currentTime) > 0.2) {
        // Explicit user seek while loop is enabled -> lock loop onto newly selected shot
        const currentShots = useAnalysisStore.getState().shots;
        loopShotRef.current = findShotAtTime(currentShots, state.currentTime);
      }
    });
    return unsubscribe;
  }, []);

  // Reset cover fade & error state when switching analyses
  React.useEffect(() => {
    setVideoError(null);
    setCoverVisible(true);
    clearBufferHint();
    currentTimeRef.current = 0;
    wasPlayingRef.current = false;
    isRecoveringRef.current = false;
    loopShotRef.current = null;
  }, [analysisId, clearBufferHint]);

  // Smooth requestAnimationFrame playhead sync + active shot loop enforcement
  React.useEffect(() => {
    if (!isPlaying || !analysisId) return;

    let rafId = 0;
    let lastReported = -1;

    const tick = () => {
      const video = localVideoRef.current;
      if (video && !video.paused && !isRecoveringRef.current) {
        let t = video.currentTime;
        const playback = usePlaybackStore.getState();
        const { analysis: curAnalysis, shots: curShots } = useAnalysisStore.getState();

        if (playback.loopActiveShot && curAnalysis && curShots.length > 0) {
          const targetShot = loopShotRef.current ?? findShotAtTime(curShots, t);
          if (targetShot) {
            loopShotRef.current = targetShot;
            const frameEps = curAnalysis.fps > 0 ? 0.5 / curAnalysis.fps : 0.016;
            const loopEnd = Math.max(targetShot.startSec + frameEps, targetShot.endSec - frameEps);
            if (t >= loopEnd || t < targetShot.startSec - 0.05) {
              video.currentTime = targetShot.startSec;
              t = targetShot.startSec;
            }
          }
        }

        if (Math.abs(t - lastReported) > 0.0005) {
          lastReported = t;
          currentTimeRef.current = t;
          playback.setCurrentTime(t);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, analysisId]);

  // Auto-hide HUD after 2s of continuous playback
  const bumpHudActivity = React.useCallback(() => {
    setHudPointerActive(true);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = window.setTimeout(() => {
      setHudPointerActive(false);
      hudTimerRef.current = null;
    }, HUD_AUTO_HIDE_MS);
  }, []);

  React.useEffect(() => {
    return () => {
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
      }
    };
  }, []);

  const togglePlayPause = React.useCallback(() => {
    const video = localVideoRef.current;
    const playback = usePlaybackStore.getState();
    if (!video) {
      playback.togglePlay();
      return;
    }

    if (video.paused || video.ended) {
      const curShots = useAnalysisStore.getState().shots;
      if (playback.loopActiveShot) {
        const targetShot =
          loopShotRef.current ?? findShotAtTime(curShots, video.currentTime);
        if (targetShot) {
          loopShotRef.current = targetShot;
          if (video.currentTime < targetShot.startSec || video.currentTime >= targetShot.endSec) {
            video.currentTime = targetShot.startSec;
          }
        }
      }
      void video.play().catch(() => {
        playback.setIsPlaying(false);
      });
    } else {
      video.pause();
    }
  }, []);

  // Mini-player drag handlers
  const handleMiniPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const el = miniContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
  };

  const handleMiniPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const el = miniContainerRef.current;
    const width = el?.offsetWidth || MINI_WIDTH;
    const height = el?.offsetHeight || MINI_ESTIMATED_HEIGHT;
    const maxX = Math.max(12, window.innerWidth - width - 12);
    const maxY = Math.max(12, window.innerHeight - height - 12);
    const nextX = Math.max(12, Math.min(maxX, drag.originX + (e.clientX - drag.startX)));
    const nextY = Math.max(12, Math.min(maxY, drag.originY + (e.clientY - drag.startY)));
    setMiniPlayerPos({ x: Math.round(nextX), y: Math.round(nextY) });
  };

  const handleMiniPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      dragRef.current = null;
    }
  };

  if (!analysis) {
    return <div className="h-full w-full bg-surface-1" />;
  }

  const isMiniVisible = floatingMini && !miniPlayerDismissed;
  const isMiniHidden = floatingMini && miniPlayerDismissed;
  const hudVisible = !floatingMini && (!isPlaying || hudPointerActive || hudHovered);

  const defaultMiniRight = showInspector ? Math.round(inspectorSize) + 20 : 16;

  const containerStyle: React.CSSProperties | undefined = isMiniVisible
    ? miniPlayerPos
      ? { left: miniPlayerPos.x, top: miniPlayerPos.y, width: MINI_WIDTH }
      : { right: defaultMiniRight, bottom: 16, width: MINI_WIDTH }
    : undefined;

  return (
    <>
      <div
        ref={miniContainerRef}
        style={containerStyle}
        className={cn(
          'flex flex-col select-none overflow-hidden',
          !floatingMini && 'h-full w-full bg-surface-1',
          isMiniVisible &&
            'fixed z-40 rounded-lg border border-line-strong bg-surface-1 shadow-2xl',
          isMiniHidden && 'pointer-events-none fixed -left-[9999px] h-px w-px opacity-0',
        )}
      >
        {/* Slot 0: Mini-Player Header (only mounted in visible mini-player mode) */}
        {isMiniVisible && (
          <div
            onPointerDown={handleMiniPointerDown}
            onPointerMove={handleMiniPointerMove}
            onPointerUp={handleMiniPointerUp}
            className="flex h-8 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-line bg-surface-2 px-2 active:cursor-grabbing"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-fg-2">
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
              <span className="truncate">{t('player:miniPlayer')}</span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? t('player:pause') : t('player:play')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
                ) : (
                  <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" strokeWidth={1.75} />
                )}
              </button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setMiniPlayerDismissed(true)}
                    aria-label={t('player:closeMiniPlayer')}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">{t('player:closeMiniPlayer')}</TooltipContent>
              </Tooltip>
            </div>
          </div>
        )}

        {/* Slot 1: Permanent Video Surface (NEVER unmounts across mode switches!) */}
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              onPointerMove={!floatingMini ? bumpHudActivity : undefined}
              onPointerEnter={!floatingMini ? bumpHudActivity : undefined}
              className={cn(
                'group relative flex w-full items-center justify-center overflow-hidden bg-stage',
                floatingMini ? 'aspect-video' : 'min-h-0 flex-1',
              )}
            >
              <video
                ref={handleVideoRef}
                src={videoSrc}
                poster={coverUrl}
                preload="auto"
                playsInline
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                onClick={togglePlayPause}
                onWaiting={scheduleBufferHint}
                onStalled={scheduleBufferHint}
                onPlaying={clearBufferHint}
                onCanPlay={clearBufferHint}
                onSeeked={clearBufferHint}
                onPlay={() => {
                  wasPlayingRef.current = true;
                  usePlaybackStore.getState().setIsPlaying(true);
                }}
                onPause={() => {
                  clearBufferHint();
                  if (!isRecoveringRef.current) {
                    wasPlayingRef.current = false;
                    usePlaybackStore.getState().setIsPlaying(false);
                  }
                }}
                onEnded={() => {
                  clearBufferHint();
                  const video = localVideoRef.current;
                  const playback = usePlaybackStore.getState();
                  if (playback.loopActiveShot && loopShotRef.current && video) {
                    video.currentTime = loopShotRef.current.startSec;
                    void video.play().catch(() => playback.setIsPlaying(false));
                  } else {
                    wasPlayingRef.current = false;
                    playback.setIsPlaying(false);
                  }
                }}
                onLoadedMetadata={() => {
                  setVideoError(null);
                  const video = localVideoRef.current;
                  if (!video) return;
                  const playback = usePlaybackStore.getState();
                  video.playbackRate = playback.playbackRate;
                  video.muted = playback.muted;
                  video.volume = playback.volume;

                  if (
                    currentTimeRef.current > 0.05 &&
                    Math.abs(video.currentTime - currentTimeRef.current) > 0.1
                  ) {
                    isRecoveringRef.current = true;
                    try {
                      video.currentTime = currentTimeRef.current;
                    } catch {
                      // Ignore range errors during recovery
                    }
                    if (wasPlayingRef.current) {
                      void video.play().catch(() => {
                        playback.setIsPlaying(false);
                      });
                    }
                    window.requestAnimationFrame(() => {
                      isRecoveringRef.current = false;
                    });
                  }
                }}
                onLoadedData={() => {
                  setCoverVisible(false);
                }}
                onTimeUpdate={(e) => {
                  if (isRecoveringRef.current) return;
                  const video = e.currentTarget;
                  const playback = usePlaybackStore.getState();
                  if (video.currentTime === 0 && currentTimeRef.current > 0.1 && video.readyState < 2) {
                    return;
                  }
                  if (playback.loopActiveShot && !video.paused && loopShotRef.current) {
                    const shot = loopShotRef.current;
                    const frameEps = analysis.fps > 0 ? 0.5 / analysis.fps : 0.016;
                    const loopEnd = Math.max(shot.startSec + frameEps, shot.endSec - frameEps);
                    if (video.currentTime >= loopEnd) {
                      video.currentTime = shot.startSec;
                      return;
                    }
                  }
                  if (!playback.isPlaying) {
                    currentTimeRef.current = video.currentTime;
                    playback.setCurrentTime(video.currentTime);
                  }
                }}
                onError={() => {
                  clearBufferHint();
                  setCoverVisible(false);
                  setVideoError(t('player:videoUnavailable'));
                  usePlaybackStore.getState().setIsPlaying(false);
                }}
                className={cn(
                  'h-full w-full max-h-full max-w-full cursor-pointer cursor-always-pointer object-contain',
                  videoError && 'opacity-0',
                )}
              />

              {/* Smooth 120ms cover overlay fade-out when switching analyses (eliminates black flash) */}
              {coverUrl && !videoError && (
                <img
                  src={coverUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className={cn(
                    'pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-[120ms]',
                    coverVisible ? 'opacity-100' : 'opacity-0',
                  )}
                />
              )}

              {/* Non-blocking buffering hint pill during active background analysis */}
              {showBufferHint && hasActiveJob && !videoError && (
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-none absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-line-strong bg-menu-bg/90 px-3 py-1.5 text-[12px] text-fg-1 shadow-lg backdrop-blur-md"
                >
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" strokeWidth={1.75} />
                  <span className="truncate">{t('player:analyzingBufferHint')}</span>
                </div>
              )}

              {/* Sprite fallback overlay if video streaming fails */}
              {(videoError || (isStaticWeb && !videoSrc)) && <SpriteFallback analysis={analysis} message={videoError || t('common:web.relinkHint')} />}

              {/* Toggleable Structure Overlay (shows current Structure track label) */}
              {!floatingMini && !videoError && (
                <StructureStageOverlay
                  structure={analysis.structure ?? []}
                  visible={showStructureOverlay}
                />
              )}

              {/* Unified bottom auto-hiding HUD (shown in workbench & monitor modes) */}
              {!floatingMini && !videoError && (
                <VideoHud
                  analysis={analysis}
                  shots={shots}
                  visible={hudVisible}
                  onHudHoverChange={setHudHovered}
                />
              )}
            </div>
          </ContextMenuTrigger>
          <VideoContextMenuItems analysis={analysis} shots={shots} />
        </ContextMenu>

        {/* Slot 2: 44px Transport Bar (hidden in floating mini-player mode) */}
        {!floatingMini && <TransportBar analysis={analysis} shots={shots} />}
      </div>

      {/* Restore pill when mini-player is dismissed in Storyboard mode */}
      {isMiniHidden && (
        <button
          type="button"
          onClick={() => setMiniPlayerDismissed(false)}
          style={{ right: defaultMiniRight }}
          className="fixed bottom-4 z-40 inline-flex h-9 items-center gap-2 rounded-full border border-line-strong bg-surface-2 px-3.5 text-[12px] font-medium text-fg-1 shadow-xl transition-colors hover:bg-surface-3 cursor-pointer"
        >
          <PictureInPicture2 className="h-4 w-4 text-accent" strokeWidth={1.75} />
          <span>{t('player:restoreMiniPlayer')}</span>
        </button>
      )}
    </>
  );
}
