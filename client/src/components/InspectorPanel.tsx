import { runtimeCapabilities } from '@/lib/runtime';
import { LocalMediaControls } from '@/components/WebRuntime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, RotateCcw, X } from 'lucide-react';
import type { ShotSegment } from '@shared/types';
import { DEFAULT_CUT_CONFIG, formatDuration, formatTimecode } from '@shared/analytics';
import { cn, formatClockDuration, formatFps, formatNumber } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { findShotAtTime, usePlaybackStore } from '@/state/playbackStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CollapsibleSection } from '@/components/ui/collapsible-section';
import { inputBaseClass } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const PACING_WINDOWS = [5, 10, 15] as const;

interface CurrentShotSectionProps {
  shots: ShotSegment[];
  fps: number;
  notes: Record<string, string>;
}

/**
 * Isolated child component subscribing ONLY to the derived integer active shot index
 * so InspectorPanel never re-renders on every video playback frame.
 */
const CurrentShotSection = React.memo(function CurrentShotSection({
  shots,
  fps,
  notes,
}: CurrentShotSectionProps): React.JSX.Element {
  const { t } = useTranslation(['inspector', 'common']);

  const activeShotIndex = usePlaybackStore(
    React.useCallback(
      (s) => findShotAtTime(shots, s.currentTime)?.index ?? -1,
      [shots],
    ),
  );

  const shotDetailsCollapsed = usePrefsStore((s) => s.inspectorCollapsed.shotDetails);
  const setInspectorSectionCollapsed = usePrefsStore((s) => s.setInspectorSectionCollapsed);
  const setShotNote = useAnalysisStore((s) => s.setShotNote);
  const editingNoteShotIndex = useUIStore((s) => s.editingNoteShotIndex);
  const setEditingNoteShotIndex = useUIStore((s) => s.setEditingNoteShotIndex);

  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const activeShot = React.useMemo(
    () => (activeShotIndex > 0 ? (shots.find((s) => s.index === activeShotIndex) ?? null) : null),
    [shots, activeShotIndex],
  );

  React.useEffect(() => {
    if (editingNoteShotIndex !== null && activeShot && activeShot.index === editingNoteShotIndex) {
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
      setEditingNoteShotIndex(null);
    }
  }, [editingNoteShotIndex, activeShot, setEditingNoteShotIndex]);

  const safeFps = fps > 0 ? fps : 30;
  const activeNote = activeShot ? (notes[String(activeShot.index)] ?? '') : '';

  return (
    <section className="space-y-3 px-[var(--panel-pad)] py-[var(--section-py)]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-fg-1">
          {t('inspector:currentShot')}
        </h3>
        {activeShot && (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[12px] font-medium tabular-nums text-fg-2">
              #{String(activeShot.index).padStart(2, '0')}
            </span>
            {activeShot.isManualStart ? (
              <Badge variant="crimson">{t('inspector:manualTag')}</Badge>
            ) : activeShot.index === 1 ? (
              <Badge variant="neutral">{t('inspector:startTag')}</Badge>
            ) : (
              <Badge variant="neutral">{t('inspector:autoTag')}</Badge>
            )}
          </div>
        )}
      </div>

      {activeShot ? (
        <div className="space-y-3">
          {/* Primary Timecode & Duration (always visible) */}
          <div className="flex items-baseline justify-between gap-3 rounded-md bg-surface-2 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[12px] text-fg-3">{t('inspector:timeRange')}</div>
              <div className="mt-0.5 truncate font-mono text-[12px] tabular-nums text-fg-1">
                {formatTimecode(activeShot.startSec, safeFps)}
                <span className="mx-1 text-fg-3">→</span>
                {formatTimecode(activeShot.endSec, safeFps)}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[12px] text-fg-3">{t('inspector:duration')}</div>
              <div className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-fg-1">
                {formatDuration(activeShot.durationSec)}
              </div>
            </div>
          </div>

          {/* Shot Note */}
          <div className="space-y-1.5">
            <label
              htmlFor="cutscope-shot-note"
              className="block text-[12px] font-medium text-fg-2"
            >
              {t('inspector:noteLabel')}
            </label>
            <textarea
              id="cutscope-shot-note"
              ref={textareaRef}
              rows={3}
              value={activeNote}
              onChange={(e) => setShotNote(activeShot.index, e.target.value)}
              placeholder={t('inspector:notePlaceholder')}
              className={cn(
                inputBaseClass,
                'w-full resize-y bg-surface-2 px-2.5 py-2 text-[13px] leading-relaxed select-text',
              )}
            />
          </div>

          {/* Collapsible Frame & Confidence Details */}
          <CollapsibleSection
            title={t('inspector:shotDetails')}
            open={!shotDetailsCollapsed}
            onOpenChange={(open) => setInspectorSectionCollapsed('shotDetails', !open)}
          >
            <div className="space-y-2 rounded-md bg-surface-2 px-3 py-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:frameRange')}</span>
                <span className="font-mono tabular-nums text-fg-1">
                  {activeShot.startFrame} → {activeShot.endFrame}{' '}
                  <span className="text-fg-3">
                    ({t('common:units.frames', {
                      count: activeShot.endFrame - activeShot.startFrame + 1,
                    })})
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:confidence')}</span>
                <span className="font-mono tabular-nums text-fg-1">
                  {activeShot.isManualStart
                    ? t('inspector:manualTag')
                    : activeShot.index === 1
                      ? t('inspector:startTag')
                      : `${Math.round(activeShot.boundaryConfidence * 100)}%`}
                </span>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      ) : (
        <div className="rounded-md bg-surface-2 px-3 py-4 text-center text-[12px] text-fg-3">
          {t('inspector:emptySelection')}
        </div>
      )}
    </section>
  );
});

