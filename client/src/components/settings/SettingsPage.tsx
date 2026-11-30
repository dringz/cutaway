import { isStaticWeb, runtimeCapabilities } from '@/lib/runtime';
import { OfflineStatus } from '@/components/WebRuntime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  LayoutGrid,
  Loader2,
  Palette,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { StorageDirInfo } from '@shared/types';
import { formatShortcut } from '@/commands/formatShortcut';
import {
  ApiError,
  addStorageDir,
  listStorageDirs,
  removeStorageDir,
  setPrimaryStorageDir,
} from '@/lib/api';
import {
  getDesktopBridge,
  isElectronDesktop,
  listSystemFonts,
  openDataDir,
  openDirectoryDialog,
} from '@/lib/desktop';
import { cn, formatBytes } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import {
  UI_ZOOM_STEPS,
  usePrefsStore,
  type AutoOpenBehavior,
  type DensityPref,
  type LanguagePref,
  type LatinFontPref,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const GITHUB_REPO_URL = 'https://github.com/dringz/cutaway';

type StatusTone = 'success' | 'danger' | 'warning' | 'accent' | 'neutral';

const STATUS_DOT_CLASS: Record<StatusTone, string> = {
  success: 'bg-success',
  danger: 'bg-cut',
  warning: 'bg-warning',
  accent: 'bg-accent',
  neutral: 'bg-fg-3',
};

function RuntimeStatusPill({
  tone,
  label,
  loading = false,
  mono = false,
}: {
  tone: StatusTone;
  label: string;
  loading?: boolean;
  mono?: boolean;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface-3/85 px-2.5 text-[12px] font-medium text-fg-1',
        mono && 'font-mono tabular-nums',
      )}
    >
      {loading ? (
        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-accent" />
      ) : (
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT_CLASS[tone])} />
      )}
      <span>{label}</span>
    </span>
  );
}

function GitHubIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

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
  | 'typography'
  | 'timeline'
  | 'playback'
  | 'cards'
  | 'defaults'
  | 'runtime'
  | 'storage'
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
const MAX_VISIBLE_FONTS = 250;

// Module-scope cache for lazy system font enumeration
let cachedSystemFonts: string[] | null = null;
let systemFontsPromise: Promise<string[]> | null = null;

function canQuerySystemFonts(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof window.queryLocalFonts === 'function' || isElectronDesktop();
}

async function loadSystemFontsOnce(): Promise<string[]> {
  if (cachedSystemFonts !== null) {
    return cachedSystemFonts;
  }
  if (systemFontsPromise) {
    return systemFontsPromise;
  }

  systemFontsPromise = (async () => {
    let fonts: string[] = [];

    // 1. Try browser Local Font Access API first
    if (typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function') {
      try {
        const entries = await window.queryLocalFonts();
        const families = new Set<string>();
        for (const entry of entries) {
          const fam = typeof entry?.family === 'string' ? entry.family.trim() : '';
          if (fam && !fam.startsWith('.')) {
            families.add(fam);
          }
        }
        fonts = Array.from(families).sort((a, b) =>
          a.localeCompare(b, undefined, { sensitivity: 'base' }),
        );
      } catch {
        // Fall through to desktop bridge
      }
    }

    // 2. Fallback to Electron desktop bridge font enumeration
    if (fonts.length === 0) {
      try {
        const fromDesktop = await listSystemFonts();
        if (Array.isArray(fromDesktop) && fromDesktop.length > 0) {
          const unique = new Set<string>();
          for (const fam of fromDesktop) {
            const trimmed = typeof fam === 'string' ? fam.trim() : '';
            if (trimmed && !trimmed.startsWith('.')) {
              unique.add(trimmed);
            }
          }
          fonts = Array.from(unique).sort((a, b) =>
            a.localeCompare(b, undefined, { sensitivity: 'base' }),
          );
        }
      } catch {
        fonts = [];
      }
    }

    cachedSystemFonts = fonts;
    systemFontsPromise = null;
    return fonts;
  })();

  return systemFontsPromise;
}

interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
}

function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 items-center rounded-md bg-surface-2 p-0.5 text-fg-2"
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
              'rounded-sm px-2.5 py-1 text-[12px] leading-tight whitespace-nowrap transition-colors duration-100 select-none cursor-pointer',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
              selected ? 'bg-surface-3 font-medium text-fg-1' : 'text-fg-2 hover:text-fg-1',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface FallbackFontPickerProps {
  value: string;
  onChange: (font: string) => void;
}

