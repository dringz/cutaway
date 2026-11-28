import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { AudioEnvelope, ColorBarcodeBin, SpriteManifest } from '../../shared/types.js';

export const TRANSNET_WIDTH = 48;
export const TRANSNET_HEIGHT = 27;
export const TRANSNET_CHANNELS = 3;
export const TRANSNET_FRAME_BYTES = TRANSNET_WIDTH * TRANSNET_HEIGHT * TRANSNET_CHANNELS; // 3888
const TRANSNET_PIXELS = TRANSNET_WIDTH * TRANSNET_HEIGHT; // 1296

const SPRITE_MAX_FRAMES = 420;
const SPRITE_COLUMNS = 20;
const SPRITE_FRAME_WIDTH = 192;
const SPRITE_FRAME_HEIGHT = 108;

const PREVIEW_BARCODE_MAX_BINS = 160;
const STREAM_BARCODE_PREVIEW_BINS = 72;

export interface VideoProbeResult {
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  totalFramesEstimate: number;
  hasAudio: boolean;
}

export interface LowResDecodeProgress {
  framesProcessed: number;
  progress: number;
  barcode: ColorBarcodeBin[];
}

export interface LowResExtractionResult {
  framesBuffer: Uint8Array;
  totalFrames: number;
  barcode: ColorBarcodeBin[];
}

export interface SpriteGenerationResult {
  sprite: SpriteManifest;
  coverTimestampSec: number;
}

let cachedFfmpegAvailableKey: string | null = null;
let cachedFfmpegAvailable = false;
let cachedBundledFfmpeg: string | null | undefined;
let cachedBundledFfprobe: string | null | undefined;
const requireFromFfmpeg = createRequire(import.meta.url);

function normalizeAsarPath(binPath: string): string {
  return binPath.replace(/\.asar(?=[/\\]|$)/i, '.asar.unpacked');
}

function getBundledFfmpegFallback(): string | null {
  if (cachedBundledFfmpeg !== undefined) return cachedBundledFfmpeg;
  try {
    const raw = requireFromFfmpeg('ffmpeg-static') as string | null;
    if (typeof raw === 'string' && raw.length > 0) {
      const normalized = normalizeAsarPath(raw);
      if (fs.existsSync(normalized)) {
        cachedBundledFfmpeg = normalized;
        return cachedBundledFfmpeg;
      }
    }
  } catch {
    // Optional dependency not installed
  }
  cachedBundledFfmpeg = null;
  return null;
}

function getBundledFfprobeFallback(): string | null {
  if (cachedBundledFfprobe !== undefined) return cachedBundledFfprobe;
  try {
    const mod = requireFromFfmpeg('ffprobe-static') as { path?: string } | null;
    const raw = mod?.path;
    if (typeof raw === 'string' && raw.length > 0) {
      const normalized = normalizeAsarPath(raw);
      if (fs.existsSync(normalized)) {
        cachedBundledFfprobe = normalized;
        return cachedBundledFfprobe;
      }
    }
  } catch {
    // Optional dependency not installed
  }
  cachedBundledFfprobe = null;
  return null;
}

export function resolveFfmpegBin(): string {
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) return normalizeAsarPath(envPath);
  return getBundledFfmpegFallback() ?? 'ffmpeg';
}

export function resolveFfprobeBin(): string {
  const envPath = process.env.FFPROBE_PATH?.trim();
  if (envPath) return normalizeAsarPath(envPath);
  return getBundledFfprobeFallback() ?? 'ffprobe';
}

function getFfmpegThreadCount(): string {
  const cpuCount = os.cpus().length || 2;
  return String(Math.max(1, Math.min(4, Math.floor(cpuCount / 2))));
}

function lowerChildPriority(pid?: number): void {
  if (!pid) return;
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Best-effort: ignore unsupported platforms or permissions
  }
}

