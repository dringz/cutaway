import { getDesktopDownloadUrl, isStaticWeb } from '@/lib/runtime';
import { DesktopDownloadLink } from '@/components/WebRuntime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  Film,
  Info,
  Loader2,
  RotateCw,
  X,
} from 'lucide-react';
import { DEFAULT_CUT_CONFIG } from '@shared/analytics';
import { cn, formatClockDuration, formatFps } from '@/lib/utils';
import { isJobTerminal, useJobsStore, type JobStage } from '@/state/jobsStore';
import { useAnalysisStore } from '@/state/analysisStore';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LiveBarcode } from './LiveBarcode';
import { LiveSpikes } from './LiveSpikes';
import { formatJobEta, getJobErrorText } from './JobListItem';

export interface JobProgressViewProps {
  jobId: string;
}

const STEPPER_STAGES = [
  'probing',
  'decoding',
  'inference',
  'audio',
  'sprites',
  'saving',
] as const;

type StepperStage = (typeof STEPPER_STAGES)[number];

function getStepIndex(stage: JobStage): number {
  switch (stage) {
    case 'uploading':
    case 'queued':
      return -1;
    case 'probing':
    case 'model':
      return 0;
    case 'decoding':
      return 1;
    case 'inference':
      return 2;
    case 'audio':
      return 3;
    case 'sprites':
      return 4;
    case 'saving':
      return 5;
    case 'done':
      return STEPPER_STAGES.length;
    case 'error':
    case 'cancelled':
      return -2;
  }
}

function useAnimatedCounter(target: number): number {
  const [displayed, setDisplayed] = React.useState(target);
  const currentRef = React.useRef(target);

  React.useEffect(() => {
    const from = currentRef.current;
    if (from === target) return;

    const start = performance.now();
    const duration = 280;
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - ratio, 3);
      const next = Math.round(from + (target - from) * eased);
      currentRef.current = next;
      setDisplayed(next);
      if (ratio < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target]);

  return displayed;
}

