import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

function getDefaultLocale(): string | undefined {
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return document.documentElement.lang;
  }
  return undefined;
}

export function formatNumber(
  value: number,
  locale?: string,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return '—';
  const targetLocale = locale ?? getDefaultLocale();
  try {
    return new Intl.NumberFormat(targetLocale, options).format(value);
  } catch {
    return String(value);
  }
}

export function formatClockDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export function formatFps(fps: number): string {
  if (!Number.isFinite(fps) || fps <= 0) return '—';
  return Number.isInteger(fps) ? `${fps}fps` : `${fps.toFixed(2).replace(/\.00$/, '')}fps`;
}

export function formatRelativeDate(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const targetLocale = locale ?? getDefaultLocale();
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const absSec = Math.abs(diffSec);

  try {
    const rtf = new Intl.RelativeTimeFormat(targetLocale, {
      numeric: 'auto',
      style: 'narrow',
    });

    if (absSec < 45) {
      return rtf.format(0, 'second');
    }

    const diffMin = Math.round(diffSec / 60);
    if (Math.abs(diffMin) < 60) {
      return rtf.format(diffMin, 'minute');
    }

    const diffHr = Math.round(diffSec / 3600);
    if (Math.abs(diffHr) < 24) {
      return rtf.format(diffHr, 'hour');
    }

    const diffDay = Math.round(diffSec / 86_400);
    if (Math.abs(diffDay) < 7) {
      return rtf.format(diffDay, 'day');
    }

    return new Intl.DateTimeFormat(targetLocale, {
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString(targetLocale, { month: 'short', day: 'numeric' });
  }
}
