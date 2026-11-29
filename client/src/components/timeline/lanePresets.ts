import {
  Activity,
  AudioWaveform,
  Film,
  Layers,
  Palette,
  Radar,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_LANE_HEIGHTS,
  type TimelineLaneKey,
  type TimelinePreset,
} from '@/state/prefsStore';

export const GUTTER_WIDTH = 96;
export const RULER_HEIGHT = 24;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
export const WINDOW_OPTIONS = [5, 10, 15] as const;

export const LANE_ORDER: readonly TimelineLaneKey[] = [
  'structure',
  'shots',
  'pacing',
  'audio',
  'detection',
  'color',
];

export const NAMED_PRESETS: readonly Exclude<TimelinePreset, 'custom'>[] = [
  'overview',
  'pacing',
  'review',
  'all',
];

export interface LaneDefinition {
  key: TimelineLaneKey;
  icon: LucideIcon;
  minHeight: number;
  maxHeight: number;
  defaultHeight: number;
  /** Minimum rendered row height so the gutter icon + label remain legible. */
  minRowHeight: number;
  iconClassName: string;
}

export const LANE_DEFINITIONS: Record<TimelineLaneKey, LaneDefinition> = {
  structure: {
    key: 'structure',
    icon: Layers,
    minHeight: 28,
    maxHeight: 56,
    defaultHeight: DEFAULT_LANE_HEIGHTS.structure,
    minRowHeight: 28,
    iconClassName: 'text-accent',
  },
  shots: {
    key: 'shots',
    icon: Film,
    minHeight: 48,
    maxHeight: 160,
    defaultHeight: DEFAULT_LANE_HEIGHTS.shots,
    minRowHeight: 48,
    iconClassName: 'text-fg-2',
  },
  pacing: {
    key: 'pacing',
    icon: Activity,
    minHeight: 36,
    maxHeight: 140,
    defaultHeight: DEFAULT_LANE_HEIGHTS.pacing,
    minRowHeight: 36,
    iconClassName: 'text-viz-pacing',
  },
  audio: {
    key: 'audio',
    icon: AudioWaveform,
    minHeight: 28,
    maxHeight: 120,
    defaultHeight: DEFAULT_LANE_HEIGHTS.audio,
    minRowHeight: 28,
    iconClassName: 'text-viz-audio',
  },
  detection: {
    key: 'detection',
    icon: Radar,
    minHeight: 36,
    maxHeight: 140,
    defaultHeight: DEFAULT_LANE_HEIGHTS.detection,
    minRowHeight: 36,
    iconClassName: 'text-viz-detect',
  },
  color: {
    key: 'color',
    icon: Palette,
    minHeight: 8,
    maxHeight: 40,
    defaultHeight: DEFAULT_LANE_HEIGHTS.color,
    minRowHeight: 22,
    iconClassName: 'text-fg-2',
  },
};

export function getLaneRowHeight(lane: TimelineLaneKey, rawHeight: number): number {
  const def = LANE_DEFINITIONS[lane];
  const clamped = Math.max(def.minHeight, Math.min(def.maxHeight, Math.round(rawHeight)));
  return Math.max(def.minRowHeight, clamped);
}

/**
 * Reads a CSS custom property value from the element or document root for Canvas 2D rendering.
 * Never embeds hardcoded hex colors.
 */
export function readCssToken(
  el: Element | null,
  tokenName: string,
  fallbackRgb: string,
): string {
  if (typeof window === 'undefined') return fallbackRgb;
  const target = el ?? document.documentElement;
  const value = window.getComputedStyle(target).getPropertyValue(tokenName).trim();
  return value || fallbackRgb;
}

/**
 * Caps effective canvas devicePixelRatio so backing bitmap width stays safely within
 * browser GPU texture limits even at 8x zoom on wide displays.
 */
export function getSafeCanvasDpr(cssWidth: number): number {
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const maxBackingWidth = 16384;
  if (cssWidth <= 0) return rawDpr;
  return Math.max(1, Math.min(rawDpr, maxBackingWidth / cssWidth));
}
