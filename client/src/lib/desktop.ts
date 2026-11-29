import type {
  DensityPref,
  LibraryViewMode,
  ThemePref,
  TimelinePreset,
  ViewMode,
} from '@/state/prefsStore';

export type DesktopPlatform = 'win32' | 'darwin' | 'linux';
export type InitialColorScheme = 'light' | 'dark';

export interface TitleBarOverlayTheme {
  color: string;
  symbolColor: string;
  height: number;
  colorScheme: InitialColorScheme;
}

export interface OpenFileDialogOptions {
  multiple?: boolean;
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface OpenDirectoryDialogOptions {
  title?: string;
  defaultPath?: string;
}

export interface NativeMenuSnapshot {
  locale: string;
  activePage: 'workspace' | 'library' | 'settings';
  viewMode: ViewMode;
  showLibrary: boolean;
  showInspector: boolean;
  showLibraryPageInspector: boolean;
  libraryViewMode: LibraryViewMode;
  timelinePreset: TimelinePreset;
  loopActiveShot: boolean;
  playbackRate: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  hasAnalysis: boolean;
  uiZoom: number;
  recentItems: Array<{ id: string; title: string }>;
  activeAnalysisId: string | null;
}

export interface CutawayDesktopBridge {
  isElectron: true;
  platform: DesktopPlatform;
  initialColorScheme?: InitialColorScheme;
  readPrefsSync?: () => string | null;
  writePrefs?: (raw: string | null) => void;
  setZoomFactor?: (factor: number) => void;
  listSystemFonts?: () => Promise<string[]>;
  setTitleBarOverlayTheme?: (theme: TitleBarOverlayTheme) => void;
  openFileDialog?: (options?: OpenFileDialogOptions) => Promise<string[]>;
  openDirectoryDialog?: (options?: OpenDirectoryDialogOptions) => Promise<string | null>;
  openDataDir?: (dirPath?: string) => Promise<void>;
  revealInFolder?: (filePath: string) => Promise<void>;
  getAppVersion?: () => Promise<string> | string;
  syncNativeMenu?: (snapshot: NativeMenuSnapshot) => void;
  onMenuCommand?: (cb: (commandId: string) => void) => () => void;
  setMenuLocale?: (locale: string) => void;
}

interface LocalFontData {
  family?: string;
}

declare global {
  interface Window {
    cutawayDesktop?: CutawayDesktopBridge;
    queryLocalFonts?: () => Promise<LocalFontData[]>;
  }
}

const THEME_OVERLAY_PALETTE: Record<
  ThemePref,
  { color: string; symbolColor: string; colorScheme: InitialColorScheme }
> = {
  obsidian: { color: '#07080B', symbolColor: '#EDEEF0', colorScheme: 'dark' },
  graphite: { color: '#1B1D22', symbolColor: '#F0F1F4', colorScheme: 'dark' },
  mist: { color: '#CCD1DC', symbolColor: '#161920', colorScheme: 'light' },
  paper: { color: '#E2E6EE', symbolColor: '#14171D', colorScheme: 'light' },
  'obsidian-neutral': { color: '#080808', symbolColor: '#EEEEEE', colorScheme: 'dark' },
  'graphite-neutral': { color: '#1D1D1D', symbolColor: '#F0F0F0', colorScheme: 'dark' },
  'mist-neutral': { color: '#D0D0D0', symbolColor: '#181818', colorScheme: 'light' },
  'paper-neutral': { color: '#E5E5E5', symbolColor: '#171717', colorScheme: 'light' },
};

export function getDesktopBridge(): CutawayDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.cutawayDesktop;
  return bridge && bridge.isElectron ? bridge : null;
}

export function isElectronDesktop(): boolean {
  return getDesktopBridge() !== null;
}

export function getDesktopPlatform(): DesktopPlatform | null {
  return getDesktopBridge()?.platform ?? null;
}

export function getInitialColorScheme(): InitialColorScheme {
  const bridge = getDesktopBridge();
  if (bridge?.initialColorScheme === 'light' || bridge?.initialColorScheme === 'dark') {
    return bridge.initialColorScheme;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      // Ignore matchMedia errors
    }
  }
  return 'dark';
}

export function readDesktopPrefsSync(): string | null {
  const bridge = getDesktopBridge();
  if (!bridge?.readPrefsSync) return null;
  try {
    return bridge.readPrefsSync();
  } catch {
    return null;
  }
}

export function writeDesktopPrefs(raw: string | null): void {
  const bridge = getDesktopBridge();
  if (!bridge?.writePrefs) return;
  try {
    bridge.writePrefs(raw);
  } catch {
    // Ignore bridge write errors
  }
}

export function setDesktopZoomFactor(factor: number): void {
  const bridge = getDesktopBridge();
  if (!bridge?.setZoomFactor) return;
  try {
    bridge.setZoomFactor(factor);
  } catch {
    // Ignore zoom bridge errors
  }
}

export async function listSystemFonts(): Promise<string[]> {
  const bridge = getDesktopBridge();
  if (bridge?.listSystemFonts) {
    try {
      const fonts = await bridge.listSystemFonts();
      if (Array.isArray(fonts) && fonts.length > 0) {
        return fonts;
      }
    } catch {
      // Fall through to browser Local Font Access API
    }
  }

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
      return Array.from(families).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' }),
      );
    } catch {
      return [];
    }
  }

  return [];
}

export async function openDirectoryDialog(
  options?: OpenDirectoryDialogOptions,
): Promise<string | null> {
  const bridge = getDesktopBridge();
  if (!bridge?.openDirectoryDialog) return null;
  try {
    return await bridge.openDirectoryDialog(options);
  } catch {
    return null;
  }
}

export async function openDataDir(dirPath?: string): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.openDataDir) return;
  try {
    await bridge.openDataDir(dirPath);
  } catch {
    // Ignore bridge errors
  }
}

export function syncNativeMenu(snapshot: NativeMenuSnapshot): void {
  const bridge = getDesktopBridge();
  if (!bridge?.syncNativeMenu) return;
  try {
    bridge.syncNativeMenu(snapshot);
  } catch {
    // Ignore bridge errors
  }
}

export function onMenuCommand(cb: (commandId: string) => void): () => void {
  const bridge = getDesktopBridge();
  if (!bridge?.onMenuCommand) {
    return () => {};
  }
  try {
    return bridge.onMenuCommand(cb);
  } catch {
    return () => {};
  }
}

export function setMenuLocale(locale: string): void {
  const bridge = getDesktopBridge();
  if (!bridge?.setMenuLocale) return;
  try {
    bridge.setMenuLocale(locale);
  } catch {
    // Ignore bridge errors
  }
}

export function syncElectronTitleBarOverlay(theme: ThemePref, density: DensityPref): void {
  const bridge = getDesktopBridge();
  if (!bridge?.setTitleBarOverlayTheme) return;
  const palette = THEME_OVERLAY_PALETTE[theme] ?? THEME_OVERLAY_PALETTE.obsidian;
  const height = density === 'compact' ? 38 : 44;
  try {
    bridge.setTitleBarOverlayTheme({
      color: palette.color,
      symbolColor: palette.symbolColor,
      height,
      colorScheme: palette.colorScheme,
    });
  } catch {
    // Ignore bridge errors when overlay API is unavailable on current platform
  }
}
