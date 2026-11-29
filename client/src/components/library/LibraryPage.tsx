import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Group as PanelGroup,
  Panel,
  Separator,
  type Layout,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import {
  ArrowUpDown,
  CheckSquare,
  ChevronDown,
  Film,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  PanelRight,
  Search,
  X,
} from 'lucide-react';
import type { AnalysisSummary } from '@shared/types';
import { patchAnalysis } from '@/lib/api';
import { analysisCache } from '@/lib/analysisCache';
import { cn } from '@/lib/utils';
import { formatShortcut } from '@/commands/formatShortcut';
import { isEditableTarget } from '@/commands/keyboard';
import { useAnalysisStore } from '@/state/analysisStore';
import { usePrefsStore } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { Button } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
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
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ANALYSIS_IDS_MIME, GroupBar, type GroupFilter } from './GroupBar';
import { LibraryGrid } from './LibraryGrid';
import { LibraryList, type LibrarySortMode } from './LibraryList';
import { LibraryInspector } from './LibraryInspector';
import { useMarqueeSelection } from './useMarqueeSelection';

const SORT_OPTIONS: readonly LibrarySortMode[] = [
  'newest',
  'oldest',
  'title',
  'duration',
  'asl',
  'shots',
];

const GROUP_COLOR_SWATCHES: readonly (string | null)[] = [
  null,
  '#6E77FF',
  '#2CC9B5',
  '#3DD68C',
  '#F5A524',
  '#F2555A',
  '#C084FC',
];

async function copyText(text: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Ignore clipboard restrictions
  }
}