export function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === 'AbortError') {
    return reason;
  }
  const err = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'Operation aborted');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === 'AbortError' || (err as NodeJS.ErrnoException).code === 'ABORT_ERR';
}

function runProcess(
  command: string,
  args: string[],
  signal?: AbortSignal,
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    lowerChildPriority(child.pid);

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let aborted = false;
    let killTimer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (aborted || settled) return;
      aborted = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore if already exited
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
        if (!settled) {
          settled = true;
          cleanup();
          reject(createAbortError(signal?.reason));
        }
      }, 1000);
      killTimer.unref?.();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (!aborted) {
        stdoutChunks.push(chunk);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (!aborted) {
        stderrChunks.push(chunk);
      }
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(aborted ? createAbortError(signal?.reason) : err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted || signal?.aborted) {
        reject(createAbortError(signal?.reason));
        return;
      }
      resolve({
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        code: code ?? 1,
      });
    });
  });
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  const ffmpegBin = resolveFfmpegBin();
  const ffprobeBin = resolveFfprobeBin();
  const cacheKey = `${ffmpegBin}|${ffprobeBin}`;
  if (cachedFfmpegAvailableKey === cacheKey && cachedFfmpegAvailable) {
    return true;
  }
  try {
    const [ff, fp] = await Promise.all([
      runProcess(ffmpegBin, ['-version']),
      runProcess(ffprobeBin, ['-version']),
    ]);
    cachedFfmpegAvailable = ff.code === 0 && fp.code === 0;
    cachedFfmpegAvailableKey = cacheKey;
    return cachedFfmpegAvailable;
  } catch {
    cachedFfmpegAvailable = false;
    cachedFfmpegAvailableKey = cacheKey;
    return false;
  }
}

function parseFrameRate(rate?: string): number | null {
  if (!rate || rate === '0/0') return null;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
      const value = num / den;
      if (value > 0.5 && value <= 240) {
        return value;
      }
    }
    return null;
  }
  const value = Number(rate);
  if (Number.isFinite(value) && value > 0.5 && value <= 240) {
    return value;
  }
  return null;
}

interface FfprobeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  nb_frames?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
  };
}

export async function probeVideo(filePath: string, signal?: AbortSignal): Promise<VideoProbeResult> {
  const result = await runProcess(
    resolveFfprobeBin(),
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    signal,
  );

  if (result.code !== 0) {
    throw new Error(`ffprobe failed (exit ${result.code}): ${result.stderr.trim()}`);
  }

  const parsed = JSON.parse(result.stdout.toString('utf8')) as FfprobeOutput;
  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');

  if (!videoStream) {
    throw new Error('No video stream found in file');
  }

  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const fps =
    parseFrameRate(videoStream.avg_frame_rate) ??
    parseFrameRate(videoStream.r_frame_rate) ??
    30;

  const width = Number(videoStream.width) || 0;
  const height = Number(videoStream.height) || 0;

  const formatDuration = Number(parsed.format?.duration);
  const streamDuration = Number(videoStream.duration);
  const nbFrames = Number(videoStream.nb_frames);

  let durationSec = 0;
  if (Number.isFinite(formatDuration) && formatDuration > 0) {
    durationSec = formatDuration;
  } else if (Number.isFinite(streamDuration) && streamDuration > 0) {
    durationSec = streamDuration;
  } else if (Number.isFinite(nbFrames) && nbFrames > 0) {
    durationSec = nbFrames / fps;
  }

  const totalFramesEstimate =
    Number.isFinite(nbFrames) && nbFrames > 0
      ? Math.round(nbFrames)
      : Math.max(1, Math.round(durationSec * fps));

  return {
    durationSec,
    fps,
    width,
    height,
    totalFramesEstimate,
    hasAudio,
  };
}

