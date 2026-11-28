import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { formatBytes } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { useUIStore } from '@/state/uiStore';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const APP_VERSION = '0.2.0';

export function AboutDialog(): React.JSX.Element {
  const { t } = useTranslation(['menu', 'common']);
  const open = useUIStore((s) => s.aboutOpen);
  const setOpen = useUIStore((s) => s.setAboutOpen);

  const ffmpegOk = useAnalysisStore((s) => s.ffmpegOk);
  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const fetchHealth = useAnalysisStore((s) => s.fetchHealth);
  const triggerModelDownload = useAnalysisStore((s) => s.triggerModelDownload);

  React.useEffect(() => {
    if (open) {
      void fetchHealth();
    }
  }, [open, fetchHealth]);

  const downloadPct = Math.round(modelStatus?.progress ?? 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-2 border border-line-strong">
              <svg
                width="22"
                height="22"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="1.5"
                  y="2.5"
                  width="15"
                  height="13"
                  rx="2"
                  className="stroke-fg-1"
                  strokeWidth="1.25"
                />
                <line
                  x1="9"
                  y1="1.5"
                  x2="9"
                  y2="16.5"
                  className="stroke-playhead"
                  strokeWidth="1.5"
                />
                <rect
                  x="3.5"
                  y="5.5"
                  width="3.2"
                  height="7"
                  rx="0.5"
                  className="fill-fg-2/45"
                />
                <rect
                  x="11.3"
                  y="5.5"
                  width="3.2"
                  height="7"
                  rx="0.5"
                  className="fill-fg-1/85"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <DialogTitle>{t('menu:about.title')}</DialogTitle>
                <span className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-2">
                  {t('menu:about.version', { version: APP_VERSION })}
                </span>
              </div>
              <DialogDescription className="mt-0.5">
                {t('menu:about.description')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="mt-5 space-y-3">
          <h3 className="text-[13px] font-semibold text-fg-2">
            {t('menu:about.runtimeTitle')}
          </h3>

          <div className="space-y-3 rounded-md bg-surface-2 p-3.5">
            {/* FFmpeg Row */}
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span className="text-fg-2">{t('menu:about.ffmpeg')}</span>
              {ffmpegOk === true ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                  <span>{t('menu:about.ffmpegReady')}</span>
                </span>
              ) : ffmpegOk === false ? (
                <span className="inline-flex items-center gap-1.5 text-cut">
                  <AlertCircle className="h-4 w-4" strokeWidth={1.75} />
                  <span>{t('menu:about.ffmpegMissing')}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-fg-3">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('common:loading')}</span>
                </span>
              )}
            </div>

            <div className="h-px bg-line" />

            {/* Model Status Row */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <span className="text-fg-2">{t('menu:about.model')}</span>
                {modelStatus?.ready ? (
                  <span className="inline-flex items-center gap-1.5 text-success">
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                    <span>{t('menu:about.modelReady')}</span>
                    {modelStatus.sizeBytes ? (
                      <span className="font-mono text-[12px] text-fg-3 tabular-nums">
                        ({formatBytes(modelStatus.sizeBytes)})
                      </span>
                    ) : null}
                  </span>
                ) : modelStatus?.downloading ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[12px] tabular-nums text-accent">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('menu:about.modelDownloading', { pct: downloadPct })}</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-warning">{t('menu:about.modelMissing')}</span>
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => void triggerModelDownload()}
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{t('menu:about.downloadModel')}</span>
                    </Button>
                  </div>
                )}
              </div>

              {modelStatus?.downloading && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-200"
                    style={{ width: `${Math.max(4, Math.min(100, downloadPct))}%` }}
                  />
                </div>
              )}

              {modelStatus?.error && (
                <p className="text-[12px] text-cut">{modelStatus.error}</p>
              )}

              {modelStatus?.path && (
                <div className="flex items-baseline justify-between gap-3 pt-1 text-[12px]">
                  <span className="shrink-0 text-fg-3">{t('menu:about.modelPath')}</span>
                  <span
                    className="truncate font-mono text-[11px] text-fg-2"
                    title={modelStatus.path}
                  >
                    {modelStatus.path}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
