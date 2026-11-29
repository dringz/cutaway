import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  BarChartHorizontal,
  Copy,
  Download,
  Film,
  Filter,
  Grid2x2,
  Grid3x3,
  Image as ImageIcon,
  MessageSquareText,
  Merge,
  Play,
  Repeat,
  Scissors,
  SkipForward,
  Square,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { AnalysisDetail, ShotDurationBucket, ShotSegment } from '@shared/types';
import { formatDuration, formatTimecode } from '@shared/analytics';
import { getFrameUrl } from '@/lib/api';
import { getShotSampleTimestamps, getSpriteFrameResponsiveStyle } from '@/lib/sprite';
import { cn } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { findShotAtTime, usePlaybackStore } from '@/state/playbackStore';
import {
  usePrefsStore,
  type StoryboardDensity,
  type StoryboardPreviewMode,
} from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const SCRUB_SAMPLE_COUNT = 7;

function getDurationBarColorClass(durationSec: number): string {
  if (durationSec < 1.0) return 'bg-cut';
  if (durationSec > 3.5) return 'bg-viz-audio';
  return 'bg-accent';
}

function downloadFrame(analysisId: string, timeSec: number, filename: string): void {
  const url = getFrameUrl(analysisId, timeSec);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

interface ShotCardProps {
  shot: ShotSegment;
  totalShots: number;
  maxShotDuration: number;
  analysis: AnalysisDetail;
  histogram: ShotDurationBucket[];
  mode: StoryboardPreviewMode;
  colorByDuration: boolean;
  isActive: boolean;
  note?: string;
}

const ShotCard = React.memo(function ShotCard({
  shot,
  totalShots,
  maxShotDuration,
  analysis,
  histogram,
  mode,
  colorByDuration,
  isActive,
  note,
}: ShotCardProps): React.JSX.Element {
  const { t } = useTranslation(['storyboard', 'menu', 'common']);

  const [scrubStep, setScrubStep] = React.useState<number | null>(null);
  const [scrubProgress, setScrubProgress] = React.useState(0.5);
  const [splitPlayheadFrame, setSplitPlayheadFrame] = React.useState<number | null>(null);

  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const scrubTimestamps = React.useMemo(
    () => getShotSampleTimestamps(shot, SCRUB_SAMPLE_COUNT),
    [shot],
  );

  const restingTime = React.useMemo(() => {
    if (mode === 'start') {
      return shot.startSec + Math.min(0.08, shot.durationSec * 0.1);
    }
    return (shot.startSec + shot.endSec) / 2;
  }, [mode, shot.startSec, shot.endSec, shot.durationSec]);

  const displayedTime =
    mode === 'scrub' && scrubStep !== null ? scrubTimestamps[scrubStep] : restingTime;

  const handleMouseMove = React.useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (mode !== 'scrub') return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const idx = Math.min(SCRUB_SAMPLE_COUNT - 1, Math.floor(ratio * SCRUB_SAMPLE_COUNT));
      setScrubProgress(ratio);
      setScrubStep(idx);
    },
    [mode],
  );

  const handleMouseLeave = React.useCallback(() => {
    setScrubStep(null);
    setScrubProgress(0.5);
  }, []);

  const handleSelect = (autoPlay: boolean) => {
    usePlaybackStore
      .getState()
      .seek(shot.startSec, { duration: analysis.durationSec, autoPlay });
  };

  const handleLoopShot = () => {
    const playback = usePlaybackStore.getState();
    playback.seek(shot.startSec, { duration: analysis.durationSec, autoPlay: true });
    playback.setLoopActiveShot(true);
  };

  const handleEditNote = () => {
    usePrefsStore.getState().setShowInspector(true);
    usePlaybackStore
      .getState()
      .seek(shot.startSec, { duration: analysis.durationSec, autoPlay: false });
    useUIStore.getState().setEditingNoteShotIndex(shot.index);
  };

  const handleCopyRange = () => {
    const range = `${formatTimecode(shot.startSec, safeFps)} - ${formatTimecode(shot.endSec, safeFps)}`;
    void navigator.clipboard.writeText(range).catch(() => {});
  };

  const handleFilterSameBucket = () => {
    const matching = histogram.find(
      (b) => shot.durationSec >= b.minSec && shot.durationSec < b.maxSec,
    );
    if (matching) {
      useAnalysisStore.getState().setHighlightedBucketId(matching.id);
    }
  };

  const handleSaveMidFrame = () => {
    const mid = (shot.startSec + shot.endSec) / 2;
    const safeTitle = analysis.title.replace(/[^\w.-]+/g, '_');
    downloadFrame(
      analysis.id,
      mid,
      `${safeTitle}_shot_${String(shot.index).padStart(2, '0')}.jpg`,
    );
  };

  const handleContextOpenChange = (open: boolean) => {
    if (!open) return;
    const currentTime = usePlaybackStore.getState().currentTime;
    const frame = Math.round(currentTime * safeFps);
    if (frame > shot.startFrame && frame < shot.endFrame) {
      setSplitPlayheadFrame(frame);
    } else {
      setSplitPlayheadFrame(null);
    }
  };

  const indexLabel = t('storyboard:shotLabel', {
    index: String(shot.index).padStart(2, '0'),
  });
  const hasNote = Boolean(note && note.trim().length > 0);
  const isLastShot = shot.index >= totalShots;
  const isFirstShot = shot.index <= 1;

  return (
    <ContextMenu onOpenChange={handleContextOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => {
            (e.currentTarget as HTMLElement).blur();
            handleSelect(false);
          }}
          onDoubleClick={(e) => {
            (e.currentTarget as HTMLElement).blur();
            handleSelect(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSelect(true);
            }
          }}
          className={cn(
            'group relative overflow-hidden rounded-md bg-surface-2 transition-shadow cursor-pointer outline-none',
            isActive
              ? 'ring-2 ring-accent'
              : 'ring-1 ring-line hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/60',
          )}
        >
          <div
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className="relative aspect-video w-full overflow-hidden bg-stage"
            style={getSpriteFrameResponsiveStyle(displayedTime, analysis.sprite)}
          >
            {/* Top-left: Subtle shot index */}
            <span className="pointer-events-none absolute left-2 top-2 rounded-sm bg-app/75 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums text-fg-1 backdrop-blur-[2px]">
              {indexLabel}
            </span>

            {/* Top-right: Note icon only when shot has a note */}
            {hasNote && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    aria-label={t('storyboard:hasNote')}
                    className="absolute right-2 top-2 inline-flex items-center justify-center rounded-sm bg-app/75 p-1 text-accent backdrop-blur-[2px]"
                  >
                    <MessageSquareText className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-[240px] whitespace-pre-wrap break-words">
                  {note}
                </TooltipContent>
              </Tooltip>
            )}

            {/* Bottom-left: Timecode range on hover */}
            <span className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-74px)] truncate rounded-sm bg-app/80 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-fg-2 opacity-0 backdrop-blur-[2px] transition-opacity group-hover:opacity-100">
              {formatTimecode(shot.startSec, safeFps)} – {formatTimecode(shot.endSec, safeFps)}
            </span>

            {/* Bottom-right: Duration */}
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-sm bg-app/75 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-fg-1 backdrop-blur-[2px]">
              {formatDuration(shot.durationSec)}
            </span>

            {/* Hover scrub hairline */}
            {mode === 'scrub' && scrubStep !== null && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-app/70">
                <div
                  className="h-full bg-playhead"
                  style={{ width: `${Math.round(scrubProgress * 100)}%` }}
                />
              </div>
            )}
          </div>

          {/* Dedicated Duration Proportion Bar directly below the 16:9 thumbnail */}
          {colorByDuration && (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="h-[5px] w-full bg-surface-3/85">
                  <div
                    className={cn(
                      'h-full transition-[width] duration-200',
                      getDurationBarColorClass(shot.durationSec),
                    )}
                    style={{
                      width: `${Math.max(4, Math.min(100, (shot.durationSec / maxShotDuration) * 100)).toFixed(2)}%`,
                    }}
                  />
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t('storyboard:durationBarTooltip', {
                  duration: formatDuration(shot.durationSec),
                  max: formatDuration(maxShotDuration),
                  pct: Math.round((shot.durationSec / maxShotDuration) * 100),
                })}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        <ContextMenuItem onSelect={() => handleSelect(true)}>
          <Play className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.playShot')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={handleLoopShot}>
          <Repeat className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.loopShot')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={handleEditNote}>
          <StickyNote className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.editNote')}</span>
        </ContextMenuItem>

        <ContextMenuSeparator />

        <ContextMenuItem
          disabled={isLastShot}
          onSelect={() => useAnalysisStore.getState().mergeWithNextShot(shot.index)}
        >
          <Merge className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.mergeWithNext')}</span>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={isFirstShot}
          onSelect={() => useAnalysisStore.getState().deleteShotStartCut(shot.index)}
        >
          <Trash2 className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.deleteStartCut')}</span>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={splitPlayheadFrame === null}
          onSelect={() => {
            if (splitPlayheadFrame !== null) {
              useAnalysisStore.getState().addCutAtFrame(splitPlayheadFrame);
            }
          }}
        >
          <Scissors className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.splitAtPlayhead')}</span>
        </ContextMenuItem>

        <ContextMenuSeparator />

        <ContextMenuItem onSelect={handleCopyRange}>
          <Copy className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.copyTimecodeRange')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={handleFilterSameBucket}>
          <Filter className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.filterSameBucket')}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={handleSaveMidFrame}>
          <Download className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
          <span>{t('menu:context.saveMidFrame')}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

const PREVIEW_MODE_ITEMS: ReadonlyArray<{
  id: StoryboardPreviewMode;
  icon: typeof ImageIcon;
}> = [
  { id: 'scrub', icon: Film },
  { id: 'midpoint', icon: ImageIcon },
  { id: 'start', icon: SkipForward },
];

export function StoryboardGrid(): React.JSX.Element {
  const { t } = useTranslation(['storyboard', 'common']);

  const analysis = useAnalysisStore((s) => s.analysis);
  const shots = useAnalysisStore((s) => s.shots);
  const metrics = useAnalysisStore((s) => s.metrics);
  const highlightedBucketId = useAnalysisStore((s) => s.highlightedBucketId);
  const setHighlightedBucketId = useAnalysisStore((s) => s.setHighlightedBucketId);

  const previewMode = usePrefsStore((s) => s.storyboardPreviewMode);
  const setPreviewMode = usePrefsStore((s) => s.setStoryboardPreviewMode);
  const density = usePrefsStore((s) => s.storyboardDensity);
  const setDensity = usePrefsStore((s) => s.setStoryboardDensity);
  const colorByDuration = usePrefsStore((s) => s.storyboardColorByDuration);
  const toggleColorByDuration = usePrefsStore((s) => s.toggleStoryboardColorByDuration);

  // Subscribe ONLY to derived active shot index integer, never raw currentTime
  const activeShotIndex = usePlaybackStore(
    React.useCallback(
      (s) => findShotAtTime(shots, s.currentTime)?.index ?? -1,
      [shots],
    ),
  );

  const histogram = React.useMemo(() => metrics?.histogram ?? [], [metrics]);

  const activeBucket = React.useMemo(() => {
    if (!highlightedBucketId) return null;
    return histogram.find((b) => b.id === highlightedBucketId) ?? null;
  }, [highlightedBucketId, histogram]);

  const visibleShots = React.useMemo(() => {
    if (!activeBucket) return shots;
    return shots.filter(
      (s) => s.durationSec >= activeBucket.minSec && s.durationSec < activeBucket.maxSec,
    );
  }, [shots, activeBucket]);

  const maxShotDuration = React.useMemo(() => {
    let max = metrics?.maxSl ?? 0;
    for (let i = 0; i < shots.length; i += 1) {
      if (shots[i].durationSec > max) max = shots[i].durationSec;
    }
    return Math.max(max, 0.1);
  }, [metrics?.maxSl, shots]);

  const gridTemplateColumns = React.useMemo(() => {
    if (density === 'compact') return 'repeat(auto-fill, minmax(156px, 1fr))';
    if (density === 'large') return 'repeat(auto-fill, minmax(276px, 1fr))';
    return 'repeat(auto-fill, minmax(212px, 1fr))';
  }, [density]);

  if (!analysis) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded-lg bg-surface-1 text-[13px] text-fg-3 select-none">
        {t('storyboard:empty')}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg bg-surface-1 text-fg-1 select-none">
      {/* Toolbar */}
      <div className="@container flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-line px-3">
        {/* Left: Preview Mode Icon Segmented Control + Active Filter Clear + Count */}
        <div className="flex min-w-0 items-center gap-2">
          <div
            role="group"
            aria-label={t('storyboard:previewMode.label')}
            className="inline-flex shrink-0 items-center rounded-md bg-surface-2 p-0.5"
          >
            {PREVIEW_MODE_ITEMS.map(({ id, icon: Icon }) => {
              const active = previewMode === id;
              const label = t(`storyboard:previewMode.${id}`);
              return (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={active}
                      onClick={() => setPreviewMode(id)}
                      className={cn(
                        'inline-flex h-[var(--control-sm)] w-[var(--control-sm)] items-center justify-center rounded-sm transition-colors cursor-pointer',
                        active
                          ? 'bg-surface-3 text-fg-1'
                          : 'text-fg-2 hover:text-fg-1',
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>

          {activeBucket && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setHighlightedBucketId(null)}
                  aria-label={t('storyboard:clearFilter')}
                  className="inline-flex h-[var(--control-sm)] min-w-0 items-center gap-1 rounded-sm bg-accent-soft px-2 text-[12px] font-medium text-accent transition-colors hover:bg-accent/20 cursor-pointer"
                >
                  <span className="truncate">
                    {t('storyboard:filterActive', {
                      label: activeBucket.label,
                      count: visibleShots.length,
                    })}
                  </span>
                  <X className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t('storyboard:clearFilter')}</TooltipContent>
            </Tooltip>
          )}

          {!activeBucket && (
            <span className="hidden shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-fg-3 @[340px]:inline">
              {t('storyboard:count', { count: shots.length })}
            </span>
          )}
        </div>

        {/* Right: Color by Duration Toggle + 3-Step Icon Density Segmented Control */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t('storyboard:colorByDuration')}
                aria-pressed={colorByDuration}
                onClick={() => toggleColorByDuration()}
                className={cn(
                  'inline-flex h-[var(--control-sm)] w-[var(--control-sm)] items-center justify-center rounded-sm transition-colors cursor-pointer',
                  colorByDuration
                    ? 'bg-accent-soft text-accent'
                    : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
                )}
              >
                <BarChartHorizontal className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t('storyboard:colorByDuration')}</TooltipContent>
          </Tooltip>

          <div
            role="group"
            aria-label={t('storyboard:density.label')}
            className="inline-flex shrink-0 items-center rounded-md bg-surface-2 p-0.5"
          >
            {(
              [
                { id: 'compact' as StoryboardDensity, icon: Grid3x3 },
                { id: 'normal' as StoryboardDensity, icon: Grid2x2 },
                { id: 'large' as StoryboardDensity, icon: Square },
              ] as const
            ).map(({ id, icon: DensityIcon }) => {
              const active = density === id;
              const label = t(`storyboard:density.${id}`);
              return (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={active}
                      onClick={() => setDensity(id)}
                      className={cn(
                        'inline-flex h-[var(--control-sm)] w-[var(--control-sm)] items-center justify-center rounded-sm transition-colors cursor-pointer',
                        active
                          ? 'bg-surface-3 text-fg-1'
                          : 'text-fg-2 hover:text-fg-1',
                      )}
                    >
                      <DensityIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-[var(--panel-pad)]">
        {visibleShots.length > 0 ? (
          <div className="grid gap-3.5" style={{ gridTemplateColumns }}>
            {visibleShots.map((shot) => (
              <ShotCard
                key={shot.index}
                shot={shot}
                totalShots={shots.length}
                maxShotDuration={maxShotDuration}
                analysis={analysis}
                histogram={histogram}
                mode={previewMode}
                colorByDuration={colorByDuration}
                isActive={activeShotIndex === shot.index}
                note={analysis.notes[String(shot.index)]}
              />
            ))}
          </div>
        ) : (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-3 text-center">
            <p className="text-[13px] text-fg-2">{t('storyboard:empty')}</p>
            {activeBucket && (
              <button
                type="button"
                onClick={() => setHighlightedBucketId(null)}
                className="rounded-sm bg-surface-2 px-3 py-1.5 text-[12px] font-medium text-fg-1 transition-colors hover:bg-surface-3 cursor-pointer"
              >
                {t('storyboard:clearFilter')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
