import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ThemePref } from '@/state/prefsStore';

interface ThemeSwatchPalette {
  id: ThemePref;
  app: string;
  stage: string;
  surface1: string;
  surface2: string;
  surface3: string;
  line: string;
  accent: string;
  playhead: string;
}

const TINTED_THEMES: ThemeSwatchPalette[] = [
  {
    id: 'paper',
    app: '#E2E6EE',
    stage: '#14161C',
    surface1: '#FAFBFD',
    surface2: '#EFF2F6',
    surface3: '#E1E5EE',
    line: 'rgb(15 23 42 / 0.12)',
    accent: '#525CEB',
    playhead: '#D98200',
  },
  {
    id: 'mist',
    app: '#CCD1DC',
    stage: '#171920',
    surface1: '#E4E7EE',
    surface2: '#D8DCE6',
    surface3: '#C9CEDB',
    line: 'rgb(15 23 42 / 0.14)',
    accent: '#4E58E8',
    playhead: '#CF7A00',
  },
  {
    id: 'graphite',
    app: '#1B1D22',
    stage: '#14161B',
    surface1: '#272A31',
    surface2: '#31353E',
    surface3: '#3D424E',
    line: 'rgb(255 255 255 / 0.11)',
    accent: '#7A84FF',
    playhead: '#FFB830',
  },
  {
    id: 'obsidian',
    app: '#07080B',
    stage: '#0B0D12',
    surface1: '#14161D',
    surface2: '#1C1F28',
    surface3: '#272B37',
    line: 'rgb(255 255 255 / 0.10)',
    accent: '#6E77FF',
    playhead: '#FFB224',
  },
];

const NEUTRAL_THEMES: ThemeSwatchPalette[] = [
  {
    id: 'paper-neutral',
    app: '#E5E5E5',
    stage: '#141414',
    surface1: '#FAFAFA',
    surface2: '#F0F0F0',
    surface3: '#E2E2E2',
    line: 'rgb(0 0 0 / 0.12)',
    accent: '#525CEB',
    playhead: '#D98200',
  },
  {
    id: 'mist-neutral',
    app: '#D0D0D0',
    stage: '#171717',
    surface1: '#E6E6E6',
    surface2: '#DADADA',
    surface3: '#CCCCCC',
    line: 'rgb(0 0 0 / 0.14)',
    accent: '#4E58E8',
    playhead: '#CF7A00',
  },
  {
    id: 'graphite-neutral',
    app: '#1D1D1D',
    stage: '#141414',
    surface1: '#292929',
    surface2: '#333333',
    surface3: '#404040',
    line: 'rgb(255 255 255 / 0.11)',
    accent: '#7A84FF',
    playhead: '#FFB830',
  },
  {
    id: 'obsidian-neutral',
    app: '#080808',
    stage: '#0C0C0C',
    surface1: '#151515',
    surface2: '#1E1E1E',
    surface3: '#2A2A2A',
    line: 'rgb(255 255 255 / 0.10)',
    accent: '#6E77FF',
    playhead: '#FFB224',
  },
];

export interface ThemePickerProps {
  value: ThemePref;
  onChange: (theme: ThemePref) => void;
  className?: string;
}

interface ThemeSwatchCardProps {
  palette: ThemeSwatchPalette;
  label: string;
  active: boolean;
  onSelect: (theme: ThemePref) => void;
}

