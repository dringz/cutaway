import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import { Columns3, Film, MessageSquareText, X } from 'lucide-react';
import type { AnalysisDetail, ShotSegment } from '@shared/types';
import { computeShotMetrics, formatDuration, formatTimecode } from '@shared/analytics';
import { getShotSampleTimestamps, getSpriteFrameResponsiveStyle } from '../lib/sprite';

export interface StoryboardGridProps {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
  activeShotIndex: number | null;
  highlightedBucketId: string | null;
  onClearBucketFilter: () => void;
  onSelectShot: (shot: ShotSegment, autoPlay?: boolean) => void;
  onHoverTime?: (timeSec: number | null) => void;
}

type PreviewMode = 'scrub' | 'triframe';
type CardDensity = 'compact' | 'standard' | 'large';

const SCRUB_SAMPLE_COUNT = 7;

function getPacingDotStyle(durationSec: number): { color: string; title: string } {
  if (durationSec < 1.0) {
    return { color: '#F59E0B', title: 'Rapid cut (<1.0s)' };
  }
  if (durationSec > 3.5) {
    return { color: '#64748B', title: 'Long shot (>3.5s)' };
  }
  return { color: '#A1A1AA', title: 'Standard shot (1.0–3.5s)' };
}

interface ShotCardProps {
  shot: ShotSegment;
  analysis: AnalysisDetail;
  mode: PreviewMode;
  isActive: boolean;
  note?: string;
  onSelectShot: (shot: ShotSegment, autoPlay?: boolean) => void;
  onHoverTime?: (timeSec: number | null) => void;
}

