import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  session,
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
  colorScheme?: 'light' | 'dark';
}

interface OpenFileDialogOptionsPayload {
  multiple?: boolean;
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

interface OpenDirectoryDialogOptionsPayload {
  title?: string;
  defaultPath?: string;
}

interface NativeMenuSnapshot {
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

type SupportedMenuLocale = 'en' | 'zh-CN';

interface MenuLabels {
  about: string;
  settings: string;
  services: string;
  hide: string;
  hideOthers: string;
  unhide: string;
  quit: string;
  file: string;
  importVideo: string;
  importLocalPath: string;
  openRecent: string;
  noRecent: string;
  newGroup: string;
  rename: string;
  exportSub: string;
  exportCsv: string;
  exportJson: string;
  deleteAnalysis: string;
  edit: string;
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  pasteAndMatchStyle: string;
  delete: string;
  selectAll: string;
  toggleCut: string;
  resetManualEdits: string;
  resetConfig: string;
  view: string;
  workspace: string;
  library: string;
  workbench: string;
  storyboard: string;
  monitor: string;
  toggleSidebar: string;
  toggleInspector: string;
  timelinePresets: string;
  presetOverview: string;
  presetPacing: string;
  presetReview: string;
  presetAll: string;
  timelineZoom: string;
  timelineZoomIn: string;
  timelineZoomOut: string;
  timelineZoomFit: string;
  gridView: string;
  listView: string;
  zoomIn: string;
  zoomOut: string;
  actualSize: string;
  commandPalette: string;
  fullscreen: string;
  playback: string;
  playPause: string;
  prevCut: string;
  nextCut: string;
  stepBack: string;
  stepForward: string;
  loopActiveShot: string;
  playbackRate: string;
  window: string;
  minimize: string;
  zoomWindow: string;
  bringAllToFront: string;
  help: string;
  keyboardShortcuts: string;
  welcomeGuide: string;
  runtimeStatus: string;
}

const MENU_LABELS: Record<SupportedMenuLocale, MenuLabels> = {
  en: {
    about: 'About Cutaway',
    settings: 'Settings…',
    services: 'Services',
    hide: 'Hide Cutaway',
    hideOthers: 'Hide Others',
    unhide: 'Show All',
    quit: 'Quit Cutaway',
    file: 'File',
    importVideo: 'Import Video…',
    importLocalPath: 'Open Local Path…',
    openRecent: 'Open Recent',
    noRecent: 'No Recent Analyses',
    newGroup: 'New Group',
    rename: 'Rename',
    exportSub: 'Export',
    exportCsv: 'Export Shots CSV',
    exportJson: 'Export Analysis JSON',
    deleteAnalysis: 'Delete Analysis',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    pasteAndMatchStyle: 'Paste and Match Style',
    delete: 'Delete',
    selectAll: 'Select All',
    toggleCut: 'Toggle Cut at Playhead',
    resetManualEdits: 'Reset Manual Edits',
    resetConfig: 'Reset Detection Config',
    view: 'View',
    workspace: 'Workspace',
    library: 'Library',
    workbench: 'Workbench',
    storyboard: 'Storyboard',
    monitor: 'Monitor',
    toggleSidebar: 'Toggle Sidebar',
    toggleInspector: 'Toggle Inspector',
    timelinePresets: 'Timeline Presets',
    presetOverview: 'Overview',
    presetPacing: 'Pacing',
    presetReview: 'Review',
    presetAll: 'All Lanes',
    timelineZoom: 'Timeline Zoom',
    timelineZoomIn: 'Zoom In Timeline',
    timelineZoomOut: 'Zoom Out Timeline',
    timelineZoomFit: 'Fit Timeline',
    gridView: 'Grid View',
    listView: 'List View',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    actualSize: 'Actual Size',
    commandPalette: 'Command Palette…',
    fullscreen: 'Toggle Full Screen',
    playback: 'Playback',
    playPause: 'Play / Pause',
    prevCut: 'Previous Cut',
    nextCut: 'Next Cut',
    stepBack: 'Step Back 1 Frame',
    stepForward: 'Step Forward 1 Frame',
    loopActiveShot: 'Loop Active Shot',
    playbackRate: 'Playback Rate',
    window: 'Window',
    minimize: 'Minimize',
    zoomWindow: 'Zoom',
    bringAllToFront: 'Bring All to Front',
    help: 'Help',
    keyboardShortcuts: 'Keyboard Shortcuts',
    welcomeGuide: 'Welcome Guide',
    runtimeStatus: 'Runtime Status',
  },
  'zh-CN': {
    about: '关于 Cutaway',
    settings: '设置…',
    services: '服务',
    hide: '隐藏 Cutaway',
    hideOthers: '隐藏其他',
    unhide: '全部显示',
    quit: '退出 Cutaway',
    file: '文件',
    importVideo: '导入视频…',
    importLocalPath: '打开本地路径…',
    openRecent: '最近打开',
    noRecent: '暂无最近分析',
    newGroup: '新建分组',
    rename: '重命名',
    exportSub: '导出',
    exportCsv: '导出镜头表 CSV',
    exportJson: '导出分析 JSON',
    deleteAnalysis: '删除分析',
    edit: '编辑',
    undo: '撤销',
    redo: '重做',
    cut: '剪切',
    copy: '拷贝',
    paste: '粘贴',
    pasteAndMatchStyle: '粘贴并匹配样式',
    delete: '删除',
    selectAll: '全选',
    toggleCut: '在播放头切换切点',
    resetManualEdits: '重置手动编辑',
    resetConfig: '重置检测参数',
    view: '视图',
    workspace: '工作区',
    library: '资料库',
    workbench: '工作台',
    storyboard: '分镜板',
    monitor: '监看模式',
    toggleSidebar: '切换侧边栏',
    toggleInspector: '切换检查器',
    timelinePresets: '时间轴预设',
    presetOverview: '概览',
    presetPacing: '节奏',
    presetReview: '复核',
    presetAll: '全部轨道',
    timelineZoom: '时间轴缩放',
    timelineZoomIn: '放大时间轴',
    timelineZoomOut: '缩小时间轴',
    timelineZoomFit: '适应时间轴',
    gridView: '网格视图',
    listView: '列表视图',
    zoomIn: '放大界面',
    zoomOut: '缩小界面',
    actualSize: '实际大小',
    commandPalette: '命令面板…',
    fullscreen: '进入全屏幕',
    playback: '播放',
    playPause: '播放 / 暂停',
    prevCut: '上一个切点',
    nextCut: '下一个切点',
    stepBack: '后退一帧',
    stepForward: '前进一帧',
    loopActiveShot: '循环当前镜头',
    playbackRate: '播放倍速',
    window: '窗口',
    minimize: '最小化',
    zoomWindow: '缩放',
    bringAllToFront: '前置全部窗口',
    help: '帮助',
    keyboardShortcuts: '键盘快捷键',
    welcomeGuide: '欢迎引导',
    runtimeStatus: '运行状态',
  },
};

const EMBEDDED_SERVER_PREFERRED_PORT = 31790;
const MIN_ZOOM_FACTOR = 0.75;
const MAX_ZOOM_FACTOR = 1.5;
const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;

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
let osInitialColorScheme: 'light' | 'dark' = 'dark';
let currentMenuLocale: SupportedMenuLocale = 'en';
let cachedSystemFonts: string[] | null = null;

function normalizeLocale(locale: unknown): SupportedMenuLocale {
  if (typeof locale === 'string' && locale.toLowerCase().startsWith('zh')) {
    return 'zh-CN';
  }
  return 'en';
}

function getMenuLabels(locale: SupportedMenuLocale): MenuLabels {
  return MENU_LABELS[locale] ?? MENU_LABELS.en;
}

function clampZoomFactor(factor: unknown): number {
  if (typeof factor !== 'number' || !Number.isFinite(factor)) return 1;
  return Math.max(MIN_ZOOM_FACTOR, Math.min(MAX_ZOOM_FACTOR, Math.round(factor * 100) / 100));
}

function getPrefsFilePath(): string {
  return path.join(app.getPath('userData'), 'prefs.json');
}

function readPrefsRawFromDisk(): string | null {
  try {
    const prefsPath = getPrefsFilePath();
    if (!fs.existsSync(prefsPath)) return null;
    return fs.readFileSync(prefsPath, 'utf8');
  } catch {
    return null;
  }
}

function writePrefsRawToDisk(raw: string | null): void {
  const prefsPath = getPrefsFilePath();
  if (raw === null) {
    try {
      if (fs.existsSync(prefsPath)) {
        fs.unlinkSync(prefsPath);
      }
    } catch {
      // Ignore cleanup errors
    }
    return;
  }

  try {
    const dir = path.dirname(prefsPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${prefsPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, raw, 'utf8');
    try {
      fs.renameSync(tmpPath, prefsPath);
    } catch {
      // Fallback on Windows if rename encounters transient file lock
      fs.writeFileSync(prefsPath, raw, 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore tmp cleanup errors
      }
    }
  } catch (err) {
    console.error('[cutaway] Failed to persist prefs.json:', err);
  }
}

function parsePrefsObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { state?: unknown } | Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      if ('state' in parsed && parsed.state && typeof parsed.state === 'object') {
        return parsed.state as Record<string, unknown>;
      }
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed JSON
  }
  return null;
}

function parseUiZoomFromPrefs(raw: string | null): number {
  const state = parsePrefsObject(raw);
  return clampZoomFactor(state?.uiZoom);
}

const LIGHT_THEME_IDS = new Set(['paper', 'mist', 'paper-neutral', 'mist-neutral']);
const DARK_THEME_IDS = new Set(['graphite', 'obsidian', 'graphite-neutral', 'obsidian-neutral']);

function initThemeFromPrefs(): void {
  // Capture true OS scheme before overriding nativeTheme.themeSource
  osInitialColorScheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const state = parsePrefsObject(readPrefsRawFromDisk());
  const savedTheme = typeof state?.theme === 'string' ? state.theme : null;
  if (savedTheme && LIGHT_THEME_IDS.has(savedTheme)) {
    nativeTheme.themeSource = 'light';
  } else if (savedTheme && DARK_THEME_IDS.has(savedTheme)) {
    nativeTheme.themeSource = 'dark';
  } else {
    nativeTheme.themeSource = osInitialColorScheme;
  }
}

function initMenuLocaleFromPrefs(): void {
  const state = parsePrefsObject(readPrefsRawFromDisk());
  const prefLang = typeof state?.language === 'string' ? state.language : 'system';
  if (prefLang === 'zh-CN' || prefLang === 'en') {
    currentMenuLocale = prefLang;
  } else {
    currentMenuLocale = normalizeLocale(app.getLocale());
  }
}

function execFileText(command: string, args: string[], timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        encoding: 'utf8',
        timeout,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(stdout ?? '');
      },
    );
  });
}