function ThemeSwatchCard({
  palette,
  label,
  active,
  onSelect,
}: ThemeSwatchCardProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onSelect(palette.id)}
      className={cn(
        'group flex flex-col rounded-lg border p-1.5 text-left transition-all duration-150 select-none cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
        active
          ? 'border-accent bg-accent-soft/50 ring-2 ring-accent'
          : 'border-line bg-surface-1/70 hover:border-line-strong hover:bg-surface-2/80',
      )}
    >
      {/* Miniature App Window Preview */}
      <div
        aria-hidden="true"
        className="relative aspect-[16/10] w-full overflow-hidden rounded-[6px]"
        style={{
          backgroundColor: palette.app,
          boxShadow: `inset 0 0 0 1px ${palette.line}`,
        }}
      >
        <div className="flex h-full w-full flex-col gap-[3px] p-[4px]">
          {/* Tiny Top Chrome Bar */}
          <div className="flex h-[7px] shrink-0 items-center justify-between px-[2px]">
            <div className="flex items-center gap-[2.5px]">
              <span
                className="h-[3.5px] w-[3.5px] rounded-full"
                style={{ backgroundColor: palette.surface3 }}
              />
              <span
                className="h-[3.5px] w-[14px] rounded-full"
                style={{ backgroundColor: palette.surface3 }}
              />
            </div>
            <span
              className="h-[4px] w-[12px] rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
          </div>

          {/* Main Workspace Area: Sidebar + Stage & Timeline */}
          <div className="flex min-h-0 flex-1 gap-[3px]">
            {/* Mini Sidebar */}
            <div
              className="flex w-[26%] flex-col gap-[3px] rounded-[3px] p-[3px]"
              style={{
                backgroundColor: palette.surface1,
                boxShadow: `inset 0 0 0 1px ${palette.line}`,
              }}
            >
              <span
                className="h-[3.5px] w-[82%] rounded-[1.5px]"
                style={{ backgroundColor: palette.accent }}
              />
              <span
                className="h-[3px] w-[68%] rounded-[1.5px]"
                style={{ backgroundColor: palette.surface3 }}
              />
              <span
                className="h-[3px] w-[76%] rounded-[1.5px]"
                style={{ backgroundColor: palette.surface2 }}
              />
              <span
                className="h-[3px] w-[56%] rounded-[1.5px]"
                style={{ backgroundColor: palette.surface2 }}
              />
            </div>

            {/* Mini Right Column: Stage + Timeline */}
            <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
              {/* Stage / Monitor */}
              <div
                className="flex min-h-0 flex-[3] items-center justify-center rounded-[3px] p-[3px]"
                style={{
                  backgroundColor: palette.surface1,
                  boxShadow: `inset 0 0 0 1px ${palette.line}`,
                }}
              >
                <div
                  className="h-full w-full rounded-[2px]"
                  style={{ backgroundColor: palette.stage }}
                />
              </div>

              {/* Timeline Deck */}
              <div
                className="relative flex flex-[2] items-center gap-[2px] overflow-hidden rounded-[3px] px-[3px] py-[2.5px]"
                style={{
                  backgroundColor: palette.surface1,
                  boxShadow: `inset 0 0 0 1px ${palette.line}`,
                }}
              >
                <span
                  className="h-full flex-[3] rounded-[1.5px]"
                  style={{ backgroundColor: palette.surface2 }}
                />
                <span
                  className="h-full flex-[2] rounded-[1.5px]"
                  style={{ backgroundColor: palette.surface3 }}
                />
                <span
                  className="h-full flex-[4] rounded-[1.5px]"
                  style={{ backgroundColor: palette.surface2 }}
                />
                <span
                  className="h-full flex-[2] rounded-[1.5px]"
                  style={{ backgroundColor: palette.accent, opacity: 0.75 }}
                />
                {/* Tiny Playhead Indicator */}
                <span
                  className="absolute inset-y-[1.5px] left-[46%] w-[1.5px] rounded-full"
                  style={{ backgroundColor: palette.playhead }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Active Corner Check Badge */}
        {active && (
          <span
            className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white shadow-sm"
            aria-hidden="true"
          >
            <Check className="h-2.5 w-2.5" strokeWidth={2.75} />
          </span>
        )}
      </div>

      {/* Theme Label */}
      <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
        <span
          className={cn(
            'truncate text-[12px] leading-tight transition-colors',
            active ? 'font-semibold text-fg-1' : 'font-medium text-fg-2 group-hover:text-fg-1',
          )}
        >
          {label}
        </span>
      </div>
    </button>
  );
}

export function ThemePicker({
  value,
  onChange,
  className,
}: ThemePickerProps): React.JSX.Element {
  const { t } = useTranslation(['settings']);

  return (
    <div
      role="radiogroup"
      aria-label={t('settings:appearance.theme.title')}
      className={cn('space-y-4', className)}
    >
      {/* Row 1: Tinted Studio */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-fg-2">
            {t('settings:appearance.theme.tintedGroup')}
          </span>
          <span className="rounded bg-surface-3/70 px-1.5 py-0.5 text-[10px] font-medium text-fg-3">
            {t('settings:appearance.theme.tintedBadge')}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {TINTED_THEMES.map((palette) => (
            <ThemeSwatchCard
              key={palette.id}
              palette={palette}
              label={t(`settings:appearance.theme.names.${palette.id}`)}
              active={value === palette.id}
              onSelect={onChange}
            />
          ))}
        </div>
      </div>

      {/* Row 2: Neutral Gray */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-fg-2">
            {t('settings:appearance.theme.neutralGroup')}
          </span>
          <span className="rounded bg-surface-3/70 px-1.5 py-0.5 font-mono text-[10px] text-fg-3">
            {t('settings:appearance.theme.neutralBadge')}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {NEUTRAL_THEMES.map((palette) => (
            <ThemeSwatchCard
              key={palette.id}
              palette={palette}
              label={t(`settings:appearance.theme.names.${palette.id}`)}
              active={value === palette.id}
              onSelect={onChange}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