export function JobProgressView({ jobId }: JobProgressViewProps): React.JSX.Element {
  const { t } = useTranslation(['jobs', 'errors', 'common']);
  const job = useJobsStore((s) => s.jobs[jobId]);
  const cancelJob = useJobsStore((s) => s.cancelJob);
  const dismissJob = useJobsStore((s) => s.dismissJob);
  const retryJob = useJobsStore((s) => s.retryJob);
  const setSelectedJobId = useAnalysisStore((s) => s.setSelectedJobId);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);

  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [coverFailed, setCoverFailed] = React.useState(false);

  const coverUrl = job?.preview?.coverUrl || job?.localCoverUrl;
  React.useEffect(() => {
    setCoverFailed(false);
  }, [coverUrl]);

  const cutsTarget = job?.preview?.cutsSoFar ?? 0;
  const animatedCuts = useAnimatedCounter(cutsTarget);

  if (!job) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-lg bg-surface-1 p-6 text-center select-none">
        <p className="text-[14px] text-fg-2">{t('jobs:emptyJobs')}</p>
        <Button variant="default" size="sm" onClick={() => setSelectedJobId(null)}>
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          <span>{t('jobs:backToWorkspace')}</span>
        </Button>
      </div>
    );
  }

  const terminal = isJobTerminal(job);
  const isImmediateCancel = job.stage === 'queued' || job.stage === 'uploading';
  const isRunning = !terminal && !isImmediateCancel;
  const canRetry =
    (job.stage === 'error' || job.stage === 'cancelled') &&
    Boolean(job.sourceFile || job.sourceLocalPath);

  const progressPct = Math.max(0, Math.min(100, Math.round(job.progress || 0)));
  const etaText = formatJobEta(job.etaSec, t);
  const activeStepIdx = getStepIndex(job.stage);

  const specs: string[] = [];
  if (job.preview?.width && job.preview?.height) {
    specs.push(`${job.preview.width}×${job.preview.height}`);
  }
  if (job.preview?.fps) {
    specs.push(formatFps(job.preview.fps));
  }
  if (job.preview?.durationSec) {
    specs.push(formatClockDuration(job.preview.durationSec));
  }

  // Estimate barcode & spikes progress smoothly
  const barcodeProgress =
    job.stage === 'done' || activeStepIdx > 1
      ? 1
      : job.stage === 'decoding'
        ? Math.max(0.08, Math.min(1, (job.progress - 10) / 30))
        : Math.max(0.04, progressPct / 100);

  const spikesProgress =
    job.stage === 'done' || activeStepIdx > 2
      ? 1
      : job.stage === 'inference'
        ? Math.max(0.05, Math.min(1, (job.progress - 40) / 38))
        : 0;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg bg-surface-1 select-none">
      <div className="flex flex-1 min-h-0 items-center justify-center overflow-y-auto p-6">
        <div className="w-full max-w-[740px] space-y-5 rounded-lg border border-line bg-surface-2/40 p-6">
          {/* Compact Header: Thumbnail + Title + Specs + Live Animated Cut Counter */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="relative h-[54px] w-[96px] shrink-0 overflow-hidden rounded-md bg-surface-2 ring-1 ring-line">
                {coverUrl && !coverFailed ? (
                  <img
                    src={coverUrl}
                    alt={job.title}
                    onError={() => setCoverFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-fg-3">
                    <Film className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-semibold leading-snug text-fg-1">
                  {job.title}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-fg-2">
                  <span>{t('jobs:livePreviewTitle')}</span>
                  {specs.length > 0 && (
                    <span className="font-mono tabular-nums text-fg-3">
                      {specs.join(' · ')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Live Animated Cut Counter */}
            <div className="flex shrink-0 flex-col items-end">
              <div className="font-mono text-[24px] font-semibold leading-none tabular-nums text-fg-1">
                {animatedCuts}
              </div>
              <div className="mt-1 text-[12px] text-fg-2">
                {t('jobs:cutsFound', { count: animatedCuts })}
              </div>
            </div>
          </div>

          {/* Live Visualizations Block */}
          <div className="space-y-4">
            {/* Live Color Barcode */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-fg-2">{t('jobs:liveBarcodeLabel')}</span>
                <span className="font-mono tabular-nums text-fg-3">
                  {job.preview?.barcode?.length ? `${job.preview.barcode.length}` : '—'}
                </span>
              </div>
              <LiveBarcode
                bins={job.preview?.barcode}
                progress={barcodeProgress}
                height={44}
                className="rounded-md"
              />
            </div>

            {/* Live Detection Confidence Spikes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-fg-2">{t('jobs:liveSpikesLabel')}</span>
                <span className="font-mono tabular-nums text-fg-3">
                  {DEFAULT_CUT_CONFIG.threshold.toFixed(2)}
                </span>
              </div>
              <LiveSpikes
                spikes={job.preview?.spikes}
                progress={spikesProgress}
                threshold={DEFAULT_CUT_CONFIG.threshold}
                height={144}
              />
            </div>
          </div>

          {/* Error / Done inline callouts */}
          {job.stage === 'error' && (
            <div className="flex items-start gap-3 rounded-md bg-cut/10 px-4 py-3 text-[13px] text-cut">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <div className="min-w-0 flex-1 break-words">
                <div>{getJobErrorText(job, t)}</div>
                {isStaticWeb && job.errorCode === 'WEB_UNSUPPORTED_CODEC' && (
                  <div className="mt-1.5">
                    <DesktopDownloadLink />
                  </div>
                )}
              </div>
            </div>
          )}

          {job.stage === 'done' && job.analysisId && (
            <div className="flex items-center gap-2 rounded-md bg-success/10 px-4 py-2.5 text-[13px] font-medium text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>{t('jobs:stage.done')}</span>
            </div>
          )}

          {job.warningCode === 'WEB_ORIGINAL_COPY_QUOTA' && (
            <div role="status" className="flex items-start gap-3 rounded-md bg-warning/10 px-4 py-3 text-[13px] text-warning">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>{t('jobs:originalCopyQuota')}</span>
            </div>
          )}

          {/* Stage Stepper (6 steps) & Status Line */}
          <div className="space-y-3">
            <div className="grid grid-cols-6 gap-2">
              {STEPPER_STAGES.map((step: StepperStage, idx: number) => {
                const isComplete = activeStepIdx > idx || job.stage === 'done';
                const isCurrent = activeStepIdx === idx && !terminal;

                return (
                  <div key={step} className="space-y-1.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-300',
                          isComplete
                            ? 'w-full bg-accent'
                            : isCurrent
                              ? 'w-2/3 bg-accent animate-pulse'
                              : 'w-0 bg-transparent',
                        )}
                      />
                    </div>
                    <div className="flex items-center gap-1 text-[12px]">
                      {isComplete ? (
                        <Check className="h-3 w-3 shrink-0 text-accent" strokeWidth={2} />
                      ) : isCurrent ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" strokeWidth={2} />
                      ) : null}
                      <span
                        className={cn(
                          'truncate',
                          isComplete || isCurrent ? 'font-medium text-fg-1' : 'text-fg-3',
                        )}
                      >
                        {t(`jobs:stageSteps.${step}`)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <span className="font-medium text-fg-1">
                {job.stage === 'queued' && job.queuePosition
                  ? t('jobs:queuedPosition', { position: job.queuePosition })
                  : t(`jobs:stage.${job.stage}`)}
              </span>
              <span className="font-mono tabular-nums text-fg-2">{progressPct}%</span>
              {etaText && !terminal && (
                <span className="text-[12px] tabular-nums text-fg-3">{etaText}</span>
              )}
            </div>

            {isStaticWeb && (job.stage === 'decoding' || job.stage === 'inference') && (
              <div className="flex items-start gap-2.5 rounded-md border border-line bg-surface-2/50 px-3.5 py-2.5 text-[12px] leading-relaxed text-fg-2">
                <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                <div className="min-w-0 flex-1">
                  <span>
                    {getDesktopDownloadUrl()
                      ? t('jobs:browserSlowNoticeWithDesktop')
                      : t('jobs:browserSlowNotice')}
                  </span>
                  {getDesktopDownloadUrl() && (
                    <span className="ml-1.5 inline-flex align-baseline">
                      <DesktopDownloadLink />
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Unified Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedJobId(null)}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
              <span>{t('jobs:backToWorkspace')}</span>
            </Button>

            <div className="flex shrink-0 items-center gap-2">
              {isRunning && (
                <Popover open={confirmOpen} onOpenChange={setConfirmOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <X className="h-4 w-4" strokeWidth={1.75} />
                      <span>{t('jobs:cancel')}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64 space-y-3 p-3">
                    <div className="space-y-1">
                      <div className="text-[13px] font-semibold text-fg-1">
                        {t('jobs:cancelConfirmTitle')}
                      </div>
                      <p className="text-[12px] leading-relaxed text-fg-2">
                        {t('jobs:cancelConfirmDesc')}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="ghost" size="xs" onClick={() => setConfirmOpen(false)}>
                        {t('jobs:keepRunning')}
                      </Button>
                      <Button
                        variant="danger"
                        size="xs"
                        onClick={() => {
                          setConfirmOpen(false);
                          void cancelJob(job.jobId);
                        }}
                      >
                        {t('jobs:confirmCancel')}
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              )}

              {isImmediateCancel && (
                <Button variant="ghost" size="sm" onClick={() => void cancelJob(job.jobId)}>
                  <X className="h-4 w-4" strokeWidth={1.75} />
                  <span>{t('jobs:cancel')}</span>
                </Button>
              )}

              {canRetry && (
                <Button variant="default" size="sm" onClick={() => void retryJob(job.jobId)}>
                  <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('jobs:retry')}</span>
                </Button>
              )}

              {terminal && (
                <Button variant="ghost" size="sm" onClick={() => void dismissJob(job.jobId)}>
                  <span>{t('jobs:dismiss')}</span>
                </Button>
              )}

              {job.stage === 'done' && job.analysisId && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (job.analysisId) {
                      void selectAnalysis(job.analysisId);
                    }
                  }}
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('jobs:openResult')}</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