export function LibraryPage(): React.JSX.Element {
  const { t, i18n } = useTranslation(['library', 'menu', 'common']);

  const summaries = useAnalysisStore((s) => s.summaries);
  const groups = useAnalysisStore((s) => s.groups);
  const activeWorkspaceId = useAnalysisStore((s) => s.activeId);
  const libraryLoading = useAnalysisStore((s) => s.libraryLoading);
  const newlyCompletedIds = useAnalysisStore((s) => s.newlyCompletedIds);
  const refreshLibrary = useAnalysisStore((s) => s.refreshLibrary);
  const selectAnalysis = useAnalysisStore((s) => s.selectAnalysis);
  const deleteAnalysisById = useAnalysisStore((s) => s.deleteAnalysisById);
  const renameAnalysis = useAnalysisStore((s) => s.renameAnalysis);
  const createGroup = useAnalysisStore((s) => s.createGroup);
  const renameGroup = useAnalysisStore((s) => s.renameGroup);
  const deleteGroup = useAnalysisStore((s) => s.deleteGroup);
  const reorderGroups = useAnalysisStore((s) => s.reorderGroups);
  const moveAnalysesToGroup = useAnalysisStore((s) => s.moveAnalysesToGroup);

  const libraryViewMode = usePrefsStore((s) => s.libraryViewMode);
  const setLibraryViewMode = usePrefsStore((s) => s.setLibraryViewMode);
  const showLibraryPageInspector = usePrefsStore((s) => s.showLibraryPageInspector);
  const toggleLibraryPageInspector = usePrefsStore((s) => s.toggleLibraryPageInspector);
  const inspectorSize = usePrefsStore((s) => s.inspectorSize);
  const setInspectorSize = usePrefsStore((s) => s.setInspectorSize);

  const activePage = useUIStore((s) => s.activePage);
  const setActivePage = useUIStore((s) => s.setActivePage);
  const openImport = useUIStore((s) => s.openImport);
  const newGroupTrigger = useUIStore((s) => s.newGroupTrigger);
  const hasModalOpen = useUIStore(
    (s) =>
      s.importOpen ||
      s.shortcutsOpen ||
      s.aboutOpen ||
      s.commandPaletteOpen ||
      s.onboardingOpen,
  );

  const [groupFilter, setGroupFilter] = React.useState<GroupFilter>('all');
  const [query, setQuery] = React.useState('');
  const [sortBy, setSortBy] = React.useState<LibrarySortMode>('newest');
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [anchorId, setAnchorId] = React.useState<string | null>(null);
  const [focusId, setFocusId] = React.useState<string | null>(null);
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState('');

  // "New group" / "New group from selection" dialog state
  const [newGroupDialogIds, setNewGroupDialogIds] = React.useState<string[] | null>(null);
  const [newGroupName, setNewGroupName] = React.useState('');
  const [newGroupColor, setNewGroupColor] = React.useState<string | null>(null);
  const [creatingGroupBusy, setCreatingGroupBusy] = React.useState(false);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const gridContainerRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const newGroupInputRef = React.useRef<HTMLInputElement>(null);
  const inspectorPanelRef = React.useRef<PanelImperativeHandle | null>(null);

  // Reset filter to 'all' if currently viewed group is deleted
  React.useEffect(() => {
    if (groupFilter !== 'all' && groupFilter !== 'ungrouped') {
      if (!groups.some((g) => g.id === groupFilter)) {
        setGroupFilter('all');
      }
    }
  }, [groups, groupFilter]);

  // Prune deleted IDs from selection automatically
  React.useEffect(() => {
    const validIds = new Set(summaries.map((item) => item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [summaries]);

  // Focus input when opening "New group from selection" dialog
  React.useEffect(() => {
    if (newGroupDialogIds !== null) {
      requestAnimationFrame(() => {
        newGroupInputRef.current?.focus();
      });
    }
  }, [newGroupDialogIds]);

  const filteredItems = React.useMemo<AnalysisSummary[]>(() => {
    const q = query.trim().toLowerCase();
    const list = summaries.filter((item) => {
      if (groupFilter === 'ungrouped') {
        if (item.groupId !== null) return false;
      } else if (groupFilter !== 'all') {
        if (item.groupId !== groupFilter) return false;
      }
      if (q && !item.title.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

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
        case 'shots':
          return b.shotCount - a.shotCount;
        case 'newest':
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return list;
  }, [summaries, groupFilter, query, sortBy, i18n.language]);

  const selectedItems = React.useMemo<AnalysisSummary[]>(() => {
    if (selectedIds.size === 0) return [];
    const byId = new Map(summaries.map((it) => [it.id, it]));
    const ordered: AnalysisSummary[] = [];
    for (const item of filteredItems) {
      if (selectedIds.has(item.id)) {
        ordered.push(item);
      }
    }
    // Include any selected item that may be outside current filter
    if (ordered.length < selectedIds.size) {
      for (const id of selectedIds) {
        if (!ordered.some((it) => it.id === id)) {
          const found = byId.get(id);
          if (found) ordered.push(found);
        }
      }
    }
    return ordered;
  }, [summaries, filteredItems, selectedIds]);

  const { marqueeRect, isMarqueeActive, onContainerMouseDown } = useMarqueeSelection({
    containerRef: scrollContainerRef,
    selectedIds,
    onSelectionChange: (next) => {
      setSelectedIds(next);
      if (next.size === 1) {
        const onlyId = Array.from(next)[0];
        setAnchorId(onlyId);
        setFocusId(onlyId);
      } else if (next.size === 0) {
        setAnchorId(null);
        setFocusId(null);
      }
    },
    enabled: !renamingId && newGroupDialogIds === null,
  });

  const handleOpenInWorkspace = React.useCallback(
    (item: AnalysisSummary) => {
      void selectAnalysis(item.id);
      setActivePage('workspace');
    },
    [selectAnalysis, setActivePage],
  );

  const handleRenameItemDirect = React.useCallback(
    async (item: AnalysisSummary, nextTitle: string) => {
      const trimmed = nextTitle.trim();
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
    },
    [renameAnalysis, refreshLibrary],
  );

  const handleStartRename = React.useCallback((item: AnalysisSummary) => {
    setRenamingId(item.id);
    setRenameDraft(item.title);
  }, []);

  const handleCancelRename = React.useCallback(() => {
    setRenamingId(null);
    setRenameDraft('');
  }, []);

  const handleCommitRename = React.useCallback(
    (item: AnalysisSummary) => {
      const draft = renameDraft;
      setRenamingId(null);
      setRenameDraft('');
      void handleRenameItemDirect(item, draft);
    },
    [renameDraft, handleRenameItemDirect],
  );

  const handleDeleteItems = React.useCallback(
    async (ids: string[]) => {
      const uniqueIds = Array.from(new Set(ids));
      if (uniqueIds.length === 0) return;

      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of uniqueIds) next.delete(id);
        return next;
      });

      for (const id of uniqueIds) {
        try {
          await deleteAnalysisById(id);
        } catch {
          // Continue deleting remaining items
        }
      }
    },
    [deleteAnalysisById],
  );

  const handleMoveToGroup = React.useCallback(
    async (ids: string[], groupId: string | null) => {
      if (ids.length === 0) return;
      try {
        await moveAnalysesToGroup(ids, groupId);
      } catch {
        // Store already reverts on error
      }
    },
    [moveAnalysesToGroup],
  );

  const handleOpenNewGroupFromSelection = React.useCallback((ids: string[]) => {
    setNewGroupDialogIds(Array.from(new Set(ids)));
    setNewGroupName('');
    setNewGroupColor(null);
  }, []);

  const prevNewGroupTriggerRef = React.useRef(newGroupTrigger);
  React.useEffect(() => {
    if (newGroupTrigger !== prevNewGroupTriggerRef.current) {
      prevNewGroupTriggerRef.current = newGroupTrigger;
      if (activePage === 'library') {
        handleOpenNewGroupFromSelection([]);
      }
    }
  }, [newGroupTrigger, activePage, handleOpenNewGroupFromSelection]);

  const handleClearSelection = React.useCallback(() => {
    setSelectedIds(new Set());
    setAnchorId(null);
    setFocusId(null);
  }, []);

  const handleSelectAll = React.useCallback(() => {
    if (filteredItems.length === 0) return;
    setSelectedIds(new Set(filteredItems.map((it) => it.id)));
    setAnchorId(filteredItems[0].id);
    setFocusId(filteredItems[filteredItems.length - 1].id);
  }, [filteredItems]);

  const handleSubmitNewGroupDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    const targetIds = newGroupDialogIds ?? [];
    if (!trimmed || creatingGroupBusy) return;

    setCreatingGroupBusy(true);
    try {
      const created = await createGroup(trimmed, newGroupColor);
      if (targetIds.length > 0) {
        await moveAnalysesToGroup(targetIds, created.id);
      }
      setNewGroupDialogIds(null);
      setNewGroupName('');
      setNewGroupColor(null);
    } catch {
      // Keep dialog open on failure
    } finally {
      setCreatingGroupBusy(false);
    }
  };

  const handleItemClick = React.useCallback(
    (item: AnalysisSummary, e: React.MouseEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;

      if (isShift && anchorId) {
        const anchorIdx = filteredItems.findIndex((it) => it.id === anchorId);
        const targetIdx = filteredItems.findIndex((it) => it.id === item.id);
        if (anchorIdx !== -1 && targetIdx !== -1) {
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          const rangeIds = filteredItems.slice(start, end + 1).map((it) => it.id);
          setSelectedIds((prev) => {
            const next = isMod ? new Set(prev) : new Set<string>();
            for (const id of rangeIds) next.add(id);
            return next;
          });
          setFocusId(item.id);
          return;
        }
      }

      if (isMod) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(item.id)) {
            next.delete(item.id);
          } else {
            next.add(item.id);
          }
          return next;
        });
        setAnchorId(item.id);
        setFocusId(item.id);
        return;
      }

      setSelectedIds(new Set([item.id]));
      setAnchorId(item.id);
      setFocusId(item.id);
    },
    [anchorId, filteredItems],
  );

  const handleItemToggleCheck = React.useCallback((item: AnalysisSummary) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
    setAnchorId(item.id);
    setFocusId(item.id);
  }, []);

  const handleItemContextMenuOpen = React.useCallback((item: AnalysisSummary) => {
    setSelectedIds((prev) => {
      if (prev.has(item.id)) return prev;
      setAnchorId(item.id);
      setFocusId(item.id);
      return new Set([item.id]);
    });
  }, []);

  const handleDragStartItems = React.useCallback(
    (item: AnalysisSummary, e: React.DragEvent) => {
      const dragIds = selectedIds.has(item.id)
        ? filteredItems.filter((it) => selectedIds.has(it.id)).map((it) => it.id)
        : [item.id];

      if (!selectedIds.has(item.id)) {
        setSelectedIds(new Set([item.id]));
        setAnchorId(item.id);
        setFocusId(item.id);
      }

      e.dataTransfer.setData(ANALYSIS_IDS_MIME, JSON.stringify(dragIds));
      e.dataTransfer.effectAllowed = 'move';

      // Clean native-style drag count badge
      const badge = document.createElement('div');
      badge.textContent =
        dragIds.length > 1
          ? t('library:batch.draggingCount', { count: dragIds.length })
          : item.title;
      badge.style.position = 'fixed';
      badge.style.top = '-1000px';
      badge.style.left = '-1000px';
      badge.style.maxWidth = '220px';
      badge.style.overflow = 'hidden';
      badge.style.textOverflow = 'ellipsis';
      badge.style.whiteSpace = 'nowrap';
      badge.style.padding = '6px 10px';
      badge.style.borderRadius = '6px';
      badge.style.fontSize = '12px';
      badge.style.fontWeight = '600';
      badge.style.fontFamily = 'var(--font-sans)';
      badge.style.backgroundColor = 'var(--color-accent)';
      badge.style.color = '#ffffff';
      badge.style.boxShadow = '0 6px 18px rgba(0, 0, 0, 0.35)';
      document.body.appendChild(badge);
      e.dataTransfer.setDragImage(badge, 14, 14);
      requestAnimationFrame(() => {
        badge.remove();
      });
    },
    [selectedIds, filteredItems, t],
  );

  const handleDragEndItems = React.useCallback(() => {
    // Reserved for future drag-end state cleanup
  }, []);

  // Keyboard shortcuts when activePage === 'library'
  React.useEffect(() => {
    if (activePage !== 'library') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (hasModalOpen || newGroupDialogIds !== null || renamingId !== null) return;

      const isMod = e.ctrlKey || e.metaKey;

      // Mod+F focuses the LibraryPage search box
      if (isMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (isEditableTarget(e.target)) return;
      if (document.querySelector('[role="menu"][data-state="open"]')) return;

      // Mod+A selects all visible items
      if (isMod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
        return;
      }

      // Arrow / Home / End navigation across Grid & List views
      if (
        !isMod &&
        !e.altKey &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'Home' ||
          e.key === 'End')
      ) {
        const len = filteredItems.length;
        if (len === 0) return;

        if (libraryViewMode === 'list' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          return;
        }

        let curIdx = focusId ? filteredItems.findIndex((it) => it.id === focusId) : -1;
        if (curIdx === -1 && anchorId) {
          curIdx = filteredItems.findIndex((it) => it.id === anchorId);
        }
        if (curIdx === -1 && selectedIds.size > 0) {
          for (let i = len - 1; i >= 0; i -= 1) {
            if (selectedIds.has(filteredItems[i].id)) {
              curIdx = i;
              break;
            }
          }
        }

        let nextIdx: number;
        if (curIdx === -1) {
          nextIdx = e.key === 'End' ? len - 1 : 0;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = len - 1;
        } else if (libraryViewMode === 'grid') {
          const gridEl = gridContainerRef.current;
          const cols = gridEl
            ? getComputedStyle(gridEl)
                .gridTemplateColumns.trim()
                .split(/\s+/)
                .filter(Boolean).length || 1
            : 1;

          if (e.key === 'ArrowRight') {
            nextIdx = Math.min(len - 1, curIdx + 1);
          } else if (e.key === 'ArrowLeft') {
            nextIdx = Math.max(0, curIdx - 1);
          } else if (e.key === 'ArrowDown') {
            nextIdx = Math.min(len - 1, curIdx + cols);
          } else {
            nextIdx = Math.max(0, curIdx - cols);
          }
        } else if (e.key === 'ArrowDown') {
          nextIdx = Math.min(len - 1, curIdx + 1);
        } else {
          nextIdx = Math.max(0, curIdx - 1);
        }

        e.preventDefault();
        const target = filteredItems[nextIdx];
        if (!target) return;

        if (e.shiftKey) {
          let effectiveAnchorIdx = anchorId
            ? filteredItems.findIndex((it) => it.id === anchorId)
            : -1;
          if (effectiveAnchorIdx === -1) {
            effectiveAnchorIdx = curIdx !== -1 ? curIdx : nextIdx;
            setAnchorId(filteredItems[effectiveAnchorIdx].id);
          }
          const start = Math.min(effectiveAnchorIdx, nextIdx);
          const end = Math.max(effectiveAnchorIdx, nextIdx);
          setSelectedIds(new Set(filteredItems.slice(start, end + 1).map((it) => it.id)));
          setFocusId(target.id);
        } else {
          setSelectedIds(new Set([target.id]));
          setAnchorId(target.id);
          setFocusId(target.id);
        }

        const escapedId =
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(target.id)
            : target.id.replace(/"/g, '\\"');
        const targetEl = scrollContainerRef.current?.querySelector<HTMLElement>(
          `[data-library-item-id="${escapedId}"]`,
        );
        targetEl?.scrollIntoView({ block: 'nearest' });
        targetEl?.focus({ preventScroll: true });
        return;
      }

      // Escape clears selection
      if (e.key === 'Escape') {
        if (selectedIds.size > 0) {
          e.preventDefault();
          handleClearSelection();
        }
        return;
      }

      // Enter opens primary selected item in Workspace
      if (e.key === 'Enter' && selectedItems.length === 1) {
        e.preventDefault();
        handleOpenInWorkspace(selectedItems[0]);
        return;
      }

      // F2 renames single selected item
      if (e.key === 'F2' && selectedItems.length === 1) {
        e.preventDefault();
        handleStartRename(selectedItems[0]);
        return;
      }

      // Delete / Backspace soft-deletes selected items
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
        e.preventDefault();
        void handleDeleteItems(Array.from(selectedIds));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePage,
    hasModalOpen,
    newGroupDialogIds,
    renamingId,
    libraryViewMode,
    anchorId,
    focusId,
    filteredItems,
    selectedIds,
    selectedItems,
    handleSelectAll,
    handleClearSelection,
    handleOpenInWorkspace,
    handleStartRename,
    handleDeleteItems,
  ]);

  const handleLayoutChanged = React.useCallback(
    (_layout: Layout, meta: { isUserInteraction: boolean }) => {
      if (!meta.isUserInteraction) return;
      const inspPx = inspectorPanelRef.current?.getSize().inPixels;
      if (inspPx && inspPx >= 240) {
        setInspectorSize(Math.round(inspPx));
      }
    },
    [setInspectorSize],
  );

  const isEmptyLibrary = !libraryLoading && summaries.length === 0;
  const isEmptyFilter = !libraryLoading && summaries.length > 0 && filteredItems.length === 0;

  return (
    <div className="h-full w-full select-none">
      <PanelGroup
        orientation="horizontal"
        className="h-full w-full"
        onLayoutChanged={handleLayoutChanged}
      >
        {/* Main Library Surface */}
        <Panel
          id="library-main"
          minSize="50%"
          className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface-1"
        >
          {/* Header & Toolbar */}
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2">
            {/* Left: Flat Group Filter Bar */}
            <GroupBar
              groups={groups}
              summaries={summaries}
              activeFilter={groupFilter}
              onFilterChange={setGroupFilter}
              onCreateGroup={async (name) => {
                await createGroup(name);
              }}
              onRenameGroup={async (id, name) => {
                await renameGroup(id, name);
              }}
              onDeleteGroup={async (id) => {
                await deleteGroup(id);
              }}
              onReorderGroups={reorderGroups}
              onDropAnalysesOnGroup={handleMoveToGroup}
            />

            {/* Right: Search, Sort, View Toggle */}
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Search Input */}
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
                        searchInputRef.current?.blur();
                      }
                    }
                  }}
                  placeholder={t('library:searchPlaceholder')}
                  className={cn(
                    inputBaseClass,
                    'h-[var(--control-sm)] w-40 pl-8 pr-7 sm:w-48 lg:w-56 select-text',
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

              {/* Sort Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('library:sort.label')}
                    className="inline-flex h-[var(--control-sm)] items-center gap-1.5 rounded-md bg-surface-2 px-2.5 text-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.75} />
                    <span className="hidden sm:inline">{t(`library:sort.${sortBy}`)}</span>
                    <ChevronDown className="h-3 w-3 text-fg-3" strokeWidth={1.75} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup
                    value={sortBy}
                    onValueChange={(val) => setSortBy(val as LibrarySortMode)}
                  >
                    {SORT_OPTIONS.map((mode) => (
                      <DropdownMenuRadioItem key={mode} value={mode}>
                        {t(`library:sort.${mode}`)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Grid / List Segmented Toggle */}
              <div className="inline-flex h-[var(--control-sm)] items-center rounded-md bg-surface-2/80 p-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('library:view.grid')}
                      aria-pressed={libraryViewMode === 'grid'}
                      onClick={() => setLibraryViewMode('grid')}
                      className={cn(
                        'inline-flex h-full w-7 items-center justify-center rounded-[4px] transition-colors cursor-pointer',
                        libraryViewMode === 'grid'
                          ? 'bg-surface-3 text-fg-1'
                          : 'text-fg-3 hover:text-fg-1',
                      )}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t('library:view.grid')}</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('library:view.list')}
                      aria-pressed={libraryViewMode === 'list'}
                      onClick={() => setLibraryViewMode('list')}
                      className={cn(
                        'inline-flex h-full w-7 items-center justify-center rounded-[4px] transition-colors cursor-pointer',
                        libraryViewMode === 'list'
                          ? 'bg-surface-3 text-fg-1'
                          : 'text-fg-3 hover:text-fg-1',
                      )}
                    >
                      <List className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t('library:view.list')}</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </header>

          {/* Scrollable Content Canvas with Marquee Selection & Blank-Area Context Menu */}
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <div
                ref={scrollContainerRef}
                onMouseDown={onContainerMouseDown}
                className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
              >
                <div className="relative min-h-full">
                  {libraryLoading && summaries.length === 0 ? (
                    <div
                      className="grid gap-3.5 p-4"
                      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(236px, 1fr))' }}
                    >
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <div
                          key={n}
                          className="overflow-hidden rounded-lg border border-line bg-surface-2/40"
                        >
                          <div className="aspect-video w-full animate-pulse bg-surface-2" />
                          <div className="space-y-2 p-3">
                            <div className="h-3.5 w-3/4 animate-pulse rounded-sm bg-surface-2" />
                            <div className="h-3 w-1/2 animate-pulse rounded-sm bg-surface-2/70" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : isEmptyLibrary ? (
                    <div className="flex min-h-[380px] flex-col items-center justify-center gap-4 px-6 py-16 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-soft text-accent">
                        <Film className="h-6 w-6" strokeWidth={1.75} />
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="text-[15px] font-semibold text-fg-1">
                          {t('library:empty')}
                        </h3>
                        <p className="max-w-sm text-[13px] text-fg-2">
                          {t('library:emptyHint')}
                        </p>
                      </div>
                      <Button variant="primary" size="md" onClick={() => openImport('upload')}>
                        <FolderOpen className="h-4 w-4" strokeWidth={1.75} />
                        <span>{t('library:importAction')}</span>
                      </Button>
                    </div>
                  ) : isEmptyFilter ? (
                    <div className="flex min-h-[340px] flex-col items-center justify-center gap-3.5 px-6 py-16 text-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-2 text-fg-3">
                        <Search className="h-5 w-5" strokeWidth={1.75} />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-[14px] font-semibold text-fg-1">
                          {query.trim()
                            ? t('library:emptySearch')
                            : t('library:groups.emptyGroup')}
                        </h3>
                        <p className="max-w-sm text-[12.5px] text-fg-3">
                          {query.trim()
                            ? t('library:emptySearchHint')
                            : t('library:groups.emptyGroupHint')}
                        </p>
                      </div>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => {
                          setQuery('');
                          setGroupFilter('all');
                        }}
                      >
                        <span>{t('library:clearFilter')}</span>
                      </Button>
                    </div>
                  ) : libraryViewMode === 'grid' ? (
                    <LibraryGrid
                      gridRef={gridContainerRef}
                      items={filteredItems}
                      groups={groups}
                      selectedIds={selectedIds}
                      activeWorkspaceId={activeWorkspaceId}
                      newlyCompletedIds={newlyCompletedIds}
                      renamingId={renamingId}
                      renameDraft={renameDraft}
                      onRenameDraftChange={setRenameDraft}
                      onStartRename={handleStartRename}
                      onCommitRename={handleCommitRename}
                      onCancelRename={handleCancelRename}
                      onItemClick={handleItemClick}
                      onItemToggleCheck={handleItemToggleCheck}
                      onItemDoubleClick={handleOpenInWorkspace}
                      onItemContextMenuOpen={handleItemContextMenuOpen}
                      onOpenInWorkspace={handleOpenInWorkspace}
                      onMoveToGroup={(ids, gId) => void handleMoveToGroup(ids, gId)}
                      onNewGroupFromSelection={handleOpenNewGroupFromSelection}
                      onCopyTitle={(title) => void copyText(title)}
                      onDeleteItems={(ids) => void handleDeleteItems(ids)}
                      onDragStartItems={handleDragStartItems}
                      onDragEndItems={handleDragEndItems}
                    />
                  ) : (
                    <LibraryList
                      items={filteredItems}
                      groups={groups}
                      selectedIds={selectedIds}
                      activeWorkspaceId={activeWorkspaceId}
                      newlyCompletedIds={newlyCompletedIds}
                      renamingId={renamingId}
                      renameDraft={renameDraft}
                      sortBy={sortBy}
                      onSortChange={setSortBy}
                      onRenameDraftChange={setRenameDraft}
                      onStartRename={handleStartRename}
                      onCommitRename={handleCommitRename}
                      onCancelRename={handleCancelRename}
                      onItemClick={handleItemClick}
                      onItemToggleCheck={handleItemToggleCheck}
                      onItemDoubleClick={handleOpenInWorkspace}
                      onItemContextMenuOpen={handleItemContextMenuOpen}
                      onOpenInWorkspace={handleOpenInWorkspace}
                      onMoveToGroup={(ids, gId) => void handleMoveToGroup(ids, gId)}
                      onNewGroupFromSelection={handleOpenNewGroupFromSelection}
                      onCopyTitle={(title) => void copyText(title)}
                      onDeleteItems={(ids) => void handleDeleteItems(ids)}
                      onDragStartItems={handleDragStartItems}
                      onDragEndItems={handleDragEndItems}
                    />
                  )}

                  {/* Rubber-band Marquee Selection Box */}
                  {isMarqueeActive && marqueeRect && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute z-30 rounded-[2px] border border-accent bg-accent/12"
                      style={{
                        left: marqueeRect.left,
                        top: marqueeRect.top,
                        width: marqueeRect.width,
                        height: marqueeRect.height,
                      }}
                    />
                  )}
                </div>
              </div>
            </ContextMenuTrigger>

            {/* Blank-Area Context Menu */}
            <ContextMenuContent>
              <ContextMenuItem onSelect={() => openImport('upload')}>
                <FolderOpen className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                <span>{t('menu:context.importVideo')}</span>
                <ContextMenuShortcut>{formatShortcut('Mod+O')}</ContextMenuShortcut>
              </ContextMenuItem>

              <ContextMenuItem onSelect={() => handleOpenNewGroupFromSelection([])}>
                <FolderPlus className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                <span>{t('library:context.newGroup')}</span>
              </ContextMenuItem>

              <ContextMenuSeparator />

              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <LayoutGrid className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('library:context.viewMode')}</span>
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  <ContextMenuRadioGroup
                    value={libraryViewMode}
                    onValueChange={(val) => setLibraryViewMode(val as 'grid' | 'list')}
                  >
                    <ContextMenuRadioItem value="grid">
                      {t('library:view.grid')}
                    </ContextMenuRadioItem>
                    <ContextMenuRadioItem value="list">
                      {t('library:view.list')}
                    </ContextMenuRadioItem>
                  </ContextMenuRadioGroup>
                </ContextMenuSubContent>
              </ContextMenuSub>

              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <ArrowUpDown className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('menu:submenus.sortBy')}</span>
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  <ContextMenuRadioGroup
                    value={sortBy}
                    onValueChange={(val) => setSortBy(val as LibrarySortMode)}
                  >
                    {SORT_OPTIONS.map((mode) => (
                      <ContextMenuRadioItem key={mode} value={mode}>
                        {t(`library:sort.${mode}`)}
                      </ContextMenuRadioItem>
                    ))}
                  </ContextMenuRadioGroup>
                </ContextMenuSubContent>
              </ContextMenuSub>

              <ContextMenuSeparator />

              <ContextMenuItem
                disabled={filteredItems.length === 0}
                onSelect={handleSelectAll}
              >
                <CheckSquare className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                <span>{t('library:context.selectAll')}</span>
                <ContextMenuShortcut>{formatShortcut('Mod+A')}</ContextMenuShortcut>
              </ContextMenuItem>

              <ContextMenuCheckboxItem
                checked={showLibraryPageInspector}
                onCheckedChange={() => toggleLibraryPageInspector()}
                icon={<PanelRight className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />}
              >
                <span>{t('library:context.showInspector')}</span>
                <ContextMenuShortcut>{formatShortcut('Mod+Alt+B')}</ContextMenuShortcut>
              </ContextMenuCheckboxItem>
            </ContextMenuContent>
          </ContextMenu>
        </Panel>

        {/* Right Resizable Library Inspector */}
        {showLibraryPageInspector && (
          <>
            <Separator className="studio-separator" />
            <Panel
              id="library-inspector"
              panelRef={inspectorPanelRef}
              defaultSize={inspectorSize}
              minSize={260}
              maxSize={440}
              groupResizeBehavior="preserve-pixel-size"
              className="overflow-hidden rounded-lg border border-line bg-surface-1"
            >
              <LibraryInspector
                selectedItems={selectedItems}
                allSummaries={summaries}
                groups={groups}
                onOpenInWorkspace={handleOpenInWorkspace}
                onRenameItem={handleRenameItemDirect}
                onMoveToGroup={handleMoveToGroup}
                onNewGroupFromSelection={handleOpenNewGroupFromSelection}
                onDeleteItems={handleDeleteItems}
                onClearSelection={handleClearSelection}
                onImport={() => openImport('upload')}
              />
            </Panel>
          </>
        )}
      </PanelGroup>

      {/* New Group From Selection Dialog */}
      <Dialog
        open={newGroupDialogIds !== null}
        onOpenChange={(open) => {
          if (!open) {
            setNewGroupDialogIds(null);
            setNewGroupName('');
            setNewGroupColor(null);
          }
        }}
      >
        <DialogContent className="max-w-[380px]">
          <DialogHeader>
            <DialogTitle>
              {(newGroupDialogIds?.length ?? 0) > 0
                ? t('library:groups.newGroupWithSelected')
                : t('library:groups.newGroup')}
            </DialogTitle>
            <DialogDescription>
              {(newGroupDialogIds?.length ?? 0) > 0
                ? t('library:groups.newGroupDialogDesc', {
                    count: newGroupDialogIds?.length ?? 0,
                  })
                : t('library:groups.newGroupEmptyDesc')}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSubmitNewGroupDialog(e)} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <input
                ref={newGroupInputRef}
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={t('library:groups.placeholder')}
                className={cn(inputBaseClass, 'h-9 w-full px-3 text-[13px] select-text')}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-fg-2">{t('library:groups.colorLabel')}</span>
              <div className="flex items-center gap-1.5">
                {GROUP_COLOR_SWATCHES.map((swatch, idx) => {
                  const active = newGroupColor === swatch;
                  return (
                    <button
                      key={swatch ?? `none-${idx}`}
                      type="button"
                      aria-label={swatch ?? t('library:groups.noColor')}
                      onClick={() => setNewGroupColor(swatch)}
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full border transition-transform cursor-pointer',
                        active
                          ? 'scale-110 border-fg-1 ring-2 ring-accent/60'
                          : 'border-line-strong hover:scale-105',
                      )}
                      style={{
                        backgroundColor: swatch ?? 'var(--color-surface-3)',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNewGroupDialogIds(null);
                  setNewGroupName('');
                  setNewGroupColor(null);
                }}
              >
                {t('common:cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!newGroupName.trim() || creatingGroupBusy}
              >
                {t('library:groups.create')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