function dedupeAndSortFonts(names: Iterable<string>): string[] {
  const set = new Set<string>();
  for (const raw of names) {
    const cleaned = raw.trim();
    if (!cleaned || cleaned.startsWith('.')) continue;
    set.add(cleaned);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

async function listSystemFontsPlatform(): Promise<string[]> {
  if (isWin) {
    const psScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Drawing',
      '(New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }',
    ].join('; ');
    const stdout = await execFileText('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      psScript,
    ]);
    return dedupeAndSortFonts(stdout.split(/\r?\n/));
  }

  if (isMac) {
    try {
      const stdout = await execFileText('atsutil', ['fonts', '-list']);
      const lines = stdout.split(/\r?\n/);
      const families: string[] = [];
      let inFamiliesSection = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed === 'System Families:') {
          inFamiliesSection = true;
          continue;
        }
        if (inFamiliesSection) {
          if (trimmed.endsWith(':')) {
            break;
          }
          families.push(trimmed);
        }
      }
      if (families.length > 0) {
        return dedupeAndSortFonts(families);
      }
    } catch {
      // Fall back to font directory scan
    }

    const fontDirs = [
      '/System/Library/Fonts',
      '/Library/Fonts',
      path.join(os.homedir(), 'Library', 'Fonts'),
    ];
    const fontExts = new Set(['.ttf', '.otf', '.ttc', '.dfont']);
    const collected: string[] = [];
    for (const dir of fontDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir)) {
          const ext = path.extname(entry).toLowerCase();
          if (!fontExts.has(ext)) continue;
          const base = path.basename(entry, ext).replace(/[-_]+/g, ' ').trim();
          if (base) collected.push(base);
        }
      } catch {
        // Ignore unreadable font directory
      }
    }
    return dedupeAndSortFonts(collected);
  }

  if (isLinux) {
    const stdout = await execFileText('fc-list', [':', 'family']);
    const collected: string[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      for (const part of line.split(',')) {
        if (part.trim()) collected.push(part);
      }
    }
    return dedupeAndSortFonts(collected);
  }

  return [];
}

