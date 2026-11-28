import type React from 'react';
import type { ShotSegment, SpriteManifest } from '@shared/types';

/**
 * Maps a video timestamp (seconds) to a clamped 0-based sprite frame index.
 */
export function getSpriteFrameIndex(timestampSec: number, sprite: SpriteManifest): number {
  if (!sprite || !Number.isFinite(sprite.frameCount) || sprite.frameCount <= 0) {
    return 0;
  }

  const safeTime = Number.isFinite(timestampSec) ? Math.max(0, timestampSec) : 0;
  const interval =
    Number.isFinite(sprite.intervalSec) && sprite.intervalSec > 0
      ? sprite.intervalSec
      : Number.isFinite(sprite.fps) && sprite.fps > 0
        ? 1 / sprite.fps
        : 0.5;

  const rawIndex = Math.floor(safeTime / interval);
  return Math.max(0, Math.min(sprite.frameCount - 1, rawIndex));
}

/**
 * Computes CSS background properties to render a single frame from the WebP sprite sheet
 * cleanly at any pixel `displayWidth x displayHeight` without distortion or neighbor bleed.
 */
export function getSpriteFrameStyle(
  timestampSec: number,
  sprite: SpriteManifest,
  displayWidth: number,
  displayHeight: number,
): React.CSSProperties {
  if (
    !sprite ||
    !sprite.url ||
    sprite.frameCount <= 0 ||
    sprite.columns <= 0 ||
    sprite.rows <= 0 ||
    !Number.isFinite(displayWidth) ||
    !Number.isFinite(displayHeight) ||
    displayWidth <= 0 ||
    displayHeight <= 0
  ) {
    return {
      backgroundColor: 'var(--color-surface-1)',
    };
  }

  const frameIndex = getSpriteFrameIndex(timestampSec, sprite);
  const col = frameIndex % sprite.columns;
  const row = Math.min(sprite.rows - 1, Math.floor(frameIndex / sprite.columns));

  const naturalW =
    Number.isFinite(sprite.frameWidth) && sprite.frameWidth > 0 ? sprite.frameWidth : displayWidth;
  const naturalH =
    Number.isFinite(sprite.frameHeight) && sprite.frameHeight > 0
      ? sprite.frameHeight
      : displayHeight;

  // Cover-fit scaling preserves the natural aspect ratio and ensures the painted
  // box stays strictly within the single target cell (never bleeding adjacent frames).
  const scale = Math.max(displayWidth / naturalW, displayHeight / naturalH);
  const cellW = naturalW * scale;
  const cellH = naturalH * scale;

  const sheetW = sprite.columns * cellW;
  const sheetH = sprite.rows * cellH;

  const offsetX = (displayWidth - cellW) / 2;
  const offsetY = (displayHeight - cellH) / 2;

  const posX = -(col * cellW) + offsetX;
  const posY = -(row * cellH) + offsetY;

  return {
    backgroundImage: `url(${sprite.url})`,
    backgroundSize: `${sheetW.toFixed(2)}px ${sheetH.toFixed(2)}px`,
    backgroundPosition: `${posX.toFixed(2)}px ${posY.toFixed(2)}px`,
    backgroundRepeat: 'no-repeat',
    backgroundColor: 'var(--color-app)',
  };
}

/**
 * Percentage-based CSS background properties for responsive containers whose aspect ratio
 * matches the sprite frame aspect ratio (e.g., 16:9 storyboard cards).
 */
export function getSpriteFrameResponsiveStyle(
  timestampSec: number,
  sprite: SpriteManifest,
): React.CSSProperties {
  if (
    !sprite ||
    !sprite.url ||
    sprite.frameCount <= 0 ||
    sprite.columns <= 0 ||
    sprite.rows <= 0
  ) {
    return {
      backgroundColor: 'var(--color-surface-1)',
    };
  }

  const frameIndex = getSpriteFrameIndex(timestampSec, sprite);
  const col = frameIndex % sprite.columns;
  const row = Math.min(sprite.rows - 1, Math.floor(frameIndex / sprite.columns));

  const xPercent = sprite.columns > 1 ? (col / (sprite.columns - 1)) * 100 : 0;
  const yPercent = sprite.rows > 1 ? (row / (sprite.rows - 1)) * 100 : 0;

  return {
    backgroundImage: `url(${sprite.url})`,
    backgroundSize: `${sprite.columns * 100}% ${sprite.rows * 100}%`,
    backgroundPosition: `${xPercent.toFixed(4)}% ${yPercent.toFixed(4)}%`,
    backgroundRepeat: 'no-repeat',
    backgroundColor: 'var(--color-app)',
  };
}

/**
 * Returns sample timestamps inside a shot for visual preview.
 * - Default `count = 3`: `[start + 12%, mid, end - 12%]` clamped inside `[shot.startSec, shot.endSec]`.
 * - Arbitrary `count`: `count` evenly spaced timestamps inside the shot.
 */
export function getShotSampleTimestamps(shot: ShotSegment, count = 3): number[] {
  const start = Number.isFinite(shot.startSec) ? Math.max(0, shot.startSec) : 0;
  const end = Number.isFinite(shot.endSec) ? Math.max(start, shot.endSec) : start;
  const dur = Math.max(0, end - start);

  const clamp = (t: number) => Math.max(start, Math.min(end, t));
  const safeCount = Number.isFinite(count) ? Math.max(1, Math.round(count)) : 3;

  if (safeCount === 1) {
    return [clamp(start + dur * 0.5)];
  }

  if (safeCount === 3) {
    return [
      clamp(start + dur * 0.12),
      clamp(start + dur * 0.5),
      clamp(start + dur * 0.88),
    ];
  }

  const result: number[] = new Array(safeCount);
  for (let i = 0; i < safeCount; i += 1) {
    const ratio = (i + 0.5) / safeCount;
    result[i] = clamp(start + dur * ratio);
  }
  return result;
}
