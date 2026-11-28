import * as React from 'react';
import { RotateCcw, Scissors, SlidersHorizontal, StickyNote, X } from 'lucide-react';
import type { AnalysisDetail, ShotMetrics, ShotSegment } from '@shared/types';
import { DEFAULT_CUT_CONFIG, formatDuration, formatTimecode } from '@shared/analytics';
import { cn, formatClockDuration } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Slider } from '@/components/ui/slider';

export interface InspectorPanelProps {
  analysis: AnalysisDetail;
  metrics: ShotMetrics;
  activeShot: ShotSegment | null;
  highlightedBucketId: string | null;
  onToggleBucket: (bucketId: string) => void;
  onChangeThreshold: (threshold: number) => void;
  onChangeMinShotSec: (minShotSec: number) => void;
  onResetManualEdits: () => void;
  onResetDetectionConfig: () => void;
  onChangeShotNote: (shotIndex: number, note: string) => void;
}

export function InspectorPanel({
  analysis,
  metrics,
  activeShot,
  highlightedBucketId,
  onToggleBucket,
  onChangeThreshold,
  onChangeMinShotSec,
  onResetManualEdits,
  onResetDetectionConfig,
  onChangeShotNote,
}: InspectorPanelProps): React.JSX.Element {
  const maxBucketRatio = React.useMemo(() => {
    let max = 0;
    for (const bucket of metrics.histogram) {
      if (bucket.ratio > max) max = bucket.ratio;
    }
    return max > 0 ? max : 1;
  }, [metrics.histogram]);

  const addedCount = analysis.manualEdits.addedFrames.length;
  const removedCount = analysis.manualEdits.removedFrames.length;
  const hasManualEdits = addedCount > 0 || removedCount > 0;
  const isDefaultConfig =
    Math.abs(analysis.config.threshold - DEFAULT_CUT_CONFIG.threshold) < 1e-4 &&
    Math.abs(analysis.config.minShotSec - DEFAULT_CUT_CONFIG.minShotSec) < 1e-4;

  const activeNote = activeShot ? (analysis.notes[String(activeShot.index)] ?? '') : '';

  return (
    <aside className="flex h-full flex-col bg-[#161618] select-none">
      {/* Panel Header */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2A2A30] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
          Inspector
        </span>
        <span className="font-mono text-[10px] tabular-nums text-[#666670]">
          {formatClockDuration(analysis.durationSec)}
        </span>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="divide-y divide-[#2A2A30]">
          {/* Section 1: KPI Grid */}
          <section className="p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
                Pacing Metrics
              </span>
              <span className="font-mono text-[10px] tabular-nums text-[#666670]">
                σ {formatDuration(metrics.stdDevSl)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {/* Primary emphasized ASL tile */}
              <div className="rounded-[4px] border border-[#F59E0B]/30 bg-[#1E1E22] px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-[#F59E0B]/90">
                  ASL
                </div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold leading-tight tabular-nums text-[#ECECEF]">
                  {formatDuration(metrics.asl)}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-[#9A9AA4]">
                  Median SL
                </div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold leading-tight tabular-nums text-[#ECECEF]">
                  {formatDuration(metrics.medianSl)}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#666670]">
                  Cuts / Min
                </div>
                <div className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#ECECEF]">
                  {metrics.cpm.toFixed(1)}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#666670]">
                  Total Shots
                </div>
                <div className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#ECECEF]">
                  {metrics.shotCount}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#666670]">
                  Shortest
                </div>
                <div className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#ECECEF]">
                  {formatDuration(metrics.minSl)}
                </div>
              </div>

              <div className="rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#666670]">
                  Longest
                </div>
                <div className="mt-0.5 font-mono text-[13px] font-medium tabular-nums text-[#ECECEF]">
                  {formatDuration(metrics.maxSl)}
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Shot Length Distribution Histogram */}
          <section className="p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
                Shot Distribution
              </span>
              {highlightedBucketId ? (
                <button
                  type="button"
                  onClick={() => onToggleBucket(highlightedBucketId)}
                  className="inline-flex items-center gap-0.5 rounded-[3px] px-1 py-0.5 text-[10px] text-[#F59E0B] hover:bg-[#F59E0B]/10 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                  Clear filter
                </button>
              ) : (
                <span className="text-[10px] text-[#666670]">Click to filter</span>
              )}
            </div>

            <div className="space-y-1">
              {metrics.histogram.map((bucket) => {
                const isSelected = highlightedBucketId === bucket.id;
                const isDimmed = highlightedBucketId !== null && !isSelected;
                const widthPct =
                  bucket.count > 0 ? Math.max(4, (bucket.ratio / maxBucketRatio) * 100) : 0;
                const pctLabel = Math.round(bucket.ratio * 100);

                return (
                  <button
                    key={bucket.id}
                    type="button"
                    onClick={() => onToggleBucket(bucket.id)}
                    className={cn(
                      'group flex w-full items-center gap-2 rounded-[3px] px-1.5 py-1 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#F59E0B]/12 ring-1 ring-inset ring-[#F59E0B]/40'
                        : 'hover:bg-[#1E1E22]',
                      isDimmed && 'opacity-45 hover:opacity-80',
                    )}
                  >
                    <span className="w-[52px] shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-[#9A9AA4]">
                      {bucket.label}
                    </span>

                    <div className="relative h-3.5 flex-1 overflow-hidden rounded-[2px] bg-[#121215]">
                      <div
                        className={cn(
                          'h-full rounded-[2px] transition-all duration-150',
                          isSelected
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#52525C] group-hover:bg-[#71717E]',
                        )}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>

                    <span className="w-14 shrink-0 whitespace-nowrap text-right font-mono text-[10px] tabular-nums text-[#9A9AA4]">
                      <span className="text-[#ECECEF]">{bucket.count}</span>
                      <span className="text-[#666670]"> ({pctLabel}%)</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 3: TransNetV2 Live Cut Detection Controls */}
          <section className="space-y-3 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3 w-3 text-[#9A9AA4]" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
                  TransNetV2 Cuts
                </span>
              </div>
              {!isDefaultConfig && (
                <button
                  type="button"
                  onClick={onResetDetectionConfig}
                  className="text-[10px] text-[#9A9AA4] hover:text-[#ECECEF] cursor-pointer"
                >
                  Defaults
                </button>
              )}
            </div>

            {/* Cut Threshold */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-[#D4D4DC]">Cut Threshold</span>
                <span className="rounded-[3px] border border-[#2A2A30] bg-[#121215] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#ECECEF]">
                  {analysis.config.threshold.toFixed(2)}
                </span>
              </div>
              <Slider
                min={0.1}
                max={0.9}
                step={0.01}
                value={[analysis.config.threshold]}
                onValueChange={([v]) => {
                  if (v !== undefined) onChangeThreshold(Number(v.toFixed(2)));
                }}
              />
              <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#666670]">
                <span>0.10 Sensitive</span>
                <span>0.90 Strict</span>
              </div>
            </div>

            {/* Min Shot Length */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-[#D4D4DC]">Min Shot Length</span>
                <span className="rounded-[3px] border border-[#2A2A30] bg-[#121215] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#ECECEF]">
                  {analysis.config.minShotSec.toFixed(2)}s
                </span>
              </div>
              <Slider
                min={0.1}
                max={1.0}
                step={0.05}
                value={[analysis.config.minShotSec]}
                onValueChange={([v]) => {
                  if (v !== undefined) onChangeMinShotSec(Number(v.toFixed(2)));
                }}
              />
            </div>

            {/* Manual Edits Summary */}
            <div className="flex items-center justify-between rounded-[4px] border border-[#2A2A30] bg-[#121215] px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 text-[11px]">
                <Scissors className="h-3 w-3 text-[#666670]" />
                <span className="font-mono tabular-nums text-[#9A9AA4]">
                  <span className={addedCount > 0 ? 'text-[#4ADE80]' : 'text-[#666670]'}>
                    +{addedCount}
                  </span>
                  {' / '}
                  <span className={removedCount > 0 ? 'text-[#E87171]' : 'text-[#666670]'}>
                    -{removedCount}
                  </span>
                  <span className="ml-1 font-sans text-[#666670]">manual</span>
                </span>
              </div>

              <Button
                variant="ghost"
                size="xs"
                disabled={!hasManualEdits}
                onClick={onResetManualEdits}
                className="h-5 px-1.5 text-[10px]"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset Edits
              </Button>
            </div>
          </section>

          {/* Section 4: Active Shot Inspector */}
          <section className="space-y-2.5 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
                Active Shot
              </span>
              {activeShot && (
                <div className="flex items-center gap-1">
                  <Badge variant="amber" className="font-mono tabular-nums">
                    #{String(activeShot.index).padStart(2, '0')}
                  </Badge>
                  {activeShot.isManualStart ? (
                    <Badge variant="crimson">Manual</Badge>
                  ) : activeShot.index === 1 ? (
                    <Badge variant="neutral">Start</Badge>
                  ) : (
                    <Badge variant="neutral" className="font-mono tabular-nums">
                      {activeShot.boundaryConfidence.toFixed(2)}
                    </Badge>
                  )}
                </div>
              )}
            </div>

            {activeShot ? (
              <>
                <div className="grid grid-cols-2 gap-1.5 rounded-[4px] border border-[#2A2A30] bg-[#121215] p-2 font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="font-sans text-[10px] text-[#666670]">Timecode</div>
                    <div className="mt-0.5 text-[#ECECEF]">
                      {formatTimecode(activeShot.startSec, analysis.fps)}
                      <span className="text-[#666670]"> → </span>
                      {formatTimecode(activeShot.endSec, analysis.fps)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-[#666670]">Duration</div>
                    <div className="mt-0.5 text-[#F59E0B]">
                      {formatDuration(activeShot.durationSec)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-[#666670]">Frames</div>
                    <div className="mt-0.5 text-[#D4D4DC]">
                      {activeShot.startFrame} → {activeShot.endFrame}
                      <span className="ml-1 text-[#666670]">
                        ({activeShot.endFrame - activeShot.startFrame + 1}f)
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-[#666670]">Boundary</div>
                    <div className="mt-0.5 text-[#D4D4DC]">
                      {activeShot.isManualStart
                        ? 'Manual'
                        : activeShot.index === 1
                          ? 'Intro (0)'
                          : `Conf ${activeShot.boundaryConfidence.toFixed(2)}`}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="flex items-center gap-1 text-[11px] text-[#9A9AA4]">
                    <StickyNote className="h-3 w-3 text-[#666670]" />
                    <span>Shot Notes</span>
                  </label>
                  <textarea
                    rows={4}
                    value={activeNote}
                    onChange={(e) => onChangeShotNote(activeShot.index, e.target.value)}
                    placeholder="Annotate beat, camera move, SFX hit, or transition…"
                    className="w-full resize-y rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] p-2 text-[12px] leading-relaxed text-[#ECECEF] placeholder:text-[#666670] select-text focus:border-[#3B82F6] focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <div className="rounded-[4px] border border-[#2A2A30] bg-[#121215] px-3 py-4 text-center text-[11px] text-[#666670]">
                Select a shot on the timeline or storyboard to inspect details.
              </div>
            )}
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}
