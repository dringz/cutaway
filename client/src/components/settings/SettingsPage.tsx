import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  LayoutGrid,
  Loader2,
  Palette,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn, formatBytes } from '@/lib/utils';
import {
  getDesktopBridge,
  getDesktopPlatform,
  isElectronDesktop,
} from '@/lib/desktop';
import { useAnalysisStore } from '@/state/analysisStore';
import {
  usePrefsStore,
  type AutoOpenBehavior,
  type DensityPref,
  type LanguagePref,
  type StartupPage,
  type StoryboardDensity,
  type StoryboardPreviewMode,
  type TimecodeDisplayMode,
  type TimelineHoverMode,
  type TimelinePreset,
} from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { CutawayAppIcon, CutawayWordmark } from '@/components/brand/CutawayBrand';
import { ThemePicker } from '@/components/settings/ThemePicker';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

type SettingsCategoryId =
  | 'general'
  | 'appearance'
  | 'playback'
  | 'storyboard'
  | 'analysis'
  | 'about';

type SettingsGroupKey =
  | 'localeAndStartup'
  | 'workflow'
  | 'theme'
  | 'interface'
  | 'timeline'
  | 'playback'
  | 'cards'
  | 'defaults'
  | 'runtime'
  | 'reset';

interface CategoryMeta {
  id: SettingsCategoryId;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const CATEGORIES: CategoryMeta[] = [
  { id: 'general', icon: SlidersHorizontal },
  { id: 'appearance', icon: Palette },
  { id: 'playback', icon: PlayCircle },
  { id: 'storyboard', icon: LayoutGrid },
  { id: 'analysis', icon: Cpu },
  { id: 'about', icon: Info },
];

const CATEGORY_IDS = new Set<string>(CATEGORIES.map((c) => c.id));
const FALLBACK_APP_VERSION = '0.3.0';
const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;
const PACING_WINDOWS = [5, 10, 15] as const;

interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  compact?: boolean;
}

function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  compact = false,
}: SegmentedControlProps<T>): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 flex-wrap items-center rounded-md border border-line bg-surface-1/90 p-0.5"
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              'rounded-[5px] text-[12px] leading-tight whitespace-nowrap transition-colors duration-100 select-none cursor-pointer',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              compact ? 'px-2 py-1' : 'px-2.5 py-1.5',
              selected
                ? 'bg-surface-3 font-medium text-fg-1 shadow-xs ring-1 ring-line-strong/80'
                : 'text-fg-2 hover:text-fg-1',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface SettingRowProps {
  title: string;
  description?: string;
  badge?: string;
  control: React.ReactNode;
  vertical?: boolean;
}

function SettingRow({
  title,
  description,
  badge,
  control,
  vertical = false,
}: SettingRowProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'px-4 py-3.5',
        vertical
          ? 'flex flex-col gap-3'
          : 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-fg-1">{title}</span>
          {badge && (
            <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[10px] font-medium text-fg-2">
              {badge}
            </span>
          )}
        </div>
        {description && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-fg-2">{description}</p>
        )}
      </div>
      <div className={cn('shrink-0', vertical ? 'w-full' : 'flex items-center justify-end')}>
        {control}
      </div>
    </div>
  );
}

interface SettingItemDefinition {
  id: string;
  category: SettingsCategoryId;
  groupKey?: SettingsGroupKey;
  title: string;
  description: string;
  keywords: string;
  render: () => React.ReactNode;
}

