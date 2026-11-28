import * as React from 'react';
import {
  Check,
  Film,
  HardDrive,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AnalysisSummary } from '@shared/types';
import { formatDuration } from '@shared/analytics';
import { cn, formatClockDuration, formatRelativeDate } from '@/lib/utils';
import { getCoverUrl } from '@/lib/api';
import { ScrollArea } from '@/components/ui/scroll-area';

type SortMode = 'newest' | 'fastest' | 'longest';

export interface LibrarySidebarProps {
  items: AnalysisSummary[];
  activeId: string | null;
  loading: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => Promise<void> | void;
  onOpenImport: () => void;
  onDropVideoFile: (file: File) => void;
}

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;

function isAcceptedVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

function CoverThumb({ id, title }: { id: string; title: string }): React.JSX.Element {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [id]);

  if (failed) {
    return (
      <div className="flex h-[36px] w-[64px] shrink-0 items-center justify-center rounded-[3px] border border-[#2A2A30] bg-[#121215] text-[#666670]">
        <Film className="h-3.5 w-3.5" />
      </div>
    );
  }

  return (
    <img
      src={getCoverUrl(id)}
      alt={title}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-[36px] w-[64px] shrink-0 rounded-[3px] border border-[#2A2A30] bg-[#0E0E10] object-cover"
    />
  );
}

