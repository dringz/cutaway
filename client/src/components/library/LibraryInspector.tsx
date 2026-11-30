import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronDown,
  Copy,
  Film,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderX,
  HardDrive,
  Layers,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AnalysisDetail, AnalysisGroup, AnalysisSummary } from '@shared/types';
import { formatDuration } from '@shared/analytics';
import { getCoverUrl } from '@/lib/api';
import {
  cn,
  formatClockDuration,
  formatFps,
  formatNumber,
  formatRelativeDate,
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PacingSparkChart } from './PacingSparkChart';

export interface LibraryInspectorProps {
  selectedItems: readonly AnalysisSummary[];
  allSummaries: readonly AnalysisSummary[];
  groups: readonly AnalysisGroup[];
  onOpenInWorkspace: (item: AnalysisSummary) => void;
  onRenameItem: (item: AnalysisSummary, nextTitle: string) => Promise<void>;
  onMoveToGroup: (ids: string[], groupId: string | null) => Promise<void>;
  onNewGroupFromSelection: (ids: string[]) => void;
  onDeleteItems: (ids: string[]) => Promise<void>;
  onClearSelection: () => void;
  onImport: () => void;
}

function CoverImage({
  id,
  title,
  className,
}: {
  id: string;
  title: string;
  className?: string;
}): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [id]);

  if (failed) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-surface-2 text-fg-3',
          className,
        )}
      >
        <Film className="h-6 w-6 opacity-60" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={getCoverUrl(id)}
      alt={title}
      draggable={false}
      onError={() => setFailed(true)}
      className={cn('object-cover', className)}
    />
  );
}

