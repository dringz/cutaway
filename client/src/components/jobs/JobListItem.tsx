import * as React from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Film, RotateCw, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isJobTerminal, useJobsStore, type JobItem } from '@/state/jobsStore';
import { useAnalysisStore } from '@/state/analysisStore';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LiveBarcode } from './LiveBarcode';

export interface JobListItemProps {
  job: JobItem;
  selected?: boolean;
  onSelect: (jobId: string) => void;
}

type JobsTFunction = TFunction<['jobs', 'errors', 'common']>;

export function formatJobEta(
  etaSec: number | undefined,
  t: JobsTFunction,
): string | null {
  if (etaSec === undefined || !Number.isFinite(etaSec) || etaSec <= 0) return null;
  const rounded = Math.max(1, Math.round(etaSec));
  if (rounded >= 60) {
    const minutes = Math.floor(rounded / 60);
    const seconds = rounded % 60;
    return t('jobs:etaMinutes', { minutes, seconds });
  }
  return t('jobs:eta', { seconds: rounded });
}

export function getJobErrorText(job: JobItem, t: JobsTFunction): string {
  if (job.errorCode) {
    const translated = t(`errors:${job.errorCode}` as 'errors:UNKNOWN', {
      defaultValue: '',
    });
    if (translated) return translated;
  }
  return job.error || t('jobs:stage.error');
}

export function formatJobStatusLine(job: JobItem, t: JobsTFunction): string {
  if (job.stage === 'queued') {
    if (job.queuePosition !== undefined && job.queuePosition > 0) {
      return t('jobs:queuedPosition', { position: job.queuePosition });
    }
    return t('jobs:stage.queued');
  }

  if (job.stage === 'error') {
    return getJobErrorText(job, t);
  }

  if (job.stage === 'cancelled') {
    return t('jobs:stage.cancelled');
  }

  if (job.stage === 'done') {
    return job.warningCode === 'WEB_ORIGINAL_COPY_QUOTA'
      ? t('jobs:originalCopyQuota') : t('jobs:stage.done');
  }

  const stageLabel = t(`jobs:stage.${job.stage}`);
  const parts: string[] = [stageLabel];

  if (job.stage === 'uploading') {
    parts.push(`${Math.max(0, Math.min(100, Math.round(job.progress)))}%`);
    return parts.join(' · ');
  }

  const cutsSoFar = job.preview?.cutsSoFar;
  if (cutsSoFar !== undefined && cutsSoFar > 0) {
    parts.push(t('jobs:cutsFound', { count: cutsSoFar }));
  }

  const eta = formatJobEta(job.etaSec, t);
  if (eta) {
    parts.push(eta);
  } else if (job.progress > 0 && job.progress < 100 && parts.length === 1) {
    parts.push(`${Math.round(job.progress)}%`);
  }

  return parts.join(' · ');
}

function JobThumb({
  coverUrl,
  title,
  stage,
}: {
  coverUrl?: string;
  title: string;
  stage: JobItem['stage'];
}): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  return (
    <div className="relative h-[45px] w-[80px] shrink-0 overflow-hidden rounded-sm bg-surface-2">
      {coverUrl && !failed ? (
        <img
          src={coverUrl}
          alt={title}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-fg-3">
          <Film className="h-4 w-4" strokeWidth={1.75} />
        </div>
      )}

      {stage === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-app/55 text-cut">
          <AlertCircle className="h-4 w-4" strokeWidth={1.75} />
        </div>
      )}
      {stage === 'done' && (
        <div className="absolute bottom-1 right-1 rounded-full bg-app/80 p-0.5 text-success">
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
        </div>
      )}
    </div>
  );
}