function buildBarcodeFromFrameMeans(
  frameR: number[],
  frameG: number[],
  frameB: number[],
  frameCount: number,
  targetBins: number,
  durationSec: number,
): ColorBarcodeBin[] {
  if (frameCount <= 0) return [];

  const binCount = Math.max(1, Math.min(targetBins, frameCount));
  const safeDuration = durationSec > 0 ? durationSec : frameCount / 30;
  const barcode: ColorBarcodeBin[] = new Array(binCount);

  for (let b = 0; b < binCount; b += 1) {
    const startFrame = Math.floor((b * frameCount) / binCount);
    const endFrame = Math.max(
      startFrame + 1,
      Math.min(frameCount, Math.floor(((b + 1) * frameCount) / binCount)),
    );

    let binRSum = 0;
    let binGSum = 0;
    let binBSum = 0;
    const count = endFrame - startFrame;

    for (let f = startFrame; f < endFrame; f += 1) {
      binRSum += frameR[f];
      binGSum += frameG[f];
      binBSum += frameB[f];
    }

    const r = Math.round(binRSum / count);
    const g = Math.round(binGSum / count);
    const bVal = Math.round(binBSum / count);
    const luma = Math.round(((0.2126 * r + 0.7152 * g + 0.0722 * bVal) / 255) * 1000) / 1000;
    const t = Math.round((((b + 0.5) / binCount) * safeDuration) * 1000) / 1000;

    barcode[b] = { t, r, g, b: bVal, luma };
  }

  return barcode;
}

function buildStreamingPreviewBarcode(
  frameR: number[],
  frameG: number[],
  frameB: number[],
  framesProcessed: number,
  expectedFrames: number,
  durationSec: number,
  maxBins = STREAM_BARCODE_PREVIEW_BINS,
): ColorBarcodeBin[] {
  if (framesProcessed <= 0) return [];
  const clampedMax = Math.max(1, Math.min(PREVIEW_BARCODE_MAX_BINS, maxBins));
  const denomFrames = Math.max(expectedFrames, framesProcessed, 1);
  const ratio = Math.min(1, framesProcessed / denomFrames);
  const targetBins = Math.max(1, Math.min(clampedMax, Math.ceil(ratio * clampedMax)));
  const safeTotalDuration = durationSec > 0 ? durationSec : denomFrames / 30;
  const coveredDuration = safeTotalDuration * ratio;

  return buildBarcodeFromFrameMeans(
    frameR,
    frameG,
    frameB,
    framesProcessed,
    targetBins,
    coveredDuration,
  );
}