function SingleItemInspector({
  item,
  groups,
  onOpenInWorkspace,
  onRenameItem,
  onMoveToGroup,
  onNewGroupFromSelection,
}: {
  item: AnalysisSummary;
  groups: readonly AnalysisGroup[];
  onOpenInWorkspace: (item: AnalysisSummary) => void;
  onRenameItem: (item: AnalysisSummary, nextTitle: string) => Promise<void>;
  onMoveToGroup: (ids: string[], groupId: string | null) => Promise<void>;
  onNewGroupFromSelection: (ids: string[]) => void;
}): React.JSX.Element {
  const { t, i18n } = useTranslation(['library', 'inspector', 'common']);

  const [editingTitle, setEditingTitle] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState(item.title);
  const [loadedDetail, setLoadedDetail] = React.useState<AnalysisDetail | null>(null);
  const [copiedPath, setCopiedPath] = React.useState(false);
  const titleInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setEditingTitle(false);
    setTitleDraft(item.title);
    setLoadedDetail(null);
    setCopiedPath(false);
  }, [item.id, item.title]);

  React.useEffect(() => {
    if (editingTitle) {
      requestAnimationFrame(() => {
        titleInputRef.current?.focus();
        titleInputRef.current?.select();
      });
    }
  }, [editingTitle]);

  const currentGroup = React.useMemo(
    () => (item.groupId ? groups.find((g) => g.id === item.groupId) ?? null : null),
    [groups, item.groupId],
  );

  const commitTitle = async () => {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === item.title) {
      setTitleDraft(item.title);
      return;
    }
    await onRenameItem(item, trimmed);
  };

  const handleCopyPath = async () => {
    const path = loadedDetail?.videoPath;
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      // Ignore clipboard error
    }
  };

  const formattedFullDate = React.useMemo(() => {
    const d = new Date(item.createdAt);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(d);
    } catch {
      return d.toLocaleString();
    }
  }, [item.createdAt, i18n.language]);

  return (
    <aside className="flex h-full flex-col overflow-hidden bg-surface-1 select-none">
      {/* Header */}
      <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-b border-line px-[var(--panel-pad)]">
        <h2 className="text-[13px] font-semibold text-fg-1">{t('library:inspector.title')}</h2>
        <span className="font-mono text-[12px] tabular-nums text-fg-3">
          {formatClockDuration(item.durationSec)}
        </span>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="divide-y divide-line">
          {/* 1. Preview, Primary CTA, Editable Title, Group Selector */}
          <section className="space-y-3 px-[var(--panel-pad)] py-[var(--section-py)] first:pt-3.5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => onOpenInWorkspace(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenInWorkspace(item);
                }
              }}
              className="group relative aspect-video w-full overflow-hidden rounded-md border border-line bg-surface-2 cursor-pointer"
            >
              <CoverImage
                id={item.id}
                title={item.title}
                className="h-full w-full transition-transform duration-200 group-hover:scale-[1.02]"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 to-transparent" />
              <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-sm bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums text-white">
                {formatClockDuration(item.durationSec)}
              </span>
            </div>

            <Button
              variant="primary"
              size="md"
              className="w-full"
              onClick={() => onOpenInWorkspace(item)}
            >
              <FolderOpen className="h-4 w-4" strokeWidth={1.75} />
              <span>{t('library:inspector.openInWorkspace')}</span>
            </Button>

            {/* Inline-editable Title */}
            <div className="space-y-2 pt-0.5">
              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void commitTitle()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitTitle();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingTitle(false);
                      setTitleDraft(item.title);
                    }
                  }}
                  className={cn(
                    inputBaseClass,
                    'h-7 w-full rounded-sm px-2 text-[13.5px] font-semibold select-text',
                  )}
                />
              ) : (
                <div className="group/title flex items-start justify-between gap-1.5">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <h3
                        onDoubleClick={() => setEditingTitle(true)}
                        className="min-w-0 flex-1 break-words text-[14px] font-semibold leading-snug text-fg-1"
                      >
                        {item.title}
                      </h3>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-[300px] break-words">
                      {item.title}
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={t('library:rename')}
                        onClick={() => setEditingTitle(true)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-fg-3 opacity-70 transition-colors hover:bg-surface-2 hover:text-fg-1 group-hover/title:opacity-100 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">{t('library:rename')}</TooltipContent>
                  </Tooltip>
                </div>
              )}

              {/* Group Dropdown Selector */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-fg-3">{t('library:inspector.group')}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-7 max-w-[180px] items-center gap-1.5 rounded-sm bg-surface-2 px-2 text-[12px] text-fg-1 transition-colors hover:bg-surface-3 cursor-pointer"
                    >
                      {currentGroup?.color && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: currentGroup.color }}
                        />
                      )}
                      <span className="truncate">
                        {currentGroup ? currentGroup.name : t('library:groups.ungrouped')}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {groups.length === 0 ? (
                      <DropdownMenuItem disabled>{t('library:groups.noGroups')}</DropdownMenuItem>
                    ) : (
                      groups.map((g) => (
                        <DropdownMenuItem
                          key={g.id}
                          onSelect={() => void onMoveToGroup([item.id], g.id)}
                        >
                          <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                            {item.groupId === g.id ? (
                              <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                            ) : g.color ? (
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: g.color }}
                              />
                            ) : null}
                          </span>
                          <span className="truncate">{g.name}</span>
                        </DropdownMenuItem>
                      ))
                    )}
                    {item.groupId && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void onMoveToGroup([item.id], null)}>
                          <FolderX className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                          <span>{t('library:groups.removeFromGroup')}</span>
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => onNewGroupFromSelection([item.id])}>
                      <FolderPlus className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                      <span>{t('library:groups.newGroup')}</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </section>

          {/* 2. 3 Hero KPIs (ASL, CPM, Shots) */}
          <section className="px-[var(--panel-pad)] py-[var(--section-py)]">
            <div className="grid grid-cols-3 gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="min-w-0">
                    <div className="font-mono text-[19px] font-semibold leading-tight tabular-nums text-fg-1">
                      {formatDuration(item.asl)}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">ASL</div>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('inspector:aslFull')}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="min-w-0">
                    <div className="font-mono text-[19px] font-semibold leading-tight tabular-nums text-fg-1">
                      {item.cpm.toFixed(1)}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">CPM</div>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('inspector:cpmFull')}</TooltipContent>
              </Tooltip>

              <div className="min-w-0">
                <div className="font-mono text-[19px] font-semibold leading-tight tabular-nums text-fg-1">
                  {formatNumber(item.shotCount, i18n.language)}
                </div>
                <div className="mt-0.5 truncate text-[12px] leading-snug text-fg-2">
                  {t('inspector:shotCount')}
                </div>
              </div>
            </div>
          </section>

          {/* 3. Pacing Rhythm Spark Chart + Color Barcode + Shot Distribution */}
          <section className="px-[var(--panel-pad)] py-[var(--section-py)]">
            <PacingSparkChart
              analysisId={item.id}
              durationSec={item.durationSec}
              fps={item.fps}
              onDetailLoaded={setLoadedDetail}
            />
          </section>

          {/* 4. Technical Specs */}
          <section className="space-y-2.5 px-[var(--panel-pad)] py-[var(--section-py)] last:pb-5">
            <h3 className="text-[13px] font-semibold text-fg-1">
              {t('library:inspector.technicalSpecs')}
            </h3>
            <div className="space-y-2 rounded-md bg-surface-2 px-3 py-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:resolution')}</span>
                <span className="font-mono tabular-nums text-fg-1">
                  {item.width}×{item.height}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:fps')}</span>
                <span className="font-mono tabular-nums text-fg-1">{formatFps(item.fps)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:frames')}</span>
                <span className="font-mono tabular-nums text-fg-1">
                  {formatNumber(item.totalFrames, i18n.language)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('inspector:audio')}</span>
                <span className="text-fg-1">
                  {item.hasAudio ? t('inspector:hasAudio') : t('inspector:noAudio')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('library:inspector.sourceType')}</span>
                <span className="inline-flex items-center gap-1 text-fg-1">
                  {item.sourceType !== 'upload' ? (
                    <>
                      <HardDrive className="h-3 w-3 text-fg-3" strokeWidth={1.75} />
                      <span>{t('library:card.localSource')}</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-3 w-3 text-fg-3" strokeWidth={1.75} />
                      <span>{t('library:card.uploadSource')}</span>
                    </>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-fg-3">{t('library:inspector.addedDate')}</span>
                {formattedFullDate ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="text-fg-1">
                        {formatRelativeDate(item.createdAt, i18n.language)}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="left">{formattedFullDate}</TooltipContent>
                  </Tooltip>
                ) : (
                  <span className="text-fg-1">
                    {formatRelativeDate(item.createdAt, i18n.language)}
                  </span>
                )}
              </div>
              {loadedDetail?.videoPath && (
                <div className="space-y-1 border-t border-line pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg-3">{item.sourceType === 'browser-file' ? t('common:web.filename') : t('inspector:sourcePath')}</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => void handleCopyPath()}
                          aria-label={t('common:copy')}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                        >
                          {copiedPath ? (
                            <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                          ) : (
                            <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="left">
                        {copiedPath ? t('common:copied') : t('common:copy')}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="truncate font-mono text-[11px] text-fg-2 select-text">
                        {loadedDetail.videoPath}
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-[340px] break-all font-mono text-[11px]">
                      {loadedDetail.videoPath}
                    </TooltipContent>
                  </Tooltip>
                </div>
              )}
            </div>
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}

export function LibraryInspector({
  selectedItems,
  allSummaries,
  groups,
  onOpenInWorkspace,
  onRenameItem,
  onMoveToGroup,
  onNewGroupFromSelection,
  onDeleteItems,
  onClearSelection,
  onImport,
}: LibraryInspectorProps): React.JSX.Element {
  const { t, i18n } = useTranslation(['library', 'common']);

  if (selectedItems.length === 1) {
    return (
      <SingleItemInspector
        item={selectedItems[0]}
        groups={groups}
        onOpenInWorkspace={onOpenInWorkspace}
        onRenameItem={onRenameItem}
        onMoveToGroup={onMoveToGroup}
        onNewGroupFromSelection={onNewGroupFromSelection}
      />
    );
  }

  // Multiple Videos Selected
  if (selectedItems.length > 1) {
    const selectedIds = selectedItems.map((it) => it.id);
    const totalDuration = selectedItems.reduce((sum, it) => sum + it.durationSec, 0);
    const totalShots = selectedItems.reduce((sum, it) => sum + it.shotCount, 0);
    const avgAsl =
      selectedItems.reduce((sum, it) => sum + it.asl, 0) / selectedItems.length;
    const avgCpm =
      selectedItems.reduce((sum, it) => sum + it.cpm, 0) / selectedItems.length;
    const previewItems = selectedItems.slice(0, 3);
    const anyHasGroup = selectedItems.some((it) => Boolean(it.groupId));

    return (
      <aside className="flex h-full flex-col overflow-hidden bg-surface-1 select-none">
        <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-b border-line px-[var(--panel-pad)]">
          <h2 className="text-[13px] font-semibold text-fg-1">{t('library:inspector.title')}</h2>
          <span className="font-mono text-[12px] tabular-nums text-accent">
            {t('library:batch.selectedCount', { count: selectedItems.length })}
          </span>
        </div>

        <ScrollArea className="flex-1 min-h-0">
          <div className="divide-y divide-line">
            {/* Stacked Thumbnail Preview */}
            <section className="flex flex-col items-center gap-3 px-[var(--panel-pad)] py-5">
              <div className="relative h-[108px] w-[184px]">
                {previewItems
                  .slice()
                  .reverse()
                  .map((it, revIdx) => {
                    const stackIdx = previewItems.length - 1 - revIdx;
                    const offset = stackIdx * 7;
                    const scale = 1 - stackIdx * 0.05;
                    return (
                      <div
                        key={it.id}
                        style={{
                          transform: `translateY(${offset}px) scale(${scale})`,
                          zIndex: previewItems.length - stackIdx,
                        }}
                        className="absolute inset-x-0 top-0 aspect-video overflow-hidden rounded-md border border-line-strong bg-surface-2 shadow-md"
                      >
                        <CoverImage id={it.id} title={it.title} className="h-full w-full" />
                      </div>
                    );
                  })}
              </div>
              <div className="text-center">
                <div className="text-[14px] font-semibold text-fg-1">
                  {t('library:inspector.multiSelectedTitle', { count: selectedItems.length })}
                </div>
              </div>
            </section>

            {/* Aggregated Stats */}
            <section className="px-[var(--panel-pad)] py-[var(--section-py)]">
              <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-2 px-3 py-3">
                <div>
                  <div className="text-[11.5px] text-fg-3">
                    {t('library:inspector.totalDuration')}
                  </div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-fg-1">
                    {formatClockDuration(totalDuration)}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] text-fg-3">
                    {t('library:inspector.totalShots')}
                  </div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-fg-1">
                    {formatNumber(totalShots, i18n.language)}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] text-fg-3">{t('library:inspector.avgAsl')}</div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-fg-1">
                    {formatDuration(avgAsl)}
                  </div>
                </div>
                <div>
                  <div className="text-[11.5px] text-fg-3">{t('library:inspector.avgCpm')}</div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-fg-1">
                    {avgCpm.toFixed(1)}
                  </div>
                </div>
              </div>
            </section>

            {/* Batch Actions */}
            <section className="space-y-2.5 px-[var(--panel-pad)] py-[var(--section-py)]">
              <h3 className="text-[13px] font-semibold text-fg-1">
                {t('library:inspector.batchActions')}
              </h3>

              <div className="flex flex-col gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="default" size="md" className="w-full justify-between">
                      <span className="inline-flex items-center gap-2">
                        <FolderInput className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                        <span>{t('library:groups.moveToGroup')}</span>
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[220px]">
                    {groups.length === 0 ? (
                      <DropdownMenuItem disabled>{t('library:groups.noGroups')}</DropdownMenuItem>
                    ) : (
                      groups.map((g) => (
                        <DropdownMenuItem
                          key={g.id}
                          onSelect={() => void onMoveToGroup(selectedIds, g.id)}
                        >
                          {g.color && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: g.color }}
                            />
                          )}
                          <span className="truncate">{g.name}</span>
                        </DropdownMenuItem>
                      ))
                    )}
                    {anyHasGroup && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void onMoveToGroup(selectedIds, null)}>
                          <FolderX className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                          <span>{t('library:groups.removeFromGroup')}</span>
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  variant="default"
                  size="md"
                  className="w-full justify-start"
                  onClick={() => onNewGroupFromSelection(selectedIds)}
                >
                  <FolderPlus className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('library:groups.newGroupWithSelected')}</span>
                </Button>

                <Button
                  variant="danger"
                  size="md"
                  className="w-full justify-start"
                  onClick={() => void onDeleteItems(selectedIds)}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('library:batch.deleteSelected')}</span>
                </Button>

                <Button
                  variant="ghost"
                  size="md"
                  className="w-full justify-start"
                  onClick={onClearSelection}
                >
                  <X className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('library:batch.clearSelection')}</span>
                </Button>
              </div>
            </section>
          </div>
        </ScrollArea>
      </aside>
    );
  }

  // Zero Videos Selected: Library Overview
  const totalDuration = allSummaries.reduce((sum, it) => sum + it.durationSec, 0);
  const totalShots = allSummaries.reduce((sum, it) => sum + it.shotCount, 0);

  return (
    <aside className="flex h-full flex-col overflow-hidden bg-surface-1 select-none">
      <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-b border-line px-[var(--panel-pad)]">
        <h2 className="text-[13px] font-semibold text-fg-1">{t('library:inspector.title')}</h2>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="divide-y divide-line">
          <section className="space-y-3.5 px-[var(--panel-pad)] py-[var(--section-py)] first:pt-4">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-surface-2 text-fg-2">
                <Layers className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <h3 className="text-[13.5px] font-semibold text-fg-1">
                {t('library:inspector.overviewTitle')}
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-md bg-surface-2 px-3 py-3">
              <div>
                <div className="text-[11.5px] text-fg-3">
                  {t('library:inspector.totalVideos')}
                </div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-fg-1">
                  {formatNumber(allSummaries.length, i18n.language)}
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-fg-3">
                  {t('library:inspector.totalGroups')}
                </div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-fg-1">
                  {formatNumber(groups.length, i18n.language)}
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-fg-3">
                  {t('library:inspector.totalDuration')}
                </div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-fg-1">
                  {formatClockDuration(totalDuration)}
                </div>
              </div>
              <div>
                <div className="text-[11.5px] text-fg-3">{t('library:inspector.totalShots')}</div>
                <div className="mt-0.5 font-mono text-[16px] font-semibold tabular-nums text-fg-1">
                  {formatNumber(totalShots, i18n.language)}
                </div>
              </div>
            </div>

            <Button variant="default" size="md" className="w-full" onClick={onImport}>
              <FolderOpen className="h-4 w-4" strokeWidth={1.75} />
              <span>{t('library:importAction')}</span>
            </Button>
          </section>
        </div>
      </ScrollArea>
    </aside>
  );
}
