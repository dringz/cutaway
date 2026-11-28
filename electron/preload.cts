import { contextBridge, ipcRenderer } from 'electron';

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
  setTitleBarOverlayTheme: (theme: TitleBarOverlayTheme) => void;
  openFileDialog: (options?: OpenFileDialogOptions) => Promise<string[]>;
  openDataDir: () => Promise<void>;
  revealInFolder: (filePath: string) => Promise<void>;
  getAppVersion: () => Promise<string>;
}

function getDesktopPlatform(): DesktopPlatform {
  if (process.platform === 'darwin') return 'darwin';
  if (process.platform === 'linux') return 'linux';
  return 'win32';
}

const cutawayDesktop: CutawayDesktopBridge = {
  isElectron: true,
  platform: getDesktopPlatform(),

  setTitleBarOverlayTheme(theme: TitleBarOverlayTheme): void {
    if (!theme || typeof theme !== 'object') return;
    ipcRenderer.send('cutaway:set-titlebar-overlay', {
      color: String(theme.color ?? '#07080B'),
      symbolColor: String(theme.symbolColor ?? '#EDEEF0'),
      height: typeof theme.height === 'number' && Number.isFinite(theme.height) ? theme.height : 44,
    });
  },

  openFileDialog(options?: OpenFileDialogOptions): Promise<string[]> {
    return ipcRenderer.invoke('cutaway:open-file-dialog', options) as Promise<string[]>;
  },

  openDataDir(): Promise<void> {
    return ipcRenderer.invoke('cutaway:open-data-dir') as Promise<void>;
  },

  revealInFolder(filePath: string): Promise<void> {
    return ipcRenderer.invoke('cutaway:reveal-in-folder', filePath) as Promise<void>;
  },

  getAppVersion(): Promise<string> {
    return ipcRenderer.invoke('cutaway:get-app-version') as Promise<string>;
  },
};

contextBridge.exposeInMainWorld('cutawayDesktop', cutawayDesktop);
