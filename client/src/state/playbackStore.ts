import { frameAtTime } from '@shared/analytics';
import { create } from 'zustand';
import type { ShotSegment } from '@shared/types';

export type TimecodeDisplayMode = 'tc' | 'frames' | 'seconds';

export interface MiniPlayerPosition {
  x: number;
  y: number;
}

export interface FlashTimeState {
  time: number;
  seq: number;
}

export function findShotAtTime(shots: ShotSegment[], timeSec: number): ShotSegment | null {
  if (shots.length === 0) return null;
  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i];
    if (timeSec < shot.endSec - 1e-4 || i === shots.length - 1) {
      return shot;
    }
  }
  return shots[0];
}

const TIMECODE_MODES: readonly TimecodeDisplayMode[] = ['tc', 'frames', 'seconds'];

export interface PlaybackStore {
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  loopActiveShot: boolean;
  volume: number;
  muted: boolean;
  timecodeMode: TimecodeDisplayMode;
  miniPlayerPos: MiniPlayerPosition | null;
  miniPlayerDismissed: boolean;
  flashTime: FlashTimeState | null;
  videoRef: { current: HTMLVideoElement | null };

  setVideoElement: (el: HTMLVideoElement | null) => void;
  setCurrentTime: (timeSec: number) => void;
  setIsPlaying: (playing: boolean) => void;
  seek: (timeSec: number, options?: { duration?: number; autoPlay?: boolean }) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  stepFrame: (delta: number, fps: number, duration: number, times?: readonly number[]) => void;
  jumpCut: (dir: -1 | 1, shots: ShotSegment[]) => void;
  toggleLoop: () => void;
  setLoopActiveShot: (loop: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setMuted: (muted: boolean) => void;
  cycleTimecodeMode: () => void;
  setTimecodeMode: (mode: TimecodeDisplayMode) => void;
  setMiniPlayerPos: (pos: MiniPlayerPosition | null) => void;
  setMiniPlayerDismissed: (dismissed: boolean) => void;
  flashPlayheadAt: (time: number) => void;
  clearFlashTime: (seq?: number) => void;
  resetForAnalysis: () => void;
}

let flashSeqCounter = 0;

export const usePlaybackStore = create<PlaybackStore>((set, get) => {
  const videoRef: { current: HTMLVideoElement | null } = { current: null };

  return {
    currentTime: 0,
    isPlaying: false,
    playbackRate: 1,
    loopActiveShot: false,
    volume: 1,
    muted: false,
    timecodeMode: 'tc',
    miniPlayerPos: null,
    miniPlayerDismissed: false,
    flashTime: null,
    videoRef,

    setVideoElement: (el) => {
      videoRef.current = el;
      if (el) {
        const state = get();
        el.playbackRate = state.playbackRate;
        el.volume = state.volume;
        el.muted = state.muted;
      }
    },

    setCurrentTime: (timeSec) => {
      const safe = Number.isFinite(timeSec) && timeSec > 0 ? timeSec : 0;
      set({ currentTime: safe });
    },

    setIsPlaying: (isPlaying) => {
      set({ isPlaying });
    },

    seek: (timeSec, options) => {
      const safe = Number.isFinite(timeSec) ? timeSec : 0;
      const duration = options?.duration;
      const clamped =
        duration !== undefined && Number.isFinite(duration) && duration >= 0
          ? Math.max(0, Math.min(duration, safe))
          : Math.max(0, safe);

      set({ currentTime: clamped });

      const video = videoRef.current;
      if (video) {
        try {
          video.currentTime = clamped;
        } catch {
          // Ignore seek errors before media metadata loads
        }
        if (options?.autoPlay) {
          void video.play().catch(() => {});
          set({ isPlaying: true });
        }
      } else if (options?.autoPlay) {
        set({ isPlaying: true });
      }
    },

    play: () => {
      const video = videoRef.current;
      if (video) {
        void video.play().catch(() => {});
      }
      set({ isPlaying: true });
    },

    pause: () => {
      const video = videoRef.current;
      if (video) {
        video.pause();
      }
      set({ isPlaying: false });
    },

    togglePlay: () => {
      if (get().isPlaying) {
        get().pause();
      } else {
        get().play();
      }
    },

    stepFrame: (delta, fps, duration, times) => {
      if (!Number.isFinite(fps) || fps <= 0) return;
      get().pause();
      const current = get().currentTime;
      const target = times?.length
        ? times[Math.min(times.length - 1, Math.max(0, frameAtTime(current, fps, times) + delta))]
        : current + delta / fps;
      get().seek(target, { duration });
    },

    jumpCut: (dir, shots) => {
      if (shots.length === 0) return;
      const currentTime = get().currentTime;
      const activeShot = findShotAtTime(shots, currentTime);
      const curIdx = activeShot ? activeShot.index - 1 : 0;

      if (dir === -1) {
        const curShot = shots[curIdx];
        if (curShot && currentTime - curShot.startSec > 0.25) {
          get().seek(curShot.startSec);
        } else {
          const prevIdx = Math.max(0, curIdx - 1);
          get().seek(shots[prevIdx].startSec);
        }
      } else {
        const nextIdx = Math.min(shots.length - 1, curIdx + 1);
        get().seek(shots[nextIdx].startSec);
      }
    },

    toggleLoop: () => set((s) => ({ loopActiveShot: !s.loopActiveShot })),
    setLoopActiveShot: (loopActiveShot) => set({ loopActiveShot }),

    setPlaybackRate: (rate) => {
      const clamped = Number.isFinite(rate) ? Math.max(0.25, Math.min(4, rate)) : 1;
      if (videoRef.current) {
        videoRef.current.playbackRate = clamped;
      }
      set({ playbackRate: clamped });
    },

    setVolume: (volume) => {
      const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
      const nextMuted = clamped === 0 ? true : false;
      if (videoRef.current) {
        videoRef.current.volume = clamped;
        videoRef.current.muted = nextMuted;
      }
      set({ volume: clamped, muted: nextMuted });
    },

    toggleMute: () => {
      const nextMuted = !get().muted;
      if (videoRef.current) {
        videoRef.current.muted = nextMuted;
      }
      set({ muted: nextMuted });
    },

    setMuted: (muted) => {
      if (videoRef.current) {
        videoRef.current.muted = muted;
      }
      set({ muted });
    },

    cycleTimecodeMode: () => {
      set((s) => {
        const idx = TIMECODE_MODES.indexOf(s.timecodeMode);
        const next = TIMECODE_MODES[(idx + 1) % TIMECODE_MODES.length];
        return { timecodeMode: next };
      });
    },

    setTimecodeMode: (timecodeMode) => set({ timecodeMode }),

    setMiniPlayerPos: (miniPlayerPos) => set({ miniPlayerPos }),
    setMiniPlayerDismissed: (miniPlayerDismissed) => set({ miniPlayerDismissed }),

    flashPlayheadAt: (time) => {
      flashSeqCounter += 1;
      set({ flashTime: { time: Math.max(0, time), seq: flashSeqCounter } });
    },

    clearFlashTime: (seq) => {
      set((state) => {
        if (!state.flashTime) return state;
        if (seq !== undefined && state.flashTime.seq !== seq) return state;
        return { flashTime: null };
      });
    },

    resetForAnalysis: () => {
      const video = videoRef.current;
      if (video) {
        video.pause();
        try {
          video.currentTime = 0;
        } catch {
          // Ignore reset errors before media metadata loads
        }
      }
      set({
        currentTime: 0,
        isPlaying: false,
        loopActiveShot: false,
        flashTime: null,
      });
    },
  };
});