export async function extractLowResFramesAndBarcode(
  filePath: string,
  durationSec: number,
  barcodeBins = 320,
  onProgress?: (update: LowResDecodeProgress) => void,
  totalFramesEstimate?: number,
  signal?: AbortSignal,
): Promise<LowResExtractionResult> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  const expectedFrames = Math.max(1, totalFramesEstimate ?? Math.round(durationSec * 30));

  const frameR: number[] = [];
  const frameG: number[] = [];
  const frameB: number[] = [];

  const threads = getFfmpegThreadCount();
  const chunks = await new Promise<Buffer[]>((resolve, reject) => {
    const child = spawn(
      resolveFfmpegBin(),
      [
        '-threads',
        threads,
        '-i',
        filePath,
        '-threads',
        threads,
        '-vf',
        `scale=${TRANSNET_WIDTH}:${TRANSNET_HEIGHT}`,
        '-pix_fmt',
        'rgb24',
        '-f',
        'rawvideo',
        '-v',
        'error',
        'pipe:1',
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    lowerChildPriority(child.pid);

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const partialFrame = Buffer.allocUnsafe(TRANSNET_FRAME_BYTES);
    let partialLen = 0;
    let lastReportedPct = -1;
    let lastReportTime = 0;
    let settled = false;
    let aborted = false;
    let killTimer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (aborted || settled) return;
      aborted = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
        if (!settled) {
          settled = true;
          cleanup();
          reject(createAbortError(signal?.reason));
        }
      }, 1000);
      killTimer.unref?.();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const consumeFrame = (buf: Buffer, offset: number) => {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      const end = offset + TRANSNET_FRAME_BYTES;
      for (let p = offset; p < end; p += 3) {
        rSum += buf[p];
        gSum += buf[p + 1];
        bSum += buf[p + 2];
      }
      frameR.push(rSum / TRANSNET_PIXELS);
      frameG.push(gSum / TRANSNET_PIXELS);
      frameB.push(bSum / TRANSNET_PIXELS);
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (aborted) return;
      outChunks.push(chunk);

      // Incrementally compute per-frame RGB means while streaming stdout
      let cursor = 0;
      if (partialLen > 0) {
        const needed = TRANSNET_FRAME_BYTES - partialLen;
        const toCopy = Math.min(needed, chunk.length);
        chunk.copy(partialFrame, partialLen, 0, toCopy);
        partialLen += toCopy;
        cursor += toCopy;
        if (partialLen === TRANSNET_FRAME_BYTES) {
          consumeFrame(partialFrame, 0);
          partialLen = 0;
        }
      }

      while (cursor + TRANSNET_FRAME_BYTES <= chunk.length) {
        consumeFrame(chunk, cursor);
        cursor += TRANSNET_FRAME_BYTES;
      }

      if (cursor < chunk.length) {
        const rem = chunk.length - cursor;
        chunk.copy(partialFrame, 0, cursor, chunk.length);
        partialLen = rem;
      }

      if (onProgress && frameR.length > 0) {
        const framesProcessed = frameR.length;
        const pct = Math.min(99, Math.floor((framesProcessed / expectedFrames) * 100));
        const now = Date.now();
        if (pct !== lastReportedPct && (now - lastReportTime >= 120 || lastReportedPct < 0)) {
          lastReportedPct = pct;
          lastReportTime = now;
          onProgress({
            framesProcessed,
            progress: pct / 100,
            barcode: buildStreamingPreviewBarcode(
              frameR,
              frameG,
              frameB,
              framesProcessed,
              expectedFrames,
              durationSec,
            ),
          });
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (!aborted) {
        errChunks.push(chunk);
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(aborted ? createAbortError(signal?.reason) : err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted || signal?.aborted) {
        reject(createAbortError(signal?.reason));
        return;
      }
      if (code !== 0) {
        const errMsg = Buffer.concat(errChunks).toString('utf8').trim();
        reject(new Error(`ffmpeg frame decode failed (exit ${code}): ${errMsg}`));
        return;
      }
      resolve(outChunks);
    });
  });

  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  let totalBytes = 0;
  for (const chunk of chunks) {
    totalBytes += chunk.length;
  }

  const totalFrames = Math.floor(totalBytes / TRANSNET_FRAME_BYTES);
  const usableBytes = totalFrames * TRANSNET_FRAME_BYTES;
  const framesBuffer = new Uint8Array(usableBytes);

  let offset = 0;
  for (const chunk of chunks) {
    const remaining = usableBytes - offset;
    if (remaining <= 0) break;
    const toCopy = Math.min(chunk.length, remaining);
    framesBuffer.set(chunk.subarray(0, toCopy), offset);
    offset += toCopy;
  }

  const barcode = buildBarcodeFromFrameMeans(
    frameR,
    frameG,
    frameB,
    totalFrames,
    barcodeBins,
    durationSec,
  );

  onProgress?.({
    framesProcessed: totalFrames,
    progress: 1,
    barcode: buildBarcodeFromFrameMeans(
      frameR,
      frameG,
      frameB,
      totalFrames,
      Math.min(STREAM_BARCODE_PREVIEW_BINS, PREVIEW_BARCODE_MAX_BINS),
      durationSec,
    ),
  });

  return {
    framesBuffer,
    totalFrames,
    barcode,
  };
}

export async function extractAudioEnvelope(
  filePath: string,
  durationSec: number,
  hasAudio: boolean,
  bins = 700,
  signal?: AbortSignal,
): Promise<AudioEnvelope> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  if (!hasAudio || durationSec <= 0) {
    return {
      hasAudio: false,
      sampleCount: 0,
      rms: [],
      peak: [],
    };
  }

  const result = await runProcess(
    resolveFfmpegBin(),
    [
      '-threads',
      getFfmpegThreadCount(),
      '-i',
      filePath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '8000',
      '-f',
      'f32le',
      '-v',
      'error',
      'pipe:1',
    ],
    signal,
  );

  if (result.code !== 0) {
    return {
      hasAudio: false,
      sampleCount: 0,
      rms: [],
      peak: [],
    };
  }

  const sampleCount = Math.floor(result.stdout.byteLength / 4);
  if (sampleCount === 0) {
    return {
      hasAudio: false,
      sampleCount: 0,
      rms: [],
      peak: [],
    };
  }

  // Copy into aligned buffer for Float32Array safety
  const alignedBuf = Buffer.allocUnsafe(sampleCount * 4);
  result.stdout.copy(alignedBuf, 0, 0, sampleCount * 4);
  const samples = new Float32Array(alignedBuf.buffer, alignedBuf.byteOffset, sampleCount);

  const binCount = Math.max(1, Math.min(bins, sampleCount));
  const rawRms = new Float64Array(binCount);
  const rawPeak = new Float64Array(binCount);
  let maxRms = 0;
  let maxPeak = 0;

  for (let b = 0; b < binCount; b += 1) {
    const start = Math.floor((b * sampleCount) / binCount);
    const end = Math.max(start + 1, Math.min(sampleCount, Math.floor(((b + 1) * sampleCount) / binCount)));

    let sumSq = 0;
    let peak = 0;
    for (let i = start; i < end; i += 1) {
      const s = samples[i];
      if (!Number.isFinite(s)) continue;
      const abs = Math.abs(s);
      sumSq += s * s;
      if (abs > peak) peak = abs;
    }

    const rms = Math.sqrt(sumSq / (end - start));
    rawRms[b] = rms;
    rawPeak[b] = peak;
    if (rms > maxRms) maxRms = rms;
    if (peak > maxPeak) maxPeak = peak;
  }

  const rmsNorm = maxRms > 0 ? maxRms : 1;
  const peakNorm = maxPeak > 0 ? maxPeak : 1;
  const rms: number[] = new Array(binCount);
  const peak: number[] = new Array(binCount);

  for (let b = 0; b < binCount; b += 1) {
    rms[b] = Math.round((rawRms[b] / rmsNorm) * 1000) / 1000;
    peak[b] = Math.round((rawPeak[b] / peakNorm) * 1000) / 1000;
  }

  return {
    hasAudio: true,
    sampleCount,
    rms,
    peak,
  };
}

