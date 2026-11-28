import * as React from 'react';
import {
  Check,
  Download,
  Film,
  Keyboard,
  LayoutGrid,
  Loader2,
  Monitor,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Columns2,
} from 'lucide-react';
import type { AnalysisDetail, ModelStatus } from '@shared/types';
import { cn, formatBytes, formatClockDuration, formatFps } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type ViewMode = 'workbench' | 'storyboard' | 'monitor';

export interface TopBarProps {
  analysis: AnalysisDetail | null;
  shotCount: number;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  showLibrary: boolean;
  onToggleLibrary: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
  modelStatus: ModelStatus | null;
  onDownloadModel: () => void;
  onOpenImport: () => void;
  onRenameTitle: (title: string) => void;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
}

const SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: 'Space', label: 'Play / Pause' },
  { keys: '[ / ]', label: 'Previous / Next cut' },
  { keys: '← / →', label: 'Step -1 / +1 frame' },
  { keys: 'C', label: 'Toggle cut at playhead' },
  { keys: 'L', label: 'Loop active shot' },
  { keys: '1 / 2 / 3', label: 'Workbench / Storyboard / Monitor' },
  { keys: 'Shift + Click', label: 'Add/remove cut on timeline' },
  { keys: 'Ctrl + Wheel', label: 'Zoom timeline' },
];

