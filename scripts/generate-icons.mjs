import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const sourcePngPath = path.join(projectRoot, 'build', 'icon.png');
const targetIcoPath = path.join(projectRoot, 'build', 'icon.ico');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ICO_SIZES = [256, 128, 64, 48, 32, 16];

function readPngDimensions(pngBuffer) {
  if (pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG buffer');
  }
  return {
    width: pngBuffer.readUInt32BE(16),
    height: pngBuffer.readUInt32BE(20),
  };
}

function resolveFfmpegPath() {
  try {
    const require = createRequire(import.meta.url);
    const bundled = require('ffmpeg-static');
    if (typeof bundled === 'string' && fs.existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // Fallback below
  }
  return null;
}

function resizePngWithFfmpeg(ffmpegPath, inputPath, size) {
  const output = execFileSync(
    ffmpegPath,
    [
      '-v',
      'error',
      '-i',
      inputPath,
      '-vf',
      `scale=${size}:${size}:flags=lanczos`,
      '-frames:v',
      '1',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      'pipe:1',
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  readPngDimensions(output);
  return output;
}

function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirSize = headerSize + entries.length * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: 1 = ICO
  header.writeUInt16LE(entries.length, 4); // Image count

  const dirBuffers = [];
  let offset = dirSize;

  for (const entry of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(entry.width >= 256 ? 0 : entry.width, 0);
    dir.writeUInt8(entry.height >= 256 ? 0 : entry.height, 1);
    dir.writeUInt8(0, 2); // Color palette count (0 = no palette)
    dir.writeUInt8(0, 3); // Reserved
    dir.writeUInt16LE(1, 4); // Color planes
    dir.writeUInt16LE(32, 6); // Bits per pixel (32-bit RGBA)
    dir.writeUInt32LE(entry.data.length, 8); // Image data size
    dir.writeUInt32LE(offset, 12); // Offset from beginning of file
    dirBuffers.push(dir);
    offset += entry.data.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((entry) => entry.data)]);
}

function main() {
  if (!fs.existsSync(sourcePngPath)) {
    throw new Error(`Source icon not found at ${sourcePngPath}`);
  }

  const sourcePng = fs.readFileSync(sourcePngPath);
  const sourceDims = readPngDimensions(sourcePng);

  const entries = [];
  const ffmpegPath = resolveFfmpegPath();

  if (ffmpegPath) {
    try {
      for (const size of ICO_SIZES) {
        const resized = resizePngWithFfmpeg(ffmpegPath, sourcePngPath, size);
        entries.push({ width: size, height: size, data: resized });
      }
    } catch (err) {
      console.warn('[icons] ffmpeg multi-size resize failed, falling back to direct PNG-in-ICO:', err);
      entries.length = 0;
    }
  }

  if (entries.length === 0) {
    // Fallback: embed source PNG directly in a Vista/Win10/Win11-compatible PNG-in-ICO container
    entries.push({
      width: Math.min(256, sourceDims.width),
      height: Math.min(256, sourceDims.height),
      data: sourcePng,
    });
  }

  const icoBuffer = buildIcoBuffer(entries);
  fs.mkdirSync(path.dirname(targetIcoPath), { recursive: true });
  fs.writeFileSync(targetIcoPath, icoBuffer);

  const sizesLabel = entries.map((e) => `${e.width}x${e.height}`).join(', ');
  console.log(
    `[icons] Generated ${path.relative(projectRoot, targetIcoPath)} (${icoBuffer.length} bytes, sizes: ${sizesLabel})`,
  );
}

main();
