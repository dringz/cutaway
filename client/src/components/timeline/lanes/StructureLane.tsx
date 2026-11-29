import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import type { ShotSegment, StructureSegment } from '@shared/types';
import { MIN_STRUCTURE_SEGMENT_SEC, formatTimecode } from '@shared/analytics';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface StructureLaneProps {
  segments: readonly StructureSegment[];
  shots: readonly ShotSegment[];
  safeDuration: number;
  safeFps: number;
  trackWidth: number;
  height: number;
  clientXToTime: (clientX: number) => number;
  onSeekToSec: (timeSec: number) => void;
  onAddSegment: (startSec: number, endSec: number, text?: string) => StructureSegment | null;
  onUpdateSegment: (
    id: string,
    patch: Partial<Pick<StructureSegment, 'startSec' | 'endSec' | 'text'>>,
  ) => void;
  onDeleteSegment: (id: string) => void;
  onBeginGesture: (labelKey: string, focusTime?: number) => void;
  onEndGesture: () => void;
  onInteractingChange?: (interacting: boolean) => void;
  onCaptureContextPoint: (clientX: number) => void;
  onContextMenuOpenChange: (open: boolean) => void;
  renderGeneralMenuItems: () => React.ReactNode;
}

type DragMode = 'move' | 'resize-start' | 'resize-end';

interface DragState {
  id: string;
  mode: DragMode;
  pointerId: number;
  startClientX: number;
  origStart: number;
  origEnd: number;
  minBound: number;
  maxBound: number;
  hasMoved: boolean;
}

type StructureMenuTarget =
  | { kind: 'segment'; segment: StructureSegment }
  | { kind: 'empty'; timeSec: number };

const SNAP_THRESHOLD_PX = 8;

function roundSec(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function findNearestSnap(
  value: number,
  targets: readonly number[],
  thresholdSec: number,
  minVal: number,
  maxVal: number,
): number | null {
  let best: number | null = null;
  let bestDist = thresholdSec;
  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i];
    if (t < minVal - 1e-4 || t > maxVal + 1e-4) continue;
    const dist = Math.abs(t - value);
    if (dist <= bestDist) {
      bestDist = dist;
      best = t;
    }
  }
  return best;
}

