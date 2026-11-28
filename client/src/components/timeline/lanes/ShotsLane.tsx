import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquare } from 'lucide-react';
import type {
  ColorBarcodeBin,
  ShotDurationBucket,
  ShotSegment,
  SpriteManifest,
} from '@shared/types';
import { formatDuration, formatTimecode } from '@shared/analytics';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { usePlaybackStore } from '@/state/playbackStore';
import { getShotSampleTimestamps, getSpriteFrameStyle } from '@/lib/sprite';

export interface ShotsLaneProps {
  sprite: SpriteManifest;
  barcode: readonly ColorBarcodeBin[];
  shots: readonly ShotSegment[];
  notes: Readonly<Record<string, string>>;
  safeDuration: number;
  safeFps: number;
  totalFrames: number;
  trackWidth: number;
  height: number;
  visibleStartX: number;
  visibleEndX: number;
  activeBucket: ShotDurationBucket | null;
  clientXToTime: (clientX: number) => number;
  onSelectShot: (shot: ShotSegment, autoPlay?: boolean) => void;
  onLoopShot: (shot: ShotSegment) => void;
  onEditNote: (shot: ShotSegment) => void;
  onToggleCutAtFrame: (frame: number) => void;
  onAddCutAtFrame: (frame: number) => void;
  onRemoveCutAtFrame: (frame: number) => void;
  onMergeWithNextShot: (shotIndex: number) => void;
  onDeleteShotStartCut: (shotIndex: number) => void;
  onFilterSameBucket: (shot: ShotSegment) => void;
  onCopyText: (text: string) => void;
  onSaveMidpointFrame: (shot: ShotSegment) => void;
  onCaptureContextPoint: (clientX: number) => void;
  onContextMenuOpenChange: (open: boolean) => void;
  renderGeneralMenuItems: () => React.ReactNode;
}

type ShotMenuTarget =
  | { kind: 'shot'; shot: ShotSegment; playheadTime: number }
  | { kind: 'seam'; frame: number; sec: number }
  | { kind: 'general' };

/**
 * Binary-search slice of shots intersecting [visibleStartX, visibleEndX] so 8x zoom stays 60fps.
 */
