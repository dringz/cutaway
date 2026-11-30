import { isStaticWeb } from '@/lib/runtime';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Film,
  FolderInput,
  FolderOpen,
  HardDrive,
  Loader2,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AnalysisGroup, AnalysisSummary } from '@shared/types';
import { cn, formatClockDuration, formatRelativeDate } from '@/lib/utils';
import { getAnalysis, getCoverUrl, getVideoUrl, patchAnalysis } from '@/lib/api';
import { analysisCache, prefetchAnalysis } from '@/lib/analysisCache';
import { useAnalysisStore } from '@/state/analysisStore';
import { useJobsStore, type JobItem } from '@/state/jobsStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { Button } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { JobListItem } from '@/components/jobs/JobListItem';

type SortMode = 'newest' | 'oldest' | 'title' | 'duration' | 'asl';

const SORT_OPTIONS: readonly SortMode[] = ['newest', 'oldest', 'title', 'duration', 'asl'];
const DRAG_ANALYSIS_MIME = 'application/x-cutaway-analysis-ids';
const UNGROUPED_SECTION_KEY = '__ungrouped__';

function CoverThumb({ id, title }: { id: string; title: string }): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [id]);

  if (failed) {
    return (
      <div className="flex h-[45px] w-[80px] shrink-0 items-center justify-center rounded-sm bg-surface-2 text-fg-3">
        <Film className="h-4 w-4" strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <img
      src={getCoverUrl(id)}
      alt={title}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className="h-[45px] w-[80px] shrink-0 rounded-sm bg-surface-2 object-cover"
    />
  );
}

async function copyText(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Ignore clipboard restrictions
  }
}

