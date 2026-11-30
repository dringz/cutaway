import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpRight,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { browserFeatures } from '@cutaway/browser';
import { getDesktopDownloadUrl } from '@/lib/runtime';
import { ApiError } from '@/lib/apiTypes';
import { cn } from '@/lib/utils';
import { CutawayAppIcon } from '@/components/brand/CutawayBrand';
import { Button } from '@/components/ui/button';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';

export function DesktopDownloadLink() {
  const { t } = useTranslation();
  const url = getDesktopDownloadUrl();
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm text-[12px] font-medium text-accent underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <span>{t('web.desktopDownload')}</span>
      <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.75} />
    </a>
  );
}

const DESKTOP_BENEFITS = [
  { key: 'speed', icon: Zap },
  { key: 'formats', icon: Film },
  { key: 'library', icon: FolderOpen },
  { key: 'stability', icon: ShieldCheck },
] as const;

export function TopBarDesktopPromo() {
  const { t } = useTranslation('common');
  const url = getDesktopDownloadUrl();
  const [dismissed, setDismissed] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const closeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openPopover = React.useCallback(() => {
    clearCloseTimer();
    setOpen(true);
  }, [clearCloseTimer]);

  const scheduleClose = React.useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      closeTimerRef.current = null;
    }, 160);
  }, [clearCloseTimer]);

  React.useEffect(() => clearCloseTimer, [clearCloseTimer]);

  if (!url || dismissed) return null;

  return (
    <Popover open={open} onOpenChange={(next) => { if (!next) setOpen(false); }}>
      <PopoverAnchor asChild>
        <div
          data-open={open ? 'true' : 'false'}
          onMouseEnter={openPopover}
          onMouseLeave={scheduleClose}
          className={cn(
            'group/promo ml-0.5 inline-flex h-[var(--control-sm)] items-center rounded-sm px-2 text-[13px] font-medium text-accent transition-colors select-none',
            'hover:bg-accent-soft/80 data-[open=true]:bg-accent-soft/80',
          )}
        >
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onFocus={openPopover}
            className="inline-flex items-center gap-1.5 rounded-sm text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
            <span className="whitespace-nowrap">{t('web.desktopPromoTrigger')}</span>
          </a>

          <button
            type="button"
            aria-label={t('web.desktopPromoDismiss')}
            title={t('web.desktopPromoDismiss')}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              clearCloseTimer();
              setOpen(false);
              setDismissed(true);
            }}
            className={cn(
              'inline-flex h-4 w-0 shrink-0 items-center justify-center overflow-hidden rounded-sm text-accent/70 opacity-0 transition-all duration-150 cursor-pointer',
              'hover:bg-accent/15 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              'group-hover/promo:ml-1 group-hover/promo:w-4 group-hover/promo:opacity-100',
              'group-focus-within/promo:ml-1 group-focus-within/promo:w-4 group-focus-within/promo:opacity-100',
              open && 'ml-1 w-4 opacity-100',
            )}
          >
            <X aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
          </button>
        </div>
      </PopoverAnchor>

      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={8}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onMouseEnter={openPopover}
        onMouseLeave={scheduleClose}
        className="w-[332px] overflow-hidden rounded-lg border-line-strong bg-surface-1 p-0 shadow-[0_12px_36px_rgba(0,0,0,0.22)]"
      >
        {/* Header with subtle ambient glow */}
        <div className="relative flex items-center gap-3 overflow-hidden border-b border-line px-4 py-3.5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-28 w-40 rounded-full bg-accent/16 blur-2xl"
          />
          <CutawayAppIcon className="relative h-9 w-9 shrink-0 rounded-lg ring-1 ring-line-strong" />
          <div className="relative min-w-0">
            <div className="text-[13.5px] font-semibold tracking-tight text-fg-1">
              {t('web.desktopPromoTitle')}
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-fg-2">
              {t('web.desktopPromoSubtitle')}
            </p>
          </div>
        </div>

        {/* Verified desktop benefits */}
        <ul className="space-y-2.5 px-4 py-3.5">
          {DESKTOP_BENEFITS.map(({ key, icon: Icon }) => (
            <li key={key} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent"
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
              </span>
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium leading-tight text-fg-1">
                  {t(`web.desktopPromoBenefits.${key}Title`)}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-fg-3">
                  {t(`web.desktopPromoBenefits.${key}Desc`)}
                </p>
              </div>
            </li>
          ))}
        </ul>

        {/* Primary download CTA */}
        <div className="border-t border-line bg-surface-2/45 px-4 py-3">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-[13px] font-medium text-white shadow-xs transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <Download aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            <span>{t('web.desktopPromoCta')}</span>
            <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-85" strokeWidth={2} />
          </a>
          <p className="mt-2 text-center text-[11px] text-fg-3">
            {t('web.desktopPromoFootnote')}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function OfflineStatus({ variant = 'dialog' }: { variant?: 'dialog' | 'settings' }) {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState<'ready' | 'shell' | 'unavailable'>('unavailable');
  React.useEffect(() => {
    let active = true;
    const { offline } = browserFeatures;
    const refresh = () => void offline.getOfflineStatus().then(value => { if (active) setStatus(value); });
    const unsubscribe = offline.subscribeOfflineStatus(refresh);
    refresh();
    return () => { active = false; unsubscribe(); };
  }, []);
  const isSettings = variant === 'settings';
  return (
    <dl
      aria-live="polite"
      className={cn(
        'divide-y divide-line text-[13px]',
        !isSettings && 'overflow-hidden rounded-md border border-line bg-surface-2/60',
      )}
    >
      {(['shell', 'engine'] as const).map(part => {
        const ready = part === 'shell' ? status !== 'unavailable' : status === 'ready';
        return (
          <div
            key={part}
            className={cn(
              'flex items-center justify-between gap-3',
              isSettings ? 'px-4 py-3.5' : 'px-3.5 py-2.5',
            )}
          >
            <dt className="font-medium text-fg-1">
              {t(part === 'shell' ? 'web.offlineWorkspace' : 'web.offlineAnalysis')}
            </dt>
            <dd className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1">
              <span
                aria-hidden="true"
                className={cn('h-1.5 w-1.5 shrink-0 rounded-full', ready ? 'bg-success' : 'bg-fg-3')}
              />
              <span>{t(ready ? 'web.offlineReady' : 'web.offlinePending')}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function LocalMediaControls({ id, relinkOnly = false }: { id: string; relinkOnly?: boolean }) {
  const { t } = useTranslation(['common', 'errors']);
  const [status, setStatus] = React.useState<{ available: boolean; kept: boolean; hasHandle: boolean }>();
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  const activeId = React.useRef(id);
  activeId.current = id;
  React.useEffect(() => {
    let active = true;
    setStatus(undefined);
    setError('');
    setBusy(false);
    const refresh = () => void browserFeatures.media.getLocalMediaStatus(id)
      .then(next => { if (active) setStatus(next); }).catch(() => {});
    refresh();
    window.addEventListener('cutaway-media-change', refresh);
    return () => { active = false; window.removeEventListener('cutaway-media-change', refresh); };
  }, [id]);
  async function change(action: (api: typeof browserFeatures.media) => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action(browserFeatures.media);
      window.dispatchEvent(new Event('cutaway-media-change'));
    } catch (err) {
      if (activeId.current === id) setError(err instanceof ApiError && err.code
        ? t(`errors:${err.code}` as 'errors:UNKNOWN', { defaultValue: err.message }) : t('errors:UNKNOWN'));
    } finally {
      if (activeId.current === id) setBusy(false);
    }
  }
  if (!status || (relinkOnly && status.available)) return null;
  function locateOriginal() {
    if (!('showOpenFilePicker' in window)) {
      input.current?.click();
      return;
    }
    void change(async api => {
      let selected;
      try {
        selected = await api.pickLocalVideo();
      } catch {
        input.current?.click();
        return;
      }
      if (selected) await api.relinkLocalMedia(id, selected.file, selected.handle);
    });
  }
  return (
    <div className="space-y-2 text-[12px] text-fg-2">
      {!status.available && (
        <div className={cn('flex flex-wrap items-center gap-2', relinkOnly && 'justify-center')}>
          {status.hasHandle && (
            <Button
              size="xs"
              variant="primary"
              disabled={busy}
              onClick={() => void change(api => api.reconnectLocalMedia(id))}
            >
              {t('web.grant')}
            </Button>
          )}
          <Button
            size="xs"
            variant={status.hasHandle ? 'outline' : 'primary'}
            disabled={busy}
            onClick={locateOriginal}
          >
            {t('web.relink')}
          </Button>
          <input ref={input} type="file" accept="video/*,.mp4" hidden onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void change(api => api.relinkLocalMedia(id, file));
          }} />
        </div>
      )}
      {!relinkOnly && status.available && (
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-fg-3">{t('web.keepOriginal')}</span>
          <Switch
            aria-label={t('web.keepOriginal')}
            checked={status.kept}
            disabled={busy}
            onCheckedChange={keep => void change(api => api.keepLocalMedia(id, keep))}
          />
        </label>
      )}
      {error && <p role="alert" className="text-cut">{error}</p>}
    </div>
  );
}
