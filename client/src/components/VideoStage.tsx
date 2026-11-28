import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  Scissors,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AnalysisDetail, ShotSegment } from '@shared/types';
import { formatDuration, formatTimecode } from '@shared/analytics';
import { getSpriteFrameResponsiveStyle } from '../lib/sprite';

export interface VideoStageProps {
  analysis: AnalysisDetail;
  shots: ShotSegment[];
  activeShot: ShotSegment | null;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  loopActiveShot: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onTimeUpdate: (time: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleLoopShot: () => void;
  onStepCut: (direction: -1 | 1) => void;
  onStepFrame: (deltaFrames: number) => void;
  onToggleCutAtCurrentFrame: () => void;
  onSeek: (timeSec: number) => void;
}

const PLAYBACK_RATES = [0.5, 1, 1.5, 2] as const;

export function VideoStage({
  analysis,
  shots,
  activeShot,
  currentTime,
  isPlaying,
  playbackRate,
  loopActiveShot,
  videoRef,
  onTimeUpdate,
  onPlayStateChange,
  onPlaybackRateChange,
  onToggleLoopShot,
  onStepCut,
  onStepFrame,
  onToggleCutAtCurrentFrame,
  onSeek,
}: VideoStageProps): React.JSX.Element {
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isScrubbingBar, setIsScrubbingBar] = useState(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const videoSrc = useMemo(() => `/api/analyses/${analysis.id}/video`, [analysis.id]);

  // Reset error state when switching analyses
  useEffect(() => {
    setVideoError(null);
  }, [analysis.id]);

  // Keep video element playbackRate & volume synced
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (Math.abs(video.playbackRate - playbackRate) > 0.001) {
      video.playbackRate = playbackRate;
    }
  }, [playbackRate, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = volume;
  }, [isMuted, volume, videoRef]);

  // Smooth requestAnimationFrame playhead sync + active shot loop enforcement
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastReported = -1;

    const tick = () => {
      const video = videoRef.current;
      if (video && !video.paused) {
        let t = video.currentTime;

        if (loopActiveShot && activeShot) {
          const frameEps = analysis.fps > 0 ? 0.5 / analysis.fps : 0.016;
          const loopEnd = Math.max(activeShot.startSec + frameEps, activeShot.endSec - frameEps);
          if (t >= loopEnd || t < activeShot.startSec - 0.05) {
            video.currentTime = activeShot.startSec;
            t = activeShot.startSec;
          }
        }

        if (Math.abs(t - lastReported) > 0.0005) {
          lastReported = t;
          onTimeUpdate(t);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, loopActiveShot, activeShot, analysis.fps, videoRef, onTimeUpdate]);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      if (loopActiveShot && activeShot) {
        if (video.currentTime < activeShot.startSec || video.currentTime >= activeShot.endSec) {
          video.currentTime = activeShot.startSec;
        }
      }
      void video.play().catch(() => {
        onPlayStateChange(false);
      });
    } else {
      video.pause();
    }
  }, [videoRef, loopActiveShot, activeShot, onPlayStateChange]);

  const safeFps = analysis.fps > 0 ? analysis.fps : 30;
  const safeDuration = analysis.durationSec > 0 ? analysis.durationSec : 1;
  const currentFrame = Math.max(
    0,
    Math.min(Math.max(0, analysis.totalFrames - 1), Math.round(currentTime * safeFps)),
  );

  // Detect whether current frame is near an interior cut boundary (within +/- 2 frames)
  const isNearExistingCut = useMemo(() => {
    if (currentFrame <= 0) return false;
    for (let i = 1; i < shots.length; i += 1) {
      if (Math.abs(shots[i].startFrame - currentFrame) <= 2) {
        return true;
      }
    }
    return false;
  }, [shots, currentFrame]);

  const progressPct = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const seekFromBarEvent = useCallback(
    (clientX: number) => {
      const bar = progressBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      onSeek(ratio * safeDuration);
    },
    [onSeek, safeDuration],
  );

  const handleBarPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsScrubbingBar(true);
      seekFromBarEvent(e.clientX);
    },
    [seekFromBarEvent],
  );

  const handleBarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isScrubbingBar) return;
      seekFromBarEvent(e.clientX);
    },
    [isScrubbingBar, seekFromBarEvent],
  );

  const handleBarPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbingBar(false);
  }, []);

  const shotTotal = shots.length;
  const activeShotNum = activeShot ? String(activeShot.index).padStart(2, '0') : '--';
  const totalShotLabel = String(shotTotal).padStart(2, '0');

  return (
    <div className="@container flex h-full w-full flex-col bg-[#0A0A0C] select-none overflow-hidden">
      {/* Frameless Matte Video Stage */}
      <div className="relative flex flex-1 min-h-0 w-full items-center justify-center bg-[#0A0A0C] overflow-hidden group">
        {!videoError ? (
          <video
            ref={videoRef}
            src={videoSrc}
            preload="metadata"
            playsInline
            onClick={togglePlayPause}
            onPlay={() => onPlayStateChange(true)}
            onPause={() => onPlayStateChange(false)}
            onEnded={() => {
              const video = videoRef.current;
              if (loopActiveShot && activeShot && video) {
                video.currentTime = activeShot.startSec;
                void video.play().catch(() => onPlayStateChange(false));
              } else {
                onPlayStateChange(false);
              }
            }}
            onLoadedMetadata={() => {
              setVideoError(null);
              const video = videoRef.current;
              if (video) {
                video.playbackRate = playbackRate;
                video.muted = isMuted;
                video.volume = volume;
              }
            }}
            onTimeUpdate={(e) => {
              if (!isPlaying) {
                onTimeUpdate(e.currentTarget.currentTime);
              }
            }}
            onError={() => {
              setVideoError('Source video unavailable for streaming. Showing sprite preview.');
              onPlayStateChange(false);
            }}
            className="h-full w-full max-h-full max-w-full object-contain cursor-pointer"
          />
        ) : (
          <div className="relative flex h-full w-full items-center justify-center p-6">
            <div
              className="relative aspect-video w-full max-w-[720px] rounded border border-[#2A2A30] overflow-hidden"
              style={getSpriteFrameResponsiveStyle(currentTime, analysis.sprite)}
            >
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0A0A0C]/65 backdrop-blur-[2px] px-4 text-center">
                <AlertTriangle className="h-5 w-5 text-[#F59E0B]" />
                <p className="text-xs text-[#ECECEF] font-medium">{videoError}</p>
                <p className="text-[11px] text-[#9A9AA4] font-mono truncate max-w-full">
                  {analysis.videoPath}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Top-Left Technical HUD: Shot index & duration */}
        <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-1.5">
          <div className="flex items-center gap-2 rounded bg-[#0E0E10]/80 backdrop-blur-sm border border-[#2A2A30]/90 px-2 py-1 text-[11px] leading-none">
            <span className="text-[#666670] uppercase tracking-wider text-[10px]">Shot</span>
            <span className="font-mono tabular-nums text-[#ECECEF] font-medium">
              #{activeShotNum}
              <span className="text-[#666670]">/{totalShotLabel}</span>
            </span>
            {activeShot && (
              <>
                <span className="h-2.5 w-px bg-[#2A2A30]" />
                <span className="font-mono tabular-nums text-[#9A9AA4]">
                  {formatDuration(activeShot.durationSec)}
                </span>
              </>
            )}
            {activeShot?.isManualStart && (
              <span className="rounded bg-[#DC4C4C]/20 border border-[#DC4C4C]/40 px-1 py-0.5 text-[9px] font-mono uppercase text-[#FCA5A5]">
                MAN
              </span>
            )}
            {loopActiveShot && activeShot && (
              <span className="flex items-center gap-1 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/40 px-1 py-0.5 text-[9px] font-mono uppercase text-[#F59E0B]">
                <Repeat className="h-2.5 w-2.5" />
                Loop
              </span>
            )}
          </div>
        </div>

        {/* Top-Right Technical HUD: Timecode & exact frame */}
        <div className="pointer-events-none absolute top-2.5 right-3 flex items-center gap-1.5">
          <div className="flex items-center gap-2 rounded bg-[#0E0E10]/80 backdrop-blur-sm border border-[#2A2A30]/90 px-2 py-1 text-[11px] leading-none font-mono tabular-nums">
            <span className="text-[#F59E0B]">{formatTimecode(currentTime, safeFps)}</span>
            <span className="text-[#666670]">/</span>
            <span className="text-[#9A9AA4]">{formatTimecode(analysis.durationSec, safeFps)}</span>
            <span className="h-2.5 w-px bg-[#2A2A30]" />
            <span className="text-[#9A9AA4]">
              F <span className="text-[#ECECEF]">{currentFrame}</span>
              <span className="text-[#666670]">/{analysis.totalFrames}</span>
            </span>
          </div>
        </div>

        {/* Subtle centered play indicator when paused & hovering stage */}
        {!isPlaying && !videoError && (
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label="Play video"
            className="absolute flex h-11 w-11 items-center justify-center rounded-full bg-[#0E0E10]/70 border border-[#383840] text-[#ECECEF] opacity-0 group-hover:opacity-100 transition-opacity duration-150 hover:bg-[#1E1E22]/90 hover:border-[#F59E0B]/60 cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
          </button>
        )}
      </div>

      {/* Compact 36px DaVinci / Blender Bottom Transport Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 bg-[#161618] border-t border-[#2A2A30] px-2 overflow-hidden">
        {/* Left: Transport & Cut Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={togglePlayPause}
            title="Play / Pause (Space)"
            className="flex h-6 w-7 shrink-0 items-center justify-center rounded border border-[#2A2A30] bg-[#1E1E22] text-[#ECECEF] hover:bg-[#27272C] hover:border-[#383840] transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current translate-x-[0.5px]" />
            )}
          </button>

          <span className="mx-1 h-4 w-px shrink-0 bg-[#2A2A30]" />

          {/* Prev / Next Cut */}
          <button
            type="button"
            onClick={() => onStepCut(-1)}
            title="Previous Cut ([)"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] transition-colors cursor-pointer"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepCut(1)}
            title="Next Cut (])"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] transition-colors cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>

          {/* Frame Step -1f / +1f */}
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="Step Back 1 Frame (Left Arrow)"
            className="flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1 text-[10px] font-mono tabular-nums text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3 w-3 shrink-0" />
            <span>1f</span>
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="Step Forward 1 Frame (Right Arrow)"
            className="flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1 text-[10px] font-mono tabular-nums text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] transition-colors cursor-pointer"
          >
            <span>1f</span>
            <ChevronRight className="h-3 w-3 shrink-0" />
          </button>

          <span className="mx-1 h-4 w-px shrink-0 bg-[#2A2A30]" />

          {/* Loop Active Shot */}
          <button
            type="button"
            onClick={onToggleLoopShot}
            title="Loop Current Shot (L)"
            className={`flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] leading-none transition-colors cursor-pointer ${
              loopActiveShot
                ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#F59E0B]'
                : 'border-transparent text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF]'
            }`}
          >
            <Repeat className="h-3 w-3 shrink-0" />
            <span className="hidden @[620px]:inline">Loop</span>
          </button>

          {/* Add / Remove Manual Cut at Current Frame */}
          <button
            type="button"
            onClick={onToggleCutAtCurrentFrame}
            title={
              isNearExistingCut
                ? 'Remove Cut near Current Frame (C)'
                : 'Add Manual Cut at Current Frame (C)'
            }
            className={`flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[11px] leading-none transition-colors cursor-pointer ${
              isNearExistingCut
                ? 'border-[#DC4C4C]/50 bg-[#DC4C4C]/15 text-[#F87171]'
                : 'border-[#2A2A30] bg-[#1E1E22] text-[#ECECEF] hover:bg-[#27272C] hover:border-[#383840]'
            }`}
          >
            <Scissors className="h-3 w-3 shrink-0" />
            <span className="hidden @[420px]:inline @[660px]:hidden">
              {isNearExistingCut ? 'Del Cut' : 'Cut'}
            </span>
            <span className="hidden @[660px]:inline">
              {isNearExistingCut ? 'Remove Cut' : 'Add Cut'}
            </span>
          </button>
        </div>

        {/* Center: Compact Scrub Progress Strip (only when container has ample width) */}
        <div className="hidden @[760px]:flex flex-1 min-w-[80px] max-w-xs items-center gap-2 px-1">
          <div
            ref={progressBarRef}
            onPointerDown={handleBarPointerDown}
            onPointerMove={handleBarPointerMove}
            onPointerUp={handleBarPointerUp}
            className="relative flex h-4 flex-1 items-center cursor-ew-resize group/bar"
            title="Click or drag to seek"
          >
            <div className="relative h-1 w-full rounded-full bg-[#27272C] overflow-hidden">
              {activeShot && (
                <div
                  className="absolute top-0 bottom-0 bg-[#3B82F6]/35"
                  style={{
                    left: `${(activeShot.startSec / safeDuration) * 100}%`,
                    width: `${Math.max(0.5, (activeShot.durationSec / safeDuration) * 100)}%`,
                  }}
                />
              )}
              <div
                className="absolute top-0 bottom-0 left-0 bg-[#F59E0B]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div
              className="absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-[#F59E0B] shadow-sm"
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Right: Playback Rate & Audio Mute */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center shrink-0 rounded border border-[#2A2A30] bg-[#0E0E10] p-0.5">
            {PLAYBACK_RATES.map((rate) => {
              const active = Math.abs(playbackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onPlaybackRateChange(rate)}
                  className={`h-5 shrink-0 whitespace-nowrap rounded-[3px] px-1 text-[10px] font-mono tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#27272C] text-[#ECECEF] font-medium'
                      : 'text-[#666670] hover:text-[#9A9AA4]'
                  }`}
                >
                  {rate}x
                </button>
              );
            })}
          </div>

          <span className="h-4 w-px shrink-0 bg-[#2A2A30]" />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? 'Unmute' : 'Mute'}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#9A9AA4] hover:bg-[#27272C] hover:text-[#ECECEF] transition-colors cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-3.5 w-3.5 text-[#666670]" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              className="hidden @[560px]:block h-1 w-12 shrink-0 accent-[#D4D4D8] cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