function FallbackFontPicker({ value, onChange }: FallbackFontPickerProps): React.JSX.Element {
  const { t } = useTranslation(['settings']);
  const [open, setOpen] = React.useState(false);
  const [fonts, setFonts] = React.useState<string[] | null>(() => cachedSystemFonts);
  const [loading, setLoading] = React.useState(false);
  const [unavailable, setUnavailable] = React.useState<boolean>(() => !canQuerySystemFonts());
  const [filter, setFilter] = React.useState('');
  const filterInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen);
      if (!nextOpen) {
        setFilter('');
        return;
      }

      if (cachedSystemFonts !== null) {
        setFonts(cachedSystemFonts);
        if (cachedSystemFonts.length === 0) {
          setUnavailable(true);
          setOpen(false);
        }
        return;
      }

      setLoading(true);
      void loadSystemFontsOnce().then((loaded) => {
        setLoading(false);
        setFonts(loaded);
        if (loaded.length === 0) {
          setUnavailable(true);
          setOpen(false);
        }
      });
    },
    [],
  );

  React.useEffect(() => {
    if (open && !loading && fonts && fonts.length > 0) {
      const timer = window.setTimeout(() => {
        filterInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, loading, fonts]);

  const filteredFonts = React.useMemo(() => {
    if (!fonts) return [];
    const q = filter.trim().toLowerCase();
    const matches = q ? fonts.filter((f) => f.toLowerCase().includes(q)) : fonts;
    return matches.slice(0, MAX_VISIBLE_FONTS);
  }, [fonts, filter]);

  const trimmedValue = value.trim();

  // Graceful fallback to clean text input when system font enumeration is unavailable
  if (unavailable) {
    return (
      <div className="flex items-center gap-1.5">
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t('settings:appearance.fallbackFont.inputPlaceholder')}
          aria-label={t('settings:appearance.fallbackFont.title')}
          className="w-[200px] select-text"
        />
        {trimmedValue && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => onChange('')}
                aria-label={t('settings:appearance.fallbackFont.clearTooltip')}
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('settings:appearance.fallbackFont.clearTooltip')}</TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-label={t('settings:appearance.fallbackFont.title')}
            className={cn(
              'group inline-flex h-[var(--control-sm)] w-[180px] items-center justify-between gap-2 rounded-md border border-line bg-surface-2/70 px-2.5 text-[12.5px] text-fg-1 transition-colors hover:border-line-strong hover:bg-surface-2 focus:outline-none focus:border-accent cursor-pointer whitespace-nowrap',
              open && 'border-accent',
            )}
          >
            <span className="truncate text-left text-fg-1">
              {trimmedValue || t('settings:appearance.fallbackFont.autoOption')}
            </span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-fg-3 transition-transform duration-150',
                open && 'rotate-180',
              )}
              strokeWidth={1.75}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[260px] p-1.5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-fg-3">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t('settings:appearance.fallbackFont.loading')}</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-3"
                  strokeWidth={1.75}
                />
                <Input
                  ref={filterInputRef}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={t('settings:appearance.fallbackFont.searchPlaceholder')}
                  className="h-7 pl-7 pr-6 text-[12px] select-text"
                />
                {filter && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('');
                      filterInputRef.current?.focus();
                    }}
                    aria-label={t('settings:clearSearch')}
                    className="absolute right-1 flex h-5 w-5 items-center justify-center rounded-sm text-fg-3 hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              <div className="max-h-[224px] overflow-y-auto py-0.5">
                {!filter.trim() && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onChange('');
                        setOpen(false);
                      }}
                      className={cn(
                        'relative flex h-[30px] w-full items-center gap-2 rounded-sm pl-7 pr-2.5 text-left text-[12.5px] transition-colors cursor-pointer select-none',
                        !trimmedValue
                          ? 'bg-surface-3/70 font-medium text-fg-1'
                          : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
                      )}
                    >
                      {!trimmedValue && (
                        <Check
                          className="absolute left-2 h-3.5 w-3.5 text-accent"
                          strokeWidth={2}
                        />
                      )}
                      <span className="truncate">
                        {t('settings:appearance.fallbackFont.autoOption')}
                      </span>
                    </button>
                    <div className="my-1 h-px bg-line" />
                  </>
                )}

                {filteredFonts.length === 0 ? (
                  <div className="py-5 text-center text-[12px] text-fg-3">
                    {t('settings:appearance.fallbackFont.noMatches')}
                  </div>
                ) : (
                  filteredFonts.map((fontName) => {
                    const active = trimmedValue === fontName;
                    return (
                      <button
                        key={fontName}
                        type="button"
                        onClick={() => {
                          onChange(fontName);
                          setOpen(false);
                        }}
                        className={cn(
                          'relative flex h-[30px] w-full items-center gap-2 rounded-sm pl-7 pr-2.5 text-left text-[12.5px] transition-colors cursor-pointer select-none',
                          active
                            ? 'bg-surface-3/70 font-medium text-fg-1'
                            : 'text-fg-1 hover:bg-surface-3',
                        )}
                      >
                        {active && (
                          <Check
                            className="absolute left-2 h-3.5 w-3.5 text-accent"
                            strokeWidth={2}
                          />
                        )}
                        <span className="truncate">{fontName}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {trimmedValue && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onChange('')}
              aria-label={t('settings:appearance.fallbackFont.clearTooltip')}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('settings:appearance.fallbackFont.clearTooltip')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

interface SettingRowProps {
  title: string;
  description?: string;
  control: React.ReactNode;
  vertical?: boolean;
}

function SettingRow({
  title,
  description,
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

function matchesSearch(
  item: SettingItemDefinition,
  categoryLabel: string,
  tokens: string[],
): boolean {
  const haystack = `${item.title} ${item.description} ${item.keywords} ${categoryLabel}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation(['settings', 'common']);

  const rawSection = useUIStore((s) => s.settingsSection);
  const setSettingsSection = useUIStore((s) => s.setSettingsSection);
  const setAboutOpen = useUIStore((s) => s.setAboutOpen);
  const setOnboardingOpen = useUIStore((s) => s.setOnboardingOpen);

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
  const uiZoom = usePrefsStore((s) => s.uiZoom);
  const setUiZoom = usePrefsStore((s) => s.setUiZoom);
  const resetUiZoom = usePrefsStore((s) => s.resetUiZoom);
  const density = usePrefsStore((s) => s.density);
  const setDensity = usePrefsStore((s) => s.setDensity);
  const pointerCursor = usePrefsStore((s) => s.pointerCursor);
  const setPointerCursor = usePrefsStore((s) => s.setPointerCursor);
  const latinFont = usePrefsStore((s) => s.latinFont);
  const setLatinFont = usePrefsStore((s) => s.setLatinFont);
  const fallbackFont = usePrefsStore((s) => s.fallbackFont);
  const setFallbackFont = usePrefsStore((s) => s.setFallbackFont);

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
  const [resetDialogOpen, setResetDialogOpen] = React.useState(false);
  const [modelDetailsOpen, setModelDetailsOpen] = React.useState(false);
  const [refreshingHealth, setRefreshingHealth] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState(FALLBACK_APP_VERSION);

  // Multi-directory storage state
  const [storageDirs, setStorageDirs] = React.useState<StorageDirInfo[]>([]);
  const [storageLoading, setStorageLoading] = React.useState(true);
  const [storageBusyId, setStorageBusyId] = React.useState<string | null>(null);
  const [storageAdding, setStorageAdding] = React.useState(false);
  const [storageError, setStorageError] = React.useState<string | null>(null);
  const [webAddOpen, setWebAddOpen] = React.useState(false);
  const [webDirPath, setWebDirPath] = React.useState('');

  const contentScrollRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const isElectron = isElectronDesktop();
  const desktopBridge = getDesktopBridge();

  const fetchStorageDirs = React.useCallback(async () => {
    setStorageLoading(true);
    try {
      const res = await listStorageDirs();
      setStorageDirs(res.dirs ?? []);
      setStorageError(null);
    } catch {
      // Keep previous list on transient error
    } finally {
      setStorageLoading(false);
    }
  }, []);

  // Fetch health, storage dirs & Electron app version on mount
  React.useEffect(() => {
    void fetchHealth();
    if (runtimeCapabilities.manageStorageDirectories) void fetchStorageDirs();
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
  }, [fetchHealth, fetchStorageDirs, desktopBridge]);

  // Reset scroll to top when active category changes
  React.useEffect(() => {
    contentScrollRef.current?.scrollTo({ top: 0 });
  }, [activeCategory]);

  const handleRefreshHealth = React.useCallback(async () => {
    setRefreshingHealth(true);
    try {
      await Promise.all([fetchHealth(), fetchStorageDirs()]);
    } finally {
      setRefreshingHealth(false);
    }
  }, [fetchHealth, fetchStorageDirs]);

  const handleAddStorageDir = React.useCallback(
    async (dirPath: string) => {
      const cleaned = dirPath.trim();
      if (!cleaned) return;
      setStorageAdding(true);
      setStorageError(null);
      try {
        const res = await addStorageDir(cleaned);
        setStorageDirs(res.dirs ?? []);
        setWebDirPath('');
        setWebAddOpen(false);
      } catch (err) {
        setStorageError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : t('settings:analysis.storage.errorGeneric'),
        );
      } finally {
        setStorageAdding(false);
      }
    },
    [t],
  );

  const handleClickAddFolder = React.useCallback(async () => {
    setStorageError(null);
    if (isElectron) {
      const chosen = await openDirectoryDialog({
        title: t('settings:analysis.storage.addFolderDialogTitle'),
      });
      if (chosen) {
        await handleAddStorageDir(chosen);
      }
      return;
    }
    setWebAddOpen((prev) => !prev);
  }, [isElectron, t, handleAddStorageDir]);

  const handleSetPrimaryStorageDir = React.useCallback(
    async (id: string) => {
      setStorageBusyId(id);
      setStorageError(null);
      try {
        const res = await setPrimaryStorageDir(id);
        setStorageDirs(res.dirs ?? []);
      } catch (err) {
        setStorageError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : t('settings:analysis.storage.errorGeneric'),
        );
      } finally {
        setStorageBusyId(null);
      }
    },
    [t],
  );

  const handleRemoveStorageDir = React.useCallback(
    async (id: string) => {
      setStorageBusyId(id);
      setStorageError(null);
      try {
        const res = await removeStorageDir(id);
        setStorageDirs(res.dirs ?? []);
      } catch (err) {
        setStorageError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : t('settings:analysis.storage.errorGeneric'),
        );
      } finally {
        setStorageBusyId(null);
      }
    },
    [t],
  );

  const handleConfirmReset = React.useCallback(() => {
    resetPrefs();
    setResetDialogOpen(false);
  }, [resetPrefs]);

  const downloadPct = Math.round(modelStatus?.progress ?? 0);
  const resetZoomShortcut = React.useMemo(() => formatShortcut('Mod+0'), []);

  // Ensure current zoom factor is always present in Select options
  const zoomOptions = React.useMemo(() => {
    const roundedCurrent = Math.round(uiZoom * 100) / 100;
    const set = new Set<number>(UI_ZOOM_STEPS);
    set.add(roundedCurrent);
    return Array.from(set).sort((a, b) => a - b);
  }, [uiZoom]);

  const normalizedZoomValue = String(Math.round(uiZoom * 100) / 100);
  const isCustomZoom = Math.abs(uiZoom - 1) > 0.001;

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
            <Select value={language} onValueChange={(v) => setLanguage(v as LanguagePref)}>
              <SelectTrigger
                aria-label={t('settings:general.language.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">{t('settings:general.language.system')}</SelectItem>
                <SelectItem value="zh-CN">{t('settings:general.language.zhCN')}</SelectItem>
                <SelectItem value="en">{t('settings:general.language.en')}</SelectItem>
              </SelectContent>
            </Select>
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
            <Select
              value={autoOpenOnComplete}
              onValueChange={(v) => setAutoOpenOnComplete(v as AutoOpenBehavior)}
            >
              <SelectTrigger
                aria-label={t('settings:general.autoOpenOnComplete.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="never">
                  {t('settings:general.autoOpenOnComplete.never')}
                </SelectItem>
                <SelectItem value="when-idle">
                  {t('settings:general.autoOpenOnComplete.whenIdle')}
                </SelectItem>
                <SelectItem value="always">
                  {t('settings:general.autoOpenOnComplete.always')}
                </SelectItem>
              </SelectContent>
            </Select>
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
    {
      id: 'general.onboarding',
      category: 'general',
      groupKey: 'workflow',
      title: t('settings:general.onboarding.title'),
      description: t('settings:general.onboarding.description'),
      keywords: t('settings:general.onboarding.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:general.onboarding.title')}
          description={t('settings:general.onboarding.description')}
          control={
            <Button variant="default" size="sm" onClick={() => setOnboardingOpen(true)}>
              <Compass className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{t('settings:general.onboarding.button')}</span>
            </Button>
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
      id: 'appearance.uiZoom',
      category: 'appearance',
      groupKey: 'interface',
      title: t('settings:appearance.uiZoom.title'),
      description: t('settings:appearance.uiZoom.description', { shortcut: resetZoomShortcut }),
      keywords: t('settings:appearance.uiZoom.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:appearance.uiZoom.title')}
          description={t('settings:appearance.uiZoom.description', {
            shortcut: resetZoomShortcut,
          })}
          control={
            <div className="flex items-center gap-2">
              {isCustomZoom && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="sm" onClick={resetUiZoom}>
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{t('settings:appearance.uiZoom.reset')}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {t('settings:appearance.uiZoom.resetTooltip', {
                      shortcut: resetZoomShortcut,
                    })}
                  </TooltipContent>
                </Tooltip>
              )}
              <Select
                value={normalizedZoomValue}
                onValueChange={(v) => {
                  const parsed = Number(v);
                  if (Number.isFinite(parsed)) {
                    setUiZoom(parsed);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t('settings:appearance.uiZoom.title')}
                  className="w-[120px] font-mono tabular-nums"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {zoomOptions.map((step) => (
                    <SelectItem
                      key={step}
                      value={String(step)}
                      className="font-mono tabular-nums"
                    >
                      {`${Math.round(step * 100)}%`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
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
    {
      id: 'appearance.latinFont',
      category: 'appearance',
      groupKey: 'typography',
      title: t('settings:appearance.latinFont.title'),
      description: t('settings:appearance.latinFont.description'),
      keywords: t('settings:appearance.latinFont.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:appearance.latinFont.title')}
          description={t('settings:appearance.latinFont.description')}
          control={
            <Select
              value={latinFont}
              onValueChange={(v) => setLatinFont(v as LatinFontPref)}
            >
              <SelectTrigger
                aria-label={t('settings:appearance.latinFont.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bundled">
                  {t('settings:appearance.latinFont.bundled')}
                </SelectItem>
                <SelectItem value="system">
                  {t('settings:appearance.latinFont.system')}
                </SelectItem>
              </SelectContent>
            </Select>
          }
        />
      ),
    },
    {
      id: 'appearance.fallbackFont',
      category: 'appearance',
      groupKey: 'typography',
      title: t('settings:appearance.fallbackFont.title'),
      description: t('settings:appearance.fallbackFont.description'),
      keywords: t('settings:appearance.fallbackFont.keywords'),
      render: () => (
        <SettingRow
          title={t('settings:appearance.fallbackFont.title')}
          description={t('settings:appearance.fallbackFont.description')}
          control={<FallbackFontPicker value={fallbackFont} onChange={setFallbackFont} />}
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
            <Select
              value={timelineHoverMode}
              onValueChange={(v) => setTimelineHoverMode(v as TimelineHoverMode)}
            >
              <SelectTrigger
                aria-label={t('settings:playback.timelineHoverMode.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="anchored">
                  {t('settings:playback.timelineHoverMode.anchored')}
                </SelectItem>
                <SelectItem value="cursor">
                  {t('settings:playback.timelineHoverMode.cursor')}
                </SelectItem>
              </SelectContent>
            </Select>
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
          control={
            <Select
              value={timelinePreset}
              onValueChange={(v) => setTimelinePreset(v as TimelinePreset)}
            >
              <SelectTrigger
                aria-label={t('settings:playback.timelinePreset.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="overview">
                  {t('settings:playback.timelinePreset.overview')}
                </SelectItem>
                <SelectItem value="pacing">
                  {t('settings:playback.timelinePreset.pacing')}
                </SelectItem>
                <SelectItem value="review">
                  {t('settings:playback.timelinePreset.review')}
                </SelectItem>
                <SelectItem value="all">{t('settings:playback.timelinePreset.all')}</SelectItem>
                {timelinePreset === 'custom' && (
                  <SelectItem value="custom">
                    {t('settings:playback.timelinePreset.customBadge')}
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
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
            <Select
              value={defaultTimecodeMode}
              onValueChange={(v) => setDefaultTimecodeMode(v as TimecodeDisplayMode)}
            >
              <SelectTrigger
                aria-label={t('settings:playback.defaultTimecodeMode.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tc">
                  {t('settings:playback.defaultTimecodeMode.tc')}
                </SelectItem>
                <SelectItem value="frames">
                  {t('settings:playback.defaultTimecodeMode.frames')}
                </SelectItem>
                <SelectItem value="seconds">
                  {t('settings:playback.defaultTimecodeMode.seconds')}
                </SelectItem>
              </SelectContent>
            </Select>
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
            <Select
              value={String(defaultPlaybackRate)}
              onValueChange={(v) => {
                const parsed = Number(v);
                if (Number.isFinite(parsed)) {
                  setDefaultPlaybackRate(parsed);
                }
              }}
            >
              <SelectTrigger
                aria-label={t('settings:playback.defaultPlaybackRate.title')}
                className="w-[180px] font-mono tabular-nums"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PLAYBACK_RATES.map((rate) => (
                  <SelectItem
                    key={rate}
                    value={String(rate)}
                    className="font-mono tabular-nums"
                  >
                    {t('settings:playback.defaultPlaybackRate.rate', { rate })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <Select
              value={storyboardPreviewMode}
              onValueChange={(v) => setStoryboardPreviewMode(v as StoryboardPreviewMode)}
            >
              <SelectTrigger
                aria-label={t('settings:storyboard.previewMode.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="scrub">
                  {t('settings:storyboard.previewMode.scrub')}
                </SelectItem>
                <SelectItem value="midpoint">
                  {t('settings:storyboard.previewMode.midpoint')}
                </SelectItem>
                <SelectItem value="start">
                  {t('settings:storyboard.previewMode.start')}
                </SelectItem>
              </SelectContent>
            </Select>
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
            <Select
              value={storyboardDensity}
              onValueChange={(v) => setStoryboardDensity(v as StoryboardDensity)}
            >
              <SelectTrigger
                aria-label={t('settings:storyboard.density.title')}
                className="w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="compact">
                  {t('settings:storyboard.density.compact')}
                </SelectItem>
                <SelectItem value="normal">
                  {t('settings:storyboard.density.normal')}
                </SelectItem>
                <SelectItem value="large">
                  {t('settings:storyboard.density.large')}
                </SelectItem>
              </SelectContent>
            </Select>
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
            <div className="flex w-[228px] items-center gap-3">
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
              <span className="min-w-[68px] shrink-0 whitespace-nowrap rounded border border-line bg-surface-1 px-2 py-0.5 text-right font-mono text-[12px] font-medium tabular-nums text-fg-1">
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
            <div className="flex w-[228px] items-center gap-3">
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
              <span className="min-w-[68px] shrink-0 whitespace-nowrap rounded border border-line bg-surface-1 px-2 py-0.5 text-right font-mono text-[12px] font-medium tabular-nums text-fg-1">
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
            <Select
              value={String(defaultPacingWindowSec)}
              onValueChange={(v) => {
                const parsed = Number(v);
                if (Number.isFinite(parsed)) {
                  setDefaultPacingWindowSec(parsed);
                }
              }}
            >
              <SelectTrigger
                aria-label={t('settings:analysis.pacingWindowSec.title')}
                className="w-[180px] font-mono tabular-nums"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PACING_WINDOWS.map((sec) => (
                  <SelectItem
                    key={sec}
                    value={String(sec)}
                    className="font-mono tabular-nums"
                  >
                    {t('settings:analysis.pacingWindowSec.value', { sec })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
      render: () => isStaticWeb ? <OfflineStatus variant="settings" /> : (
        <div className="divide-y divide-line">
          {/* FFmpeg Row */}
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <span className="text-[13px] font-medium text-fg-1">
              {t('settings:analysis.runtime.ffmpeg')}
            </span>
            {ffmpegOk === true ? (
              <RuntimeStatusPill tone="success" label={t('settings:analysis.runtime.ffmpegReady')} />
            ) : ffmpegOk === false ? (
              <RuntimeStatusPill tone="danger" label={t('settings:analysis.runtime.ffmpegMissing')} />
            ) : (
              <RuntimeStatusPill tone="neutral" label={t('common:loading')} loading />
            )}
          </div>

          {/* TransNetV2 Model Row */}
          <div className="space-y-2.5 px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-fg-1">
                {t('settings:analysis.runtime.model')}
              </span>
              {modelStatus?.ready ? (
                <RuntimeStatusPill tone="success" label={t('settings:analysis.runtime.modelReady')} />
              ) : modelStatus?.downloading ? (
                <RuntimeStatusPill
                  tone="accent"
                  loading
                  mono
                  label={t('settings:analysis.runtime.modelDownloading', { pct: downloadPct })}
                />
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={() => void triggerModelDownload()}
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t('settings:analysis.runtime.downloadModel')}</span>
                  </Button>
                  <RuntimeStatusPill
                    tone="warning"
                    label={t('settings:analysis.runtime.modelMissing')}
                  />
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

            {(modelStatus?.path || modelStatus?.sizeBytes) && (
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setModelDetailsOpen((prev) => !prev)}
                  aria-expanded={modelDetailsOpen}
                  className="inline-flex items-center gap-1 text-[12px] text-fg-3 transition-colors hover:text-fg-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 rounded-sm"
                >
                  <ChevronRight
                    className={cn(
                      'h-3.5 w-3.5 transition-transform duration-150',
                      modelDetailsOpen && 'rotate-90',
                    )}
                    strokeWidth={1.75}
                  />
                  <span>{t('settings:analysis.runtime.modelDetails')}</span>
                </button>

                {modelDetailsOpen && (
                  <div className="mt-2 space-y-2 rounded-md bg-surface-1/75 px-3 py-2.5 text-[12px]">
                    {modelStatus.sizeBytes ? (
                      <div className="flex items-center justify-between gap-4">
                        <span className="shrink-0 text-fg-3">
                          {t('settings:analysis.runtime.modelSize')}
                        </span>
                        <span className="font-mono text-[11.5px] tabular-nums text-fg-2">
                          {formatBytes(modelStatus.sizeBytes)}
                        </span>
                      </div>
                    ) : null}

                    {modelStatus.path ? (
                      <div className="flex items-center justify-between gap-4">
                        <span className="shrink-0 text-fg-3">
                          {t('settings:analysis.runtime.modelPath')}
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <code className="min-w-0 truncate font-mono text-[11px] text-fg-2 select-text">
                              {modelStatus.path}
                            </code>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-[420px] break-all font-mono text-[11px]">
                            {modelStatus.path}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Left-aligned Refresh Action Bar so status pills remain flush-right */}
          <div className="flex items-center bg-surface-1/35 px-4 py-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void handleRefreshHealth()}
              disabled={refreshingHealth}
              className="-ml-2 text-fg-2"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', refreshingHealth && 'animate-spin')}
                strokeWidth={1.75}
              />
              <span>{t('settings:analysis.runtime.refresh')}</span>
            </Button>
          </div>
        </div>
      ),
    },
    {
      id: 'analysis.storage',
      category: 'analysis',
      groupKey: 'storage',
      title: t('settings:analysis.storage.title'),
      description: t('settings:analysis.storage.description'),
      keywords: t('settings:analysis.storage.keywords'),
      render: () => (
        <div className="divide-y divide-line">
          {/* Card Header with Add Folder action */}
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-fg-1">
                {t('settings:analysis.storage.title')}
              </div>
              <p className="mt-0.5 text-[12px] text-fg-2">
                {t('settings:analysis.storage.description')}
              </p>
            </div>
            <Button
              variant="default"
              size="sm"
              disabled={storageAdding}
              onClick={() => void handleClickAddFolder()}
              className="shrink-0"
            >
              {storageAdding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <FolderPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{t('settings:analysis.storage.addFolder')}</span>
            </Button>
          </div>

          {/* Web Inline Folder Path Input */}
          {!isElectron && webAddOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAddStorageDir(webDirPath);
              }}
              className="flex items-center gap-2 bg-surface-1/60 px-4 py-3"
            >
              <Input
                value={webDirPath}
                onChange={(e) => setWebDirPath(e.target.value)}
                placeholder={t('settings:analysis.storage.addPlaceholder')}
                aria-label={t('settings:analysis.storage.addPlaceholder')}
                className="min-w-0 flex-1 font-mono text-[12px] select-text"
                autoFocus
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={storageAdding || !webDirPath.trim()}
              >
                {t('settings:analysis.storage.addConfirm')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setWebAddOpen(false);
                  setWebDirPath('');
                  setStorageError(null);
                }}
              >
                {t('common:cancel')}
              </Button>
            </form>
          )}

          {/* Error Banner */}
          {storageError && (
            <div className="flex items-center justify-between gap-2 bg-cut/10 px-4 py-2 text-[12px] text-cut">
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{storageError}</span>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setStorageError(null)}
                aria-label={t('common:close')}
                className="h-5 w-5 text-cut hover:bg-cut/15 hover:text-cut"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </Button>
            </div>
          )}

          {/* Directory Rows */}
          {storageLoading && storageDirs.length === 0 ? (
            <div className="flex items-center gap-2 px-4 py-4 text-[12px] text-fg-3">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t('common:loading')}</span>
            </div>
          ) : storageDirs.length === 0 ? (
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <span className="truncate font-mono text-[11.5px] text-fg-2 select-text">
                {dataDir ?? t('settings:analysis.storage.empty')}
              </span>
              {isElectron && dataDir && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void openDataDir(dataDir)}
                      aria-label={t('settings:analysis.storage.openFolder')}
                    >
                      <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t('settings:analysis.storage.openFolder')}</TooltipContent>
                </Tooltip>
              )}
            </div>
          ) : (
            storageDirs.map((dir) => {
              const isBusy = storageBusyId === dir.id;
              return (
                <div
                  key={dir.id}
                  className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <Folder
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          dir.isPrimary ? 'text-accent' : 'text-fg-3',
                        )}
                        strokeWidth={1.75}
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="min-w-0 truncate font-mono text-[12px] text-fg-1 select-text">
                            {dir.path}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-[440px] break-all font-mono text-[11px]">
                          {dir.path}
                        </TooltipContent>
                      </Tooltip>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pl-5.5">
                      <span className="rounded-full bg-surface-3/80 px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-fg-2">
                        {t('settings:analysis.storage.itemCount', { count: dir.analysisCount })}
                      </span>
                      {dir.isDefault && (
                        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[10.5px] font-medium text-fg-2">
                          {t('settings:analysis.storage.defaultBadge')}
                        </span>
                      )}
                      {dir.isPrimary && (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent">
                          {t('settings:analysis.storage.primaryBadge')}
                        </span>
                      )}
                      {!dir.exists && (
                        <span className="rounded-full bg-warning/14 px-2 py-0.5 text-[10.5px] font-medium text-warning">
                          {t('settings:analysis.storage.missingBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-1">
                    {!dir.isPrimary && (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={isBusy}
                        onClick={() => void handleSetPrimaryStorageDir(dir.id)}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                        <span>{t('settings:analysis.storage.setPrimary')}</span>
                      </Button>
                    )}

                    {isElectron && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={isBusy}
                            onClick={() => void openDataDir(dir.path)}
                            aria-label={t('settings:analysis.storage.openFolder')}
                          >
                            <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('settings:analysis.storage.openFolder')}
                        </TooltipContent>
                      </Tooltip>
                    )}

                    {!dir.isDefault && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={isBusy}
                            onClick={() => void handleRemoveStorageDir(dir.id)}
                            aria-label={t('settings:analysis.storage.removeFolder')}
                            className="hover:bg-cut/12 hover:text-cut"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('settings:analysis.storage.removeFolder')}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Concise DB & Non-Destructive Removal Note */}
          <div className="bg-surface-1/40 px-4 py-2.5 text-[11.5px] leading-relaxed text-fg-3">
            {t('settings:analysis.storage.note')}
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
            <Button variant="danger" size="sm" onClick={() => setResetDialogOpen(true)}>
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{t('settings:analysis.resetPrefs.button')}</span>
            </Button>
          }
        />
      ),
    },

    // === About (Chrome-style two-card layout) ===
    {
      id: 'about.overview',
      category: 'about',
      title: t('settings:about.title'),
      description: t('settings:about.tagline'),
      keywords: t('settings:about.keywords'),
      render: () => (
        <div className="space-y-4">
          {/* Card 1: App Identity + Navigation / External Links */}
          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
            {/* App Info & Version Header */}
            <div className="flex items-center gap-4 px-5 py-5">
              <CutawayAppIcon className="h-12 w-12 shrink-0 rounded-[13px] shadow-sm ring-1 ring-line-strong" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CutawayWordmark className="h-[19px] w-auto text-fg-1" />
                  <span className="rounded-full bg-surface-3/85 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-fg-2">
                    {t('settings:about.version', { version: appVersion })}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-fg-2">
                  {t('settings:about.tagline')}
                </p>
              </div>
            </div>

            {/* Link 1: About Window */}
            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13px] text-fg-1 transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <span className="flex items-center gap-2.5">
                <Info className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.75} />
                <span>{t('settings:about.openDialog')}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.75} />
            </button>

            {/* Link 2: Welcome Guide */}
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13px] text-fg-1 transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <span className="flex items-center gap-2.5">
                <Compass className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.75} />
                <span>{t('settings:about.openGuide')}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.75} />
            </button>

            {/* Link 3: GitHub Repository */}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13px] text-fg-1 transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <span className="flex items-center gap-2.5">
                <GitHubIcon className="h-4 w-4 shrink-0 text-fg-3" />
                <span>{t('settings:about.githubRepo')}</span>
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
            </a>
          </div>

          {isStaticWeb ? (
            <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
              <div className="px-5 py-3">
                <h3 className="text-[12px] font-semibold tracking-wide text-fg-3">
                  {t('settings:about.thirdPartyTitle')}
                </h3>
              </div>
              <a
                href="./licenses/index.html"
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13px] font-medium text-fg-1 transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
              >
                <span>{t('common:web.licenses')}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
              </a>
            </div>
          ) :
          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
            <div className="px-5 py-3">
              <h3 className="text-[12px] font-semibold tracking-wide text-fg-3">
                {t('settings:about.thirdPartyTitle')}
              </h3>
            </div>
            <a
              href={`${GITHUB_REPO_URL}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-fg-1">FFmpeg &amp; FFprobe</div>
                <div className="mt-0.5 text-[11.5px] text-fg-3">
                  {t('settings:about.ffmpegNotice')}
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-fg-2">
                <span>{t('settings:about.ffmpegSourceLink')}</span>
                <ExternalLink className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
              </span>
            </a>
            <a
              href="https://github.com/microsoft/onnxruntime"
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-fg-1">ONNX Runtime</div>
                <div className="mt-0.5 text-[11.5px] text-fg-3">
                  {t('settings:about.onnxNotice')}
                </div>
              </div>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
            </a>
            <a
              href="https://github.com/soCzech/TransNetV2"
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-3/50 cursor-pointer focus-visible:outline-none focus-visible:bg-surface-3/60"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-fg-1">TransNetV2</div>
                <div className="mt-0.5 text-[11.5px] text-fg-3">
                  {t('settings:about.transnetNotice')}
                </div>
              </div>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
            </a>
            <div className="bg-surface-1/40 px-5 py-2.5 text-[11.5px] leading-relaxed text-fg-3">
              {t('settings:about.thirdPartyNote')}
            </div>
          </div>}

          {/* Card 3: Ceremonial Typographic Attribution & License */}
          <div className="flex flex-col items-center rounded-lg border border-line bg-surface-2/45 px-6 py-7 text-center">
            <div className="text-[11px] font-semibold tracking-[0.26em] text-fg-2 uppercase">
              {t('settings:about.projectCredit')}
            </div>
            <div aria-hidden="true" className="my-3 h-px w-8 bg-line-strong" />
            <div className="text-[13px] font-medium text-fg-1">
              {t('settings:about.copyright')}
            </div>
            <div className="mt-1 text-[12px] text-fg-3">
              {t('settings:about.license')}
            </div>
          </div>
        </div>
      ),
    },
  ];

  const availableItems = !runtimeCapabilities.manageStorageDirectories ? settingItems.filter(item => item.id !== 'analysis.storage') : settingItems;

  // Search filtering
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchTokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];
  const isSearching = searchTokens.length > 0;

  const matchedItems = isSearching
    ? availableItems.filter((item) =>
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
    const items = availableItems.filter((item) => item.category === activeCategory);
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
  }, [availableItems, activeCategory]);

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
            <Input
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
              className="h-8 pl-8 pr-7 select-text"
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
              <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3.5">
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
                        {category.id === 'about' ? (
                          <div>
                            {items.map((item) => (
                              <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                            ))}
                          </div>
                        ) : (
                          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
                            {items.map((item) => (
                              <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Active Category Header */}
              <header className="border-b border-line pb-3.5">
                <h1 className="text-[18px] font-semibold tracking-tight text-fg-1">
                  {t(`settings:categories.${activeCategory}.label`)}
                </h1>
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
                    {activeCategory === 'about' ? (
                      <div>
                        {group.items.map((item) => (
                          <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                        ))}
                      </div>
                    ) : (
                      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface-2/45">
                        {group.items.map((item) => (
                          <React.Fragment key={item.id}>{item.render()}</React.Fragment>
                        ))}
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Dedicated Reset Preferences Confirmation Dialog */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{t('settings:analysis.resetPrefs.confirmTitle')}</DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              {t('settings:analysis.resetPrefs.confirmDescription')}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setResetDialogOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmReset}>
              {t('settings:analysis.resetPrefs.confirmAction')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