export function LibrarySidebar(): React.JSX.Element {
  const { t, i18n } = useTranslation(['library', 'menu', 'common']);

  const summaries = useAnalysisStore((s) => s.summaries);
  const groups = useAnalysisStore((s) => s.groups);
  const activeId = useAnalysisStore((s) => s.activeId);
  const pendingId = useAnalysisStore((s) => s.pendingId);
  const libraryLoading = useAnalysisStore((s) => s.libraryLoading);
  const newlyCompletedIds = useAnalysisStore((s) => s.newlyCompletedIds);
  const selectedJobId = useAnalysisStore((s) => s.selectedJobId);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);
  const setSelectedJobId = useAnalysisStore((s) => s.setSelectedJobId);
  const deleteAnalysisById = useAnalysisStore((s) => s.deleteAnalysisById);
  const renameAnalysis = useAnalysisStore((s) => s.renameAnalysis);
  const refreshLibrary = useAnalysisStore((s) => s.refreshLibrary);
  const moveAnalysesToGroup = useAnalysisStore((s) => s.moveAnalysesToGroup);

  const jobsMap = useJobsStore((s) => s.jobs);
  const jobOrder = useJobsStore((s) => s.order);

  const collapsedGroupIds = usePrefsStore((s) => s.collapsedGroupIds);
  const toggleGroupCollapsed = usePrefsStore((s) => s.toggleGroupCollapsed);

  const librarySearchOpen = useUIStore((s) => s.librarySearchOpen);
  const librarySearchFocusSeq = useUIStore((s) => s.librarySearchFocusSeq);
  const setLibrarySearchOpen = useUIStore((s) => s.setLibrarySearchOpen);
  const openImport = useUIStore((s) => s.openImport);

  const [query, setQuery] = React.useState('');
  const [sortBy, setSortBy] = React.useState<SortMode>('newest');
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState('');
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = React.useState<string | null>(null);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const renameInputRef = React.useRef<HTMLInputElement>(null);
  const pendingRenameFocusIdRef = React.useRef<string | null>(null);
  const prefetchCancelMapRef = React.useRef<Map<string, () => void>>(new Map());

  const tLibraryGroup = React.useCallback(
    (key: 'ungrouped' | 'moveToGroup' | 'removeFromGroup' | 'noGroups', defaultValue: string) =>
      (t as unknown as (k: string, opts?: { defaultValue?: string }) => string)(
        `library:groups.${key}`,
        { defaultValue },
      ),
    [t],
  );

  React.useEffect(() => {
    if (librarySearchOpen && librarySearchFocusSeq > 0) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [librarySearchOpen, librarySearchFocusSeq]);

  React.useEffect(() => {
    if (renamingId && pendingRenameFocusIdRef.current !== renamingId) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingId]);

  React.useEffect(() => {
    const cancelMap = prefetchCancelMapRef.current;
    return () => {
      for (const cancel of cancelMap.values()) {
        cancel();
      }
      cancelMap.clear();
    };
  }, []);

  const summaryIdSet = React.useMemo(
    () => new Set(summaries.map((item) => item.id)),
    [summaries],
  );

  // Pin active/error/cancelled jobs (and any done job not yet reflected in summaries)
  const pinnedJobs = React.useMemo<JobItem[]>(() => {
    const list: JobItem[] = [];
    for (const id of jobOrder) {
      const job = jobsMap[id];
      if (!job) continue;
      if (job.stage === 'done' && job.analysisId && summaryIdSet.has(job.analysisId)) {
        continue;
      }
      list.push(job);
    }
    return list;
  }, [jobOrder, jobsMap, summaryIdSet]);

  const filteredItems = React.useMemo<AnalysisSummary[]>(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? summaries.filter((item) => item.title.toLowerCase().includes(q))
      : [...summaries];

    list.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'title':
          return a.title.localeCompare(b.title, i18n.language);
        case 'duration':
          return b.durationSec - a.durationSec;
        case 'asl': {
          const aAsl = a.asl > 0 ? a.asl : Number.POSITIVE_INFINITY;
          const bAsl = b.asl > 0 ? b.asl : Number.POSITIVE_INFINITY;
          return aAsl - bAsl;
        }
        case 'newest':
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return list;
  }, [summaries, query, sortBy, i18n.language]);

  const sortedGroups = React.useMemo<AnalysisGroup[]>(
    () =>
      [...groups].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt),
      ),
    [groups],
  );

  const groupedItems = React.useMemo(() => {
    const groupIdSet = new Set(sortedGroups.map((g) => g.id));
    const byGroup = new Map<string, AnalysisSummary[]>();
    for (const group of sortedGroups) {
      byGroup.set(group.id, []);
    }
    const ungrouped: AnalysisSummary[] = [];
    for (const item of filteredItems) {
      if (item.groupId && groupIdSet.has(item.groupId)) {
        byGroup.get(item.groupId)!.push(item);
      } else {
        ungrouped.push(item);
      }
    }
    return { byGroup, ungrouped };
  }, [filteredItems, sortedGroups]);

  const canAcceptAnalysisDrag = (e: React.DragEvent): boolean =>
    e.dataTransfer.types.includes(DRAG_ANALYSIS_MIME) || draggingId !== null;

  const extractDraggedAnalysisIds = (e: React.DragEvent): string[] => {
    const raw = e.dataTransfer.getData(DRAG_ANALYSIS_MIME);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
          if (valid.length > 0) return valid;
        }
      } catch {
        // Fallback to draggingId
      }
    }
    return draggingId ? [draggingId] : [];
  };

  const getGroupDropHandlers = (targetKey: string, targetGroupId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!canAcceptAnalysisDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dragOverTarget !== targetKey) {
        setDragOverTarget(targetKey);
      }
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setDragOverTarget((prev) => (prev === targetKey ? null : prev));
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!canAcceptAnalysisDrag(e)) return;
      e.preventDefault();
      setDragOverTarget(null);
      setDraggingId(null);
      const ids = extractDraggedAnalysisIds(e);
      if (ids.length > 0) {
        void moveAnalysesToGroup(ids, targetGroupId);
      }
    },
  });

  const startRename = (item: AnalysisSummary, fromContextMenu = false) => {
    pendingRenameFocusIdRef.current = fromContextMenu ? item.id : null;
    setRenamingId(item.id);
    setRenameDraft(item.title);
  };

  const cancelRename = () => {
    pendingRenameFocusIdRef.current = null;
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = async (item: AnalysisSummary) => {
    pendingRenameFocusIdRef.current = null;
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    setRenameDraft('');
    if (!trimmed || trimmed === item.title) return;

    if (useAnalysisStore.getState().activeId === item.id) {
      renameAnalysis(trimmed);
      return;
    }

    try {
      const updated = await patchAnalysis(item.id, { title: trimmed });
      if (analysisCache.has(item.id)) {
        analysisCache.set(item.id, updated);
      }
      await refreshLibrary();
    } catch {
      // Ignore transient rename failure
    }
  };

  const handleCopySourcePath = async (itemId: string) => {
    const activeAnalysis = useAnalysisStore.getState().analysis;
    if (activeAnalysis && activeAnalysis.id === itemId && activeAnalysis.videoPath) {
      await copyText(activeAnalysis.videoPath);
      return;
    }
    const cached = analysisCache.get(itemId);
    if (cached?.videoPath) {
      await copyText(cached.videoPath);
      return;
    }
    try {
      const detail = await getAnalysis(itemId);
      analysisCache.set(detail.id, detail);
      if (detail.videoPath) {
        await copyText(detail.videoPath);
      }
    } catch {
      // Ignore fetch failure
    }
  };

  const handleToggleSearch = () => {
    if (librarySearchOpen) {
      setQuery('');
      setLibrarySearchOpen(false);
    } else {
      setLibrarySearchOpen(true);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  };

  const renderAnalysisItem = (item: AnalysisSummary): React.JSX.Element => {
    const isActive = item.id === activeId && selectedJobId === null;
    const isPending = pendingId === item.id;
    const isNewlyCompleted = newlyCompletedIds.includes(item.id);
    const isRenaming = renamingId === item.id;
    const isDragging = draggingId === item.id;

    const tooltipText = t('library:tooltipMeta', {
      shots: item.shotCount,
      date: formatRelativeDate(item.createdAt, i18n.language),
    });

    return (
      <ContextMenu key={item.id}>
        <Tooltip open={isRenaming ? false : undefined}>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <div
                role="button"
                tabIndex={0}
                draggable={!isRenaming}
                onDragStart={(e) => {
                  if (isRenaming) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.setData(DRAG_ANALYSIS_MIME, JSON.stringify([item.id]));
                  e.dataTransfer.effectAllowed = 'move';
                  setDraggingId(item.id);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverTarget(null);
                }}
                onClick={(e) => {
                  if (isRenaming) return;
                  (e.currentTarget as HTMLElement).blur();
                  void selectAnalysis(item.id);
                }}
                onKeyDown={(e) => {
                  if (isRenaming) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void selectAnalysis(item.id);
                  }
                }}
                onMouseEnter={() => {
                  const cancel = prefetchAnalysis(item.id, 150);
                  prefetchCancelMapRef.current.set(item.id, cancel);
                }}
                onMouseLeave={() => {
                  const cancel = prefetchCancelMapRef.current.get(item.id);
                  if (cancel) {
                    cancel();
                    prefetchCancelMapRef.current.delete(item.id);
                  }
                }}
                className={cn(
                  'group relative flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer',
                  isActive
                    ? 'bg-accent-soft'
                    : 'bg-transparent hover:bg-surface-2',
                  isDragging && 'opacity-50',
                )}
              >
                <div className="relative shrink-0">
                  <CoverThumb id={item.id} title={item.title} />
                  {isNewlyCompleted && (
                    <span
                      aria-label={t('library:newBadge')}
                      className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-surface-1"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onBlur={() => {
                          if (pendingRenameFocusIdRef.current === item.id) return;
                          void commitRename(item);
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void commitRename(item);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelRename();
                          }
                        }}
                        className={cn(
                          inputBaseClass,
                          'h-6 w-full rounded-sm px-1.5 text-[13px] font-medium select-text',
                        )}
                      />
                    ) : (
                      <>
                        <span
                          className={cn(
                            'truncate text-[13px] font-medium leading-snug',
                            isActive ? 'text-fg-1' : 'text-fg-1/90',
                          )}
                        >
                          {item.title}
                        </span>
                        {isPending && (
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin text-accent"
                            strokeWidth={1.75}
                          />
                        )}
                        {item.sourceType !== 'upload' && !isPending && (
                          <HardDrive
                            className="h-3 w-3 shrink-0 text-fg-3"
                            strokeWidth={1.75}
                          />
                        )}
                      </>
                    )}
                  </div>

                  <div className="mt-1 truncate font-mono text-[12px] tabular-nums leading-snug text-fg-2">
                    {t('library:itemMeta', {
                      duration: formatClockDuration(item.durationSec),
                      asl: item.asl.toFixed(1),
                    })}
                  </div>
                </div>

                {/* Hover Icon Actions (Rename / Immediate Soft-Delete) */}
                {!isRenaming && (
                  <div
                    className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-sm bg-surface-1/90 p-0.5 opacity-0 backdrop-blur-[2px] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={t('library:rename')}
                          onClick={() => startRename(item)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">{t('library:rename')}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={t('library:delete')}
                          onClick={() => void deleteAnalysisById(item.id)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-cut cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">{t('library:delete')}</TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="max-w-[240px] space-y-0.5">
              <div className="truncate font-medium text-fg-1">{item.title}</div>
              <div className="text-[11px] text-fg-2">{tooltipText}</div>
            </div>
          </TooltipContent>
        </Tooltip>

        <ContextMenuContent
          onCloseAutoFocus={(e) => {
            if (pendingRenameFocusIdRef.current === item.id) {
              e.preventDefault();
              pendingRenameFocusIdRef.current = null;
              requestAnimationFrame(() => {
                renameInputRef.current?.focus();
                renameInputRef.current?.select();
              });
            }
          }}
        >
          <ContextMenuItem onSelect={() => void selectAnalysis(item.id)}>
            <FolderOpen className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{t('menu:context.open')}</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => startRename(item, true)}>
            <Pencil className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{t('menu:context.rename')}</span>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <FolderInput className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
              <span>{tLibraryGroup('moveToGroup', 'Move to Group')}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {sortedGroups.length === 0 ? (
                <ContextMenuItem disabled>
                  <span className="text-fg-3">
                    {tLibraryGroup('noGroups', 'No groups yet')}
                  </span>
                </ContextMenuItem>
              ) : (
                sortedGroups.map((group) => {
                  const isCurrent = item.groupId === group.id;
                  return (
                    <ContextMenuItem
                      key={group.id}
                      onSelect={() => {
                        if (!isCurrent) {
                          void moveAnalysesToGroup([item.id], group.id);
                        }
                      }}
                    >
                      <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                        {isCurrent ? (
                          <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                        ) : group.color ? (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: group.color }}
                          />
                        ) : null}
                      </span>
                      <span className="truncate">{group.name}</span>
                    </ContextMenuItem>
                  );
                })
              )}
              {item.groupId !== null && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    onSelect={() => void moveAnalysesToGroup([item.id], null)}
                  >
                    <X className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                    <span>{tLibraryGroup('removeFromGroup', 'Remove from group')}</span>
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem onSelect={() => void copyText(item.title)}>
            <Copy className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{t('menu:context.copyTitle')}</span>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void handleCopySourcePath(item.id)}>
            <HardDrive className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{isStaticWeb ? t('common:web.copyFilename') : t('menu:context.copySourcePath')}</span>
          </ContextMenuItem>
          <ContextMenuItem
            disabled={isStaticWeb && !getVideoUrl(item.id)}
            onSelect={() => {
              window.open(getVideoUrl(item.id), '_blank', 'noopener,noreferrer');
            }}
          >
            <ExternalLink className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{t('menu:context.openVideoNewTab')}</span>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            destructive
            onSelect={() => void deleteAnalysisById(item.id)}
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{t('menu:context.delete')}</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    );
  };

  const isSearching = query.trim().length > 0;

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-lg bg-surface-1 select-none">
      {/* Header */}
      <div className="flex h-[var(--toolbar-h)] shrink-0 items-center justify-between gap-2 border-b border-line px-[var(--panel-pad)]">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 className="truncate text-[13px] font-semibold text-fg-1">
            {t('library:title')}
          </h2>
          <span className="font-mono text-[12px] tabular-nums text-fg-3">
            {t('library:count', { count: summaries.length })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleToggleSearch}
                aria-label={t('common:search')}
                className={cn(
                  'inline-flex h-[var(--control-sm)] w-[var(--control-sm)] items-center justify-center rounded-sm transition-colors cursor-pointer',
                  librarySearchOpen
                    ? 'bg-accent-soft text-accent'
                    : 'text-fg-2 hover:bg-surface-3 hover:text-fg-1',
                )}
              >
                <Search className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t('common:search')}</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('library:sort.label')}
                    className="inline-flex h-[var(--control-sm)] w-[var(--control-sm)] items-center justify-center rounded-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                  >
                    <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t('library:sort.label')}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={sortBy}
                onValueChange={(val) => setSortBy(val as SortMode)}
              >
                {SORT_OPTIONS.map((mode) => (
                  <DropdownMenuRadioItem key={mode} value={mode}>
                    {t(`library:sort.${mode}`)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Expandable Search Bar */}
      {librarySearchOpen && (
        <div className="shrink-0 px-[var(--panel-pad)] pt-2 pb-1">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-3"
              strokeWidth={1.75}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (query) {
                    setQuery('');
                  } else {
                    setLibrarySearchOpen(false);
                  }
                }
              }}
              placeholder={t('library:searchPlaceholder')}
              className={cn(
                inputBaseClass,
                'h-[var(--control-sm)] w-full rounded-sm pl-8 pr-7 text-[13px] select-text',
              )}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label={t('common:clear')}
                className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-sm text-fg-3 hover:text-fg-1 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* List Container with Blank-Area ContextMenu */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <ScrollArea className="flex-1 min-h-0">
            <div className="space-y-3 px-2.5 pb-4 pt-1">
              {/* Pinned Active/Recent Jobs */}
              {pinnedJobs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[12px] font-medium text-fg-3">
                    {t('library:processingSection')}
                  </div>
                  <div className="space-y-1.5">
                    {pinnedJobs.map((job) => (
                      <JobListItem
                        key={job.jobId}
                        job={job}
                        selected={selectedJobId === job.jobId}
                        onSelect={(id) => setSelectedJobId(id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Completed Analyses */}
              {libraryLoading && summaries.length === 0 ? (
                <div className="space-y-1.5 px-1 py-1">
                  {[0, 1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-[60px] animate-pulse rounded-md bg-surface-2/70"
                    />
                  ))}
                </div>
              ) : filteredItems.length === 0 && pinnedJobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
                  <div className="space-y-1">
                    <p className="text-[13px] font-medium text-fg-2">
                      {summaries.length === 0
                        ? t('library:empty')
                        : t('library:emptySearch')}
                    </p>
                    {summaries.length === 0 && (
                      <p className="text-[12px] leading-relaxed text-fg-3">
                        {t('library:emptyHint')}
                      </p>
                    )}
                  </div>
                  {summaries.length === 0 && (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => openImport('upload')}
                    >
                      <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{t('library:importAction')}</span>
                    </Button>
                  )}
                </div>
              ) : filteredItems.length === 0 ? (
                query.trim() ? (
                  <div className="px-4 py-6 text-center text-[12px] text-fg-3">
                    {t('library:emptySearch')}
                  </div>
                ) : null
              ) : sortedGroups.length === 0 ? (
                <div className="space-y-1">
                  {filteredItems.map(renderAnalysisItem)}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {sortedGroups.map((group) => {
                    const groupItems = groupedItems.byGroup.get(group.id) ?? [];
                    if (isSearching && groupItems.length === 0) return null;
                    const isCollapsed = !isSearching && collapsedGroupIds.includes(group.id);
                    const isDropActive = dragOverTarget === group.id;

                    return (
                      <div
                        key={group.id}
                        {...getGroupDropHandlers(group.id, group.id)}
                        className={cn(
                          'rounded-md transition-shadow',
                          isDropActive && 'bg-accent-soft/50 ring-1 ring-accent',
                        )}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            (e.currentTarget as HTMLElement).blur();
                            toggleGroupCollapsed(group.id);
                          }}
                          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-2 cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                          )}
                          {group.color && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: group.color }}
                            />
                          )}
                          <span className="truncate text-[12px] font-medium text-fg-2">
                            {group.name}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-fg-3">
                            {groupItems.length}
                          </span>
                        </button>
                        {!isCollapsed && groupItems.length > 0 && (
                          <div className="mt-1 space-y-1">
                            {groupItems.map(renderAnalysisItem)}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {(groupedItems.ungrouped.length > 0 || (!isSearching && draggingId !== null)) && (() => {
                    const isUngroupedCollapsed =
                      !isSearching && collapsedGroupIds.includes(UNGROUPED_SECTION_KEY);
                    const isDropActive = dragOverTarget === UNGROUPED_SECTION_KEY;

                    return (
                      <div
                        {...getGroupDropHandlers(UNGROUPED_SECTION_KEY, null)}
                        className={cn(
                          'rounded-md transition-shadow',
                          isDropActive && 'bg-accent-soft/50 ring-1 ring-accent',
                        )}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            (e.currentTarget as HTMLElement).blur();
                            toggleGroupCollapsed(UNGROUPED_SECTION_KEY);
                          }}
                          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-2 cursor-pointer"
                        >
                          {isUngroupedCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
                          )}
                          <span className="truncate text-[12px] font-medium text-fg-3">
                            {tLibraryGroup('ungrouped', 'Ungrouped')}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-fg-3">
                            {groupedItems.ungrouped.length}
                          </span>
                        </button>
                        {!isUngroupedCollapsed && groupedItems.ungrouped.length > 0 && (
                          <div className="mt-1 space-y-1">
                            {groupedItems.ungrouped.map(renderAnalysisItem)}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </ScrollArea>
        </ContextMenuTrigger>

        {/* Blank Area ContextMenu */}
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => openImport('upload')}>
            <FolderOpen className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
            <span>{t('menu:context.importVideo')}</span>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <ArrowUpDown className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
              <span>{t('menu:submenus.sortBy')}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuRadioGroup
                value={sortBy}
                onValueChange={(val) => setSortBy(val as SortMode)}
              >
                {SORT_OPTIONS.map((mode) => (
                  <ContextMenuRadioItem key={mode} value={mode}>
                    {t(`library:sort.${mode}`)}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuContent>
      </ContextMenu>
    </aside>
  );
}
