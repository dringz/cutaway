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
import type { AnalysisGroup, AnalysisSummary } from '@shared/types';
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

export interface LibraryViewProps {
  items: readonly AnalysisSummary[];
  groups: readonly AnalysisGroup[];
  selectedIds: ReadonlySet<string>;
  activeWorkspaceId: string | null;
  newlyCompletedIds: readonly string[];
  renamingId: string | null;
  renameDraft: string;
  onRenameDraftChange: (value: string) => void;
  onStartRename: (item: AnalysisSummary, fromContextMenu?: boolean) => void;
  onCommitRename: (item: AnalysisSummary) => void;
  onCancelRename: () => void;
  onItemClick: (item: AnalysisSummary, e: React.MouseEvent) => void;
  onItemToggleCheck: (item: AnalysisSummary, e: React.MouseEvent) => void;
  onItemDoubleClick: (item: AnalysisSummary) => void;
  onItemContextMenuOpen: (item: AnalysisSummary) => void;
  onOpenInWorkspace: (item: AnalysisSummary) => void;
  onMoveToGroup: (ids: string[], groupId: string | null) => void;
  onNewGroupFromSelection: (ids: string[]) => void;
  onCopyTitle: (title: string) => void;
  onDeleteItems: (ids: string[]) => void;
  onDragStartItems: (item: AnalysisSummary, e: React.DragEvent) => void;
  onDragEndItems: () => void;
}

export interface LibraryGridProps extends LibraryViewProps {
  gridRef?: React.RefObject<HTMLDivElement | null>;
}

function CardCover({ id, title }: { id: string; title: string }): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [id]);

  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-surface-2 text-fg-3">
        <Film className="h-7 w-7 opacity-60" strokeWidth={1.5} />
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
      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
    />
  );
}

export function LibraryGrid({
  items,
  groups,
  selectedIds,
  activeWorkspaceId,
  newlyCompletedIds,
  renamingId,
  renameDraft,
  gridRef,
  onRenameDraftChange,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onItemClick,
  onItemToggleCheck,
  onItemDoubleClick,
  onItemContextMenuOpen,
  onOpenInWorkspace,
  onMoveToGroup,
  onNewGroupFromSelection,
  onCopyTitle,
  onDeleteItems,
  onDragStartItems,
  onDragEndItems,
}: LibraryGridProps): React.JSX.Element {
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

  return (
    <div
      ref={gridRef}
      className="grid gap-3.5 p-4"
      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(236px, 1fr))' }}
    >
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
                  'group relative flex flex-col overflow-hidden rounded-lg border transition-[border-color,background-color,box-shadow] duration-100 select-none cursor-pointer',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  isSelected
                    ? 'border-accent bg-accent-soft/40 ring-2 ring-accent'
                    : 'border-line bg-surface-2/45 hover:border-line-strong hover:bg-surface-2/85',
                )}
              >
                {/* 16:9 Cover Thumbnail */}
                <div className="relative aspect-video w-full overflow-hidden bg-surface-2">
                  <CardCover id={item.id} title={item.title} />

                  {/* Subtle bottom gradient for badge legibility */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 to-transparent" />

                  {/* Top-left badges (New / Local path) */}
                  <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5">
                    {isNewlyCompleted && (
                      <span
                        aria-label={t('library:newBadge')}
                        className="inline-flex h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-black/60"
                      />
                    )}
                    {item.sourceType === 'local-path' && (
                      <span
                        aria-label={t('library:card.localSource')}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-sm bg-black/62 text-white/90 backdrop-blur-[2px]"
                      >
                        <HardDrive className="h-3 w-3" strokeWidth={1.75} />
                      </span>
                    )}
                  </div>

                  {/* Top-right selection toggle pill */}
                  <button
                    type="button"
                    aria-label={item.title}
                    onClick={(e) => {
                      e.stopPropagation();
                      onItemToggleCheck(item, e);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={cn(
                      'absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-sm border transition-opacity duration-100 cursor-pointer',
                      isSelected
                        ? 'border-accent bg-accent text-white opacity-100'
                        : 'border-white/35 bg-black/50 text-transparent opacity-0 backdrop-blur-[2px] group-hover:opacity-100 hover:border-white/70',
                    )}
                  >
                    <Check className="h-3 w-3" strokeWidth={2.5} />
                  </button>

                  {/* Bottom-right duration badge */}
                  <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-sm bg-black/74 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums text-white backdrop-blur-[2px]">
                    {formatClockDuration(item.durationSec)}
                  </span>
                </div>

                {/* Card Footer Metadata */}
                <div className="flex flex-1 flex-col gap-1 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 min-w-0">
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
                          'h-6 w-full rounded-sm bg-surface-1 px-1.5 text-[13px] font-medium select-text',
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
                            <span className="truncate text-[13px] font-medium leading-snug text-fg-1">
                              {item.title}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-[300px] break-words">
                            {item.title}
                          </TooltipContent>
                        </Tooltip>
                      </>
                    )}
                  </div>

                  {/* Metadata row: shots · ASL · relative date */}
                  <div className="flex items-center gap-1.5 truncate font-mono text-[11.5px] tabular-nums text-fg-2">
                    <span>{t('library:card.shotsMeta', { shots: item.shotCount })}</span>
                    <span className="text-fg-3">·</span>
                    <span>{t('library:card.aslMeta', { asl: item.asl.toFixed(1) })}</span>
                    <span className="text-fg-3">·</span>
                    <span className="truncate font-sans text-fg-3">
                      {formatRelativeDate(item.createdAt, i18n.language)}
                    </span>
                  </div>

                  {/* Subtle group pill tag */}
                  {group && (
                    <div className="mt-0.5 flex items-center">
                      <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-sm border border-line bg-surface-1/80 px-1.5 py-0.5 text-[11px] leading-tight text-fg-2">
                        {group.color && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color }}
                          />
                        )}
                        <span className="truncate">{group.name}</span>
                      </span>
                    </div>
                  )}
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

              {/* Move to Group Submenu */}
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
  );
}