export function InspectorPanel(): React.JSX.Element {
  const { t, i18n } = useTranslation(['inspector', 'common', 'timeline']);

  const analysis = useAnalysisStore((s) => s.analysis);
  const shots = useAnalysisStore((s) => s.shots);
  const metrics = useAnalysisStore((s) => s.metrics);
  const highlightedBucketId = useAnalysisStore((s) => s.highlightedBucketId);
  const toggleHighlightedBucket = useAnalysisStore((s) => s.toggleHighlightedBucket);
  const updateConfig = useAnalysisStore((s) => s.updateConfig);
  const beginDocGesture = useAnalysisStore((s) => s.beginDocGesture);
  const endDocGesture = useAnalysisStore((s) => s.endDocGesture);
  const resetManualEdits = useAnalysisStore((s) => s.resetManualEdits);
  const resetConfig = useAnalysisStore((s) => s.resetConfig);

  const inspectorCollapsed = usePrefsStore((s) => s.inspectorCollapsed);
  const setInspectorSectionCollapsed = usePrefsStore((s) => s.setInspectorSectionCollapsed);

  const [copiedPath, setCopiedPath] = React.useState(false);

  const maxBucketRatio = React.useMemo(() => {
    if (!metrics) return 1;
    let max = 0;
    for (const bucket of metrics.histogram) {
      if (bucket.ratio > max) max = bucket.ratio;
    }
    return max > 0 ? max : 1;
  }, [metrics]);

  if (!analysis || !metrics) {
    return (
      <aside className="flex h-full flex-col overflow-hidden rounded-lg bg-surface-1 select-none">
        <div className="flex h-[var(--toolbar-h)] shrink-0 items-center border-b border-line px-[var(--panel-pad)]">
          <h2 className="text-[13px] font-semibold text-fg-1">{t('inspector:title')}</h2>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 text-center text-[13px] text-fg-3">
          {t('inspector:emptySelection')}
        </div>
      </aside>
    );
  }

  const addedCount = analysis.manualEdits.addedFrames.length;
  const removedCount = analysis.manualEdits.removedFrames.length;
  const hasManualEdits = addedCount > 0 || removedCount > 0;
  const hasNonDefaultConfig =
    Math.abs(analysis.config.threshold - DEFAULT_CUT_CONFIG.threshold) > 1e-4 ||
    Math.abs(analysis.config.minShotSec - DEFAULT_CUT_CONFIG.minShotSec) > 1e-4 ||
    Math.abs(analysis.config.pacingWindowSec - DEFAULT_CUT_CONFIG.pacingWindowSec) > 1e-4;

  const handleCopyPath = async () => {
    if (!analysis.videoPath) return;
    try {
      await navigator.clipboard.writeText(analysis.videoPath);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-lg bg-surface-1 select-none">
      {/* Header */}
      <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-b border-line px-[var(--panel-pad)]">
        <h2 className="text-[13px] font-semibold text-fg-1">{t('inspector:title')}</h2>
        <span className="font-mono text-[12px] tabular-nums text-fg-3">
          {formatClockDuration(analysis.durationSec)}
        </span>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="divide-y divide-line">
          {/* 1. Overview */}
          <section className="space-y-3 px-[var(--panel-pad)] py-[var(--section-py)] first:pt-3.5">
            <h3 className="text-[13px] font-semibold text-fg-1">
              {t('inspector:overview')}
            </h3>

            {/* 3 Hero KPIs — balanced 3-column row without heavy card borders */}
            <div className="grid grid-cols-3 gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="min-w-0">
                    <div className="font-mono text-[20px] font-semibold leading-tight tabular-nums text-fg-1">
                      {formatDuration(metrics.asl)}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">
                      ASL
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('inspector:aslFull')}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="min-w-0">
                    <div className="font-mono text-[20px] font-semibold leading-tight tabular-nums text-fg-1">
                      {metrics.cpm.toFixed(1)}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">
                      CPM
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('inspector:cpmFull')}</TooltipContent>
              </Tooltip>

              <div className="min-w-0">
                <div className="font-mono text-[20px] font-semibold leading-tight tabular-nums text-fg-1">
                  {formatNumber(metrics.shotCount, i18n.language)}
                </div>
                <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">
                  {t('inspector:shotCount')}
                </div>
              </div>
            </div>

            <CollapsibleSection
              title={t('inspector:moreStats')}
              open={!inspectorCollapsed.moreStats}
              onOpenChange={(open) => setInspectorSectionCollapsed('moreStats', !open)}
            >
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md bg-surface-2 px-3 py-2.5">
                <div>
                  <div className="text-[12px] text-fg-3">{t('inspector:median')}</div>
                  <div className="font-mono text-[13px] font-medium tabular-nums text-fg-1">
                    {formatDuration(metrics.medianSl)}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-fg-3">{t('inspector:stdDev')}</div>
                  <div className="font-mono text-[13px] font-medium tabular-nums text-fg-1">
                    {formatDuration(metrics.stdDevSl)}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-fg-3">{t('inspector:shortest')}</div>
                  <div className="font-mono text-[13px] font-medium tabular-nums text-fg-1">
                    {formatDuration(metrics.minSl)}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-fg-3">{t('inspector:longest')}</div>
                  <div className="font-mono text-[13px] font-medium tabular-nums text-fg-1">
                    {formatDuration(metrics.maxSl)}
                  </div>
                </div>
              </div>
            </CollapsibleSection>
          </section>

          {/* 2. Duration Distribution */}
          <section className="space-y-2.5 px-[var(--panel-pad)] py-[var(--section-py)]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-fg-1">
                {t('inspector:durationDistribution')}
              </h3>
              {highlightedBucketId && (
                <button
                  type="button"
                  onClick={() => toggleHighlightedBucket(highlightedBucketId)}
                  className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[12px] text-accent transition-colors hover:bg-accent-soft cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                  <span>{t('common:clear')}</span>
                </button>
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
                    onClick={() => toggleHighlightedBucket(bucket.id)}
                    className={cn(
                      'group flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-accent-soft' : 'hover:bg-surface-2',
                      isDimmed && 'opacity-45 hover:opacity-80',
                    )}
                  >
                    <span className="min-w-[52px] shrink-0 whitespace-nowrap font-mono text-[12px] tabular-nums text-fg-2">
                      {bucket.label}
                    </span>

                    <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-150',
                          isSelected
                            ? 'bg-accent'
                            : 'bg-fg-3/65 group-hover:bg-fg-2',
                        )}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>

                    <span className="shrink-0 whitespace-nowrap text-right font-mono text-[12px] tabular-nums">
                      <span className="text-fg-1">{bucket.count}</span>
                      <span className="ml-1 text-fg-3">{pctLabel}%</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Current Shot (performance-isolated child) */}
          <CurrentShotSection
            shots={shots}
            fps={analysis.fps}
            notes={analysis.notes}
          />

          {/* 4. Detection Parameters (collapsed by default) */}
          <section className="px-[var(--panel-pad)] py-[var(--section-py)]">
            <CollapsibleSection
              title={t('inspector:detectionParams')}
              open={!inspectorCollapsed.detectionParams}
              onOpenChange={(open) => setInspectorSectionCollapsed('detectionParams', !open)}
              indicator={hasNonDefaultConfig || hasManualEdits}
              indicatorLabel={t('inspector:modifiedIndicator')}
              contentClassName="space-y-4 pt-3"
            >
              {/* Threshold Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-fg-2">{t('inspector:threshold')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {analysis.config.threshold.toFixed(2)}
                  </span>
                </div>
                <Slider
                  min={0.1}
                  max={0.9}
                  step={0.01}
                  value={[analysis.config.threshold]}
                  onPointerDown={() =>
                    beginDocGesture({ labelKey: 'common:undoAction.threshold' })
                  }
                  onValueChange={([v]) => {
                    if (v !== undefined) {
                      updateConfig({ threshold: Number(v.toFixed(2)) });
                    }
                  }}
                  onValueCommit={() => endDocGesture()}
                  onPointerCancel={() => endDocGesture()}
                />
              </div>

              {/* Min Shot Length Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-fg-2">{t('inspector:minShot')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {analysis.config.minShotSec.toFixed(2)}
                    {t('common:units.secondsShort')}
                  </span>
                </div>
                <Slider
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={[analysis.config.minShotSec]}
                  onPointerDown={() =>
                    beginDocGesture({ labelKey: 'common:undoAction.minShot' })
                  }
                  onValueChange={([v]) => {
                    if (v !== undefined) {
                      updateConfig({ minShotSec: Number(v.toFixed(2)) });
                    }
                  }}
                  onValueCommit={() => endDocGesture()}
                  onPointerCancel={() => endDocGesture()}
                />
              </div>

              {/* Pacing Window Selector */}
              <div className="space-y-1.5">
                <div className="text-[12px] text-fg-2">{t('inspector:pacingWindow')}</div>
                <div className="grid grid-cols-3 gap-1 rounded-md bg-surface-2 p-1">
                  {PACING_WINDOWS.map((sec) => {
                    const active = Math.abs(analysis.config.pacingWindowSec - sec) < 0.01;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => updateConfig({ pacingWindowSec: sec })}
                        className={cn(
                          'h-[var(--control-sm)] rounded-sm font-mono text-[12px] tabular-nums transition-colors cursor-pointer',
                          active
                            ? 'bg-surface-3 font-medium text-fg-1'
                            : 'text-fg-2 hover:text-fg-1',
                        )}
                      >
                        {sec}
                        {t('common:units.secondsShort')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Manual Edits & Reset Actions */}
              <div className="space-y-2.5 rounded-md bg-surface-2 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="text-fg-2">{t('inspector:manualEditsSummary')}</span>
                  <span className="font-mono tabular-nums text-fg-3">
                    {t('inspector:manualEditsCount', {
                      added: addedCount,
                      removed: removedCount,
                    })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={!hasManualEdits}
                    onClick={() => resetManualEdits()}
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t('inspector:resetManualEdits')}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={!hasNonDefaultConfig}
                    onClick={() => resetConfig()}
                  >
                    <span>{t('inspector:resetConfig')}</span>
                  </Button>
                </div>
              </div>
            </CollapsibleSection>
          </section>

          {/* 5. Source File (collapsed by default) */}
          <section className="px-[var(--panel-pad)] py-[var(--section-py)] last:pb-5">
            <CollapsibleSection
              title={t('inspector:sourceFile')}
              open={!inspectorCollapsed.sourceFile}
              onOpenChange={(open) => setInspectorSectionCollapsed('sourceFile', !open)}
              contentClassName="pt-2.5"
            >
              <div className="space-y-2 rounded-md bg-surface-2 px-3 py-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fg-3">{t('inspector:resolution')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {analysis.width}×{analysis.height}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fg-3">{t('inspector:fps')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {formatFps(analysis.fps)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fg-3">{t('inspector:duration')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {formatClockDuration(analysis.durationSec)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fg-3">{t('inspector:frames')}</span>
                  <span className="font-mono tabular-nums text-fg-1">
                    {formatNumber(analysis.totalFrames, i18n.language)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fg-3">{t('inspector:audio')}</span>
                  <span className="text-fg-1">
                    {analysis.hasAudio ? t('inspector:hasAudio') : t('inspector:noAudio')}
                  </span>
                </div>
                {runtimeCapabilities.keepOfflineCopy && <LocalMediaControls id={analysis.id} />}
                {analysis.videoPath && (
                  <div className="space-y-1 border-t border-line pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-fg-3">{analysis.sourceType === 'browser-file' ? t('common:web.filename') : t('inspector:sourcePath')}</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => void handleCopyPath()}
                            aria-label={t('common:copy')}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                          >
                            {copiedPath ? (
                              <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                            ) : (
                              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          {copiedPath ? t('common:copied') : t('common:copy')}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="truncate font-mono text-[11px] text-fg-2 select-text">
                          {analysis.videoPath}
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[320px] break-all font-mono text-[11px]">
                        {analysis.videoPath}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            </CollapsibleSection>
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}