export function LibrarySidebar({
  items,
  activeId,
  loading,
  onSelect,
  onDelete,
  onOpenImport,
  onDropVideoFile,
}: LibrarySidebarProps): React.JSX.Element {
  const [query, setQuery] = React.useState('');
  const [sortBy, setSortBy] = React.useState<SortMode>('newest');
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [isDragOver, setIsDragOver] = React.useState(false);

  const filteredItems = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? items.filter((item) => item.title.toLowerCase().includes(q))
      : [...items];

    list.sort((a, b) => {
      if (sortBy === 'fastest') {
        const aAsl = a.asl > 0 ? a.asl : Number.POSITIVE_INFINITY;
        const bAsl = b.asl > 0 ? b.asl : Number.POSITIVE_INFINITY;
        return aAsl - bAsl;
      }
      if (sortBy === 'longest') {
        return b.durationSec - a.durationSec;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return list;
  }, [items, query, sortBy]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = Array.from(e.dataTransfer.files).find(isAcceptedVideoFile);
    if (file) {
      onDropVideoFile(file);
    }
  };

  const handleConfirmDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'relative flex h-full flex-col bg-[#161618] select-none',
        isDragOver && 'ring-1 ring-inset ring-[#F59E0B]',
      )}
    >
      {/* Header */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2A2A30] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA4]">
          Library
        </span>
        <span className="font-mono text-[11px] tabular-nums text-[#666670]">
          {items.length}
        </span>
      </div>

      {/* Search & Sort Controls */}
      <div className="shrink-0 space-y-2 border-b border-[#2A2A30] p-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[#666670]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter trailers..."
            className="h-7 w-full rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] pl-7 pr-6 text-[12px] text-[#ECECEF] placeholder:text-[#666670] focus:border-[#383840] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 text-[#666670] hover:text-[#ECECEF] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-0.5 rounded-[4px] border border-[#2A2A30] bg-[#121215] p-0.5">
          {(
            [
              { id: 'newest', label: 'Newest' },
              { id: 'fastest', label: 'Fastest ASL' },
              { id: 'longest', label: 'Longest' },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setSortBy(option.id)}
              className={cn(
                'rounded-[3px] py-1 text-[10px] font-medium transition-colors cursor-pointer',
                sortBy === option.id
                  ? 'bg-[#27272C] text-[#ECECEF]'
                  : 'text-[#666670] hover:text-[#9A9AA4]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Analyses List */}
      <ScrollArea className="flex-1 min-h-0">
        <div className="space-y-1 p-2">
          {loading && items.length === 0 ? (
            <div className="space-y-1.5 py-2">
              {[0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="h-[52px] animate-pulse rounded-[4px] border border-[#2A2A30]/60 bg-[#1E1E22]/60"
                />
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="px-2 py-8 text-center">
              <p className="text-[12px] text-[#9A9AA4]">
                {items.length === 0 ? 'No trailers analyzed yet' : 'No matching trailers'}
              </p>
              <p className="mt-1 text-[11px] text-[#666670]">
                {items.length === 0
                  ? 'Drop a video below or click Analyze Trailer.'
                  : 'Try a different search keyword.'}
              </p>
            </div>
          ) : (
            filteredItems.map((item) => {
              const isActive = item.id === activeId;
              const isConfirming = confirmDeleteId === item.id;
              const isDeleting = deletingId === item.id;

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isConfirming) return;
                    onSelect(item.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!isConfirming) onSelect(item.id);
                    }
                  }}
                  className={cn(
                    'group relative flex items-center gap-2 rounded-[4px] border px-2 py-1.5 transition-colors cursor-pointer',
                    isActive
                      ? 'border-[#383840] bg-[#222228]'
                      : 'border-transparent bg-transparent hover:border-[#2A2A30] hover:bg-[#1E1E22]',
                  )}
                >
                  {isActive && (
                    <span className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-r bg-[#F59E0B]" />
                  )}

                  <CoverThumb id={item.id} title={item.title} />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          'truncate text-[12px] font-medium leading-tight',
                          isActive ? 'text-[#ECECEF]' : 'text-[#D4D4DC]',
                        )}
                      >
                        {item.title}
                      </span>
                      {item.sourceType === 'local-path' && (
                        <HardDrive
                          className="h-2.5 w-2.5 shrink-0 text-[#666670]"
                          aria-label="Local path reference"
                        />
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[#9A9AA4]">
                      <span>{formatClockDuration(item.durationSec)}</span>
                      <span className="text-[#4A4A54]">·</span>
                      <span className="text-[#ECECEF]/90">ASL {formatDuration(item.asl)}</span>
                      <span className="text-[#4A4A54]">·</span>
                      <span>{Math.round(item.cpm)} cpm</span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#666670]">
                      <span className="font-mono tabular-nums">{item.shotCount} shots</span>
                      <span>{formatRelativeDate(item.createdAt)}</span>
                    </div>
                  </div>

                  {/* Delete / inline confirmation */}
                  {isConfirming ? (
                    <div
                      className="absolute inset-0 flex items-center justify-between gap-2 rounded-[4px] bg-[#1A1A1F]/95 px-2.5 backdrop-blur-[1px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] font-medium text-[#ECECEF]">
                        Delete analysis?
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={(e) => void handleConfirmDelete(e, item.id)}
                          className="inline-flex h-6 items-center gap-1 rounded-[3px] border border-[#DC4C4C]/50 bg-[#DC4C4C]/20 px-2 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#DC4C4C]/30 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="h-3 w-3" />
                          Delete
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(null);
                          }}
                          className="inline-flex h-6 items-center rounded-[3px] border border-[#2A2A30] bg-[#1E1E22] px-1.5 text-[11px] text-[#9A9AA4] hover:text-[#ECECEF] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(item.id);
                      }}
                      className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-[3px] bg-[#161618]/90 text-[#666670] opacity-0 transition-opacity hover:bg-[#27272C] hover:text-[#F07171] group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </ScrollArea>

      {/* Bottom Drop-Zone Strip */}
      <div className="shrink-0 border-t border-[#2A2A30] p-2">
        <button
          type="button"
          onClick={onOpenImport}
          className={cn(
            'flex w-full items-center justify-center gap-2 rounded-[4px] border border-dashed px-2.5 py-2 text-[11px] transition-colors cursor-pointer',
            isDragOver
              ? 'border-[#F59E0B] bg-[#F59E0B]/10 text-[#F59E0B]'
              : 'border-[#383840] bg-[#121215] text-[#9A9AA4] hover:border-[#52525C] hover:bg-[#1E1E22] hover:text-[#ECECEF]',
          )}
        >
          <Upload className="h-3.5 w-3.5 shrink-0" />
          <span>{isDragOver ? 'Release video to analyze' : 'Drop trailer or click to import'}</span>
        </button>
      </div>
    </aside>
  );
}
