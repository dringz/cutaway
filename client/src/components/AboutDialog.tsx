import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { getDesktopBridge } from '@/lib/desktop';
import { formatBytes } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { useUIStore } from '@/state/uiStore';
import { CutawayAppIcon, CutawayWordmark } from '@/components/brand/CutawayBrand';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

const FALLBACK_APP_VERSION = '0.3.0';

export function AboutDialog(): React.JSX.Element {
  const { t } = useTranslation(['menu', 'common']);
  const open = useUIStore((s) => s.aboutOpen);
  const setOpen = useUIStore((s) => s.setAboutOpen);

  const ffmpegOk = useAnalysisStore((s) => s.ffmpegOk);
  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const fetchHealth = useAnalysisStore((s) => s.fetchHealth);
  const triggerModelDownload = useAnalysisStore((s) => s.triggerModelDownload);

  const [appVersion, setAppVersion] = React.useState(FALLBACK_APP_VERSION);

  React.useEffect(() => {
    if (!open) return;
    void fetchHealth();
    const bridge = getDesktopBridge();
    if (bridge?.getAppVersion) {
      Promise.resolve(bridge.getAppVersion())
        .then((version) => {
          if (typeof version === 'string' && version.trim()) {
            setAppVersion(version.trim());
          }
        })
        .catch(() => {
          // Keep fallback version
        });
    }
  }, [open, fetchHealth]);

  const downloadPct = Math.round(modelStatus?.progress ?? 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[440px] max-w-[92vw] overflow-hidden p-0">
        <DialogTitle className="sr-only">{t('menu:about.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('menu:about.tagline')}</DialogDescription>

        {/* Hero Brand Banner */}
        <div className="relative flex flex-col items-center overflow-hidden px-6 pb-5 pt-7 text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 left-1/2 h-40 w-64 -translate-x-1/2 rounded-full bg-accent/18 blur-3xl"
          />

          <div className="relative mb-4">
            <CutawayAppIcon className="h-16 w-16 rounded-2xl shadow-lg ring-1 ring-line-strong" />
          </div>

          <div className="relative flex items-center gap-2.5">
            <CutawayWordmark className="h-[22px] w-auto text-fg-1" />
            <span className="rounded-full border border-line-strong bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-fg-2">
              {t('menu:about.version', { version: appVersion })}
            </span>
          </div>

          <p className="relative mt-2.5 max-w-[320px] text-[13px] leading-relaxed text-fg-2">
            {t('menu:about.tagline')}
          </p>
        </div>

        {/* Runtime Status */}
        <div className="space-y-2.5 border-t border-line px-6 py-4">
          <h3 className="text-[12px] font-semibold tracking-wide text-fg-3">
            {t('menu:about.runtimeTitle')}
          </h3>

          <div className="space-y-3 rounded-md border border-line bg-surface-2/70 p-3.5">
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
                      <span className="font-mono text-[12px] tabular-nums text-fg-3">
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
                    className="truncate font-mono text-[11px] text-fg-2 select-text"
                    title={modelStatus.path}
                  >
                    {modelStatus.path}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Stack Footer */}
        <div className="border-t border-line bg-surface-2/40 px-6 py-3 text-center font-mono text-[11px] text-fg-3">
          {t('menu:about.stack')}
        </div>
      </DialogContent>
    </Dialog>
  );
}