async function listSystemFontsCached(): Promise<string[]> {
  if (cachedSystemFonts !== null) {
    return cachedSystemFonts;
  }
  try {
    const fonts = await listSystemFontsPlatform();
    cachedSystemFonts = fonts;
    return fonts;
  } catch {
    return [];
  }
}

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

function configurePermissions(): void {
  const allowedAppPermissions = new Set([
    'local-fonts',
    'notifications',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (
      loadedAppOrigin &&
      requestingOrigin === loadedAppOrigin &&
      allowedAppPermissions.has(permission)
    ) {
      return true;
    }
    return false;
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    let origin: string | null = null;
    try {
      origin = new URL(webContents.getURL()).origin;
    } catch {
      origin = null;
    }
    if (loadedAppOrigin && origin === loadedAppOrigin && allowedAppPermissions.has(permission)) {
      callback(true);
      return;
    }
    callback(false);
  });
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

  try {
    startedServer = await serverModule.startServer({
      host: '127.0.0.1',
      port: EMBEDDED_SERVER_PREFERRED_PORT,
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EADDRINUSE') {
      startedServer = await serverModule.startServer({ host: '127.0.0.1', port: 0 });
    } else {
      throw err;
    }
  }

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

function sendMenuCommand(commandId: string): void {
  const target = BrowserWindow.getFocusedWindow() ?? mainWindow;
  if (target && !target.isDestroyed()) {
    target.webContents.send('cutaway:menu-command', commandId);
  }
}

function getDefaultMenuSnapshot(): NativeMenuSnapshot {
  return {
    locale: currentMenuLocale,
    activePage: 'workspace',
    viewMode: 'workbench',
    showLibrary: true,
    showInspector: true,
    showLibraryPageInspector: true,
    libraryViewMode: 'grid',
    timelinePreset: 'overview',
    loopActiveShot: false,
    playbackRate: 1,
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
    hasAnalysis: false,
    uiZoom: 1,
    recentItems: [],
    activeAnalysisId: null,
  };
}

function buildMacApplicationMenu(snapshot: NativeMenuSnapshot): Menu {
  const locale = normalizeLocale(snapshot.locale);
  const labels = getMenuLabels(locale);
  const isWorkspace = snapshot.activePage === 'workspace';
  const isLibrary = snapshot.activePage === 'library';

  const recentSubmenu: MenuItemConstructorOptions[] =
    Array.isArray(snapshot.recentItems) && snapshot.recentItems.length > 0
      ? snapshot.recentItems.map((item) => ({
          label: item.title,
          type: 'checkbox',
          checked: item.id === snapshot.activeAnalysisId,
          click: () => sendMenuCommand(`recent:${item.id}`),
        }))
      : [{ label: labels.noRecent, enabled: false }];

  const fileSubmenu: MenuItemConstructorOptions[] = [
    {
      label: labels.importVideo,
      accelerator: 'CmdOrCtrl+O',
      click: () => sendMenuCommand('file.import'),
    },
    {
      label: labels.importLocalPath,
      accelerator: 'CmdOrCtrl+Shift+O',
      click: () => sendMenuCommand('file.importLocalPath'),
    },
    {
      label: labels.openRecent,
      submenu: recentSubmenu,
    },
  ];

  if (isLibrary) {
    fileSubmenu.push(
      { type: 'separator' },
      {
        label: labels.newGroup,
        click: () => sendMenuCommand('library.newGroup'),
      },
    );
  } else if (isWorkspace) {
    fileSubmenu.push(
      { type: 'separator' },
      {
        label: labels.rename,
        enabled: snapshot.hasAnalysis,
        click: () => sendMenuCommand('file.rename'),
      },
      {
        label: labels.exportSub,
        enabled: snapshot.hasAnalysis,
        submenu: [
          {
            label: labels.exportCsv,
            enabled: snapshot.hasAnalysis,
            click: () => sendMenuCommand('file.exportCsv'),
          },
          {
            label: labels.exportJson,
            enabled: snapshot.hasAnalysis,
            click: () => sendMenuCommand('file.exportJson'),
          },
        ],
      },
      { type: 'separator' },
      {
        label: labels.deleteAnalysis,
        enabled: snapshot.hasAnalysis,
        click: () => sendMenuCommand('file.deleteAnalysis'),
      },
    );
  }

  const editSubmenu: MenuItemConstructorOptions[] = [
    isWorkspace && snapshot.canUndo
      ? {
          label: snapshot.undoLabel || labels.undo,
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendMenuCommand('edit.undo'),
        }
      : { role: 'undo', label: labels.undo },
    isWorkspace && snapshot.canRedo
      ? {
          label: snapshot.redoLabel || labels.redo,
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => sendMenuCommand('edit.redo'),
        }
      : { role: 'redo', label: labels.redo },
    { type: 'separator' },
    { role: 'cut', label: labels.cut },
    { role: 'copy', label: labels.copy },
    { role: 'paste', label: labels.paste },
    { role: 'pasteAndMatchStyle', label: labels.pasteAndMatchStyle },
    { role: 'delete', label: labels.delete },
    { role: 'selectAll', label: labels.selectAll },
  ];

  if (isWorkspace) {
    editSubmenu.push(
      { type: 'separator' },
      {
        label: labels.toggleCut,
        enabled: snapshot.hasAnalysis,
        click: () => sendMenuCommand('edit.toggleCut'),
      },
      {
        label: labels.resetManualEdits,
        enabled: snapshot.hasAnalysis,
        click: () => sendMenuCommand('edit.resetManualEdits'),
      },
      {
        label: labels.resetConfig,
        enabled: snapshot.hasAnalysis,
        click: () => sendMenuCommand('edit.resetConfig'),
      },
    );
  }

  const viewSubmenu: MenuItemConstructorOptions[] = [
    {
      label: labels.workspace,
      type: 'radio',
      checked: snapshot.activePage === 'workspace',
      accelerator: 'CmdOrCtrl+1',
      click: () => sendMenuCommand('nav.workspace'),
    },
    {
      label: labels.library,
      type: 'radio',
      checked: snapshot.activePage === 'library',
      accelerator: 'CmdOrCtrl+2',
      click: () => sendMenuCommand('nav.library'),
    },
  ];

  if (isWorkspace) {
    viewSubmenu.push(
      { type: 'separator' },
      {
        label: labels.workbench,
        type: 'radio',
        checked: snapshot.viewMode === 'workbench',
        click: () => sendMenuCommand('view.mode.workbench'),
      },
      {
        label: labels.storyboard,
        type: 'radio',
        checked: snapshot.viewMode === 'storyboard',
        click: () => sendMenuCommand('view.mode.storyboard'),
      },
      {
        label: labels.monitor,
        type: 'radio',
        checked: snapshot.viewMode === 'monitor',
        click: () => sendMenuCommand('view.mode.monitor'),
      },
      { type: 'separator' },
      {
        label: labels.toggleSidebar,
        type: 'checkbox',
        checked: snapshot.showLibrary,
        accelerator: 'CmdOrCtrl+B',
        click: () => sendMenuCommand('view.toggleLibrary'),
      },
      {
        label: labels.toggleInspector,
        type: 'checkbox',
        checked: snapshot.showInspector,
        accelerator: 'CmdOrCtrl+Alt+B',
        click: () => sendMenuCommand('view.toggleInspector'),
      },
      { type: 'separator' },
      {
        label: labels.timelinePresets,
        submenu: [
          {
            label: labels.presetOverview,
            type: 'radio',
            checked: snapshot.timelinePreset === 'overview',
            click: () => sendMenuCommand('view.timeline.preset.overview'),
          },
          {
            label: labels.presetPacing,
            type: 'radio',
            checked: snapshot.timelinePreset === 'pacing',
            click: () => sendMenuCommand('view.timeline.preset.pacing'),
          },
          {
            label: labels.presetReview,
            type: 'radio',
            checked: snapshot.timelinePreset === 'review',
            click: () => sendMenuCommand('view.timeline.preset.review'),
          },
          {
            label: labels.presetAll,
            type: 'radio',
            checked: snapshot.timelinePreset === 'all',
            click: () => sendMenuCommand('view.timeline.preset.all'),
          },
        ],
      },
      {
        label: labels.timelineZoom,
        submenu: [
          {
            label: labels.timelineZoomIn,
            enabled: snapshot.hasAnalysis,
            click: () => sendMenuCommand('view.timeline.zoomIn'),
          },
          {
            label: labels.timelineZoomOut,
            enabled: snapshot.hasAnalysis,
            click: () => sendMenuCommand('view.timeline.zoomOut'),
          },
          {
            label: labels.timelineZoomFit,
            enabled: snapshot.hasAnalysis,
            click: () => sendMenuCommand('view.timeline.zoomFit'),
          },
        ],
      },
    );
  } else if (isLibrary) {
    viewSubmenu.push(
      { type: 'separator' },
      {
        label: labels.gridView,
        type: 'radio',
        checked: snapshot.libraryViewMode === 'grid',
        click: () => sendMenuCommand('library.view.grid'),
      },
      {
        label: labels.listView,
        type: 'radio',
        checked: snapshot.libraryViewMode === 'list',
        click: () => sendMenuCommand('library.view.list'),
      },
      { type: 'separator' },
      {
        label: labels.toggleInspector,
        type: 'checkbox',
        checked: snapshot.showLibraryPageInspector,
        accelerator: 'CmdOrCtrl+Alt+B',
        click: () => sendMenuCommand('library.toggleInspector'),
      },
    );
  }

  viewSubmenu.push(
    { type: 'separator' },
    {
      label: labels.zoomIn,
      accelerator: 'CmdOrCtrl+=',
      click: () => sendMenuCommand('view.uiZoomIn'),
    },
    {
      label: labels.zoomOut,
      accelerator: 'CmdOrCtrl+-',
      click: () => sendMenuCommand('view.uiZoomOut'),
    },
    {
      label: labels.actualSize,
      accelerator: 'CmdOrCtrl+0',
      click: () => sendMenuCommand('view.uiZoomReset'),
    },
    { type: 'separator' },
    {
      label: labels.commandPalette,
      accelerator: 'CmdOrCtrl+K',
      click: () => sendMenuCommand('view.commandPalette'),
    },
    { role: 'togglefullscreen', label: labels.fullscreen },
  );

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        {
          label: labels.about,
          click: () => sendMenuCommand('help.about'),
        },
        { type: 'separator' },
        {
          label: labels.settings,
          accelerator: 'CmdOrCtrl+,',
          click: () => sendMenuCommand('nav.settings'),
        },
        { type: 'separator' },
        { role: 'services', label: labels.services },
        { type: 'separator' },
        { role: 'hide', label: labels.hide },
        { role: 'hideOthers', label: labels.hideOthers },
        { role: 'unhide', label: labels.unhide },
        { type: 'separator' },
        { role: 'quit', label: labels.quit },
      ],
    },
    {
      label: labels.file,
      submenu: fileSubmenu,
    },
    {
      label: labels.edit,
      submenu: editSubmenu,
    },
    {
      label: labels.view,
      submenu: viewSubmenu,
    },
  ];

  // Playback menu is ONLY included when activePage === 'workspace'
  if (isWorkspace) {
    template.push({
      label: labels.playback,
      submenu: [
        {
          label: labels.playPause,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.toggle'),
        },
        {
          label: labels.prevCut,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.prevCut'),
        },
        {
          label: labels.nextCut,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.nextCut'),
        },
        {
          label: labels.stepBack,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.stepBack'),
        },
        {
          label: labels.stepForward,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.stepForward'),
        },
        { type: 'separator' },
        {
          label: labels.loopActiveShot,
          type: 'checkbox',
          checked: snapshot.loopActiveShot,
          enabled: snapshot.hasAnalysis,
          click: () => sendMenuCommand('playback.toggleLoop'),
        },
        {
          label: labels.playbackRate,
          enabled: snapshot.hasAnalysis,
          submenu: PLAYBACK_RATES.map((rate) => ({
            label: `${rate}×`,
            type: 'radio',
            checked: Math.abs(snapshot.playbackRate - rate) < 0.01,
            click: () => sendMenuCommand(`playback.rate.${rate}`),
          })),
        },
      ],
    });
  }

  template.push(
    {
      label: labels.window,
      submenu: [
        { role: 'minimize', label: labels.minimize },
        { role: 'zoom', label: labels.zoomWindow },
        { type: 'separator' },
        { role: 'front', label: labels.bringAllToFront },
      ],
    },
    {
      label: labels.help,
      submenu: [
        {
          label: labels.keyboardShortcuts,
          click: () => sendMenuCommand('help.shortcuts'),
        },
        {
          label: labels.welcomeGuide,
          click: () => sendMenuCommand('help.onboarding'),
        },
        {
          label: labels.runtimeStatus,
          click: () => sendMenuCommand('help.runtimeStatus'),
        },
      ],
    },
  );

  return Menu.buildFromTemplate(template);
}

