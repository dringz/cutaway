import { AudioSampleSink, type InputAudioTrack, type InputVideoTrack, type VideoSample, VideoSampleSink } from 'mediabunny';
import type { AudioEnvelope, ColorBarcodeBin, SpriteManifest } from '@shared/types';
import { FRAME_HEIGHT, FRAME_WIDTH, type FrameWindows } from './engineWindows';
import { EngineError } from './protocol';

function context(width: number, height: number, read = false) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: read });
  if (!ctx) throw new EngineError('UNSUPPORTED_BROWSER', 'Worker canvas is unavailable.');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

function drawContained(
  frame: VideoSample,
  ctx: OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.min(w / frame.displayWidth, h / frame.displayHeight);
  const width = frame.displayWidth * scale;
  const height = frame.displayHeight * scale;
  frame.draw(ctx, x + (w - width) / 2, y + (h - height) / 2, width, height);
}

export async function createCover(track: InputVideoTrack, duration: number) {
  const sink = new VideoSampleSink(track);
  const target = Math.max(await track.getFirstTimestamp(), Math.min(duration * 0.25, Math.max(0, duration - 0.5)));
  const sample = await sink.getSample(target);
  if (!sample) throw new EngineError('ANALYSIS_FAILED', 'Could not decode the cover frame.');
  try {
    const ctx = context(384, 216);
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, 384, 216);
    drawContained(sample, ctx, 0, 0, 384, 216);
    return {
      cover: await ctx.canvas.convertToBlob({ type: 'image/webp', quality: 0.82 }),
      coverTimestampSec: Math.max(0, sample.timestamp),
    };
  } finally {
    sample.close();
  }
}

// Weight colors by display duration. A long-held VFR frame can span several bins.
class Barcode {
  private readonly sums: Float64Array;
  private filled = 0;

  constructor(private readonly duration: number, private readonly bins: number) {
    this.sums = new Float64Array(bins * 4);
  }

  add(start: number, end: number, r: number, g: number, b: number) {
    const binWidth = this.duration / this.bins;
    const first = Math.max(0, Math.floor(start / binWidth));
    const limit = Math.min(this.bins, Math.ceil(end / binWidth));
    for (let i = first; i < limit; i++) {
      const weight = Math.min(end, (i + 1) * binWidth) - Math.max(start, i * binWidth);
      const offset = i * 4;
      this.sums[offset] += r * weight;
      this.sums[offset + 1] += g * weight;
      this.sums[offset + 2] += b * weight;
      this.sums[offset + 3] += weight;
    }
    this.filled = Math.max(this.filled, limit);
  }

  snapshot(maxBins = this.bins): ColorBarcodeBin[] {
    const stride = Math.max(1, Math.ceil(this.bins / maxBins));
    const result: ColorBarcodeBin[] = [];
    for (let start = 0; start < this.filled; start += stride) {
      const end = Math.min(this.filled, start + stride);
      let r = 0, g = 0, b = 0, weight = 0;
      for (let i = start; i < end; i++) {
        r += this.sums[i * 4];
        g += this.sums[i * 4 + 1];
        b += this.sums[i * 4 + 2];
        weight += this.sums[i * 4 + 3];
      }
      if (!weight) continue;
      r = Math.round(r / weight);
      g = Math.round(g / weight);
      b = Math.round(b / weight);
      result.push({
        r, g, b,
        t: (start + end) * 0.5 / this.bins * this.duration,
        luma: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255,
      });
    }
    return result;
  }
}

