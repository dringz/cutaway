import type { DensityPref, ThemePref } from '@/state/prefsStore';

export type DesktopPlatform = 'win32' | 'darwin' | 'linux';

export interface TitleBarOverlayTheme {
  color: string;
  symbolColor: string;
  height: number;
}

export interface OpenFileDialogOptions {
  multiple?: boolean;
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface CutawayDesktopBridge {
  isElectron: true;
  platform: DesktopPlatform;
  setTitleBarOverlayTheme?: (theme: TitleBarOverlayTheme) => void;
  openFileDialog?: (options?: OpenFileDialogOptions) => Promise<string[]>;
  openDataDir?: () => Promise<void>;
  revealInFolder?: (filePath: string) => Promise<void>;
  getAppVersion?: () => Promise<string> | string;
}

declare global {
  interface Window {
    cutawayDesktop?: CutawayDesktopBridge;
  }
}

const THEME_OVERLAY_PALETTE: Record<ThemePref, { color: string; symbolColor: string }> = {
  obsidian: { color: '#07080B', symbolColor: '#EDEEF0' },
  graphite: { color: '#1B1D22', symbolColor: '#F0F1F4' },
  mist: { color: '#CCD1DC', symbolColor: '#161920' },
  paper: { color: '#E2E6EE', symbolColor: '#14171D' },
  'obsidian-neutral': { color: '#080808', symbolColor: '#EEEEEE' },
  'graphite-neutral': { color: '#1D1D1D', symbolColor: '#F0F0F0' },
  'mist-neutral': { color: '#D0D0D0', symbolColor: '#181818' },
  'paper-neutral': { color: '#E5E5E5', symbolColor: '#171717' },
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
    });
  } catch {
    // Ignore bridge errors when overlay API is unavailable on current platform
  }
}