export const StructureLane = React.memo(function StructureLane({
  segments,
  shots,
  safeDuration,
  safeFps,
  trackWidth,
  height,
  clientXToTime,
  onSeekToSec,
  onAddSegment,
  onUpdateSegment,
  onDeleteSegment,
  onBeginGesture,
  onEndGesture,
  onInteractingChange,
  onCaptureContextPoint,
  onContextMenuOpenChange,
  renderGeneralMenuItems,
}: StructureLaneProps): React.JSX.Element {
  const { t } = useTranslation(['timeline', 'menu', 'common']);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [editingIsNew, setEditingIsNew] = useState(false);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [menuTarget, setMenuTarget] = useState<StructureMenuTarget>({
    kind: 'empty',
    timeSec: 0,
  });

  const dragRef = useRef<DragState | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Deduplicated cut-point timestamps for magnetic snapping
  const snapTargets = useMemo(() => {
    const set = new Set<number>([0, roundSec(safeDuration)]);
    for (let i = 0; i < shots.length; i += 1) {
      set.add(roundSec(shots[i].startSec));
      set.add(roundSec(shots[i].endSec));
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [shots, safeDuration]);

  // Clear stale selection if segment was deleted (e.g. via Undo)
  useEffect(() => {
    if (selectedId && !segments.some((s) => s.id === selectedId)) {
      setSelectedId(null);
    }
    if (editingId && !segments.some((s) => s.id === editingId)) {
      setEditingId(null);
      setEditingIsNew(false);
    }
  }, [segments, selectedId, editingId]);

  useEffect(() => {
    if (editingId) {
      onInteractingChange?.(true);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
      return () => {
        window.clearTimeout(timer);
      };
    }
    if (!dragRef.current) {
      onInteractingChange?.(false);
    }
    return undefined;
  }, [editingId, onInteractingChange]);

  // Keyboard shortcuts for selected structure segment (Delete / Backspace / Enter / Escape)
  useEffect(() => {
    if (!selectedId || editingId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteSegment(selectedId);
        setSelectedId(null);
      } else if (e.key === 'Enter') {
        const seg = segments.find((s) => s.id === selectedId);
        if (seg) {
          e.preventDefault();
          setEditingId(seg.id);
          setEditingDraft(seg.text);
          setEditingIsNew(false);
        }
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, editingId, segments, onDeleteSegment]);

  const startEditing = useCallback((seg: StructureSegment, isNew = false) => {
    setSelectedId(seg.id);
    setEditingId(seg.id);
    setEditingDraft(seg.text);
    setEditingIsNew(isNew);
  }, []);

  const commitEditing = useCallback(
    (cancel = false) => {
      if (!editingId) return;
      const targetId = editingId;
      const wasNew = editingIsNew;
      const trimmed = editingDraft.trim();

      setEditingId(null);
      setEditingIsNew(false);
      onInteractingChange?.(false);

      if (cancel) {
        if (wasNew) {
          onDeleteSegment(targetId);
          setSelectedId(null);
        }
        return;
      }

      if (!trimmed && wasNew) {
        onDeleteSegment(targetId);
        setSelectedId(null);
        return;
      }

      onUpdateSegment(targetId, { text: trimmed });
    },
    [editingId, editingIsNew, editingDraft, onDeleteSegment, onUpdateSegment, onInteractingChange],
  );

  // Computes a non-overlapping span snapped to nearby shot cuts around `clickTimeSec`
  const createSegmentAtTime = useCallback(
    (clickTimeSec: number) => {
      const clampedT = Math.max(0, Math.min(safeDuration, clickTimeSec));

      // Check if clicking inside an existing segment
      const existingIdx = segments.findIndex(
        (s) => clampedT >= s.startSec - 1e-4 && clampedT <= s.endSec + 1e-4,
      );
      if (existingIdx !== -1) {
        startEditing(segments[existingIdx], false);
        return;
      }

      // Find enclosing empty gap [gapStart, gapEnd]
      let gapStart = 0;
      let gapEnd = safeDuration;
      for (let i = 0; i < segments.length; i += 1) {
        if (segments[i].endSec <= clampedT) {
          gapStart = segments[i].endSec;
        } else {
          gapEnd = segments[i].startSec;
          break;
        }
      }

      if (gapEnd - gapStart < MIN_STRUCTURE_SEGMENT_SEC) return;

      // Prefer snapping initial boundaries to the shot at clickTimeSec
      const hitShot = shots.find((s) => clampedT >= s.startSec && clampedT <= s.endSec) ?? null;
      const preferredSpan = Math.min(Math.max(safeDuration * 0.1, 2.5), 8);

      let startSec = hitShot ? hitShot.startSec : clampedT;
      let endSec = hitShot ? hitShot.endSec : clampedT + preferredSpan;

      // If the clicked shot is very short, extend endSec to a nearby shot boundary up to preferredSpan
      if (hitShot && endSec - startSec < Math.min(2, gapEnd - gapStart)) {
        const targetEnd = Math.min(gapEnd, startSec + preferredSpan);
        const snappedEnd =
          shots.find((s) => s.endSec >= targetEnd - 0.5 && s.endSec <= gapEnd)?.endSec ??
          targetEnd;
        endSec = Math.max(endSec, snappedEnd);
      }

      startSec = roundSec(Math.max(gapStart, Math.min(gapEnd - MIN_STRUCTURE_SEGMENT_SEC, startSec)));
      endSec = roundSec(Math.max(startSec + MIN_STRUCTURE_SEGMENT_SEC, Math.min(gapEnd, endSec)));

      const created = onAddSegment(startSec, endSec, '');
      if (created) {
        startEditing(created, true);
      }
    },
    [safeDuration, segments, shots, onAddSegment, startEditing],
  );

  const beginDrag = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      seg: StructureSegment,
      segIndex: number,
      mode: DragMode,
    ) => {
      if (e.button !== 0 || editingId === seg.id) return;
      e.stopPropagation();

      const prevEnd = segIndex > 0 ? segments[segIndex - 1].endSec : 0;
      const nextStart =
        segIndex < segments.length - 1 ? segments[segIndex + 1].startSec : safeDuration;

      e.currentTarget.setPointerCapture(e.pointerId);
      setSelectedId(seg.id);
      dragRef.current = {
        id: seg.id,
        mode,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        origStart: seg.startSec,
        origEnd: seg.endSec,
        minBound: prevEnd,
        maxBound: nextStart,
        hasMoved: false,
      };
      onInteractingChange?.(true);
    },
    [editingId, segments, safeDuration, onInteractingChange],
  );

  const handleDragMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      e.stopPropagation();

      const dxPx = e.clientX - drag.startClientX;
      if (!drag.hasMoved) {
        if (Math.abs(dxPx) < 3) return;
        drag.hasMoved = true;
        onBeginGesture('common:undoAction.editStructure', drag.origStart);
      }

      const dtSec = (dxPx / Math.max(1, trackWidth)) * safeDuration;
      const snapThresholdSec = (SNAP_THRESHOLD_PX / Math.max(1, trackWidth)) * safeDuration;
      const disableSnap = e.altKey;
      const minDur = Math.max(MIN_STRUCTURE_SEGMENT_SEC, safeFps > 0 ? 1 / safeFps : 0.05);

      let nextStart = drag.origStart;
      let nextEnd = drag.origEnd;
      let snappedAt: number | null = null;

      if (drag.mode === 'move') {
        const span = drag.origEnd - drag.origStart;
        const maxStart = Math.max(drag.minBound, drag.maxBound - span);
        let rawStart = Math.max(drag.minBound, Math.min(maxStart, drag.origStart + dtSec));

        if (!disableSnap) {
          const snapStart = findNearestSnap(
            rawStart,
            snapTargets,
            snapThresholdSec,
            drag.minBound,
            maxStart,
          );
          const snapEnd = findNearestSnap(
            rawStart + span,
            snapTargets,
            snapThresholdSec,
            drag.minBound + span,
            drag.maxBound,
          );

          const startDist = snapStart !== null ? Math.abs(snapStart - rawStart) : Infinity;
          const endDist = snapEnd !== null ? Math.abs(snapEnd - (rawStart + span)) : Infinity;

          if (startDist <= endDist && snapStart !== null) {
            rawStart = snapStart;
            snappedAt = snapStart;
          } else if (snapEnd !== null) {
            rawStart = snapEnd - span;
            snappedAt = snapEnd;
          }
        }

        nextStart = roundSec(Math.max(drag.minBound, Math.min(maxStart, rawStart)));
        nextEnd = roundSec(Math.min(drag.maxBound, nextStart + span));
      } else if (drag.mode === 'resize-start') {
        const maxStart = Math.max(drag.minBound, drag.origEnd - minDur);
        let rawStart = Math.max(drag.minBound, Math.min(maxStart, drag.origStart + dtSec));

        if (!disableSnap) {
          const snapped = findNearestSnap(
            rawStart,
            snapTargets,
            snapThresholdSec,
            drag.minBound,
            maxStart,
          );
          if (snapped !== null) {
            rawStart = snapped;
            snappedAt = snapped;
          }
        }

        nextStart = roundSec(Math.max(drag.minBound, Math.min(maxStart, rawStart)));
        nextEnd = drag.origEnd;
      } else if (drag.mode === 'resize-end') {
        const minEnd = Math.min(drag.maxBound, drag.origStart + minDur);
        let rawEnd = Math.max(minEnd, Math.min(drag.maxBound, drag.origEnd + dtSec));

        if (!disableSnap) {
          const snapped = findNearestSnap(
            rawEnd,
            snapTargets,
            snapThresholdSec,
            minEnd,
            drag.maxBound,
          );
          if (snapped !== null) {
            rawEnd = snapped;
            snappedAt = snapped;
          }
        }

        nextStart = drag.origStart;
        nextEnd = roundSec(Math.max(minEnd, Math.min(drag.maxBound, rawEnd)));
      }

      setSnapGuideSec(snappedAt);
      onUpdateSegment(drag.id, { startSec: nextStart, endSec: nextEnd });
    },
    [trackWidth, safeDuration, safeFps, snapTargets, onBeginGesture, onUpdateSegment],
  );

  const handleDragEnd = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      e.stopPropagation();

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const wasMoved = drag.hasMoved;
      const origStart = drag.origStart;
      dragRef.current = null;
      setSnapGuideSec(null);

      if (wasMoved) {
        onEndGesture();
      } else if (drag.mode === 'move') {
        onSeekToSec(origStart);
      }

      if (!editingId) {
        onInteractingChange?.(false);
      }
    },
    [onEndGesture, onSeekToSec, editingId, onInteractingChange],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const targetEl = e.target as HTMLElement | null;
      const segEl = targetEl?.closest<HTMLElement>('[data-structure-id]');
      if (segEl) {
        const segId = segEl.dataset.structureId;
        const found = segments.find((s) => s.id === segId);
        if (found) {
          setSelectedId(found.id);
          setMenuTarget({ kind: 'segment', segment: found });
          return;
        }
      }

      const timeSec = clientXToTime(e.clientX);
      onCaptureContextPoint(e.clientX);
      setMenuTarget({ kind: 'empty', timeSec });
    },
    [segments, clientXToTime, onCaptureContextPoint],
  );

  const snapGuideX =
    snapGuideSec !== null ? (snapGuideSec / safeDuration) * trackWidth : null;

  return (
    <ContextMenu onOpenChange={onContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          onContextMenu={handleContextMenu}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-structure-id]')) return;
            setSelectedId(null);
            onSeekToSec(clientXToTime(e.clientX));
          }}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-structure-id]')) return;
            e.stopPropagation();
            createSegmentAtTime(clientXToTime(e.clientX));
          }}
          className="group/structure relative shrink-0 overflow-hidden border-b border-line bg-surface-1/80"
          style={{ height, width: trackWidth }}
        >
          {/* Quiet hover hint when no structure segments exist yet */}
          {segments.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-3/70 opacity-65 transition-opacity group-hover/structure:opacity-100">
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                <span>{t('timeline:structure.emptyHint')}</span>
              </span>
            </div>
          )}

          {/* Non-overlapping single-track structure segments */}
          {segments.map((seg, idx) => {
            const left = (seg.startSec / safeDuration) * trackWidth;
            const width = Math.max(8, ((seg.endSec - seg.startSec) / safeDuration) * trackWidth);
            const isSelected = selectedId === seg.id;
            const isEditing = editingId === seg.id;
            const displayLabel = seg.text.trim() || t('timeline:structure.untitled');
            const rangeText = `${formatTimecode(seg.startSec, safeFps)} – ${formatTimecode(seg.endSec, safeFps)}`;

            return (
              <div
                key={seg.id}
                data-structure-id={seg.id}
                style={{ left, width }}
                onPointerDown={(e) => beginDrag(e, seg, idx, 'move')}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startEditing(seg, false);
                }}
                className={cn(
                  'group/seg absolute top-1 bottom-1 z-10 flex items-center overflow-hidden rounded-[4px] transition-colors select-none',
                  isSelected || isEditing
                    ? 'bg-accent/22 ring-1 ring-inset ring-accent/80'
                    : 'bg-accent/12 ring-1 ring-inset ring-accent/30 hover:bg-accent/18 hover:ring-accent/55',
                  !isEditing && 'cursor-grab active:cursor-grabbing',
                )}
              >
                {/* Crisp left accent edge bar */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-y-0 left-0 w-[2.5px]',
                    isSelected || isEditing ? 'bg-accent' : 'bg-accent/70',
                  )}
                />

                {/* Left resize trim handle */}
                {!isEditing && (
                  <div
                    onPointerDown={(e) => beginDrag(e, seg, idx, 'resize-start')}
                    onPointerMove={handleDragMove}
                    onPointerUp={handleDragEnd}
                    onPointerCancel={handleDragEnd}
                    className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize"
                  />
                )}

                {/* Label or inline editor */}
                {isEditing ? (
                  <input
                    ref={inputRef}
                    type="text"
                    value={editingDraft}
                    onChange={(e) => setEditingDraft(e.target.value)}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitEditing(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        commitEditing(true);
                      }
                    }}
                    onBlur={() => commitEditing(false)}
                    placeholder={t('timeline:structure.placeholder')}
                    aria-label={t('timeline:structure.placeholder')}
                    className="h-full w-full bg-transparent px-2 text-[11.5px] font-medium text-fg-1 placeholder:text-fg-3 focus:outline-none select-text"
                  />
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate px-2 text-[11.5px] font-medium leading-none',
                          seg.text.trim() ? 'text-fg-1' : 'italic text-fg-3',
                        )}
                      >
                        {displayLabel}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-fg-1">{displayLabel}</span>
                        <span className="font-mono text-[11px] tabular-nums text-fg-3">
                          {rangeText}
                        </span>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                )}

                {/* Right resize trim handle */}
                {!isEditing && (
                  <div
                    onPointerDown={(e) => beginDrag(e, seg, idx, 'resize-end')}
                    onPointerMove={handleDragMove}
                    onPointerUp={handleDragEnd}
                    onPointerCancel={handleDragEnd}
                    className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize"
                  />
                )}
              </div>
            );
          })}

          {/* Magnetic snap guide indicator */}
          {snapGuideX !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-[1.5px] bg-accent"
              style={{ left: snapGuideX }}
            />
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {menuTarget.kind === 'segment' ? (
          <>
            <ContextMenuItem onSelect={() => startEditing(menuTarget.segment, false)}>
              {t('timeline:structure.editSection')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onSeekToSec(menuTarget.segment.startSec)}>
              {t('timeline:structure.jumpToStart')}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              destructive
              onSelect={() => {
                onDeleteSegment(menuTarget.segment.id);
                if (selectedId === menuTarget.segment.id) {
                  setSelectedId(null);
                }
              }}
            >
              {t('timeline:structure.deleteSection')}
            </ContextMenuItem>
          </>
        ) : (
          <>
            <ContextMenuItem onSelect={() => createSegmentAtTime(menuTarget.timeSec)}>
              {t('timeline:structure.addSectionHere')}
            </ContextMenuItem>
            <ContextMenuSeparator />
            {renderGeneralMenuItems()}
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
});