function matchesSearch(item: SettingItemDefinition, categoryLabel: string, tokens: string[]): boolean {
  const haystack = `${item.title} ${item.description} ${item.keywords} ${categoryLabel}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation(['settings', 'common']);

  const rawSection = useUIStore((s) => s.settingsSection);
  const setSettingsSection = useUIStore((s) => s.setSettingsSection);
  const setAboutOpen = useUIStore((s) => s.setAboutOpen);

  const activeCategory: SettingsCategoryId = CATEGORY_IDS.has(rawSection)
    ? (rawSection as SettingsCategoryId)
    : 'general';

  // Preferences state & actions
  const language = usePrefsStore((s) => s.language);
  const setLanguage = usePrefsStore((s) => s.setLanguage);
  const startupPage = usePrefsStore((s) => s.startupPage);
  const setStartupPage = usePrefsStore((s) => s.setStartupPage);
  const autoOpenOnComplete = usePrefsStore((s) => s.autoOpenOnComplete);
  const setAutoOpenOnComplete = usePrefsStore((s) => s.setAutoOpenOnComplete);
  const desktopNotifications = usePrefsStore((s) => s.desktopNotifications);
  const setDesktopNotifications = usePrefsStore((s) => s.setDesktopNotifications);

  const theme = usePrefsStore((s) => s.theme);
  const setTheme = usePrefsStore((s) => s.setTheme);
  const density = usePrefsStore((s) => s.density);
  const setDensity = usePrefsStore((s) => s.setDensity);
  const pointerCursor = usePrefsStore((s) => s.pointerCursor);
  const setPointerCursor = usePrefsStore((s) => s.setPointerCursor);

  const timelineHoverMode = usePrefsStore((s) => s.timelineHoverMode);
  const setTimelineHoverMode = usePrefsStore((s) => s.setTimelineHoverMode);
  const defaultTimecodeMode = usePrefsStore((s) => s.defaultTimecodeMode);
  const setDefaultTimecodeMode = usePrefsStore((s) => s.setDefaultTimecodeMode);
  const defaultPlaybackRate = usePrefsStore((s) => s.defaultPlaybackRate);
  const setDefaultPlaybackRate = usePrefsStore((s) => s.setDefaultPlaybackRate);
  const timelinePreset = usePrefsStore((s) => s.timelinePreset);
  const setTimelinePreset = usePrefsStore((s) => s.setTimelinePreset);

  const storyboardPreviewMode = usePrefsStore((s) => s.storyboardPreviewMode);
  const setStoryboardPreviewMode = usePrefsStore((s) => s.setStoryboardPreviewMode);
  const storyboardDensity = usePrefsStore((s) => s.storyboardDensity);
  const setStoryboardDensity = usePrefsStore((s) => s.setStoryboardDensity);
  const storyboardColorByDuration = usePrefsStore((s) => s.storyboardColorByDuration);
  const setStoryboardColorByDuration = usePrefsStore((s) => s.setStoryboardColorByDuration);

  const defaultCutThreshold = usePrefsStore((s) => s.defaultCutThreshold);
  const setDefaultCutThreshold = usePrefsStore((s) => s.setDefaultCutThreshold);
  const defaultMinShotSec = usePrefsStore((s) => s.defaultMinShotSec);
  const setDefaultMinShotSec = usePrefsStore((s) => s.setDefaultMinShotSec);
  const defaultPacingWindowSec = usePrefsStore((s) => s.defaultPacingWindowSec);
  const setDefaultPacingWindowSec = usePrefsStore((s) => s.setDefaultPacingWindowSec);
  const resetPrefs = usePrefsStore((s) => s.resetPrefs);

  // Runtime & health state
  const ffmpegOk = useAnalysisStore((s) => s.ffmpegOk);
  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const dataDir = useAnalysisStore((s) => s.dataDir);
  const fetchHealth = useAnalysisStore((s) => s.fetchHealth);
  const triggerModelDownload = useAnalysisStore((s) => s.triggerModelDownload);

  const [searchQuery, setSearchQuery] = React.useState('');
  const [resetPopoverOpen, setResetPopoverOpen] = React.useState(false);
  const [refreshingHealth, setRefreshingHealth] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState(FALLBACK_APP_VERSION);

  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const isElectron = isElectronDesktop();
  const desktopPlatform = getDesktopPlatform();
  const desktopBridge = getDesktopBridge();

  // Fetch health & Electron app version on mount
  React.useEffect(() => {
    void fetchHealth();
    if (desktopBridge?.getAppVersion) {
      Promise.resolve(desktopBridge.getAppVersion())
        .then((version) => {
          if (typeof version === 'string' && version.trim()) {
            setAppVersion(version.trim());
          }
        })
        .catch(() => {
          // Keep fallback version
        });
    }
  }, [fetchHealth, desktopBridge]);

  // Reset scroll to top when active category changes
  React.useEffect(() => {
    contentScrollRef.current?.scrollTo({ top: 0 });
  }, [activeCategory]);

  const handleRefreshHealth = React.useCallback(async () => {
    setRefreshingHealth(true);
    try {
      await fetchHealth();
    } finally {
      setRefreshingHealth(false);
    }
  }, [fetchHealth]);

  const handleOpenDataDir = React.useCallback(() => {
    const bridge = getDesktopBridge();
    if (bridge?.openDataDir) {
      void bridge.openDataDir();
    }
  }, []);

  const handleConfirmReset = React.useCallback(() => {
    resetPrefs();
    setResetPopoverOpen(false);
  }, [resetPrefs]);

  const downloadPct = Math.round(modelStatus?.progress ?? 0);

  const runtimeLabel = React.useMemo(() => {
    if (!isElectron) {
      return t('settings:about.runtimeWeb');
    }
    if (desktopPlatform === 'win32') {
      return t('settings:about.runtimeDesktopPlatform', {
        platform: t('settings:about.platformWin32'),
      });
    }
    if (desktopPlatform === 'darwin') {
      return t('settings:about.runtimeDesktopPlatform', {
        platform: t('settings:about.platformDarwin'),
      });
    }
    if (desktopPlatform === 'linux') {
      return t('settings:about.runtimeDesktopPlatform', {
        platform: t('settings:about.platformLinux'),
      });
    }
    return t('settings:about.runtimeDesktop');
  }, [isElectron, desktopPlatform, t]);

  // Complete searchable registry of every setting item
  const settingItems: SettingItemDefinition[] = [
    // === General ===
    {
      id: 'general.language',
      category: 'general',
      groupKey: 'localeAndStartup',
      title: t('settings:general.language.title'),
      description: t('settings:general.language.description'),
      keywords: t('settings:general.language.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:general.language.title')}
          description={t('settings:general.language.description')}
          control={
            <SegmentedControl<LanguagePref>
              ariaLabel={t('settings:general.language.title')}
              value={language}
              onChange={setLanguage}
              options={[
                { value: 'system', label: t('settings:general.language.system') },
                { value: 'zh-CN', label: t('settings:general.language.zhCN') },
                { value: 'en', label: t('settings:general.language.en') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'general.startupPage',
      category: 'general',
      groupKey: 'localeAndStartup',
      title: t('settings:general.startupPage.title'),
      description: t('settings:general.startupPage.description'),
      keywords: t('settings:general.startupPage.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:general.startupPage.title')}
          description={t('settings:general.startupPage.description')}
          control={
            <SegmentedControl<StartupPage>
              ariaLabel={t('settings:general.startupPage.title')}
              value={startupPage}
              onChange={setStartupPage}
              options={[
                { value: 'workspace', label: t('settings:general.startupPage.workspace') },
                { value: 'library', label: t('settings:general.startupPage.library') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'general.autoOpenOnComplete',
      category: 'general',
      groupKey: 'workflow',
      title: t('settings:general.autoOpenOnComplete.title'),
      description: t('settings:general.autoOpenOnComplete.description'),
      keywords: t('settings:general.autoOpenOnComplete.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:general.autoOpenOnComplete.title')}
          description={t('settings:general.autoOpenOnComplete.description')}
          control={
            <SegmentedControl<AutoOpenBehavior>
              ariaLabel={t('settings:general.autoOpenOnComplete.title')}
              value={autoOpenOnComplete}
              onChange={setAutoOpenOnComplete}
              options={[
                { value: 'never', label: t('settings:general.autoOpenOnComplete.never') },
                { value: 'when-idle', label: t('settings:general.autoOpenOnComplete.whenIdle') },
                { value: 'always', label: t('settings:general.autoOpenOnComplete.always') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'general.desktopNotifications',
      category: 'general',
      groupKey: 'workflow',
      title: t('settings:general.desktopNotifications.title'),
      description: t('settings:general.desktopNotifications.description'),
      keywords: t('settings:general.desktopNotifications.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:general.desktopNotifications.title')}
          description={t('settings:general.desktopNotifications.description')}
          control={
            <Switch
              aria-label={t('settings:general.desktopNotifications.title')}
              checked={desktopNotifications}
              onCheckedChange={setDesktopNotifications}
            />
          }
        />
      ),
    },

    // === Appearance ===
    {
      id: 'appearance.theme',
      category: 'appearance',
      groupKey: 'theme',
      title: t('settings:appearance.theme.title'),
      description: t('settings:appearance.theme.description'),
      keywords: t('settings:appearance.theme.keywords'),
      render: () => (
        <SettingRow
          vertical
          title={t('settings:appearance.theme.title')}
          description={t('settings:appearance.theme.description')}
          control={<ThemePicker value={theme} onChange={setTheme} />}
        />
      ),
    },
    {
      id: 'appearance.density',
      category: 'appearance',
      groupKey: 'interface',
      title: t('settings:appearance.density.title'),
      description: t('settings:appearance.density.description'),
      keywords: t('settings:appearance.density.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:appearance.density.title')}
          description={t('settings:appearance.density.description')}
          control={
            <SegmentedControl<DensityPref>
              ariaLabel={t('settings:appearance.density.title')}
              value={density}
              onChange={setDensity}
              options={[
                { value: 'comfortable', label: t('settings:appearance.density.comfortable') },
                { value: 'compact', label: t('settings:appearance.density.compact') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'appearance.pointerCursor',
      category: 'appearance',
      groupKey: 'interface',
      title: t('settings:appearance.pointerCursor.title'),
      description: t('settings:appearance.pointerCursor.description'),
      keywords: t('settings:appearance.pointerCursor.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:appearance.pointerCursor.title')}
          description={t('settings:appearance.pointerCursor.description')}
          control={
            <Switch
              aria-label={t('settings:appearance.pointerCursor.title')}
              checked={pointerCursor}
              onCheckedChange={setPointerCursor}
            />
          }
        />
      ),
    },

    // === Playback & Timeline ===
    {
      id: 'playback.timelineHoverMode',
      category: 'playback',
      groupKey: 'timeline',
      title: t('settings:playback.timelineHoverMode.title'),
      description: t('settings:playback.timelineHoverMode.description'),
      keywords: t('settings:playback.timelineHoverMode.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:playback.timelineHoverMode.title')}
          description={t('settings:playback.timelineHoverMode.description')}
          control={
            <SegmentedControl<TimelineHoverMode>
              ariaLabel={t('settings:playback.timelineHoverMode.title')}
              value={timelineHoverMode}
              onChange={setTimelineHoverMode}
              options={[
                { value: 'anchored', label: t('settings:playback.timelineHoverMode.anchored') },
                { value: 'cursor', label: t('settings:playback.timelineHoverMode.cursor') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'playback.timelinePreset',
      category: 'playback',
      groupKey: 'timeline',
      title: t('settings:playback.timelinePreset.title'),
      description: t('settings:playback.timelinePreset.description'),
      keywords: t('settings:playback.timelinePreset.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:playback.timelinePreset.title')}
          description={t('settings:playback.timelinePreset.description')}
          badge={
            timelinePreset === 'custom'
              ? t('settings:playback.timelinePreset.customBadge')
              : undefined
          }
          control={
            <SegmentedControl<TimelinePreset>
              ariaLabel={t('settings:playback.timelinePreset.title')}
              value={timelinePreset}
              onChange={setTimelinePreset}
              options={[
                { value: 'overview', label: t('settings:playback.timelinePreset.overview') },
                { value: 'pacing', label: t('settings:playback.timelinePreset.pacing') },
                { value: 'review', label: t('settings:playback.timelinePreset.review') },
                { value: 'all', label: t('settings:playback.timelinePreset.all') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'playback.defaultTimecodeMode',
      category: 'playback',
      groupKey: 'playback',
      title: t('settings:playback.defaultTimecodeMode.title'),
      description: t('settings:playback.defaultTimecodeMode.description'),
      keywords: t('settings:playback.defaultTimecodeMode.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:playback.defaultTimecodeMode.title')}
          description={t('settings:playback.defaultTimecodeMode.description')}
          control={
            <SegmentedControl<TimecodeDisplayMode>
              ariaLabel={t('settings:playback.defaultTimecodeMode.title')}
              value={defaultTimecodeMode}
              onChange={setDefaultTimecodeMode}
              options={[
                { value: 'tc', label: t('settings:playback.defaultTimecodeMode.tc') },
                { value: 'frames', label: t('settings:playback.defaultTimecodeMode.frames') },
                { value: 'seconds', label: t('settings:playback.defaultTimecodeMode.seconds') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'playback.defaultPlaybackRate',
      category: 'playback',
      groupKey: 'playback',
      title: t('settings:playback.defaultPlaybackRate.title'),
      description: t('settings:playback.defaultPlaybackRate.description'),
      keywords: t('settings:playback.defaultPlaybackRate.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:playback.defaultPlaybackRate.title')}
          description={t('settings:playback.defaultPlaybackRate.description')}
          control={
            <SegmentedControl<number>
              ariaLabel={t('settings:playback.defaultPlaybackRate.title')}
              value={defaultPlaybackRate}
              onChange={setDefaultPlaybackRate}
              compact
              options={PLAYBACK_RATES.map((rate) => ({
                value: rate,
                label: t('settings:playback.defaultPlaybackRate.rate', { rate }),
              }))}
            />
          }
        />
      ),
    },

    // === Storyboard ===
    {
      id: 'storyboard.previewMode',
      category: 'storyboard',
      groupKey: 'cards',
      title: t('settings:storyboard.previewMode.title'),
      description: t('settings:storyboard.previewMode.description'),
      keywords: t('settings:storyboard.previewMode.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:storyboard.previewMode.title')}
          description={t('settings:storyboard.previewMode.description')}
          control={
            <SegmentedControl<StoryboardPreviewMode>
              ariaLabel={t('settings:storyboard.previewMode.title')}
              value={storyboardPreviewMode}
              onChange={setStoryboardPreviewMode}
              options={[
                { value: 'scrub', label: t('settings:storyboard.previewMode.scrub') },
                { value: 'midpoint', label: t('settings:storyboard.previewMode.midpoint') },
                { value: 'start', label: t('settings:storyboard.previewMode.start') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'storyboard.density',
      category: 'storyboard',
      groupKey: 'cards',
      title: t('settings:storyboard.density.title'),
      description: t('settings:storyboard.density.description'),
      keywords: t('settings:storyboard.density.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:storyboard.density.title')}
          description={t('settings:storyboard.density.description')}
          control={
            <SegmentedControl<StoryboardDensity>
              ariaLabel={t('settings:storyboard.density.title')}
              value={storyboardDensity}
              onChange={setStoryboardDensity}
              options={[
                { value: 'compact', label: t('settings:storyboard.density.compact') },
                { value: 'normal', label: t('settings:storyboard.density.normal') },
                { value: 'large', label: t('settings:storyboard.density.large') },
              ]}
            />
          }
        />
      ),
    },
    {
      id: 'storyboard.colorByDuration',
      category: 'storyboard',
      groupKey: 'cards',
      title: t('settings:storyboard.colorByDuration.title'),
      description: t('settings:storyboard.colorByDuration.description'),
      keywords: t('settings:storyboard.colorByDuration.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:storyboard.colorByDuration.title')}
          description={t('settings:storyboard.colorByDuration.description')}
          control={
            <Switch
              aria-label={t('settings:storyboard.colorByDuration.title')}
              checked={storyboardColorByDuration}
              onCheckedChange={setStoryboardColorByDuration}
            />
          }
        />
      ),
    },

    // === Analysis & Engine ===
    {
      id: 'analysis.cutThreshold',
      category: 'analysis',
      groupKey: 'defaults',
      title: t('settings:analysis.cutThreshold.title'),
      description: t('settings:analysis.cutThreshold.description'),
      keywords: t('settings:analysis.cutThreshold.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:analysis.cutThreshold.title')}
          description={t('settings:analysis.cutThreshold.description')}
          control={
            <div className="flex w-52 items-center gap-3">
              <Slider
                aria-label={t('settings:analysis.cutThreshold.title')}
                min={0.1}
                max={0.9}
                step={0.01}
                value={[Math.max(0.1, Math.min(0.9, defaultCutThreshold))]}
                onValueChange={(vals) => {
                  const next = vals[0];
                  if (typeof next === 'number') {
                    setDefaultCutThreshold(Math.round(next * 100) / 100);
                  }
                }}
              />
              <span className="w-12 shrink-0 rounded border border-line bg-surface-1 px-2 py-0.5 text-center font-mono text-[12px] font-medium tabular-nums text-fg-1">
                {defaultCutThreshold.toFixed(2)}
              </span>
            </div>
          }
        />
      ),
    },
    {
      id: 'analysis.minShotSec',
      category: 'analysis',
      groupKey: 'defaults',
      title: t('settings:analysis.minShotSec.title'),
      description: t('settings:analysis.minShotSec.description'),
      keywords: t('settings:analysis.minShotSec.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:analysis.minShotSec.title')}
          description={t('settings:analysis.minShotSec.description')}
          control={
            <div className="flex w-52 items-center gap-3">
              <Slider
                aria-label={t('settings:analysis.minShotSec.title')}
                min={0.1}
                max={1.0}
                step={0.05}
                value={[Math.max(0.1, Math.min(1.0, defaultMinShotSec))]}
                onValueChange={(vals) => {
                  const next = vals[0];
                  if (typeof next === 'number') {
                    setDefaultMinShotSec(Math.round(next * 100) / 100);
                  }
                }}
              />
              <span className="w-14 shrink-0 rounded border border-line bg-surface-1 px-2 py-0.5 text-center font-mono text-[12px] font-medium tabular-nums text-fg-1">
                {t('settings:analysis.minShotSec.value', {
                  value: defaultMinShotSec.toFixed(2),
                })}
              </span>
            </div>
          }
        />
      ),
    },
    {
      id: 'analysis.pacingWindowSec',
      category: 'analysis',
      groupKey: 'defaults',
      title: t('settings:analysis.pacingWindowSec.title'),
      description: t('settings:analysis.pacingWindowSec.description'),
      keywords: t('settings:analysis.pacingWindowSec.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:analysis.pacingWindowSec.title')}
          description={t('settings:analysis.pacingWindowSec.description')}
          control={
            <SegmentedControl<number>
              ariaLabel={t('settings:analysis.pacingWindowSec.title')}
              value={defaultPacingWindowSec}
              onChange={setDefaultPacingWindowSec}
              options={PACING_WINDOWS.map((sec) => ({
                value: sec,
                label: t('settings:analysis.pacingWindowSec.value', { sec }),
              }))}
            />
          }
        />
      ),
    },
    {
      id: 'analysis.runtime',
      category: 'analysis',
      groupKey: 'runtime',
      title: t('settings:analysis.runtime.title'),
      description: t('settings:analysis.runtime.description'),
      keywords: t('settings:analysis.runtime.keywords'),
      render: () => (
        <div className="divide-y divide-line">
          {/* FFmpeg Row */}
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div className="min-w-0">
              <span className="text-[13px] font-medium text-fg-1">
                {t('settings:analysis.runtime.ffmpeg')}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              {ffmpegOk === true ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/12 px-2.5 py-0.5 text-[12px] font-medium text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('settings:analysis.runtime.ffmpegReady')}</span>
                </span>
              ) : ffmpegOk === false ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cut/12 px-2.5 py-0.5 text-[12px] font-medium text-cut">
                  <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('settings:analysis.runtime.ffmpegMissing')}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[12px] text-fg-3">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('common:loading')}</span>
                </span>
              )}
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void handleRefreshHealth()}
                disabled={refreshingHealth}
                title={t('settings:analysis.runtime.refresh')}
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', refreshingHealth && 'animate-spin')}
                  strokeWidth={1.75}
                />
                <span>{t('settings:analysis.runtime.refresh')}</span>
              </Button>
            </div>
          </div>

          {/* TransNetV2 Model Row */}
          <div className="space-y-2.5 px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-fg-1">
                {t('settings:analysis.runtime.model')}
              </span>
              {modelStatus?.ready ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/12 px-2.5 py-0.5 text-[12px] font-medium text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('settings:analysis.runtime.modelReady')}</span>
                  {modelStatus.sizeBytes ? (
                    <span className="font-mono text-[11px] tabular-nums opacity-85">
                      ({formatBytes(modelStatus.sizeBytes)})
                    </span>
                  ) : null}
                </span>
              ) : modelStatus?.downloading ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] tabular-nums text-accent">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {t('settings:analysis.runtime.modelDownloading', { pct: downloadPct })}
                  </span>
                </span>
              ) : (
                <div className="flex items-center gap-2.5">
                  <span className="rounded-full bg-warning/14 px-2.5 py-0.5 text-[12px] font-medium text-warning">
                    {t('settings:analysis.runtime.modelMissing')}
                  </span>
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={() => void triggerModelDownload()}
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t('settings:analysis.runtime.downloadModel')}</span>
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
              <div className="flex flex-col gap-1 pt-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <span className="shrink-0 text-[12px] text-fg-3">
                  {t('settings:analysis.runtime.modelPath')}
                </span>
                <code
                  className="truncate rounded bg-surface-1/80 px-2 py-0.5 font-mono text-[11px] text-fg-2 select-text"
                  title={modelStatus.path}
                >
                  {modelStatus.path}
                </code>
              </div>
            )}
          </div>

          {/* Data Directory Row */}
          <div className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-[13px] font-medium text-fg-1">
                {t('settings:analysis.runtime.dataDir')}
              </div>
              <div className="truncate font-mono text-[11px] text-fg-2 select-text" title={dataDir ?? undefined}>
                {dataDir ?? t('settings:analysis.runtime.dataDirUnavailable')}
              </div>
            </div>
            {isElectron && desktopBridge?.openDataDir && (
              <Button
                variant="default"
                size="sm"
                onClick={handleOpenDataDir}
                className="shrink-0"
              >
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{t('settings:analysis.runtime.openFolder')}</span>
              </Button>
            )}
          </div>
        </div>
      ),
    },
    {
      id: 'analysis.resetPrefs',
      category: 'analysis',
      groupKey: 'reset',
      title: t('settings:analysis.resetPrefs.title'),
      description: t('settings:analysis.resetPrefs.description'),
      keywords: t('settings:analysis.resetPrefs.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:analysis.resetPrefs.title')}
          description={t('settings:analysis.resetPrefs.description')}
          control={
            <Popover open={resetPopoverOpen} onOpenChange={setResetPopoverOpen}>
              <PopoverTrigger asChild>
                <Button variant="danger" size="sm">
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('settings:analysis.resetPrefs.button')}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 space-y-3">
                <div className="space-y-1">
                  <h4 className="text-[13px] font-semibold text-fg-1">
                    {t('settings:analysis.resetPrefs.confirmTitle')}
                  </h4>
                  <p className="text-[12px] leading-relaxed text-fg-2">
                    {t('settings:analysis.resetPrefs.confirmDescription')}
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setResetPopoverOpen(false)}
                  >
                    {t('common:cancel')}
                  </Button>
                  <Button variant="danger" size="xs" onClick={handleConfirmReset}>
                    {t('settings:analysis.resetPrefs.confirmAction')}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          }
        />
      ),
    },

    // === About ===
    {
      id: 'about.overview',
      category: 'about',
      title: t('settings:about.title'),
      description: t('settings:about.tagline'),
      keywords: t('settings:about.keywords'),
      render: () => (
        <div className="relative overflow-hidden p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 left-12 h-36 w-56 rounded-full bg-accent/14 blur-3xl"
          />

          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <CutawayAppIcon className="h-14 w-14 shrink-0 rounded-2xl shadow-md ring-1 ring-line-strong" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CutawayWordmark className="h-[20px] w-auto text-fg-1" />
                  <span className="rounded-full border border-line-strong bg-surface-1 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-fg-2">
                    {t('settings:about.version', { version: appVersion })}
                  </span>
                  <span className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                    {runtimeLabel}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-fg-2">
                  {t('settings:about.tagline')}
                </p>
              </div>
            </div>

            <Button
              variant="default"
              size="sm"
              onClick={() => setAboutOpen(true)}
              className="shrink-0 self-start sm:self-center"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{t('settings:about.openDialog')}</span>
            </Button>
          </div>

          <div className="relative mt-5 border-t border-line pt-3.5 font-mono text-[11px] text-fg-3">
            {t('settings:about.stack')}
          </div>
        </div>
      ),
    },
  ];

  // Search filtering
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchTokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];
  const isSearching = searchTokens.length > 0;

  const matchedItems = isSearching
    ? settingItems.filter((item) =>
        matchesSearch(item, t(`settings:categories.${item.category}.label`), searchTokens),
      )
    : [];

  const matchCountsByCategory = React.useMemo(() => {
    const counts: Record<SettingsCategoryId, number> = {
      general: 0,
      appearance: 0,
      playback: 0,
      storyboard: 0,
      analysis: 0,
      about: 0,
    };
    if (!isSearching) return counts;
    for (const item of matchedItems) {
      counts[item.category] += 1;
    }
    return counts;
  }, [isSearching, matchedItems]);

  // Group items for active category view
  const activeCategoryGroups = React.useMemo(() => {
    const items = settingItems.filter((item) => item.category === activeCategory);
    const groups: Array<{ groupKey?: SettingsGroupKey; items: SettingItemDefinition[] }> = [];
    for (const item of items) {
      const existing = groups.find((g) => g.groupKey === item.groupKey);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ groupKey: item.groupKey, items: [item] });
      }
    }
    return groups;
  }, [settingItems, activeCategory]);

  // Group search results by category
  const searchResultGroups = React.useMemo(() => {
    if (!isSearching) return [];
    const groups: Array<{ category: CategoryMeta; items: SettingItemDefinition[] }> = [];
    for (const cat of CATEGORIES) {
      const items = matchedItems.filter((item) => item.category === cat.id);
      if (items.length > 0) {
        groups.push({ category: cat, items });
      }
    }
    return groups;
  }, [isSearching, matchedItems]);

  const handleSelectCategory = (id: SettingsCategoryId) => {
    setSettingsSection(id);
    if (isSearching) {
      setSearchQuery('');
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden rounded-lg border border-line bg-surface-1 select-none">
      {/* Left Navigation Sidebar */}
      <aside className="flex w-[228px] shrink-0 flex-col border-r border-line bg-surface-1/60">
        {/* Search Input */}
        <div className="p-3 pb-2">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-3"
              strokeWidth={1.75}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.preventDefault();
                  setSearchQuery('');
                }
              }}
              placeholder={t('settings:searchPlaceholder')}
              aria-label={t('settings:searchPlaceholder')}
              className={cn(
                'h-8 w-full rounded-md border border-line bg-surface-2/70 pl-8 pr-7 text-[12.5px] text-fg-1 placeholder:text-fg-3 select-text',
                'transition-colors focus:border-accent/60 focus:bg-surface-2 focus:outline-none focus:ring-2 focus:ring-accent/25',
              )}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label={t('settings:clearSearch')}
                className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Category Navigation List */}
        <nav
          aria-label={t('settings:title')}
          className="flex-1 space-y-0.5 overflow-y-auto px-2 py-1.5"
        >
          {CATEGORIES.map((category) => {
            const Icon = category.icon;
            const isActive = !isSearching && activeCategory === category.id;
            const matchCount = matchCountsByCategory[category.id];
            const dimmed = isSearching && matchCount === 0;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => handleSelectCategory(category.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors duration-100 select-none cursor-pointer',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                  isActive
                    ? 'bg-accent-soft font-medium text-fg-1'
                    : dimmed
                      ? 'text-fg-3 hover:bg-surface-2/60 hover:text-fg-2'
                      : 'text-fg-2 hover:bg-surface-2/80 hover:text-fg-1',
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    isActive ? 'text-accent' : dimmed ? 'text-fg-disabled' : 'text-fg-3',
                  )}
                  strokeWidth={1.75}
                />
                <span className="min-w-0 flex-1 truncate text-left">
                  {t(`settings:categories.${category.id}.label`)}
                </span>
                {isSearching && matchCount > 0 && (
                  <span className="rounded-full bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-accent">
                    {matchCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right Content Pane */}
      <div ref={contentScrollRef} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[720px] space-y-6 px-8 py-6">
          {isSearching ? (
            <>
              {/* Unified Search Results Header */}
              <div className="flex items-baseline justify-between gap-4 border-b border-line pb-4">
                <div>
                  <h1 className="text-[18px] font-semibold tracking-tight text-fg-1">
                    {t('settings:searchResultsTitle')}
                  </h1>
                  <p className="mt-0.5 text-[12.5px] text-fg-2">
                    {t('settings:searchResultsCount', { count: matchedItems.length })}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  {t('settings:clearSearch')}
                </Button>
              </div>

              {searchResultGroups.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface-2/30 px-6 py-14 text-center">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-surface-2 text-fg-3">
                    <Search className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                  <h2 className="text-[14px] font-medium text-fg-1">
                    {t('settings:searchEmptyTitle')}
                  </h2>
                  <p className="mt-1 max-w-sm text-[12.5px] text-fg-2">
                    {t('settings:searchEmptyDescription')}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                  >
                    {t('settings:clearSearch')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-6">
                  {searchResultGroups.map(({ category, items }) => {
                    const CatIcon = category.icon;
                    return (
                      <section key={category.id} className="space-y-2">
                        <div className="flex items-center gap-2 px-0.5 text-[12px] font-semibold tracking-wide text-fg-3">
                          <CatIcon className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
                          <span>{t(`settings:categories.${category.id}.label`)}</span>
                        </div>
                        <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
                          {items.map((item) => (
                            <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Active Category Header */}
              <header className="border-b border-line pb-4">
                <h1 className="text-[18px] font-semibold tracking-tight text-fg-1">
                  {t(`settings:categories.${activeCategory}.label`)}
                </h1>
                <p className="mt-1 text-[13px] text-fg-2">
                  {t(`settings:categories.${activeCategory}.description`)}
                </p>
              </header>

              {/* Grouped Native Setting Cards */}
              <div className="space-y-6">
                {activeCategoryGroups.map((group, idx) => (
                  <section key={group.groupKey ?? idx} className="space-y-2">
                    {group.groupKey && (
                      <h2 className="px-0.5 text-[12px] font-semibold tracking-wide text-fg-3">
                        {t(`settings:groups.${group.groupKey}`)}
                      </h2>
                    )}
                    <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
                      {group.items.map((item) => (
                        <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