function setupApplicationMenu(snapshot?: NativeMenuSnapshot): void {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  Menu.setApplicationMenu(buildMacApplicationMenu(snapshot ?? getDefaultMenuSnapshot()));
}

function registerIpcHandlers(): void {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.on('cutaway:read-prefs-sync', (event) => {
    event.returnValue = readPrefsRawFromDisk();
  });

  ipcMain.on('cutaway:write-prefs', (_event, raw: unknown) => {
    if (raw === null) {
      writePrefsRawToDisk(null);
      return;
    }
    if (typeof raw === 'string') {
      writePrefsRawToDisk(raw);
    }
  });

  ipcMain.on('cutaway:get-initial-color-scheme', (event) => {
    event.returnValue = osInitialColorScheme;
  });

  ipcMain.on('cutaway:set-zoom-factor', (event, factor: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return;
    win.webContents.setZoomFactor(clampZoomFactor(factor));
  });

  ipcMain.on('cutaway:set-menu-locale', (_event, locale: unknown) => {
    currentMenuLocale = normalizeLocale(locale);
  });

  ipcMain.on('cutaway:sync-native-menu', (_event, snapshot: NativeMenuSnapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    currentMenuLocale = normalizeLocale(snapshot.locale);
    if (!isMac) {
      Menu.setApplicationMenu(null);
      return;
    }
    setupApplicationMenu(snapshot);
  });

  ipcMain.on('cutaway:set-titlebar-overlay', (event, payload: TitleBarOverlayThemePayload) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed() || !payload || typeof payload !== 'object') return;

    if (payload.colorScheme === 'light' || payload.colorScheme === 'dark') {
      nativeTheme.themeSource = payload.colorScheme;
    }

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

  ipcMain.handle(
    'cutaway:open-directory-dialog',
    async (event, options?: OpenDirectoryDialogOptionsPayload): Promise<string | null> => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
      const dialogOptions: Electron.OpenDialogOptions = {
        title:
          typeof options?.title === 'string' && options.title.trim()
            ? options.title
            : 'Select Storage Directory',
        defaultPath:
          typeof options?.defaultPath === 'string' && options.defaultPath.trim()
            ? options.defaultPath
            : undefined,
        properties: ['openDirectory', 'createDirectory'],
      };

      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  );

  ipcMain.handle('cutaway:list-system-fonts', async (): Promise<string[]> => {
    return listSystemFontsCached();
  });

  ipcMain.handle('cutaway:open-data-dir', async (_event, dirPath?: string): Promise<void> => {
    const dir =
      typeof dirPath === 'string' && dirPath.trim().length > 0
        ? path.resolve(dirPath.trim())
        : appDataDir || process.env.CUTAWAY_DATA_DIR || path.resolve(process.cwd(), 'data');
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
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1D1D1D' : '#D0D0D0',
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
      color: nativeTheme.shouldUseDarkColors ? '#1D1D1D' : '#D0D0D0',
      symbolColor: nativeTheme.shouldUseDarkColors ? '#F0F0F0' : '#181818',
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

  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return;
    const zoom = parseUiZoomFromPrefs(readPrefsRawFromDisk());
    win.webContents.setZoomFactor(zoom);
  });

  win.webContents.on('context-menu', (_event, params) => {
    if (win.isDestroyed()) return;
    const labels = getMenuLabels(currentMenuLocale);
    const template: MenuItemConstructorOptions[] = [];

    if (params.isEditable) {
      template.push(
        { role: 'undo', label: labels.undo, enabled: params.editFlags.canUndo },
        { role: 'redo', label: labels.redo, enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', label: labels.cut, enabled: params.editFlags.canCut },
        { role: 'copy', label: labels.copy, enabled: params.editFlags.canCopy },
        { role: 'paste', label: labels.paste, enabled: params.editFlags.canPaste },
      );
      if (isMac) {
        template.push({
          role: 'pasteAndMatchStyle',
          label: labels.pasteAndMatchStyle,
          enabled: params.editFlags.canPaste,
        });
      }
      template.push(
        { role: 'delete', label: labels.delete, enabled: params.editFlags.canDelete },
        { type: 'separator' },
        { role: 'selectAll', label: labels.selectAll, enabled: params.editFlags.canSelectAll },
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({
        role: 'copy',
        label: labels.copy,
        enabled: params.editFlags.canCopy,
      });
    }

    if (template.length > 0) {
      const menu = Menu.buildFromTemplate(template);
      menu.popup({ window: win });
    }
  });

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
      initThemeFromPrefs();
      initMenuLocaleFromPrefs();
      configurePermissions();
      setupApplicationMenu();
      registerIpcHandlers();
      await createMainWindow();
    })
    .catch((err) => {
      console.error('[cutaway] Fatal startup error:', err);
      app.quit();
    });
}