export const JobListItem = React.memo(function JobListItem({
  job,
  selected = false,
  onSelect,
}: JobListItemProps): React.JSX.Element {
  const { t } = useTranslation(['jobs', 'errors', 'common']);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const cancelJob = useJobsStore((s) => s.cancelJob);
  const dismissJob = useJobsStore((s) => s.dismissJob);
  const retryJob = useJobsStore((s) => s.retryJob);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);

  const terminal = isJobTerminal(job);
  const isImmediateCancel = job.stage === 'queued' || job.stage === 'uploading';
  const isRunning = !terminal && !isImmediateCancel;
  const canRetry =
    (job.stage === 'error' || job.stage === 'cancelled') &&
    Boolean(job.sourceFile || job.sourceLocalPath);

  const coverUrl = job.preview?.coverUrl || job.localCoverUrl;
  const statusLine = formatJobStatusLine(job, t);
  const clampedProgress = Math.max(0, Math.min(1, (job.progress || 0) / 100));
  const hasBarcode = Boolean(job.preview?.barcode && job.preview.barcode.length > 0);

  const handleClick = () => {
    if (job.stage === 'done' && job.analysisId) {
      void selectAnalysis(job.analysisId);
      return;
    }
    onSelect(job.jobId);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        (e.currentTarget as HTMLElement).blur();
        handleClick();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleClick();
        }
      }}
      className={cn(
        'group relative flex flex-col gap-2 rounded-md px-2.5 py-2 transition-colors cursor-pointer select-none',
        selected ? 'bg-accent-soft' : 'bg-surface-2/60 hover:bg-surface-2',
      )}
    >
      <div className="flex items-center gap-2.5">
        <JobThumb coverUrl={coverUrl} title={job.title} stage={job.stage} />

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[13px] font-medium leading-snug text-fg-1">
              {job.title}
            </span>

            {/* Hover actions */}
            <div
              className={cn(
                'flex shrink-0 items-center gap-0.5 transition-opacity',
                confirmOpen
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
              )}
              onClick={(e) => e.stopPropagation()}
            >
              {isRunning && (
                <Popover open={confirmOpen} onOpenChange={setConfirmOpen}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label={t('jobs:cancel')}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-cut cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="top">{t('jobs:cancel')}</TooltipContent>
                  </Tooltip>
                  <PopoverContent
                    align="end"
                    className="w-64 space-y-3 p-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="space-y-1">
                      <div className="text-[13px] font-semibold text-fg-1">
                        {t('jobs:cancelConfirmTitle')}
                      </div>
                      <p className="text-[12px] leading-relaxed text-fg-2">
                        {t('jobs:cancelConfirmDesc')}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setConfirmOpen(false)}
                      >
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
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('jobs:cancel')}
                      onClick={() => void cancelJob(job.jobId)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-cut cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{t('jobs:cancel')}</TooltipContent>
                </Tooltip>
              )}

              {canRetry && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('jobs:retry')}
                      onClick={() => void retryJob(job.jobId)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{t('jobs:retry')}</TooltipContent>
                </Tooltip>
              )}

              {terminal && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('jobs:dismiss')}
                      onClick={() => void dismissJob(job.jobId)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{t('jobs:dismiss')}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>

          <div
            title={job.warningCode ? statusLine : undefined}
            className={cn(
              'mt-0.5 truncate text-[12px] tabular-nums leading-snug',
              job.stage === 'error'
                ? 'text-cut'
                : job.warningCode
                  ? 'text-warning'
                  : job.stage === 'done'
                    ? 'text-success'
                    : 'text-fg-2',
            )}
          >
            {statusLine}
          </div>
        </div>
      </div>

      {/* Live developing Color Barcode or clean progress fill */}
      {hasBarcode ? (
        <LiveBarcode
          bins={job.preview?.barcode}
          progress={job.stage === 'done' ? 1 : Math.max(0.06, clampedProgress)}
          height={8}
        />
      ) : (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-200',
              job.stage === 'error'
                ? 'bg-cut'
                : job.stage === 'done'
                  ? 'bg-success'
                  : job.stage === 'cancelled'
                    ? 'bg-fg-3'
                    : job.stage === 'queued'
                      ? 'bg-accent/40 animate-pulse'
                      : 'bg-accent',
            )}
            style={{
              width:
                job.stage === 'queued'
                  ? '24%'
                  : `${Math.max(job.stage === 'error' ? 100 : 4, Math.round(clampedProgress * 100))}%`,
            }}
          />
        </div>
      )}
    </div>
  );
});
