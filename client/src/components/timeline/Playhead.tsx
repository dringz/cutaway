import React, { useEffect, useMemo, useState } from 'react';
import type { ShotSegment } from '@shared/types';
import { usePlaybackStore } from '@/state/playbackStore';
import { findShotAtTimeBinary } from './useTimelineGeometry';

export interface PlayheadProps {
  shots: readonly ShotSegment[];
  safeDuration: number;
  trackWidth: number;
  rulerHeight: number;
}

/**
 * Performance-isolated playhead + active shot highlight overlay.
 * This is the ONLY component in the timeline tree that subscribes to
 * `usePlaybackStore((s) => s.currentTime)`, ensuring playback NEVER
 * triggers re-renders on ShotsLane, PacingLane, AudioLane, DetectionLane, or ColorLane.
 */
export const Playhead = React.memo(function Playhead({
  shots,
  safeDuration,
  trackWidth,
  rulerHeight,
}: PlayheadProps): React.JSX.Element {
  const currentTime = usePlaybackStore((s) => s.currentTime);
  const flashTime = usePlaybackStore((s) => s.flashTime);

  const [activeFlash, setActiveFlash] = useState<{ x: number; seq: number } | null>(null);

  useEffect(() => {
    if (!flashTime) return;
    const x =
      (Math.max(0, Math.min(safeDuration, flashTime.time)) / safeDuration) * trackWidth;
    setActiveFlash({ x, seq: flashTime.seq });

    const timer = window.setTimeout(() => {
      setActiveFlash((prev) => (prev && prev.seq === flashTime.seq ? null : prev));
    }, 680);

    return () => window.clearTimeout(timer);
  }, [flashTime, safeDuration, trackWidth]);

  const playheadX =
    (Math.max(0, Math.min(safeDuration, currentTime)) / safeDuration) * trackWidth;

  const activeShotBand = useMemo(() => {
    const shot = findShotAtTimeBinary(shots, currentTime);
    if (!shot) return null;
    const left = (shot.startSec / safeDuration) * trackWidth;
    const width = Math.max(2, (shot.durationSec / safeDuration) * trackWidth);
    return { left, width };
  }, [shots, currentTime, safeDuration, trackWidth]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Subtle accent band highlighting the active shot across all visible lanes */}
      {activeShotBand && (
        <div
          className="absolute bottom-0 z-[5] bg-accent-soft border-x border-accent/25"
          style={{
            top: rulerHeight,
            left: activeShotBand.left,
            width: activeShotBand.width,
          }}
        />
      )}

      {/* Brief pulse highlight when Undo/Redo jumps playhead to an edited cut */}
      {activeFlash && (
        <div
          key={activeFlash.seq}
          className="absolute top-0 bottom-0 z-[25] w-5 -translate-x-1/2 bg-playhead/30 animate-ping"
          style={{
            left: activeFlash.x,
            animationDuration: '650ms',
            animationIterationCount: 1,
          }}
        />
      )}

      {/* Playhead hairline + ruler cap (ONLY element using amber / --color-playhead, NO glow shadow) */}
      <div
        className="absolute top-0 bottom-0 z-30"
        style={{ transform: `translateX(${playheadX.toFixed(2)}px)` }}
      >
        <svg
          width="11"
          height="8"
          viewBox="0 0 11 8"
          className="absolute top-0 -left-[5.5px] block"
          aria-hidden="true"
        >
          <polygon points="0,0 11,0 11,3 5.5,8 0,3" fill="var(--color-playhead)" />
        </svg>
        <div className="absolute top-0 bottom-0 -left-[0.75px] w-[1.5px] bg-playhead" />
      </div>
    </div>
  );
});
