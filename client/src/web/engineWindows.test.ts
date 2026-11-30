import { describe, expect, it } from 'vitest';
import { FRAME_HEIGHT, FRAME_WIDTH, FrameWindows } from './engineWindows';

describe('streamed TransNetV2 windows', () => {
  it.each([1, 49, 50, 51, 74, 75, 76, 99, 100, 101, 150, 151])(
    'replicates desktop padding and selects each center prediction once for %i frames',
    async (count) => {
      const bytes = FRAME_WIDTH * FRAME_HEIGHT * 3;
      let windowStart = 0;
      const windows = new FrameWindows(async (pixels) => {
        for (let i = 0; i < 100; i++) {
          const clamped = Math.max(0, Math.min(count - 1, windowStart + i - 25));
          expect(pixels[i * bytes]).toBe(clamped);
          expect(pixels[(i + 1) * bytes - 1]).toBe(clamped);
        }
        windowStart += 50;
        return Float32Array.from({ length: 50 }, (_, i) => pixels[(i + 25) * bytes]);
      });
      for (let index = 0; index < count; index++) await windows.append(new Uint8Array(bytes).fill(index));
      await windows.finish();
      expect(windows.predictions).toEqual(Array.from({ length: count }, (_, i) => i));
      expect(windowStart).toBe(Math.ceil(count / 50) * 50);
    },
  );
});