export function TopBar({
  analysis,
  shotCount,
  viewMode,
  onViewModeChange,
  showLibrary,
  onToggleLibrary,
  showInspector,
  onToggleInspector,
  modelStatus,
  onDownloadModel,
  onOpenImport,
  onRenameTitle,
  saveState,
}: TopBarProps): React.JSX.Element {
  const [isEditingTitle, setIsEditingTitle] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setIsEditingTitle(false);
  }, [analysis?.id]);

  React.useEffect(() => {
    if (isEditingTitle) {
      inputRef.current?.focus();
      inputRef.current?.select();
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
      onRenameTitle(trimmed);
    }
  };

  const cancelEditing = () => {
    setIsEditingTitle(false);
    setDraftTitle(analysis?.title ?? '');
  };

  return (
    <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#2A2A30] bg-[#161618] px-2 select-none">
      {/* Left: Library toggle, brand mark, editable title & tech specs */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleLibrary}
              aria-label="Toggle Library sidebar"
              className={cn(showLibrary && 'bg-[#222227] text-[#ECECEF]')}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Toggle Library</TooltipContent>
        </Tooltip>

        <div className="flex items-center gap-1.5 pr-1">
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
              stroke="#ECECEF"
              strokeWidth="1.25"
            />
            <line x1="9" y1="1.5" x2="9" y2="16.5" stroke="#F59E0B" strokeWidth="1.4" />
            <rect x="3.5" y="5.5" width="3.2" height="7" rx="0.5" fill="#9A9AA4" fillOpacity="0.45" />
            <rect x="11.3" y="5.5" width="3.2" height="7" rx="0.5" fill="#ECECEF" fillOpacity="0.85" />
          </svg>
          <span className="text-[13px] font-semibold tracking-tight text-[#ECECEF]">
            CutScope
          </span>
        </div>

        {analysis && (
          <>
            <div className="h-4 w-[1px] shrink-0 bg-[#2A2A30]" />

            <div className="flex min-w-0 items-center gap-2">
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
                  className="h-6 w-52 max-w-[260px] rounded-[3px] border border-[#3B82F6] bg-[#1E1E22] px-1.5 text-[12px] font-medium text-[#ECECEF] outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={startEditing}
                  title="Click to rename analysis"
                  className="group flex min-w-0 max-w-[240px] items-center gap-1 rounded-[3px] px-1.5 py-0.5 text-left transition-colors hover:bg-[#222227] cursor-pointer"
                >
                  <span className="truncate text-[12px] font-medium text-[#ECECEF]">
                    {analysis.title}
                  </span>
                  <Pencil className="h-2.5 w-2.5 shrink-0 text-[#666670] opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              )}

              <div className="hidden xl:flex items-center gap-1.5 rounded-[4px] border border-[#2A2A30] bg-[#121215] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#9A9AA4]">
                <span>
                  {analysis.width}×{analysis.height}
                </span>
                <span className="text-[#4A4A54]">·</span>
                <span>{formatFps(analysis.fps)}</span>
                <span className="text-[#4A4A54]">·</span>
                <span>{formatClockDuration(analysis.durationSec)}</span>
                <span className="text-[#4A4A54]">·</span>
                <span className="text-[#ECECEF]">{shotCount} shots</span>
              </div>

              {saveState === 'saving' && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-[#666670]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Saving
                </span>
              )}
              {saveState === 'saved' && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-[#666670]">
                  <Check className="h-3 w-3 text-[#4ADE80]" />
                  Saved
                </span>
              )}
              {saveState === 'error' && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-[#E87171]">
                  Save failed
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Center: Segmented View Switcher */}
      <div className="flex shrink-0 items-center">
        <Tabs
          value={viewMode}
          onValueChange={(v) => onViewModeChange(v as ViewMode)}
        >
          <TabsList>
            <TabsTrigger value="workbench" disabled={!analysis}>
              <Columns2 className="h-3 w-3" />
              <span>Workbench</span>
            </TabsTrigger>
            <TabsTrigger value="storyboard" disabled={!analysis}>
              <LayoutGrid className="h-3 w-3" />
              <span>Storyboard</span>
            </TabsTrigger>
            <TabsTrigger value="monitor" disabled={!analysis}>
              <Monitor className="h-3 w-3" />
              <span>Monitor</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Right: Model status, shortcuts popover, Analyze button, Inspector toggle */}
      <div className="flex flex-1 items-center justify-end gap-1.5">
        {modelStatus?.ready ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="hidden sm:inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-[#2A2A30] bg-[#121215] px-2 text-[11px] text-[#9A9AA4]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                <span>TransNetV2</span>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <div className="space-y-0.5">
                <div className="font-medium text-[#ECECEF]">TransNetV2 ONNX Ready</div>
                <div className="font-mono text-[10px] text-[#9A9AA4]">
                  {formatBytes(modelStatus.sizeBytes)} · {modelStatus.path}
                </div>
              </div>
            </TooltipContent>
          </Tooltip>
        ) : modelStatus?.downloading ? (
          <div className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-2 font-mono text-[11px] tabular-nums text-[#F59E0B]">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Model {Math.round(modelStatus.progress ?? 0)}%</span>
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="xs"
                onClick={onDownloadModel}
                className="h-7 border-[#F59E0B]/40 text-[#F59E0B] hover:bg-[#F59E0B]/10 hover:text-[#FBBF24]"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">Download Model</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Download transnetv2.onnx (~30MB) for local shot boundary detection
            </TooltipContent>
          </Tooltip>
        )}

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" title="Shortcuts">
              <Keyboard className="h-3.5 w-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 p-3">
            <div className="mb-2 flex items-center justify-between border-b border-[#2A2A30] pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
                Keyboard Shortcuts
              </span>
              <Film className="h-3 w-3 text-[#666670]" />
            </div>
            <div className="space-y-1.5">
              {SHORTCUTS.map((item) => (
                <div key={item.keys} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="text-[#9A9AA4]">{item.label}</span>
                  <kbd className="rounded-[3px] border border-[#383840] bg-[#1E1E22] px-1.5 py-0.5 font-mono text-[10px] text-[#ECECEF]">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        <Button variant="primary" size="xs" onClick={onOpenImport} className="h-7 px-2.5 text-[12px]">
          <Plus className="h-3.5 w-3.5" />
          <span>Analyze Trailer</span>
        </Button>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleInspector}
              aria-label="Toggle Inspector sidebar"
              disabled={!analysis}
              className={cn(showInspector && analysis && 'bg-[#222227] text-[#ECECEF]')}
            >
              <PanelRight className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Toggle Inspector</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