export async function extractCoverImage(
  filePath: string,
  durationSec: number,
  coverPath: string,
  signal?: AbortSignal,
): Promise<number> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
  await fsp.mkdir(path.dirname(coverPath), { recursive: true });

  const safeDuration = Math.max(0.1, durationSec);
  const coverTimestampSec = Math.min(safeDuration * 0.25, Math.max(0, safeDuration - 0.5));

  const extractCover = async (ts: number) =>
    runProcess(
      resolveFfmpegBin(),
      [
        '-ss',
        ts.toFixed(3),
        '-i',
        filePath,
        '-frames:v',
        '1',
        '-vf',
        'scale=384:216:force_original_aspect_ratio=decrease,pad=384:216:(ow-iw)/2:(oh-ih)/2:color=#0a0a0c',
        '-c:v',
        'libwebp',
        '-quality',
        '82',
        '-v',
        'error',
        '-y',
        coverPath,
      ],
      signal,
    );

  let coverResult = await extractCover(coverTimestampSec);
  if (coverResult.code !== 0 || !fs.existsSync(coverPath) || fs.statSync(coverPath).size === 0) {
    coverResult = await extractCover(0);
    if (coverResult.code !== 0 || !fs.existsSync(coverPath)) {
      throw new Error(`ffmpeg cover generation failed (exit ${coverResult.code}): ${coverResult.stderr.trim()}`);
    }
  }

  return Math.round(coverTimestampSec * 1000) / 1000;
}