function getVisibleShotRange(
  shots: readonly ShotSegment[],
  safeDuration: number,
  trackWidth: number,
  visibleStartX: number,
  visibleEndX: number,
): { startIdx: number; endIdx: number } {
  const n = shots.length;
  if (n === 0) return { startIdx: 0, endIdx: -1 };

  const startTime = (visibleStartX / trackWidth) * safeDuration;
  const endTime = (visibleEndX / trackWidth) * safeDuration;

  // Find first shot whose endSec >= startTime
  let lo = 0;
  let hi = n - 1;
  let startIdx = n;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (shots[mid].endSec >= startTime) {
      startIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (startIdx >= n) return { startIdx: 0, endIdx: -1 };

  // Find last shot whose startSec <= endTime
  lo = startIdx;
  hi = n - 1;
  let endIdx = startIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (shots[mid].startSec <= endTime) {
      endIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return { startIdx, endIdx };
}

export const ShotsLane = React.memo(function ShotsLane({
  sprite,
  barcode,
  shots,
  notes,
  safeDuration,
  safeFps,
  totalFrames,
  trackWidth,
  height,
  visibleStartX,
  visibleEndX,
  activeBucket,
  clientXToTime,
  onSelectShot,
  onLoopShot,
  onEditNote,
  onToggleCutAtFrame,
  onAddCutAtFrame,
  onRemoveCutAtFrame,
  onMergeWithNextShot,
  onDeleteShotStartCut,
  onFilterSameBucket,
  onCopyText,
  onSaveMidpointFrame,
  onCaptureContextPoint,
  onContextMenuOpenChange,
  renderGeneralMenuItems,
}: ShotsLaneProps): React.JSX.Element {
  const { t } = useTranslation(['timeline', 'menu']);
  const [menuTarget, setMenuTarget] = useState<ShotMenuTarget>({ kind: 'general' });

  const getBarcodeColorAt = useCallback(
    (sec: number): string => {
      if (barcode.length === 0) return 'var(--color-surface-2)';
      const idx = Math.max(
        0,
        Math.min(barcode.length - 1, Math.floor((sec / safeDuration) * barcode.length)),
      );
      const b = barcode[idx];
      return `rgb(${b.r}, ${b.g}, ${b.b})`;
    },
    [barcode, safeDuration],
  );

  // Virtualized visible subset of shots & interior cut seams
  const visibleShots = useMemo(() => {
    const { startIdx, endIdx } = getVisibleShotRange(
      shots,
      safeDuration,
      trackWidth,
      visibleStartX,
      visibleEndX,
    );
    if (endIdx < startIdx) return [];
    return shots.slice(startIdx, endIdx + 1);
  }, [shots, safeDuration, trackWidth, visibleStartX, visibleEndX]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const targetEl = e.target as HTMLElement | null;

      const seamEl = targetEl?.closest<HTMLElement>('[data-seam-frame]');
      if (seamEl) {
        const frame = Number(seamEl.dataset.seamFrame);
        const sec = Number(seamEl.dataset.seamSec);
        if (Number.isFinite(frame) && Number.isFinite(sec)) {
          setMenuTarget({ kind: 'seam', frame, sec });
          return;
        }
      }

      const shotEl = targetEl?.closest<HTMLElement>('[data-shot-index]');
      if (shotEl) {
        const shotIndex = Number(shotEl.dataset.shotIndex);
        const shot = shots.find((s) => s.index === shotIndex);
        if (shot) {
          // Imperatively snapshot currentTime only when context menu opens (no reactive subscription!)
          const playheadTime = usePlaybackStore.getState().currentTime;
          setMenuTarget({ kind: 'shot', shot, playheadTime });
          return;
        }
      }

      onCaptureContextPoint(e.clientX);
      setMenuTarget({ kind: 'general' });
    },
    [shots, onCaptureContextPoint],
  );

  const spriteHeight = Math.max(16, height - 4);

  const canSplitAtPlayhead =
    menuTarget.kind === 'shot' &&
    menuTarget.playheadTime > menuTarget.shot.startSec + 1 / safeFps &&
    menuTarget.playheadTime < menuTarget.shot.endSec - 1 / safeFps;

  return (
    <ContextMenu onOpenChange={onContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          onContextMenu={handleContextMenu}
          className="relative shrink-0 overflow-hidden border-b border-line bg-surface-2/60"
          style={{ height, width: trackWidth }}
        >
          {/* Virtualized proportional shot strips */}
          {visibleShots.map((shot) => {
            const left = (shot.startSec / safeDuration) * trackWidth;
            const width = Math.max(2, (shot.durationSec / safeDuration) * trackWidth);

            const matchesBucket = activeBucket
              ? shot.durationSec >= activeBucket.minSec &&
                shot.durationSec < activeBucket.maxSec
              : true;
            const dimmed = activeBucket !== null && !matchesBucket;

            const shouldTileSprites = width >= 14 && sprite.frameCount > 0;
            const tileCount = shouldTileSprites
              ? Math.max(1, Math.min(8, Math.round(width / 96)))
              : 0;
            const tileTimestamps = shouldTileSprites
              ? getShotSampleTimestamps(shot, tileCount)
              : [];
            const tileWidth = tileCount > 0 ? width / tileCount : width;

            const showIndex = width >= 56;
            const showDuration = width >= 88;
            const hasNote = Boolean(notes[String(shot.index)]?.trim());

            return (
              <div
                key={shot.index}
                data-shot-index={shot.index}
                onClick={(e) => {
                  if (e.shiftKey) {
                    const t = clientXToTime(e.clientX);
                    const frame = Math.max(
                      1,
                      Math.min(totalFrames - 1, Math.round(t * safeFps)),
                    );
                    onToggleCutAtFrame(frame);
                    return;
                  }
                  onSelectShot(shot, false);
                }}
                onDoubleClick={() => onSelectShot(shot, true)}
                className={`absolute top-0.5 bottom-0.5 cursor-pointer cursor-always-pointer overflow-hidden border-r border-app transition-opacity ${
                  dimmed ? 'opacity-20' : 'opacity-100 hover:brightness-110'
                }`}
                style={{
                  left,
                  width,
                  backgroundColor: shouldTileSprites
                    ? 'var(--color-surface-2)'
                    : getBarcodeColorAt(shot.startSec),
                }}
              >
                {/* Tiled WebP sprite frames — NO top color bar, NO top/bottom dark vignette */}
                {shouldTileSprites && (
                  <div className="flex h-full w-full">
                    {tileTimestamps.map((ts, idx) => (
                      <div
                        key={idx}
                        className="h-full shrink-0"
                        style={{
                          width: tileWidth,
                          ...getSpriteFrameStyle(ts, sprite, tileWidth, spriteHeight),
                        }}
                      />
                    ))}
                  </div>
                )}

                {/* LOD Shot Index (width >= 56px) */}
                {showIndex && (
                  <span className="pointer-events-none absolute top-1 left-1 rounded-[4px] bg-app/75 px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none tabular-nums text-fg-1">
                    #{shot.index}
                  </span>
                )}

                {/* Note indicator */}
                {hasNote && width >= 32 && (
                  <span className="pointer-events-none absolute top-1 right-1 inline-flex h-4 w-4 items-center justify-center rounded-[4px] bg-app/75 text-accent">
                    <MessageSquare className="h-2.5 w-2.5" strokeWidth={2} />
                  </span>
                )}

                {/* LOD Shot Duration (width >= 88px) */}
                {showDuration && (
                  <span className="pointer-events-none absolute right-1 bottom-1 rounded-[4px] bg-app/75 px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-fg-2">
                    {formatDuration(shot.durationSec)}
                  </span>
                )}
              </div>
            );
          })}

          {/* Virtualized cut seam delete handles (appear ONLY on seam hover) */}
          {visibleShots.map((shot) => {
            if (shot.index <= 1) return null;
            const seamX = (shot.startSec / safeDuration) * trackWidth;
            return (
              <button
                key={`seam-${shot.startFrame}`}
                type="button"
                data-seam-frame={shot.startFrame}
                data-seam-sec={shot.startSec}
                title={`${t('timeline:removeCut')} · ${formatTimecode(shot.startSec, safeFps)}`}
                aria-label={t('timeline:removeCut')}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveCutAtFrame(shot.startFrame);
                }}
                className="group/seam absolute top-0 bottom-0 z-20 flex w-2.5 -translate-x-1/2 cursor-pointer items-center justify-center"
                style={{ left: seamX }}
              >
                <span className="h-full w-px bg-transparent transition-colors group-hover/seam:w-[2px] group-hover/seam:bg-cut" />
                <span className="absolute top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-cut text-[11px] font-semibold leading-none text-white shadow group-hover/seam:flex">
                  ×
                </span>
              </button>
            );
          })}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {menuTarget.kind === 'seam' && (
          <>
            <ContextMenuItem
              destructive
              onSelect={() => onRemoveCutAtFrame(menuTarget.frame)}
            >
              {t('menu:context.deleteThisCut')}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => onCopyText(formatTimecode(menuTarget.sec, safeFps))}
            >
              {t('menu:context.copyTimecode')}
            </ContextMenuItem>
          </>
        )}

        {menuTarget.kind === 'shot' && (
          <>
            <ContextMenuItem onSelect={() => onSelectShot(menuTarget.shot, true)}>
              {t('menu:context.playShot')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onLoopShot(menuTarget.shot)}>
              {t('menu:context.loopShot')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onEditNote(menuTarget.shot)}>
              {t('menu:context.editNote')}
            </ContextMenuItem>

            <ContextMenuSeparator />

            <ContextMenuItem
              disabled={menuTarget.shot.index >= shots.length}
              onSelect={() => onMergeWithNextShot(menuTarget.shot.index)}
            >
              {t('menu:context.mergeWithNext')}
            </ContextMenuItem>
            <ContextMenuItem
              destructive
              disabled={menuTarget.shot.index <= 1}
              onSelect={() => onDeleteShotStartCut(menuTarget.shot.index)}
            >
              {t('menu:context.deleteStartCut')}
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!canSplitAtPlayhead}
              onSelect={() => {
                const frame = Math.max(
                  1,
                  Math.min(totalFrames - 1, Math.round(menuTarget.playheadTime * safeFps)),
                );
                onAddCutAtFrame(frame);
              }}
            >
              {t('menu:context.splitAtPlayhead')}
            </ContextMenuItem>

            <ContextMenuSeparator />

            <ContextMenuItem
              onSelect={() =>
                onCopyText(
                  `${formatTimecode(menuTarget.shot.startSec, safeFps)} – ${formatTimecode(menuTarget.shot.endSec, safeFps)}`,
                )
              }
            >
              {t('menu:context.copyTimecodeRange')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onFilterSameBucket(menuTarget.shot)}>
              {t('menu:context.filterSameBucket')}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => onSaveMidpointFrame(menuTarget.shot)}>
              {t('menu:context.saveMidFrame')}
            </ContextMenuItem>
          </>
        )}

        {menuTarget.kind === 'general' && renderGeneralMenuItems()}
      </ContextMenuContent>
    </ContextMenu>
  );
});
