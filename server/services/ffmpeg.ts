import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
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

export interface VideoProbeResult {
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  totalFramesEstimate: number;
  hasAudio: boolean;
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

let cachedFfmpegAvailable: boolean | null = null;

function runProcess(
  command: string,
  args: string[],
): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });
    child.on('error', (err) => {
      reject(err);
    });
    child.on('close', (code) => {
      resolve({
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        code: code ?? 1,
      });
    });
  });
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  if (cachedFfmpegAvailable === true) {
    return true;
  }
  try {
    const [ff, fp] = await Promise.all([
      runProcess('ffmpeg', ['-version']),
      runProcess('ffprobe', ['-version']),
    ]);
    cachedFfmpegAvailable = ff.code === 0 && fp.code === 0;
    return cachedFfmpegAvailable;
  } catch {
    cachedFfmpegAvailable = false;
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

export async function probeVideo(filePath: string): Promise<VideoProbeResult> {
  const result = await runProcess('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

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

export async function extractLowResFramesAndBarcode(
  filePath: string,
  durationSec: number,
  barcodeBins = 320,
  onProgress?: (progress: number) => void,
  totalFramesEstimate?: number,
): Promise<LowResExtractionResult> {
  const expectedFrames = Math.max(1, totalFramesEstimate ?? Math.round(durationSec * 30));

  const chunks = await new Promise<Buffer[]>((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-i',
        filePath,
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

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let bytesRead = 0;
    let lastReportedPct = -1;

    child.stdout.on('data', (chunk: Buffer) => {
      outChunks.push(chunk);
      bytesRead += chunk.length;
      if (onProgress) {
        const framesRead = Math.floor(bytesRead / TRANSNET_FRAME_BYTES);
        const pct = Math.min(99, Math.floor((framesRead / expectedFrames) * 100));
        if (pct !== lastReportedPct) {
          lastReportedPct = pct;
          onProgress(pct / 100);
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      errChunks.push(chunk);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        const errMsg = Buffer.concat(errChunks).toString('utf8').trim();
        reject(new Error(`ffmpeg frame decode failed (exit ${code}): ${errMsg}`));
        return;
      }
      resolve(outChunks);
    });
  });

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

  // Compute color & luminance barcode in the same decoded buffer (zero extra decoding)
  const barcode: ColorBarcodeBin[] = [];
  if (totalFrames > 0) {
    const binCount = Math.max(1, Math.min(barcodeBins, totalFrames));
    const safeDuration = durationSec > 0 ? durationSec : totalFrames / 30;

    for (let b = 0; b < binCount; b += 1) {
      const startFrame = Math.floor((b * totalFrames) / binCount);
      const endFrame = Math.max(
        startFrame + 1,
        Math.min(totalFrames, Math.floor(((b + 1) * totalFrames) / binCount)),
      );

      let binRSum = 0;
      let binGSum = 0;
      let binBSum = 0;
      const frameCountInBin = endFrame - startFrame;

      for (let f = startFrame; f < endFrame; f += 1) {
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        const base = f * TRANSNET_FRAME_BYTES;
        const end = base + TRANSNET_FRAME_BYTES;
        for (let p = base; p < end; p += 3) {
          rSum += framesBuffer[p];
          gSum += framesBuffer[p + 1];
          bSum += framesBuffer[p + 2];
        }
        binRSum += rSum / TRANSNET_PIXELS;
        binGSum += gSum / TRANSNET_PIXELS;
        binBSum += bSum / TRANSNET_PIXELS;
      }

      const r = Math.round(binRSum / frameCountInBin);
      const g = Math.round(binGSum / frameCountInBin);
      const bVal = Math.round(binBSum / frameCountInBin);
      const luma = Math.round(((0.2126 * r + 0.7152 * g + 0.0722 * bVal) / 255) * 1000) / 1000;
      const t = Math.round((((b + 0.5) / binCount) * safeDuration) * 1000) / 1000;

      barcode.push({ t, r, g, b: bVal, luma });
    }
  }

  onProgress?.(1);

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
): Promise<AudioEnvelope> {
  if (!hasAudio || durationSec <= 0) {
    return {
      hasAudio: false,
      sampleCount: 0,
      rms: [],
      peak: [],
    };
  }

  const result = await runProcess('ffmpeg', [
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
  ]);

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

export async function generateSpriteSheet(
  filePath: string,
  durationSec: number,
  outputPath: string,
  coverPath: string,
  analysisId = '',
): Promise<SpriteGenerationResult> {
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

  const spriteResult = await runProcess('ffmpeg', [
    '-i',
    filePath,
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
  ]);

  if (spriteResult.code !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`ffmpeg sprite generation failed (exit ${spriteResult.code}): ${spriteResult.stderr.trim()}`);
  }

  const coverTimestampSec = Math.min(safeDuration * 0.25, Math.max(0, safeDuration - 0.5));
  const extractCover = async (ts: number) =>
    runProcess('ffmpeg', [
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
    ]);

  let coverResult = await extractCover(coverTimestampSec);
  if (coverResult.code !== 0 || !fs.existsSync(coverPath) || fs.statSync(coverPath).size === 0) {
    coverResult = await extractCover(0);
    if (coverResult.code !== 0 || !fs.existsSync(coverPath)) {
      throw new Error(`ffmpeg cover generation failed (exit ${coverResult.code}): ${coverResult.stderr.trim()}`);
    }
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
    coverTimestampSec: Math.round(coverTimestampSec * 1000) / 1000,
  };
}

export async function extractSingleFrame(
  filePath: string,
  timestampSec: number,
  outPath: string,
): Promise<string> {
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  const safeTs = Math.max(0, Number.isFinite(timestampSec) ? timestampSec : 0);

  const runExtract = (ts: number) =>
    runProcess('ffmpeg', [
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
    ]);

  let res = await runExtract(safeTs);
  if (res.code !== 0 || !fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    res = await runExtract(Math.max(0, safeTs - 0.5));
    if (res.code !== 0 || !fs.existsSync(outPath)) {
      throw new Error(`ffmpeg single frame extract failed (exit ${res.code}): ${res.stderr.trim()}`);
    }
  }

  return outPath;
}
