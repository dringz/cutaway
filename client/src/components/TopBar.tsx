import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Columns2,
  Download,
  LayoutGrid,
  Loader2,
  Monitor,
  PanelLeft,
  PanelRight,
  Plus,
} from 'lucide-react';
import { formatShortcut } from '@/commands/formatShortcut';
import { cn, formatClockDuration, formatFps } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePrefsStore, type ViewMode } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { AppMenubar } from '@/components/AppMenubar';
import { JobsIndicator } from '@/components/jobs/JobsIndicator';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export type { ViewMode };

export function TopBar(): React.JSX.Element {
  const { t } = useTranslation(['common', 'menu', 'import']);

  const analysis = useAnalysisStore((s) => s.analysis);
  const shotCount = useAnalysisStore((s) => s.shots.length);
  const saveState = useAnalysisStore((s) => s.saveState);
  const saveError = useAnalysisStore((s) => s.saveError);
  const ffmpegOk = useAnalysisStore((s) => s.ffmpegOk);
  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const renameAnalysis = useAnalysisStore((s) => s.renameAnalysis);
  const triggerModelDownload = useAnalysisStore((s) => s.triggerModelDownload);

  const viewMode = usePrefsStore((s) => s.viewMode);
  const setViewMode = usePrefsStore((s) => s.setViewMode);
  const showLibrary = usePrefsStore((s) => s.showLibrary);
  const toggleLibrary = usePrefsStore((s) => s.toggleLibrary);
  const showInspector = usePrefsStore((s) => s.showInspector);
  const toggleInspector = usePrefsStore((s) => s.toggleInspector);

  const openImport = useUIStore((s) => s.openImport);
  const setAboutOpen = useUIStore((s) => s.setAboutOpen);
  const editingTitleTrigger = useUIStore((s) => s.editingTitleTrigger);

  const [isEditingTitle, setIsEditingTitle] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const lastTriggerRef = React.useRef(editingTitleTrigger);

  React.useEffect(() => {
    setIsEditingTitle(false);
  }, [analysis?.id]);

  React.useEffect(() => {
    if (editingTitleTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = editingTitleTrigger;
      if (analysis) {
        setDraftTitle(analysis.title);
        setIsEditingTitle(true);
      }
    }
  }, [editingTitleTrigger, analysis]);

  React.useEffect(() => {
    if (isEditingTitle) {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isEditingTitle]);

  const startEditing = () => {
    if (!analysis) return;
    setDraftTitle(analysis.title);
    setIsEditingTitle(true);
  };

  const commitTitle = () => {
    setIsEditingTitle(false);
    if (!analysis) return;
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== analysis.title) {
      renameAnalysis(trimmed);
    }
  };

  const cancelEditing = () => {
    setIsEditingTitle(false);
    setDraftTitle(analysis?.title ?? '');
  };

  const showEnvPill = ffmpegOk === false || (modelStatus !== null && !modelStatus.ready);
  const downloadPct = Math.round(modelStatus?.progress ?? 0);

  return (
    <header className="flex h-[var(--topbar-h)] shrink-0 items-center justify-between gap-2 rounded-lg border border-line bg-surface-1 px-2.5 select-none">
      {/* Left: Brand mark + App Menubar */}
      <div className="flex min-w-0 shrink-0 items-center gap-1.5">
        <div
          className="flex items-center gap-2 pr-1"
          title={t('common:appName')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect
              x="1.5"
              y="2.5"
              width="15"
              height="13"
              rx="2"
              className="stroke-fg-1"
              strokeWidth="1.25"
            />
            <line
              x1="9"
              y1="1.5"
              x2="9"
              y2="16.5"
              className="stroke-playhead"
              strokeWidth="1.5"
            />
            <rect
              x="3.5"
              y="5.5"
              width="3.2"
              height="7"
              rx="0.5"
              className="fill-fg-2/45"
            />
            <rect
              x="11.3"
              y="5.5"
              width="3.2"
              height="7"
              rx="0.5"
              className="fill-fg-1/85"
            />
          </svg>
        </div>

        <AppMenubar />
      </div>

      {/* Center: Active document title (double-click or F2 to rename) + save dot + conditional env status */}
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2 px-2">
        {analysis && (
          <div className="flex min-w-0 max-w-[360px] items-center gap-2">
            {isEditingTitle ? (
              <input
                ref={inputRef}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitTitle();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                aria-label={t('menu:commands.rename')}
                className="h-[var(--control-sm)] w-60 max-w-full rounded-sm border border-accent bg-surface-2 px-2 text-[13px] font-medium text-fg-1 outline-none"
              />
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onDoubleClick={startEditing}
                    className="flex min-w-0 items-center gap-1.5 rounded-sm px-2 py-1 text-left transition-colors hover:bg-surface-2 cursor-default"
                  >
                    <span className="truncate text-[13px] font-medium text-fg-1">
                      {analysis.title}
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums text-fg-2">
                    <span>
                      {analysis.width}×{analysis.height}
                    </span>
                    <span className="text-fg-3">·</span>
                    <span>{formatFps(analysis.fps)}</span>
                    <span className="text-fg-3">·</span>
                    <span>{formatClockDuration(analysis.durationSec)}</span>
                    <span className="text-fg-3">·</span>
                    <span className="font-sans text-fg-1">
                      {t('common:units.shots', { count: shotCount })}
                    </span>
                  </div>
                </TooltipContent>
              </Tooltip>
            )}

            {/* Subtle 6px save status indicator dot */}
            {saveState !== 'idle' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    aria-label={
                      saveState === 'saving'
                        ? t('common:saveStates.saving')
                        : saveState === 'error'
                          ? t('common:saveStates.error')
                          : t('common:saveStates.saved')
                    }
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                      saveState === 'saving' && 'bg-accent animate-pulse',
                      saveState === 'saved' && 'bg-success/80',
                      saveState === 'error' && 'bg-cut',
                    )}
                  />
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {saveState === 'saving'
                    ? t('common:saveStates.saving')
                    : saveState === 'error'
                      ? saveError || t('common:saveStates.error')
                      : t('common:saveStates.saved')}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        )}

        {/* Environment warning / download pill — completely hidden when ffmpeg & model are ready */}
        {showEnvPill && (
          <div className="flex shrink-0 items-center gap-1.5">
            {ffmpegOk === false && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setAboutOpen(true)}
                    className="inline-flex h-[var(--control-sm)] items-center gap-1.5 rounded-sm bg-warning/15 px-2 text-[12px] font-medium text-warning transition-colors hover:bg-warning/25 cursor-pointer"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="hidden md:inline">{t('menu:about.ffmpegMissing')}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('import:envWarningFfmpeg')}</TooltipContent>
              </Tooltip>
            )}

            {modelStatus !== null && !modelStatus.ready && (
              modelStatus.downloading ? (
                <button
                  type="button"
                  onClick={() => setAboutOpen(true)}
                  className="inline-flex h-[var(--control-sm)] items-center gap-1.5 rounded-sm bg-accent-soft px-2 font-mono text-[12px] tabular-nums text-accent cursor-pointer"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>{downloadPct}%</span>
                </button>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void triggerModelDownload()}
                      className="border-warning/40 text-warning hover:bg-warning/15 hover:text-warning"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span className="hidden md:inline">{t('import:downloadModel')}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t('import:envWarningModel')}</TooltipContent>
                </Tooltip>
              )
            )}
          </div>
        )}
      </div>

      {/* Right: View Mode Switcher + JobsIndicator + Import Button + Panel Toggles */}
      <div className="flex shrink-0 items-center gap-1.5">
        <Tabs
          value={viewMode}
          onValueChange={(value) => setViewMode(value as ViewMode)}
        >
          <TabsList>
            <Tooltip>
              <TooltipTrigger asChild>
                <TabsTrigger value="workbench" disabled={!analysis}>
                  <Columns2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="hidden lg:inline">{t('menu:commands.modeWorkbench')}</span>
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>{t('menu:commands.modeWorkbench')}</span>
                <span className="ml-2 font-mono text-[11px] text-fg-3">
                  {formatShortcut('1')}
                </span>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <TabsTrigger value="storyboard" disabled={!analysis}>
                  <LayoutGrid className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="hidden lg:inline">{t('menu:commands.modeStoryboard')}</span>
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>{t('menu:commands.modeStoryboard')}</span>
                <span className="ml-2 font-mono text-[11px] text-fg-3">
                  {formatShortcut('2')}
                </span>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <TabsTrigger value="monitor" disabled={!analysis}>
                  <Monitor className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="hidden lg:inline">{t('menu:commands.modeMonitor')}</span>
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>{t('menu:commands.modeMonitor')}</span>
                <span className="ml-2 font-mono text-[11px] text-fg-3">
                  {formatShortcut('3')}
                </span>
              </TooltipContent>
            </Tooltip>
          </TabsList>
        </Tabs>

        <JobsIndicator />

        <Button
          variant="primary"
          size="sm"
          onClick={() => openImport('upload')}
        >
          <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span className="hidden sm:inline">{t('import:title')}</span>
        </Button>

        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleLibrary}
                aria-label={t('menu:commands.toggleLibrary')}
                aria-pressed={showLibrary}
                className={cn(showLibrary && 'bg-surface-3 text-fg-1')}
              >
                <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{t('menu:commands.toggleLibrary')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut('Mod+B')}
              </span>
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleInspector}
                disabled={!analysis}
                aria-label={t('menu:commands.toggleInspector')}
                aria-pressed={showInspector && Boolean(analysis)}
                className={cn(showInspector && analysis && 'bg-surface-3 text-fg-1')}
              >
                <PanelRight className="h-4 w-4" strokeWidth={1.75} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{t('menu:commands.toggleInspector')}</span>
              <span className="ml-2 font-mono text-[11px] text-fg-3">
                {formatShortcut('Mod+Alt+B')}
              </span>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
