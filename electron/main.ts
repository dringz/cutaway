import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  type BrowserWindowConstructorOptions,
  type FileFilter,
  type MenuItemConstructorOptions,
} from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const requireFromMain = createRequire(import.meta.url);

interface StartedServer {
  server: unknown;
  port: number;
  host: string;
  close: () => Promise<void>;
}

interface ServerModule {
  startServer: (options?: { host?: string; port?: number }) => Promise<StartedServer>;
}

interface TitleBarOverlayThemePayload {
  color?: string;
  symbolColor?: string;
  height?: number;
}

interface OpenFileDialogOptionsPayload {
  multiple?: boolean;
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

const DEFAULT_VIDEO_FILTERS: FileFilter[] = [
  { name: 'Video Files', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'] },
  { name: 'All Files', extensions: ['*'] },
];

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';

let mainWindow: BrowserWindow | null = null;
let startedServer: StartedServer | null = null;
let appDataDir = '';
let loadedAppOrigin: string | null = null;
let isShuttingDown = false;
let ipcRegistered = false;

function normalizeAsarPath(binPath: string): string {
  return binPath.replace(/\.asar(?=[/\\]|$)/i, '.asar.unpacked');
}

function resolveBundledFfmpegPath(): string | null {
  try {
    const raw = requireFromMain('ffmpeg-static') as string | null;
    if (typeof raw !== 'string' || raw.length === 0) return null;
    const candidate = app.isPackaged ? normalizeAsarPath(raw) : raw;
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function resolveBundledFfprobePath(): string | null {
  try {
    const mod = requireFromMain('ffprobe-static') as { path?: string } | null;
    const raw = mod?.path;
    if (typeof raw !== 'string' || raw.length === 0) return null;
    const candidate = app.isPackaged ? normalizeAsarPath(raw) : raw;
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function configureEnvironment(): void {
  appDataDir = app.isPackaged
    ? process.env.CUTAWAY_DATA_DIR || path.join(app.getPath('userData'), 'data')
    : process.env.CUTAWAY_DATA_DIR || path.resolve(process.cwd(), 'data');
  process.env.CUTAWAY_DATA_DIR = appDataDir;
  fs.mkdirSync(appDataDir, { recursive: true });

  process.env.CUTAWAY_CLIENT_DIST_DIR = app.isPackaged
    ? path.join(app.getAppPath(), 'dist', 'client')
    : path.resolve(process.cwd(), 'dist', 'client');

  process.env.CUTAWAY_BUNDLED_MODEL_PATH = app.isPackaged
    ? path.join(process.resourcesPath, 'models', 'transnetv2.onnx')
    : path.resolve(process.cwd(), 'data', 'models', 'transnetv2.onnx');

  if (!process.env.FFMPEG_PATH) {
    const ffmpegPath = resolveBundledFfmpegPath();
    if (ffmpegPath) {
      process.env.FFMPEG_PATH = ffmpegPath;
    }
  }

  if (!process.env.FFPROBE_PATH) {
    const ffprobePath = resolveBundledFfprobePath();
    if (ffprobePath) {
      process.env.FFPROBE_PATH = ffprobePath;
    }
  }
}

function getDevRendererUrl(): string | null {
  if (app.isPackaged) return null;
  const envUrl = process.env.ELECTRON_RENDERER_URL?.trim();
  if (envUrl) return envUrl;
  if (process.argv.includes('--dev')) {
    return 'http://localhost:5173';
  }
  return null;
}

async function waitForHttpReady(url: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.status < 500) {
        return;
      }
    } catch {
      // Server not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function ensureEmbeddedServer(): Promise<StartedServer> {
  if (startedServer) return startedServer;
  const serverEntryPath = path.join(__dirname, '..', 'server', 'index.js');
  const serverModule = (await import(pathToFileURL(serverEntryPath).href)) as ServerModule;
  startedServer = await serverModule.startServer({ host: '127.0.0.1', port: 0 });
  return startedServer;
}

async function closeEmbeddedServer(): Promise<void> {
  if (!startedServer) return;
  const instance = startedServer;
  startedServer = null;
  try {
    await Promise.race([
      instance.close(),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch (err) {
    console.error('[cutaway] Error while closing embedded server:', err);
  }
}

function setupApplicationMenu(): void {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpcHandlers(): void {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.on('cutaway:set-titlebar-overlay', (event, payload: TitleBarOverlayThemePayload) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed() || !payload || typeof payload !== 'object') return;

    const color = typeof payload.color === 'string' && payload.color.trim() ? payload.color.trim() : '#07080B';
    const symbolColor =
      typeof payload.symbolColor === 'string' && payload.symbolColor.trim()
        ? payload.symbolColor.trim()
        : '#EDEEF0';
    const height =
      typeof payload.height === 'number' && Number.isFinite(payload.height)
        ? Math.max(24, Math.min(72, Math.round(payload.height)))
        : 44;

    if (isWin) {
      try {
        win.setTitleBarOverlay({ color, symbolColor, height });
      } catch {
        // Ignore if titleBarOverlay is not enabled on this window
      }
    } else if (isMac) {
      try {
        const y = height <= 38 ? 11 : 14;
        win.setWindowButtonPosition?.({ x: 14, y });
      } catch {
        // Ignore on unsupported Electron/macOS versions
      }
    }
  });

  ipcMain.handle(
    'cutaway:open-file-dialog',
    async (event, options?: OpenFileDialogOptionsPayload): Promise<string[]> => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
      const multiple = Boolean(options?.multiple);
      const filters: FileFilter[] =
        Array.isArray(options?.filters) && options.filters.length > 0
          ? options.filters
              .filter(
                (f): f is { name: string; extensions: string[] } =>
                  Boolean(f) && typeof f.name === 'string' && Array.isArray(f.extensions),
              )
              .map((f) => ({
                name: f.name,
                extensions: f.extensions.filter((ext): ext is string => typeof ext === 'string'),
              }))
          : DEFAULT_VIDEO_FILTERS;

      const dialogOptions: Electron.OpenDialogOptions = {
        title: typeof options?.title === 'string' && options.title.trim() ? options.title : 'Open Video',
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: filters.length > 0 ? filters : DEFAULT_VIDEO_FILTERS,
      };

      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      return result.canceled ? [] : result.filePaths;
    },
  );

  ipcMain.handle('cutaway:open-data-dir', async (): Promise<void> => {
    const dir = appDataDir || process.env.CUTAWAY_DATA_DIR || path.resolve(process.cwd(), 'data');
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });

  ipcMain.handle('cutaway:reveal-in-folder', (_event, filePath: string): void => {
    if (typeof filePath !== 'string' || filePath.trim().length === 0) return;
    shell.showItemInFolder(path.resolve(filePath));
  });

  ipcMain.handle('cutaway:get-app-version', (): string => {
    return app.getVersion();
  });
}

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.resolve(process.cwd(), 'build', 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function isExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (loadedAppOrigin && parsed.origin === loadedAppOrigin) {
      return false;
    }
    return parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost';
  } catch {
    return false;
  }
}

async function resolveTargetUrl(): Promise<string> {
  const devUrl = getDevRendererUrl();
  if (devUrl) {
    await waitForHttpReady(devUrl);
    return devUrl;
  }
  const server = await ensureEmbeddedServer();
  return `http://127.0.0.1:${server.port}`;
}

async function createMainWindow(): Promise<BrowserWindow> {
  const targetUrl = await resolveTargetUrl();
  try {
    loadedAppOrigin = new URL(targetUrl).origin;
  } catch {
    loadedAppOrigin = null;
  }

  const iconPath = resolveWindowIconPath();
  const options: BrowserWindowConstructorOptions = {
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#07080B',
    show: false,
    autoHideMenuBar: !isMac,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  };

  if (isWin) {
    options.titleBarStyle = 'hidden';
    options.titleBarOverlay = {
      color: '#07080B',
      symbolColor: '#EDEEF0',
      height: 44,
    };
    if (iconPath) {
      options.icon = iconPath;
    }
  } else if (isMac) {
    options.titleBarStyle = 'hiddenInset';
    options.trafficLightPosition = { x: 14, y: 14 };
  } else if (isLinux && iconPath) {
    options.icon = iconPath;
  }

  const win = new BrowserWindow(options);
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (loadedAppOrigin) {
      try {
        if (new URL(url).origin !== loadedAppOrigin) {
          event.preventDefault();
          if (isExternalHttpUrl(url)) {
            void shell.openExternal(url);
          }
        }
      } catch {
        event.preventDefault();
      }
    }
  });

  await win.loadURL(targetUrl);
  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.setName('Cutaway');

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('window-all-closed', () => {
    if (!isMac) {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow().catch((err) => {
        console.error('[cutaway] Failed to recreate main window:', err);
      });
    }
  });

  app.on('before-quit', (event) => {
    if (startedServer && !isShuttingDown) {
      isShuttingDown = true;
      event.preventDefault();
      void closeEmbeddedServer().finally(() => {
        app.quit();
      });
    }
  });

  void app
    .whenReady()
    .then(async () => {
      configureEnvironment();
      setupApplicationMenu();
      registerIpcHandlers();
      await createMainWindow();
    })
    .catch((err) => {
      console.error('[cutaway] Fatal startup error:', err);
      app.quit();
    });
}
