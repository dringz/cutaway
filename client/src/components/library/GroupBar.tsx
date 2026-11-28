import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { AnalysisGroup, AnalysisSummary } from '@shared/types';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';

export const ANALYSIS_IDS_MIME = 'application/x-cutaway-analysis-ids';
export const GROUP_ID_MIME = 'application/x-cutaway-group-id';

export type GroupFilter = 'all' | 'ungrouped' | string;

export interface GroupBarProps {
  groups: readonly AnalysisGroup[];
  summaries: readonly AnalysisSummary[];
  activeFilter: GroupFilter;
  onFilterChange: (filter: GroupFilter) => void;
  onCreateGroup: (name: string) => Promise<AnalysisGroup | void>;
  onRenameGroup: (id: string, name: string) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onReorderGroups: (orderedIds: string[]) => Promise<void>;
  onDropAnalysesOnGroup: (ids: string[], groupId: string | null) => Promise<void>;
}

function parseDroppedAnalysisIds(dataTransfer: DataTransfer): string[] {
  const raw = dataTransfer.getData(ANALYSIS_IDS_MIME);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === 'string' && v.length > 0);
    }
  } catch {
    // Ignore invalid payload
  }
  return [];
}

export function GroupBar({
  groups,
  summaries,
  activeFilter,
  onFilterChange,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onReorderGroups,
  onDropAnalysesOnGroup,
}: GroupBarProps): React.JSX.Element {
  const { t } = useTranslation(['library', 'common']);

  const [creating, setCreating] = React.useState(false);
  const [createDraft, setCreateDraft] = React.useState('');
  const [renamingGroupId, setRenamingGroupId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState('');

  // Drop highlight state for dragging analyses onto pills
  const [analysisDropTarget, setAnalysisDropTarget] = React.useState<string | null>(null);

  // Reorder state for dragging group pills
  const [draggingGroupId, setDraggingGroupId] = React.useState<string | null>(null);
  const [reorderIndicator, setReorderIndicator] = React.useState<{
    groupId: string;
    edge: 'before' | 'after';
  } | null>(null);

  const createInputRef = React.useRef<HTMLInputElement>(null);
  const renameInputRef = React.useRef<HTMLInputElement>(null);
  const pendingRenameFocusRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (creating) {
      requestAnimationFrame(() => {
        createInputRef.current?.focus();
      });
    }
  }, [creating]);

  React.useEffect(() => {
    if (renamingGroupId && pendingRenameFocusRef.current !== renamingGroupId) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingGroupId]);

  const counts = React.useMemo(() => {
    let ungrouped = 0;
    const byGroup = new Map<string, number>();
    for (const item of summaries) {
      if (!item.groupId) {
        ungrouped += 1;
      } else {
        byGroup.set(item.groupId, (byGroup.get(item.groupId) ?? 0) + 1);
      }
    }
    return { all: summaries.length, ungrouped, byGroup };
  }, [summaries]);

  const commitCreate = async () => {
    const trimmed = createDraft.trim();
    setCreating(false);
    setCreateDraft('');
    if (!trimmed) return;
    try {
      await onCreateGroup(trimmed);
    } catch {
      // Ignore transient error
    }
  };

  const startRename = (group: AnalysisGroup, fromContextMenu = false) => {
    pendingRenameFocusRef.current = fromContextMenu ? group.id : null;
    setRenamingGroupId(group.id);
    setRenameDraft(group.name);
  };

  const cancelRename = () => {
    pendingRenameFocusRef.current = null;
    setRenamingGroupId(null);
    setRenameDraft('');
  };

  const commitRename = async (group: AnalysisGroup) => {
    pendingRenameFocusRef.current = null;
    const trimmed = renameDraft.trim();
    setRenamingGroupId(null);
    setRenameDraft('');
    if (!trimmed || trimmed === group.name) return;
    try {
      await onRenameGroup(group.id, trimmed);
    } catch {
      // Ignore transient error
    }
  };

  const hasAnalysisDragType = (dt: DataTransfer): boolean =>
    Array.from(dt.types).includes(ANALYSIS_IDS_MIME);

  const hasGroupDragType = (dt: DataTransfer): boolean =>
    Array.from(dt.types).includes(GROUP_ID_MIME);

  const handleUngroupedDragOver = (e: React.DragEvent<HTMLButtonElement>) => {
    if (!hasAnalysisDragType(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (analysisDropTarget !== 'ungrouped') {
      setAnalysisDropTarget('ungrouped');
    }
  };

  const handleUngroupedDragLeave = (e: React.DragEvent<HTMLButtonElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      if (analysisDropTarget === 'ungrouped') {
        setAnalysisDropTarget(null);
      }
    }
  };

  const handleUngroupedDrop = (e: React.DragEvent<HTMLButtonElement>) => {
    if (!hasAnalysisDragType(e.dataTransfer)) return;
    e.preventDefault();
    setAnalysisDropTarget(null);
    const ids = parseDroppedAnalysisIds(e.dataTransfer);
    if (ids.length > 0) {
      void onDropAnalysesOnGroup(ids, null);
    }
  };

  const handleGroupPillDragStart = (group: AnalysisGroup, e: React.DragEvent<HTMLElement>) => {
    if (renamingGroupId === group.id) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(GROUP_ID_MIME, group.id);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingGroupId(group.id);
  };

  const handleGroupPillDragEnd = () => {
    setDraggingGroupId(null);
    setReorderIndicator(null);
    setAnalysisDropTarget(null);
  };

  const handleGroupPillDragOver = (group: AnalysisGroup, e: React.DragEvent<HTMLElement>) => {
    if (hasAnalysisDragType(e.dataTransfer)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (analysisDropTarget !== group.id) {
        setAnalysisDropTarget(group.id);
      }
      return;
    }

    if (hasGroupDragType(e.dataTransfer) && draggingGroupId && draggingGroupId !== group.id) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = e.currentTarget.getBoundingClientRect();
      const edge: 'before' | 'after' =
        e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
      if (
        !reorderIndicator ||
        reorderIndicator.groupId !== group.id ||
        reorderIndicator.edge !== edge
      ) {
        setReorderIndicator({ groupId: group.id, edge });
      }
    }
  };

  const handleGroupPillDragLeave = (group: AnalysisGroup, e: React.DragEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (analysisDropTarget === group.id) {
      setAnalysisDropTarget(null);
    }
    if (reorderIndicator?.groupId === group.id) {
      setReorderIndicator(null);
    }
  };

  const handleGroupPillDrop = (targetGroup: AnalysisGroup, e: React.DragEvent<HTMLElement>) => {
    if (hasAnalysisDragType(e.dataTransfer)) {
      e.preventDefault();
      setAnalysisDropTarget(null);
      const ids = parseDroppedAnalysisIds(e.dataTransfer);
      if (ids.length > 0) {
        void onDropAnalysesOnGroup(ids, targetGroup.id);
      }
      return;
    }

    if (hasGroupDragType(e.dataTransfer)) {
      e.preventDefault();
      const sourceId = e.dataTransfer.getData(GROUP_ID_MIME) || draggingGroupId;
      const edge = reorderIndicator?.edge ?? 'before';
      setDraggingGroupId(null);
      setReorderIndicator(null);

      if (!sourceId || sourceId === targetGroup.id) return;

      const ids = groups.map((g) => g.id).filter((id) => id !== sourceId);
      const targetIdx = ids.indexOf(targetGroup.id);
      if (targetIdx === -1) return;
      const insertIdx = edge === 'after' ? targetIdx + 1 : targetIdx;
      ids.splice(insertIdx, 0, sourceId);
      void onReorderGroups(ids);
    }
  };

  const basePillClass =
    'inline-flex h-[var(--control-sm)] shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] transition-colors select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60';

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label={t('library:columns.group')}
    >
      {/* All pill */}
      <button
        type="button"
        role="tab"
        aria-selected={activeFilter === 'all'}
        onClick={() => onFilterChange('all')}
        className={cn(
          basePillClass,
          activeFilter === 'all'
            ? 'border-accent/35 bg-accent-soft font-medium text-accent'
            : 'border-transparent bg-transparent text-fg-2 hover:bg-surface-2 hover:text-fg-1',
        )}
      >
        <span>{t('library:groups.all')}</span>
        <span
          className={cn(
            'font-mono text-[11px] tabular-nums',
            activeFilter === 'all' ? 'text-accent/85' : 'text-fg-3',
          )}
        >
          {counts.all}
        </span>
      </button>

      {/* Ungrouped pill (also a drop target to remove from group) */}
      <button
        type="button"
        role="tab"
        aria-selected={activeFilter === 'ungrouped'}
        onClick={() => onFilterChange('ungrouped')}
        onDragOver={handleUngroupedDragOver}
        onDragLeave={handleUngroupedDragLeave}
        onDrop={handleUngroupedDrop}
        className={cn(
          basePillClass,
          activeFilter === 'ungrouped'
            ? 'border-accent/35 bg-accent-soft font-medium text-accent'
            : 'border-transparent bg-transparent text-fg-2 hover:bg-surface-2 hover:text-fg-1',
          analysisDropTarget === 'ungrouped' &&
            'border-accent bg-accent-soft text-accent ring-2 ring-accent',
        )}
      >
        <span>{t('library:groups.ungrouped')}</span>
        <span
          className={cn(
            'font-mono text-[11px] tabular-nums',
            activeFilter === 'ungrouped' || analysisDropTarget === 'ungrouped'
              ? 'text-accent/85'
              : 'text-fg-3',
          )}
        >
          {counts.ungrouped}
        </span>
      </button>

      {groups.length > 0 && <div className="mx-0.5 h-3.5 w-px shrink-0 bg-line" />}

      {/* Flat User Group Pills */}
      {groups.map((group) => {
        const isActive = activeFilter === group.id;
        const isRenaming = renamingGroupId === group.id;
        const isAnalysisDrop = analysisDropTarget === group.id;
        const isDragging = draggingGroupId === group.id;
        const showBeforeBar =
          reorderIndicator?.groupId === group.id && reorderIndicator.edge === 'before';
        const showAfterBar =
          reorderIndicator?.groupId === group.id && reorderIndicator.edge === 'after';
        const groupCount = counts.byGroup.get(group.id) ?? 0;

        if (isRenaming) {
          return (
            <input
              key={group.id}
              ref={renameInputRef}
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => {
                if (pendingRenameFocusRef.current === group.id) return;
                void commitRename(group);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitRename(group);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelRename();
                }
              }}
              placeholder={t('library:groups.placeholder')}
              className="h-[var(--control-sm)] w-28 shrink-0 rounded-md border border-accent/70 bg-surface-2 px-2 text-[12.5px] font-medium text-fg-1 focus:outline-none select-text"
            />
          );
        }

        return (
          <ContextMenu key={group.id}>
            <ContextMenuTrigger asChild>
              <div className="relative flex shrink-0 items-center">
                {showBeforeBar && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-[3px] top-1 bottom-1 z-10 w-[2px] rounded-full bg-accent"
                  />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  draggable
                  onClick={() => onFilterChange(group.id)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startRename(group);
                  }}
                  onDragStart={(e) => handleGroupPillDragStart(group, e)}
                  onDragEnd={handleGroupPillDragEnd}
                  onDragOver={(e) => handleGroupPillDragOver(group, e)}
                  onDragLeave={(e) => handleGroupPillDragLeave(group, e)}
                  onDrop={(e) => handleGroupPillDrop(group, e)}
                  className={cn(
                    basePillClass,
                    isActive
                      ? 'border-accent/35 bg-accent-soft font-medium text-accent'
                      : 'border-transparent bg-transparent text-fg-2 hover:bg-surface-2 hover:text-fg-1',
                    isAnalysisDrop &&
                      'border-accent bg-accent-soft text-accent ring-2 ring-accent',
                    isDragging && 'opacity-45',
                  )}
                >
                  {group.color && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                  )}
                  <span className="max-w-[140px] truncate">{group.name}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] tabular-nums',
                      isActive || isAnalysisDrop ? 'text-accent/85' : 'text-fg-3',
                    )}
                  >
                    {groupCount}
                  </span>
                </button>
                {showAfterBar && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-[3px] top-1 bottom-1 z-10 w-[2px] rounded-full bg-accent"
                  />
                )}
              </div>
            </ContextMenuTrigger>

            <ContextMenuContent
              onCloseAutoFocus={(e) => {
                if (pendingRenameFocusRef.current === group.id) {
                  e.preventDefault();
                  pendingRenameFocusRef.current = null;
                  requestAnimationFrame(() => {
                    renameInputRef.current?.focus();
                    renameInputRef.current?.select();
                  });
                }
              }}
            >
              <ContextMenuItem onSelect={() => startRename(group, true)}>
                <Pencil className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                <span>{t('library:groups.renameGroup')}</span>
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem destructive onSelect={() => void onDeleteGroup(group.id)}>
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{t('library:groups.deleteGroup')}</span>
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        );
      })}

      {/* Inline New Group Creator */}
      {creating ? (
        <input
          ref={createInputRef}
          type="text"
          value={createDraft}
          onChange={(e) => setCreateDraft(e.target.value)}
          onBlur={() => void commitCreate()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitCreate();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setCreating(false);
              setCreateDraft('');
            }
          }}
          placeholder={t('library:groups.placeholder')}
          className="h-[var(--control-sm)] w-32 shrink-0 rounded-md border border-accent/70 bg-surface-2 px-2 text-[12.5px] text-fg-1 placeholder:text-fg-3 focus:outline-none select-text"
        />
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setCreating(true)}
              aria-label={t('library:groups.newGroup')}
              className="inline-flex h-[var(--control-sm)] w-[var(--control-sm)] shrink-0 items-center justify-center rounded-md border border-transparent text-fg-3 transition-colors hover:border-line hover:bg-surface-2 hover:text-fg-1 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t('library:groups.newGroup')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