function ShotCard({
  shot,
  analysis,
  mode,
  isActive,
  note,
  onSelectShot,
  onHoverTime,
}: ShotCardProps): React.JSX.Element {
  const [scrubStep, setScrubStep] = useState<number | null>(null);
  const [scrubProgress, setScrubProgress] = useState(0.5);

  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const pacingDot = getPacingDotStyle(shot.durationSec);

  const scrubTimestamps = useMemo(
    () => getShotSampleTimestamps(shot, SCRUB_SAMPLE_COUNT),
    [shot],
  );
  const triTimestamps = useMemo(() => getShotSampleTimestamps(shot, 3), [shot]);

  const restingTime = (shot.startSec + shot.endSec) / 2;
  const displayedTime = scrubStep !== null ? scrubTimestamps[scrubStep] : restingTime;

  const handleScrubMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const idx = Math.min(SCRUB_SAMPLE_COUNT - 1, Math.floor(ratio * SCRUB_SAMPLE_COUNT));
      setScrubProgress(ratio);
      setScrubStep(idx);
      onHoverTime?.(scrubTimestamps[idx]);
    },
    [onHoverTime, scrubTimestamps],
  );

  const handleScrubLeave = useCallback(() => {
    setScrubStep(null);
    setScrubProgress(0.5);
    onHoverTime?.(null);
  }, [onHoverTime]);

  const indexLabel = `#${String(shot.index).padStart(2, '0')}`;
  const hasNote = Boolean(note && note.trim().length > 0);

  return (
    <div
      onClick={() => onSelectShot(shot, false)}
      onDoubleClick={() => onSelectShot(shot, true)}
      className={`group relative flex flex-col rounded border bg-[#161618] overflow-hidden cursor-pointer transition-colors ${
        isActive
          ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/60'
          : 'border-[#2A2A30] hover:border-[#383840] hover:bg-[#1E1E22]'
      }`}
    >
      {/* Visual Preview Area */}
      {mode === 'scrub' ? (
        <div
          onMouseMove={handleScrubMove}
          onMouseLeave={handleScrubLeave}
          className="relative aspect-video w-full overflow-hidden bg-[#0E0E10]"
          style={getSpriteFrameResponsiveStyle(displayedTime, analysis.sprite)}
        >
          {/* Top-left: Index + Manual badge */}
          <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1">
            <span className="rounded bg-[#0A0A0C]/80 border border-[#2A2A30]/80 px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-medium text-[#ECECEF] leading-none">
              {indexLabel}
            </span>
            {shot.isManualStart && (
              <span
                title="Manual cut"
                className="rounded bg-[#DC4C4C]/25 border border-[#DC4C4C]/50 px-1 py-0.5 text-[9px] font-mono font-semibold text-[#FCA5A5] leading-none"
              >
                M
              </span>
            )}
          </div>

          {/* Top-right: Duration badge with pacing dot */}
          <div
            title={pacingDot.title}
            className="pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1 rounded bg-[#0A0A0C]/80 border border-[#2A2A30]/80 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#ECECEF] leading-none"
          >
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: pacingDot.color }}
            />
            <span>{formatDuration(shot.durationSec)}</span>
          </div>

          {/* Hover Scrub Timestamp Pill & Progress Hairline */}
          {scrubStep !== null && (
            <>
              <div className="pointer-events-none absolute bottom-2 left-1.5 flex items-center gap-1.5 rounded bg-[#0A0A0C]/85 border border-[#383840] px-1.5 py-0.5 text-[10px] font-mono tabular-nums leading-none">
                <span className="text-[#F59E0B]">{formatTimecode(displayedTime, safeFps)}</span>
                <span className="text-[#666670]">
                  {scrubStep + 1}/{SCRUB_SAMPLE_COUNT}
                </span>
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#0A0A0C]/80">
                <div
                  className="h-full bg-[#F59E0B]"
                  style={{ width: `${Math.round(scrubProgress * 100)}%` }}
                />
                {/* 7 subtle segment dividers */}
                <div className="absolute inset-0 flex justify-between px-[14.28%]">
                  {Array.from({ length: SCRUB_SAMPLE_COUNT - 2 }).map((_, i) => (
                    <span key={i} className="h-full w-px bg-[#0A0A0C]/60" />
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Tri-Frame Strip Mode: Start (12%) / Mid (50%) / End (88%) */
        <div className="relative grid grid-cols-3 gap-px bg-[#0A0A0C] w-full">
          {triTimestamps.map((ts, idx) => {
            const label = idx === 0 ? 'IN' : idx === 1 ? 'MID' : 'OUT';
            return (
              <div
                key={idx}
                onMouseEnter={() => onHoverTime?.(ts)}
                onMouseLeave={() => onHoverTime?.(null)}
                className="relative aspect-video w-full overflow-hidden bg-[#0E0E10]"
                style={getSpriteFrameResponsiveStyle(ts, analysis.sprite)}
              >
                <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-[#0A0A0C]/75 px-1 py-0.5 text-[8px] font-mono uppercase text-[#9A9AA4] opacity-0 group-hover:opacity-100 transition-opacity leading-none">
                  {label}
                </span>
              </div>
            );
          })}

          {/* Top-left overlay on strip */}
          <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1">
            <span className="rounded bg-[#0A0A0C]/85 border border-[#2A2A30]/80 px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-medium text-[#ECECEF] leading-none">
              {indexLabel}
            </span>
            {shot.isManualStart && (
              <span
                title="Manual cut"
                className="rounded bg-[#DC4C4C]/25 border border-[#DC4C4C]/50 px-1 py-0.5 text-[9px] font-mono font-semibold text-[#FCA5A5] leading-none"
              >
                M
              </span>
            )}
          </div>

          {/* Top-right duration badge on strip */}
          <div
            title={pacingDot.title}
            className="pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1 rounded bg-[#0A0A0C]/85 border border-[#2A2A30]/80 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#ECECEF] leading-none"
          >
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: pacingDot.color }}
            />
            <span>{formatDuration(shot.durationSec)}</span>
          </div>
        </div>
      )}

      {/* Compact Card Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[#2A2A30] bg-[#161618] px-2 py-1.5">
        <span className="truncate font-mono tabular-nums text-[10px] text-[#9A9AA4]">
          {formatTimecode(shot.startSec, safeFps)}
          <span className="mx-1 text-[#666670]">–</span>
          {formatTimecode(shot.endSec, safeFps)}
        </span>

        {hasNote && (
          <span
            title={note}
            className="flex shrink-0 items-center text-[#F59E0B]"
            aria-label="Shot has note"
          >
            <MessageSquareText className="h-3 w-3" />
          </span>
        )}
      </div>
    </div>
  );
}

export function StoryboardGrid({
  analysis,
  shots,
  activeShotIndex,
  highlightedBucketId,
  onClearBucketFilter,
  onSelectShot,
  onHoverTime,
}: StoryboardGridProps): React.JSX.Element {
  const [previewMode, setPreviewMode] = useState<PreviewMode>('scrub');
  const [density, setDensity] = useState<CardDensity>('standard');

  const safeDuration = analysis.durationSec > 0 ? analysis.durationSec : 1;

  const activeBucket = useMemo(() => {
    if (!highlightedBucketId) return null;
    const metrics = computeShotMetrics(shots, safeDuration);
    return metrics.histogram.find((b) => b.id === highlightedBucketId) ?? null;
  }, [highlightedBucketId, shots, safeDuration]);

  const visibleShots = useMemo(() => {
    if (!activeBucket) return shots;
    return shots.filter(
      (s) => s.durationSec >= activeBucket.minSec && s.durationSec < activeBucket.maxSec,
    );
  }, [shots, activeBucket]);

  const gridTemplateColumns = useMemo(() => {
    if (previewMode === 'triframe') {
      if (density === 'compact') return 'repeat(auto-fill, minmax(300px, 1fr))';
      if (density === 'large') return 'repeat(auto-fill, minmax(480px, 1fr))';
      return 'repeat(auto-fill, minmax(380px, 1fr))';
    }
    if (density === 'compact') return 'repeat(auto-fill, minmax(156px, 1fr))';
    if (density === 'large') return 'repeat(auto-fill, minmax(260px, 1fr))';
    return 'repeat(auto-fill, minmax(204px, 1fr))';
  }, [previewMode, density]);

  return (
    <div className="@container flex h-full w-full flex-col bg-[#0E0E10] text-[#ECECEF] select-none overflow-hidden">
      {/* Compact 34px Storyboard Toolbar */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 bg-[#161618] border-b border-[#2A2A30] px-2 overflow-hidden">
        {/* Left: Preview Mode Toggle + Filter Chip + Shot Count */}
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex items-center shrink-0 rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
            <button
              type="button"
              onClick={() => setPreviewMode('scrub')}
              title="Move cursor across any card to scrub 7 frames inside the shot"
              className={`flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 text-[10px] @[600px]:px-2 @[600px]:text-[11px] leading-none transition-colors cursor-pointer ${
                previewMode === 'scrub'
                  ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                  : 'text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              <Film className="h-3 w-3 shrink-0" />
              <span>
                Scrub<span className="hidden @[600px]:inline"> Card</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('triframe')}
              title="Display Start / Mid / End frames side-by-side per shot"
              className={`flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 text-[10px] @[600px]:px-2 @[600px]:text-[11px] leading-none transition-colors cursor-pointer ${
                previewMode === 'triframe'
                  ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                  : 'text-[#666670] hover:text-[#9A9AA4]'
              }`}
            >
              <Columns3 className="h-3 w-3 shrink-0" />
              <span>
                Tri-Frame<span className="hidden @[600px]:inline"> Strip</span>
              </span>
            </button>
          </div>

          {/* Active Duration Bucket Filter Chip */}
          {activeBucket && (
            <button
              type="button"
              onClick={onClearBucketFilter}
              title="Clear duration bucket filter"
              className="flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#3B82F6]/50 bg-[#3B82F6]/15 px-1.5 text-[10px] font-mono tabular-nums text-[#93C5FD] hover:bg-[#3B82F6]/25 transition-colors cursor-pointer"
            >
              <span>{activeBucket.label}</span>
              <X className="h-3 w-3 shrink-0" />
            </button>
          )}

          {/* Shot Count Summary */}
          <span className="shrink-0 whitespace-nowrap text-[10px] @[600px]:text-[11px] font-mono tabular-nums text-[#666670]">
            {activeBucket
              ? `${visibleShots.length}/${shots.length}`
              : `${shots.length} shots`}
          </span>
        </div>

        {/* Right: Helper Hint (wide container only) + Density Selector */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden @[680px]:inline whitespace-nowrap text-[10px] text-[#666670]">
            {previewMode === 'scrub' ? 'Hover card to scrub · ' : ''}Dbl-click to play
          </span>
          <div className="flex items-center shrink-0 rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
            {(
              [
                { id: 'compact', label: 'Compact' },
                { id: 'standard', label: 'Standard' },
                { id: 'large', label: 'Large' },
              ] as const
            ).map(({ id, label }) => {
              const active = density === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDensity(id)}
                  className={`h-5 shrink-0 whitespace-nowrap rounded-[3px] px-1.5 text-[10px] leading-none transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                      : 'text-[#666670] hover:text-[#9A9AA4]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Storyboard Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {visibleShots.length > 0 ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns }}>
            {visibleShots.map((shot) => (
              <ShotCard
                key={shot.index}
                shot={shot}
                analysis={analysis}
                mode={previewMode}
                isActive={activeShotIndex === shot.index}
                note={analysis.notes[String(shot.index)]}
                onSelectShot={onSelectShot}
                onHoverTime={onHoverTime}
              />
            ))}
          </div>
        ) : (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center">
            <p className="text-xs text-[#9A9AA4]">
              {activeBucket
                ? `No shots in the ${activeBucket.label} duration range.`
                : 'No shots detected.'}
            </p>
            {activeBucket && (
              <button
                type="button"
                onClick={onClearBucketFilter}
                className="rounded border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-1 text-[11px] text-[#ECECEF] hover:bg-[#27272C] transition-colors cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
