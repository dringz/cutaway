import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, AlertCircle, CheckCircle2, RotateCw, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isJobActive, isJobTerminal, useJobsStore, type JobItem } from '@/state/jobsStore';
import { useAnalysisStore } from '@/state/analysisStore';
import { useUIStore } from '@/state/uiStore';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LiveBarcode } from './LiveBarcode';
import { formatJobStatusLine } from './JobListItem';

export interface JobsIndicatorProps {
  variant?: 'topbar' | 'rail';
}

function ProgressRing({ progress }: { progress: number }): React.JSX.Element {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0.05, Math.min(1, progress));
  const dashOffset = circumference * (1 - clamped);

  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className="-rotate-90 shrink-0">
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-chrome-active"
      />
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        className="text-accent transition-[stroke-dashoffset] duration-200"
      />
    </svg>
  );
}

export function JobsIndicator({ variant = 'rail' }: JobsIndicatorProps): React.JSX.Element | null {
  const { t } = useTranslation(['jobs', 'errors', 'common']);
  const jobsMap = useJobsStore((s) => s.jobs);
  const order = useJobsStore((s) => s.order);
  const cancelJob = useJobsStore((s) => s.cancelJob);
  const dismissJob = useJobsStore((s) => s.dismissJob);
  const retryJob = useJobsStore((s) => s.retryJob);
  const clearFinishedJobs = useJobsStore((s) => s.clearFinishedJobs);

  const newlyCompletedIds = useAnalysisStore((s) => s.newlyCompletedIds);
  const setSelectedJobId = useAnalysisStore((s) => s.setSelectedJobId);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);
  const setActivePage = useUIStore((s) => s.setActivePage);

  const [open, setOpen] = React.useState(false);
  const [confirmCancelId, setConfirmCancelId] = React.useState<string | null>(null);

  const allJobs = React.useMemo<JobItem[]>(() => {
    const items: JobItem[] = [];
    for (const id of order) {
      const job = jobsMap[id];
      if (job) items.push(job);
    }
    return items;
  }, [jobsMap, order]);

  const activeJobs = React.useMemo(() => allJobs.filter(isJobActive), [allJobs]);
  const finishedJobs = React.useMemo(() => allJobs.filter(isJobTerminal), [allJobs]);

  const isRail = variant === 'rail';

  if (!isRail && allJobs.length === 0) {
    return null;
  }

  const avgProgress =
    activeJobs.length > 0
      ? activeJobs.reduce((sum, j) => sum + Math.max(0, Math.min(100, j.progress || 0)), 0) /
        (activeJobs.length * 100)
      : 1;

  const hasErrors = finishedJobs.some((j) => j.stage === 'error');
  const hasNewBadge = newlyCompletedIds.length > 0;

  const handleOpenJob = (job: JobItem) => {
    setOpen(false);
    setConfirmCancelId(null);
    setActivePage('workspace');
    if (job.stage === 'done' && job.analysisId) {
      void selectAnalysis(job.analysisId);
      return;
    }
    setSelectedJobId(job.jobId);
  };

  const triggerButton = isRail ? (
    <Tooltip open={open ? false : undefined}>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t('jobs:indicatorTitle')}
            className={cn(
              'relative inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer select-none',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              open
                ? 'bg-chrome-active text-fg-1'
                : activeJobs.length > 0
                  ? 'text-fg-1 hover:bg-chrome-hover'
                  : 'text-fg-3 hover:bg-chrome-hover hover:text-fg-1',
            )}
          >
            {activeJobs.length > 0 ? (
              <>
                <ProgressRing progress={avgProgress} />
                <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-semibold leading-none text-white tabular-nums ring-2 ring-app">
                  {activeJobs.length}
                </span>
              </>
            ) : (
              <>
                <Activity
                  className={cn(
                    'h-[17px] w-[17px]',
                    hasErrors ? 'text-cut' : finishedJobs.length > 0 ? 'text-fg-2' : undefined,
                  )}
                  strokeWidth={1.75}
                />
                {hasErrors ? (
                  <span className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-cut ring-2 ring-app" />
                ) : hasNewBadge ? (
                  <span className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-app" />
                ) : finishedJobs.length > 0 ? (
                  <span className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-success ring-2 ring-app" />
                ) : null}
              </>
            )}
          </button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        <span>{t('jobs:indicatorTitle')}</span>
        {activeJobs.length > 0 && (
          <span className="ml-2 font-mono text-[11px] text-fg-3">
            {t('jobs:activeCount', { count: activeJobs.length })}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  ) : (
    <Tooltip open={open ? false : undefined}>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t('jobs:indicatorTitle')}
            className={cn(
              'relative inline-flex h-[var(--control-sm)] items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium transition-colors cursor-pointer select-none',
              'bg-surface-2 text-fg-1 hover:bg-surface-3',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
            )}
          >
            {activeJobs.length > 0 ? (
              <>
                <ProgressRing progress={avgProgress} />
                <span className="font-mono tabular-nums">{activeJobs.length}</span>
              </>
            ) : hasErrors ? (
              <>
                <AlertCircle className="h-4 w-4 text-cut" strokeWidth={1.75} />
                <span className="font-mono tabular-nums text-fg-2">{allJobs.length}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-success" strokeWidth={1.75} />
                <span className="font-mono tabular-nums text-fg-2">{allJobs.length}</span>
              </>
            )}

            {hasNewBadge && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-accent ring-2 ring-surface-1" />
            )}
          </button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="bottom">{t('jobs:indicatorTitle')}</TooltipContent>
    </Tooltip>
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConfirmCancelId(null);
      }}
    >
      {triggerButton}

      <PopoverContent
        side={isRail ? 'right' : 'bottom'}
        align="end"
        sideOffset={isRail ? 10 : 6}
        className="w-[340px] p-0 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-fg-1">
              {t('jobs:indicatorTitle')}
            </span>
            {activeJobs.length > 0 && (
              <span className="text-[12px] text-fg-3">
                {t('jobs:activeCount', { count: activeJobs.length })}
              </span>
            )}
          </div>

          {finishedJobs.length > 0 && (
            <button
              type="button"
              onClick={() => void clearFinishedJobs()}
              className="text-[12px] text-fg-2 transition-colors hover:text-fg-1 cursor-pointer"
            >
              {t('jobs:clearFinished')}
            </button>
          )}
        </div>

        {allJobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <Activity className="h-5 w-5 text-fg-3" strokeWidth={1.75} />
            <span className="text-[12px] text-fg-3">{t('jobs:emptyJobs')}</span>
          </div>
        ) : (
          <ScrollArea className="max-h-[320px]">
            <div className="space-y-1 p-2">
              {allJobs.map((job) => {
                const terminal = isJobTerminal(job);
                const isImmediateCancel = job.stage === 'queued' || job.stage === 'uploading';
                const isRunning = !terminal && !isImmediateCancel;
                const isConfirming = confirmCancelId === job.jobId;
                const canRetry =
                  (job.stage === 'error' || job.stage === 'cancelled') &&
                  Boolean(job.sourceFile || job.sourceLocalPath);
                const statusLine = formatJobStatusLine(job, t);
                const pct = Math.max(0, Math.min(100, Math.round(job.progress || 0)));
                const hasBarcode = Boolean(job.preview?.barcode && job.preview.barcode.length > 0);

                return (
                  <div
                    key={job.jobId}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenJob(job)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenJob(job);
                      }
                    }}
                    className="group rounded-md px-2.5 py-2 transition-colors hover:bg-surface-3/70 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-fg-1">
                        {job.title}
                      </span>

                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!terminal && (
                          <span className="font-mono text-[11px] tabular-nums text-fg-3">
                            {pct}%
                          </span>
                        )}

                        {isRunning && !isConfirming && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={t('jobs:cancel')}
                                onClick={() => setConfirmCancelId(job.jobId)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-cut cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="top">{t('jobs:cancel')}</TooltipContent>
                          </Tooltip>
                        )}

                        {isImmediateCancel && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={t('jobs:cancel')}
                                onClick={() => void cancelJob(job.jobId)}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-cut cursor-pointer"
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
                                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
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
                                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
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
                      className={cn(
                        'mt-0.5 truncate text-[12px]',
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

                    {!terminal && (
                      <div className="mt-1.5">
                        {hasBarcode ? (
                          <LiveBarcode
                            bins={job.preview?.barcode}
                            progress={Math.max(0.06, pct / 100)}
                            height={6}
                          />
                        ) : (
                          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
                            <div
                              className="h-full rounded-full bg-accent transition-all duration-200"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {isConfirming && (
                      <div
                        className="mt-2 flex items-center justify-between gap-2 rounded-sm bg-surface-1 px-2.5 py-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[12px] text-fg-2">
                          {t('jobs:cancelConfirmTitle')}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setConfirmCancelId(null)}
                          >
                            {t('jobs:keepRunning')}
                          </Button>
                          <Button
                            variant="danger"
                            size="xs"
                            onClick={() => {
                              setConfirmCancelId(null);
                              void cancelJob(job.jobId);
                            }}
                          >
                            {t('jobs:confirmCancel')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </PopoverContent>
    </Popover>
  );
}