export async function generateSpriteSheet(
  filePath: string,
  durationSec: number,
  outputPath: string,
  coverPath: string,
  analysisId = '',
  signal?: AbortSignal,
  existingCoverTimestampSec?: number,
): Promise<SpriteGenerationResult> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  await fsp.mkdir(path.dirname(coverPath), { recursive: true });

  const safeDuration = Math.max(0.1, durationSec);
  const intervalSec = Math.max(0.25, safeDuration / SPRITE_MAX_FRAMES);
  const spriteFps = 1 / intervalSec;
  const frameCount = Math.max(1, Math.min(SPRITE_MAX_FRAMES, Math.ceil(safeDuration / intervalSec)));
  const columns = SPRITE_COLUMNS;
  const rows = Math.max(1, Math.ceil(frameCount / columns));

  const filterGraph = [
    `fps=${spriteFps.toFixed(6)}:start_time=0:round=near`,
    `scale=${SPRITE_FRAME_WIDTH}:${SPRITE_FRAME_HEIGHT}:force_original_aspect_ratio=decrease`,
    `pad=${SPRITE_FRAME_WIDTH}:${SPRITE_FRAME_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=#0a0a0c`,
    `tile=${columns}x${rows}`,
  ].join(',');

  const threads = getFfmpegThreadCount();
  const spriteResult = await runProcess(
    resolveFfmpegBin(),
    [
      '-threads',
      threads,
      '-i',
      filePath,
      '-threads',
      threads,
      '-vf',
      filterGraph,
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      '72',
      '-v',
      'error',
      '-y',
      outputPath,
    ],
    signal,
  );

  if (spriteResult.code !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`ffmpeg sprite generation failed (exit ${spriteResult.code}): ${spriteResult.stderr.trim()}`);
  }

  let coverTimestampSec: number;
  if (
    existingCoverTimestampSec !== undefined &&
    fs.existsSync(coverPath) &&
    fs.statSync(coverPath).size > 0
  ) {
    coverTimestampSec = existingCoverTimestampSec;
  } else {
    coverTimestampSec = await extractCoverImage(filePath, durationSec, coverPath, signal);
  }

  const sprite: SpriteManifest = {
    url: analysisId ? `/api/analyses/${analysisId}/sprite` : '',
    columns,
    rows,
    frameWidth: SPRITE_FRAME_WIDTH,
    frameHeight: SPRITE_FRAME_HEIGHT,
    frameCount,
    intervalSec: Math.round(intervalSec * 10000) / 10000,
    fps: Math.round(spriteFps * 10000) / 10000,
  };

  return {
    sprite,
    coverTimestampSec,
  };
}

export async function extractSingleFrame(
  filePath: string,
  timestampSec: number,
  outPath: string,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }

  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  const safeTs = Math.max(0, Number.isFinite(timestampSec) ? timestampSec : 0);

  const runExtract = (ts: number) =>
    runProcess(
      resolveFfmpegBin(),
      [
        '-ss',
        ts.toFixed(3),
        '-i',
        filePath,
        '-frames:v',
        '1',
        '-vf',
        'scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=#0a0a0c',
        '-c:v',
        'libwebp',
        '-quality',
        '80',
        '-v',
        'error',
        '-y',
        outPath,
      ],
      signal,
    );

  let res = await runExtract(safeTs);
  if (res.code !== 0 || !fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    res = await runExtract(Math.max(0, safeTs - 0.5));
    if (res.code !== 0 || !fs.existsSync(outPath)) {
      throw new Error(`ffmpeg single frame extract failed (exit ${res.code}): ${res.stderr.trim()}`);
    }
  }

  return outPath;
}
