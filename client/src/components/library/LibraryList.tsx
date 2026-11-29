import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  Copy,
  Film,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderX,
  HardDrive,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { AnalysisGroup } from '@shared/types';
import { getCoverUrl } from '@/lib/api';
import { prefetchAnalysis } from '@/lib/analysisCache';
import { cn, formatClockDuration, formatRelativeDate } from '@/lib/utils';
import { inputBaseClass } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { LibraryViewProps } from './LibraryGrid';

export type LibrarySortMode = 'newest' | 'oldest' | 'title' | 'duration' | 'asl' | 'shots';

export interface LibraryListProps extends LibraryViewProps {
  sortBy: LibrarySortMode;
  onSortChange: (sort: LibrarySortMode) => void;
}

function RowThumb({ id, title }: { id: string; title: string }): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [id]);

  if (failed) {
    return (
      <div className="flex h-[34px] w-[60px] shrink-0 items-center justify-center rounded-sm bg-surface-2 text-fg-3">
        <Film className="h-3.5 w-3.5" strokeWidth={1.75} />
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
      className="h-[34px] w-[60px] shrink-0 rounded-sm bg-surface-2 object-cover"
    />
  );
}

export function LibraryList({
  items,
  groups,
  selectedIds,
  activeWorkspaceId,
  newlyCompletedIds,
  renamingId,
  renameDraft,
  sortBy,
  onSortChange,
  onRenameDraftChange,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onItemClick,
  onItemDoubleClick,
  onItemContextMenuOpen,
  onOpenInWorkspace,
  onMoveToGroup,
  onNewGroupFromSelection,
  onCopyTitle,
  onDeleteItems,
  onDragStartItems,
  onDragEndItems,
}: LibraryListProps): React.JSX.Element {
  const { t, i18n } = useTranslation(['library', 'menu', 'common']);

  const renameInputRef = React.useRef<HTMLInputElement>(null);
  const pendingRenameFocusIdRef = React.useRef<string | null>(null);
  const prefetchCancelMapRef = React.useRef<Map<string, () => void>>(new Map());

  const groupMap = React.useMemo(() => {
    const map = new Map<string, AnalysisGroup>();
    for (const g of groups) {
      map.set(g.id, g);
    }
    return map;
  }, [groups]);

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

  const headerBtnClass = (active: boolean, alignRight = false) =>
    cn(
      'inline-flex items-center gap-1 transition-colors hover:text-fg-1 cursor-pointer select-none',
      alignRight && 'justify-end',
      active ? 'text-fg-1 font-semibold' : 'text-fg-3',
    );

  return (
    <div className="flex flex-col pb-4">
      {/* Sticky Table Header */}
      <div
        data-no-marquee="true"
        className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-surface-1/95 px-4 py-2 text-[11.5px] font-medium text-fg-3 backdrop-blur-xs select-none"
      >
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSortChange('title')}
            className={headerBtnClass(sortBy === 'title')}
          >
            {t('library:columns.title')}
          </button>
        </div>
        <div className="hidden w-[112px] shrink-0 md:block">{t('library:columns.group')}</div>
        <div className="w-[68px] shrink-0 text-right">
          <button
            type="button"
            onClick={() => onSortChange('duration')}
            className={headerBtnClass(sortBy === 'duration', true)}
          >
            {t('library:columns.duration')}
          </button>
        </div>
        <div className="w-[58px] shrink-0 text-right">
          <button
            type="button"
            onClick={() => onSortChange('shots')}
            className={headerBtnClass(sortBy === 'shots', true)}
          >
            {t('library:columns.shots')}
          </button>
        </div>
        <div className="w-[62px] shrink-0 text-right">
          <button
            type="button"
            onClick={() => onSortChange('asl')}
            className={headerBtnClass(sortBy === 'asl', true)}
          >
            {t('library:columns.asl')}
          </button>
        </div>
        <div className="hidden w-[58px] shrink-0 text-right lg:block">
          {t('library:columns.cpm')}
        </div>
        <div className="hidden w-[88px] shrink-0 text-right xl:block">
          {t('library:columns.resolution')}
        </div>
        <div className="hidden w-[84px] shrink-0 text-right sm:block">
          <button
            type="button"
            onClick={() => onSortChange(sortBy === 'newest' ? 'oldest' : 'newest')}
            className={headerBtnClass(sortBy === 'newest' || sortBy === 'oldest', true)}
          >
            {t('library:columns.added')}
          </button>
        </div>
      </div>

      {/* Rows */}
      <div className="space-y-0.5 px-2 pt-1.5">
        {items.map((item) => {
          const isSelected = selectedIds.has(item.id);
          const isActiveInWorkspace = item.id === activeWorkspaceId;
          const isNewlyCompleted = newlyCompletedIds.includes(item.id);
          const isRenaming = renamingId === item.id;
          const group = item.groupId ? groupMap.get(item.groupId) ?? null : null;

          const targetIds = isSelected ? Array.from(selectedIds) : [item.id];
          const isBatchTarget = targetIds.length > 1;
          const anyTargetHasGroup = targetIds.some((id) => {
            const found = items.find((it) => it.id === id);
            return Boolean(found?.groupId);
          });

          return (
            <ContextMenu key={item.id}>
              <ContextMenuTrigger asChild>
                <div
                  data-library-item-id={item.id}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={0}
                  draggable={!isRenaming}
                  onClick={(e) => {
                    if (isRenaming) return;
                    onItemClick(item, e);
                  }}
                  onDoubleClick={(e) => {
                    if (isRenaming) return;
                    e.stopPropagation();
                    onItemDoubleClick(item);
                  }}
                  onContextMenu={() => {
                    onItemContextMenuOpen(item);
                  }}
                  onDragStart={(e) => {
                    if (isRenaming) {
                      e.preventDefault();
                      return;
                    }
                    onDragStartItems(item, e);
                  }}
                  onDragEnd={onDragEndItems}
                  onMouseEnter={() => {
                    const cancel = prefetchAnalysis(item.id, 180);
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
                    'group flex h-[50px] items-center gap-3 rounded-md px-2 transition-colors duration-75 select-none cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    isSelected
                      ? 'bg-accent-soft ring-1 ring-inset ring-accent/55'
                      : 'hover:bg-surface-2/80',
                  )}
                >
                  {/* Thumbnail + Title */}
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div className="relative shrink-0">
                      <RowThumb id={item.id} title={item.title} />
                      {isNewlyCompleted && (
                        <span
                          aria-label={t('library:newBadge')}
                          className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-surface-1"
                        />
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {isRenaming ? (
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onChange={(e) => onRenameDraftChange(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onBlur={() => {
                            if (pendingRenameFocusIdRef.current === item.id) return;
                            onCommitRename(item);
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              onCommitRename(item);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              onCancelRename();
                            }
                          }}
                          className={cn(
                            inputBaseClass,
                            'h-6 w-full max-w-[320px] rounded-sm bg-surface-1 px-1.5 text-[13px] font-medium select-text',
                          )}
                        />
                      ) : (
                        <>
                          {isActiveInWorkspace && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                            />
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="truncate text-[13px] font-medium text-fg-1">
                                {item.title}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="bottom" className="max-w-[320px] break-words">
                              {item.title}
                            </TooltipContent>
                          </Tooltip>
                          {item.sourceType === 'local-path' && (
                            <HardDrive
                              className="h-3 w-3 shrink-0 text-fg-3"
                              strokeWidth={1.75}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Group Pill */}
                  <div className="hidden w-[112px] shrink-0 md:flex md:items-center">
                    {group ? (
                      <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] leading-tight text-fg-2">
                        {group.color && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color }}
                          />
                        )}
                        <span className="truncate">{group.name}</span>
                      </span>
                    ) : (
                      <span className="text-[11.5px] text-fg-disabled">—</span>
                    )}
                  </div>

                  {/* Duration */}
                  <div className="w-[68px] shrink-0 text-right font-mono text-[12px] tabular-nums text-fg-2">
                    {formatClockDuration(item.durationSec)}
                  </div>

                  {/* Shots */}
                  <div className="w-[58px] shrink-0 text-right font-mono text-[12px] tabular-nums text-fg-1">
                    {item.shotCount}
                  </div>

                  {/* ASL */}
                  <div className="w-[62px] shrink-0 text-right font-mono text-[12px] tabular-nums text-fg-2">
                    {item.asl.toFixed(2)}s
                  </div>

                  {/* CPM */}
                  <div className="hidden w-[58px] shrink-0 text-right font-mono text-[12px] tabular-nums text-fg-2 lg:block">
                    {item.cpm.toFixed(1)}
                  </div>

                  {/* Resolution */}
                  <div className="hidden w-[88px] shrink-0 text-right font-mono text-[11.5px] tabular-nums text-fg-3 xl:block">
                    {item.width}×{item.height}
                  </div>

                  {/* Added Date */}
                  <div className="hidden w-[84px] shrink-0 truncate text-right text-[12px] text-fg-3 sm:block">
                    {formatRelativeDate(item.createdAt, i18n.language)}
                  </div>
                </div>
              </ContextMenuTrigger>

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
                <ContextMenuItem onSelect={() => onOpenInWorkspace(item)}>
                  <FolderOpen className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('library:context.openInWorkspace')}</span>
                </ContextMenuItem>

                {!isBatchTarget && (
                  <ContextMenuItem
                    onSelect={() => {
                      pendingRenameFocusIdRef.current = item.id;
                      onStartRename(item, true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                    <span>{t('menu:context.rename')}</span>
                  </ContextMenuItem>
                )}

                <ContextMenuSeparator />

                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <FolderInput className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                    <span>{t('library:groups.moveToGroup')}</span>
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent>
                    {groups.length === 0 ? (
                      <ContextMenuItem disabled>{t('library:groups.noGroups')}</ContextMenuItem>
                    ) : (
                      groups.map((g) => {
                        const checked = !isBatchTarget && item.groupId === g.id;
                        return (
                          <ContextMenuItem
                            key={g.id}
                            onSelect={() => onMoveToGroup(targetIds, g.id)}
                          >
                            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                              {checked ? (
                                <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                              ) : g.color ? (
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: g.color }}
                                />
                              ) : null}
                            </span>
                            <span className="truncate">{g.name}</span>
                          </ContextMenuItem>
                        );
                      })
                    )}
                    {anyTargetHasGroup && (
                      <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => onMoveToGroup(targetIds, null)}>
                          <FolderX className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                          <span>{t('library:groups.removeFromGroup')}</span>
                        </ContextMenuItem>
                      </>
                    )}
                  </ContextMenuSubContent>
                </ContextMenuSub>

                <ContextMenuItem onSelect={() => onNewGroupFromSelection(targetIds)}>
                  <FolderPlus className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                  <span>{t('library:groups.newGroupWithSelected')}</span>
                </ContextMenuItem>

                {!isBatchTarget && (
                  <ContextMenuItem onSelect={() => onCopyTitle(item.title)}>
                    <Copy className="h-3.5 w-3.5 text-fg-2" strokeWidth={1.75} />
                    <span>{t('menu:context.copyTitle')}</span>
                  </ContextMenuItem>
                )}

                <ContextMenuSeparator />

                <ContextMenuItem destructive onSelect={() => onDeleteItems(targetIds)}>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>
                    {isBatchTarget
                      ? t('library:context.deleteSelected', { count: targetIds.length })
                      : t('menu:context.delete')}
                  </span>
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>
    </div>
  );
}
