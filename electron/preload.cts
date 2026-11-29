import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

export type DesktopPlatform = 'win32' | 'darwin' | 'linux';
export type InitialColorScheme = 'light' | 'dark';

export interface TitleBarOverlayTheme {
  color: string;
  symbolColor: string;
  height: number;
  colorScheme?: InitialColorScheme;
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
  viewMode: 'workbench' | 'storyboard' | 'monitor';
  showLibrary: boolean;
  showInspector: boolean;
  showLibraryPageInspector: boolean;
  libraryViewMode: 'grid' | 'list';
  timelinePreset: 'overview' | 'pacing' | 'review' | 'all' | 'custom';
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
  initialColorScheme: InitialColorScheme;
  readPrefsSync: () => string | null;
  writePrefs: (raw: string | null) => void;
  setZoomFactor: (factor: number) => void;
  listSystemFonts: () => Promise<string[]>;
  setTitleBarOverlayTheme: (theme: TitleBarOverlayTheme) => void;
  openFileDialog: (options?: OpenFileDialogOptions) => Promise<string[]>;
  openDirectoryDialog: (options?: OpenDirectoryDialogOptions) => Promise<string | null>;
  openDataDir: (dirPath?: string) => Promise<void>;
  revealInFolder: (filePath: string) => Promise<void>;
  getAppVersion: () => Promise<string>;
  syncNativeMenu: (snapshot: NativeMenuSnapshot) => void;
  onMenuCommand: (cb: (commandId: string) => void) => () => void;
  setMenuLocale: (locale: string) => void;
}

function getDesktopPlatform(): DesktopPlatform {
  if (process.platform === 'darwin') return 'darwin';
  if (process.platform === 'linux') return 'linux';
  return 'win32';
}

function getInitialColorSchemeSync(): InitialColorScheme {
  try {
    const scheme = ipcRenderer.sendSync('cutaway:get-initial-color-scheme') as unknown;
    return scheme === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

const cutawayDesktop: CutawayDesktopBridge = {
  isElectron: true,
  platform: getDesktopPlatform(),
  initialColorScheme: getInitialColorSchemeSync(),

  readPrefsSync(): string | null {
    try {
      const value = ipcRenderer.sendSync('cutaway:read-prefs-sync') as unknown;
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  },

  writePrefs(raw: string | null): void {
    ipcRenderer.send('cutaway:write-prefs', raw);
  },

  setZoomFactor(factor: number): void {
    if (typeof factor !== 'number' || !Number.isFinite(factor)) return;
    ipcRenderer.send('cutaway:set-zoom-factor', factor);
  },

  listSystemFonts(): Promise<string[]> {
    return ipcRenderer.invoke('cutaway:list-system-fonts') as Promise<string[]>;
  },

  setTitleBarOverlayTheme(theme: TitleBarOverlayTheme): void {
    if (!theme || typeof theme !== 'object') return;
    ipcRenderer.send('cutaway:set-titlebar-overlay', {
      color: String(theme.color ?? '#07080B'),
      symbolColor: String(theme.symbolColor ?? '#EDEEF0'),
      height: typeof theme.height === 'number' && Number.isFinite(theme.height) ? theme.height : 44,
      colorScheme:
        theme.colorScheme === 'light' || theme.colorScheme === 'dark'
          ? theme.colorScheme
          : undefined,
    });
  },

  openFileDialog(options?: OpenFileDialogOptions): Promise<string[]> {
    return ipcRenderer.invoke('cutaway:open-file-dialog', options) as Promise<string[]>;
  },

  openDirectoryDialog(options?: OpenDirectoryDialogOptions): Promise<string | null> {
    return ipcRenderer.invoke('cutaway:open-directory-dialog', options) as Promise<string | null>;
  },

  openDataDir(dirPath?: string): Promise<void> {
    return ipcRenderer.invoke('cutaway:open-data-dir', dirPath) as Promise<void>;
  },

  revealInFolder(filePath: string): Promise<void> {
    return ipcRenderer.invoke('cutaway:reveal-in-folder', filePath) as Promise<void>;
  },

  getAppVersion(): Promise<string> {
    return ipcRenderer.invoke('cutaway:get-app-version') as Promise<string>;
  },

  syncNativeMenu(snapshot: NativeMenuSnapshot): void {
    if (!snapshot || typeof snapshot !== 'object') return;
    ipcRenderer.send('cutaway:sync-native-menu', snapshot);
  },

  onMenuCommand(cb: (commandId: string) => void): () => void {
    const listener = (_event: IpcRendererEvent, commandId: unknown) => {
      if (typeof commandId === 'string' && commandId.length > 0) {
        cb(commandId);
      }
    };
    ipcRenderer.on('cutaway:menu-command', listener);
    return () => {
      ipcRenderer.removeListener('cutaway:menu-command', listener);
    };
  },

  setMenuLocale(locale: string): void {
    if (typeof locale !== 'string') return;
    ipcRenderer.send('cutaway:set-menu-locale', locale);
  },
};

contextBridge.exposeInMainWorld('cutawayDesktop', cutawayDesktop);
