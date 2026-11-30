import { isStaticWeb } from '@/lib/runtime';
import { OfflineStatus, DesktopDownloadLink } from '@/components/WebRuntime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Download, ExternalLink, Loader2, SlidersHorizontal } from 'lucide-react';
import { getDesktopBridge } from '@/lib/desktop';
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
  const { t } = useTranslation(['menu', 'settings', 'common']);
  const open = useUIStore((s) => s.aboutOpen);
  const setOpen = useUIStore((s) => s.setAboutOpen);
  const setActivePage = useUIStore((s) => s.setActivePage);
  const setSettingsSection = useUIStore((s) => s.setSettingsSection);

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

  const handleOpenEngineSettings = React.useCallback(() => {
    setSettingsSection('analysis');
    setActivePage('settings');
    setOpen(false);
  }, [setSettingsSection, setActivePage, setOpen]);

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
            <CutawayAppIcon className="h-16 w-16 rounded-2xl ring-1 ring-line-strong" />
          </div>

          <div className="relative flex items-center gap-2.5">
            <CutawayWordmark className="h-[22px] w-auto text-fg-1" />
            <span className="rounded-full bg-surface-3/80 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-fg-2">
              {t('menu:about.version', { version: appVersion })}
            </span>
          </div>

          <p className="relative mt-2.5 max-w-[320px] text-[13px] leading-relaxed text-fg-2">
            {t('menu:about.tagline')}
          </p>
        </div>

        {/* Runtime Status */}
        <div className="space-y-2 border-t border-line px-6 py-4">
          <h3 className="px-0.5 text-[12px] font-semibold tracking-wide text-fg-3">
            {t('menu:about.runtimeTitle')}
          </h3>

          {isStaticWeb ? <OfflineStatus /> : <div className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface-2/60">
            {/* FFmpeg Row */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
              <span className="font-medium text-fg-1">{t('menu:about.ffmpeg')}</span>
              {ffmpegOk === true ? (
                <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  <span>{t('menu:about.ffmpegReady')}</span>
                </span>
              ) : ffmpegOk === false ? (
                <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-cut" />
                  <span>{t('menu:about.ffmpegMissing')}</span>
                </span>
              ) : (
                <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-2">
                  <Loader2 className="h-3 w-3 animate-spin text-accent" />
                  <span>{t('common:loading')}</span>
                </span>
              )}
            </div>

            {/* Model Status Row */}
            <div className="space-y-2 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3 text-[13px]">
                <span className="font-medium text-fg-1">{t('menu:about.model')}</span>
                {modelStatus?.ready ? (
                  <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    <span>{t('menu:about.modelReady')}</span>
                  </span>
                ) : modelStatus?.downloading ? (
                  <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 font-mono text-[12px] font-medium tabular-nums text-fg-1">
                    <Loader2 className="h-3 w-3 animate-spin text-accent" />
                    <span>{t('menu:about.modelDownloading', { pct: downloadPct })}</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => void triggerModelDownload()}
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{t('menu:about.downloadModel')}</span>
                    </Button>
                    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                      <span>{t('menu:about.modelMissing')}</span>
                    </span>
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
                <p className="text-[12px] text-cut select-text">{modelStatus.error}</p>
              )}
            </div>

            {/* Jump to Analysis & Engine Settings */}
            <button
              type="button"
              onClick={handleOpenEngineSettings}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12.5px] text-fg-2 transition-colors hover:bg-surface-3/50 hover:text-fg-1 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
                <span>{t('settings:about.openEngineSettings')}</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
            </button>
          </div>}
        </div>

        {/* Third-Party Open Source Notice */}
        <div className="border-t border-line px-6 py-3.5 text-[11.5px] leading-relaxed text-fg-3">
          {isStaticWeb ? <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <a
              className="inline-flex items-center gap-1 rounded-sm text-fg-2 underline-offset-2 transition-colors hover:text-fg-1 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              href="./licenses/index.html"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{t('common:web.licenses')}</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            </a>
            <DesktopDownloadLink />
          </div> : <><p>{t('settings:about.thirdPartyNote')}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href="https://github.com/dringz/cutaway/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-fg-2 underline-offset-2 transition-colors hover:text-fg-1 hover:underline"
            >
              <span>{t('settings:about.ffmpegSourceLink')}</span>
              <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
            </a>
            <a
              href="https://github.com/microsoft/onnxruntime"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-fg-2 underline-offset-2 transition-colors hover:text-fg-1 hover:underline"
            >
              <span>ONNX Runtime</span>
              <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
            </a>
            <a
              href="https://github.com/soCzech/TransNetV2"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-fg-2 underline-offset-2 transition-colors hover:text-fg-1 hover:underline"
            >
              <span>TransNetV2</span>
              <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
            </a>
          </div></>}
        </div>

        {/* Copyright-Only Footer */}
        <div className="flex items-center justify-center border-t border-line bg-surface-2/40 px-6 py-3 text-[11.5px] text-fg-3">
          <span>{t('settings:about.copyright')}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