export async function analyzeFrames(
  track: InputVideoTrack,
  duration: number,
  expectedFrames: number,
  windows: FrameWindows,
  onProgress: (fraction: number, frames: number, preview: () => ColorBarcodeBin[]) => void,
) {
  const frameTimesSec: number[] = [];
  const barcode = new Barcode(duration, Math.min(320, expectedFrames));
  const intervalSec = Math.max(0.25, duration / 420);
  const frameCount = Math.min(420, Math.ceil(duration / intervalSec));
  const columns = Math.min(20, frameCount);
  const sprite: SpriteManifest = {
    url: '', columns, rows: Math.ceil(frameCount / columns), frameWidth: 192, frameHeight: 108,
    intervalSec, frameCount, fps: 1 / intervalSec,
  };
  const sheet = context(columns * sprite.frameWidth, sprite.rows * sprite.frameHeight);
  sheet.fillStyle = '#0a0a0c';
  sheet.fillRect(0, 0, sheet.canvas.width, sheet.canvas.height);
  let tile = 0;
  const small = context(FRAME_WIDTH, FRAME_HEIGHT, true);

  async function consume(frame: VideoSample, end: number) {
    const start = frameTimesSec.length === 0 ? 0 : Math.max(0, frame.timestamp);
    frameTimesSec.push(start);
    // Draw each thumbnail from the frame actually on screen at its timestamp.
    while (tile < sprite.frameCount && tile * intervalSec < end) {
      const x = tile % columns * sprite.frameWidth;
      const y = Math.floor(tile / columns) * sprite.frameHeight;
      drawContained(frame, sheet, x, y, sprite.frameWidth, sprite.frameHeight);
      tile++;
    }
    frame.draw(small, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
    const rgba = small.getImageData(0, 0, FRAME_WIDTH, FRAME_HEIGHT).data;
    const rgb = new Uint8Array(FRAME_WIDTH * FRAME_HEIGHT * 3);
    let r = 0, g = 0, b = 0;
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i];
      rgb[j + 1] = rgba[i + 1];
      rgb[j + 2] = rgba[i + 2];
      r += rgb[j];
      g += rgb[j + 1];
      b += rgb[j + 2];
    }
    const area = FRAME_WIDTH * FRAME_HEIGHT;
    barcode.add(start, end, r / area, g / area, b / area);
    await windows.append(rgb);
    onProgress(Math.min(1, end / duration), frameTimesSec.length, () => barcode.snapshot(48));
  }

  // One frame of lookahead gives its actual presentation interval, including timestamp gaps.
  let previous: VideoSample | null = null;
  try {
    for await (const frame of new VideoSampleSink(track).samples(0)) {
      const current = previous;
      previous = frame;
      if (current) {
        try {
          if (frame.timestamp > 0 && frame.timestamp > current.timestamp) {
            await consume(current, Math.min(duration, frame.timestamp));
          }
        } finally {
          current.close();
        }
      }
    }
    if (!previous) throw new EngineError('ANALYSIS_FAILED', 'The video track has no decodable frames.');
    await consume(previous, duration);
  } finally {
    previous?.close();
  }
  await windows.finish();
  frameTimesSec.push(duration);
  return { frameTimesSec, barcode: barcode.snapshot(), sheet: sheet.canvas, sprite };
}

export async function analyzeAudio(
  track: InputAudioTrack | null,
  duration: number,
  onProgress: (fraction: number) => void,
): Promise<AudioEnvelope> {
  if (!track) return { hasAudio: false, sampleCount: 0, rms: [], peak: [] };
  const bins = 700;
  const sumOfSquares = new Float64Array(bins);
  const peaks = new Float64Array(bins);
  const counts = new Float64Array(bins);
  let sampleCount = 0;
  for await (const sample of new AudioSampleSink(track).samples(0)) {
    try {
      const pcm = new Float32Array(sample.numberOfFrames * sample.numberOfChannels);
      sample.copyTo(pcm, { format: 'f32', planeIndex: 0 });
      for (let i = 0; i < sample.numberOfFrames; i++) {
        const time = sample.timestamp + i / sample.sampleRate;
        if (time < 0 || time >= duration) continue;
        const bin = Math.min(bins - 1, Math.floor(time * bins / duration));
        let mono = 0;
        for (let c = 0; c < sample.numberOfChannels; c++) mono += pcm[i * sample.numberOfChannels + c];
        mono /= sample.numberOfChannels;
        sumOfSquares[bin] += mono * mono;
        peaks[bin] = Math.max(peaks[bin], Math.abs(mono));
        counts[bin]++;
        sampleCount++;
      }
      onProgress(Math.min(1, (sample.timestamp + sample.duration) / duration));
    } finally {
      sample.close();
    }
  }
  if (!sampleCount) throw new EngineError('ANALYSIS_FAILED', 'The audio track has no decodable samples.');
  const rms = sumOfSquares.map((sum, i) => Math.sqrt(sum / Math.max(1, counts[i])));
  function normalize(values: Float64Array) {
    const max = Math.max(...values) || 1;
    return Array.from(values, (v) => Math.round(v / max * 1000) / 1000);
  }
  return { hasAudio: true, sampleCount, rms: normalize(rms), peak: normalize(peaks) };
}
