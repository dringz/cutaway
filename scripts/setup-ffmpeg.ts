import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

type SupportedPlatform = 'win32' | 'linux' | 'darwin';
type SupportedArch = 'x64' | 'arm64';

const BTBN_BASE = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';
const BTBN_BRANCH = 'n8.1';
const BTBN_VERSION = '8.1';

const DEFAULT_LGPL_URLS: Partial<Record<`${SupportedPlatform}-${SupportedArch}`, string>> = {
  'win32-x64': `${BTBN_BASE}/ffmpeg-${BTBN_BRANCH}-latest-win64-lgpl-shared-${BTBN_VERSION}.zip`,
  'win32-arm64': `${BTBN_BASE}/ffmpeg-${BTBN_BRANCH}-latest-winarm64-lgpl-shared-${BTBN_VERSION}.zip`,
  'linux-x64': `${BTBN_BASE}/ffmpeg-${BTBN_BRANCH}-latest-linux64-lgpl-shared-${BTBN_VERSION}.tar.xz`,
  'linux-arm64': `${BTBN_BASE}/ffmpeg-${BTBN_BRANCH}-latest-linuxarm64-lgpl-shared-${BTBN_VERSION}.tar.xz`,
};

function parseArgs(): {
  platform: SupportedPlatform;
  arch: SupportedArch;
  archivePath?: string;
  force: boolean;
} {
  const args = process.argv.slice(2);
  let platform = process.platform as SupportedPlatform;
  let arch = process.arch as SupportedArch;
  let archivePath = process.env.FFMPEG_LGPL_ARCHIVE_PATH?.trim() || undefined;
  let force = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--platform' && args[i + 1]) {
      platform = args[++i] as SupportedPlatform;
    } else if (arg === '--arch' && args[i + 1]) {
      arch = args[++i] as SupportedArch;
    } else if (arg === '--archive' && args[i + 1]) {
      archivePath = path.resolve(args[++i]);
    } else if (arg === '--force') {
      force = true;
    }
  }

  return { platform, arch, archivePath, force };
}

async function downloadFile(url: string, destPath: string): Promise<void> {
  console.log(`[setup:ffmpeg] Downloading LGPL FFmpeg from ${url}...`);
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Cutaway/0.3 (LGPL FFmpeg Setup)' },
  });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} ${response.statusText} while downloading ${url}`);
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  let downloaded = 0;
  let lastPct = -1;
  const webStream = response.body as unknown as WebReadableStream<Uint8Array>;
  const nodeReadable = Readable.fromWeb(webStream);

  nodeReadable.on('data', (chunk: Buffer) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(100, Math.round((downloaded / totalBytes) * 100));
      if (pct === 100 || pct - lastPct >= 10 || lastPct === -1) {
        lastPct = pct;
        const mb = (downloaded / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        console.log(`[setup:ffmpeg] ${String(pct).padStart(3, ' ')}% (${mb} / ${totalMb} MB)`);
      }
    }
  });

  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  await pipeline(nodeReadable, fs.createWriteStream(destPath));
}

function extractArchive(archivePath: string, extractDir: string): void {
  fs.mkdirSync(extractDir, { recursive: true });
  const lower = archivePath.toLowerCase();
  if (lower.endsWith('.zip')) {
    if (process.platform === 'win32') {
      // Built-in Windows bsdtar handles .zip reliably and much faster than PowerShell Expand-Archive
      execFileSync('tar', ['-xf', archivePath, '-C', extractDir], { stdio: 'inherit' });
    } else {
      execFileSync('unzip', ['-qo', archivePath, '-d', extractDir], { stdio: 'inherit' });
    }
    return;
  }

  if (lower.endsWith('.tar.xz') || lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    execFileSync('tar', ['-xf', archivePath, '-C', extractDir], { stdio: 'inherit' });
    return;
  }

  throw new Error(`Unsupported archive format: ${archivePath}`);
}

function findExtractedRoot(extractDir: string): string {
  const entries = fs.readdirSync(extractDir, { withFileTypes: true });
  const dirs = entries.filter((e) => e.isDirectory());
  if (dirs.length === 1 && !entries.some((e) => e.isFile() && /^ffmpeg(\.exe)?$/i.test(e.name))) {
    return path.join(extractDir, dirs[0].name);
  }
  return extractDir;
}

async function copyDirFiltered(
  srcDir: string,
  dstDir: string,
  includeFn: (name: string) => boolean,
): Promise<void> {
  await fsp.mkdir(dstDir, { recursive: true });
  const entries = await fsp.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!includeFn(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isSymbolicLink()) {
      const target = await fsp.readlink(srcPath);
      await fsp.symlink(target, dstPath);
    } else if (entry.isFile()) {
      await fsp.copyFile(srcPath, dstPath);
      if (process.platform !== 'win32') {
        const stat = await fsp.stat(srcPath);
        await fsp.chmod(dstPath, stat.mode);
      }
    }
  }
}

function verifyLgplBinaries(
  ffmpegBin: string,
  ffprobeBin: string,
): { versionText: string; probeVersionText: string; license: string } {
  const ff = spawnSync(ffmpegBin, ['-version'], { encoding: 'utf8', windowsHide: true });
  if (ff.status !== 0) {
    throw new Error(`Bundled ffmpeg failed to execute: ${ff.stderr || ff.error?.message}`);
  }
  const fp = spawnSync(ffprobeBin, ['-version'], { encoding: 'utf8', windowsHide: true });
  if (fp.status !== 0) {
    throw new Error(`Bundled ffprobe failed to execute: ${fp.stderr || fp.error?.message}`);
  }

  const versionText = ff.stdout.trim();
  const probeVersionText = fp.stdout.trim();

  if (versionText.includes('--enable-gpl') || probeVersionText.includes('--enable-gpl')) {
    throw new Error(
      'Compliance check FAILED: FFmpeg/FFprobe binary was compiled with --enable-gpl. Only LGPL builds are permitted.',
    );
  }
  if (versionText.includes('--enable-nonfree') || probeVersionText.includes('--enable-nonfree')) {
    throw new Error(
      'Compliance check FAILED: FFmpeg/FFprobe binary was compiled with --enable-nonfree.',
    );
  }

  const enc = spawnSync(ffmpegBin, ['-hide_banner', '-encoders'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (enc.status !== 0 || !enc.stdout.includes('libwebp')) {
    throw new Error(
      'Capability check FAILED: Bundled FFmpeg is missing required libwebp encoder support.',
    );
  }

  const license = versionText.includes('--enable-version3')
    ? 'LGPL-3.0-or-later'
    : 'LGPL-2.1-or-later';

  return { versionText, probeVersionText, license };
}

async function main(): Promise<void> {
  const { platform, arch, archivePath: localArchive, force } = parseArgs();
  const key = `${platform}-${arch}` as `${SupportedPlatform}-${SupportedArch}`;
  const outDir = path.resolve(process.cwd(), 'data', 'ffmpeg', key);
  const exeExt = platform === 'win32' ? '.exe' : '';
  const expectedFfmpeg =
    platform === 'win32'
      ? path.join(outDir, `ffmpeg${exeExt}`)
      : path.join(outDir, 'bin', `ffmpeg${exeExt}`);
  const expectedFfprobe =
    platform === 'win32'
      ? path.join(outDir, `ffprobe${exeExt}`)
      : path.join(outDir, 'bin', `ffprobe${exeExt}`);

  if (!force && fs.existsSync(expectedFfmpeg) && fs.existsSync(expectedFfprobe)) {
    console.log(`[setup:ffmpeg] LGPL FFmpeg already present at ${outDir}`);
    if (platform === process.platform && arch === process.arch) {
      const info = verifyLgplBinaries(expectedFfmpeg, expectedFfprobe);
      console.log(`[setup:ffmpeg] Verified ${info.license} compliance & libwebp support.`);
      console.log(`[setup:ffmpeg] ${info.versionText.split(/\r?\n/)[0]}`);
    }
    return;
  }

  const url = process.env.FFMPEG_LGPL_ARCHIVE_URL?.trim() || DEFAULT_LGPL_URLS[key];
  if (!localArchive && !url) {
    throw new Error(
      `No default LGPL FFmpeg prebuilt archive is configured for ${key}. ` +
        `Provide FFMPEG_LGPL_ARCHIVE_URL / --archive (e.g., produced by .github/workflows/build-ffmpeg-lgpl-macos.yml) ` +
        `or install a system LGPL FFmpeg and set FFMPEG_PATH / FFPROBE_PATH.`,
    );
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'cutaway-ffmpeg-'));
  try {
    let archiveToExtract = localArchive;
    if (!archiveToExtract) {
      const archiveName = path.basename(new URL(url!).pathname) || 'ffmpeg-lgpl.zip';
      archiveToExtract = path.join(tmpRoot, archiveName);
      await downloadFile(url!, archiveToExtract);
    }

    const extractDir = path.join(tmpRoot, 'extracted');
    console.log(`[setup:ffmpeg] Extracting ${path.basename(archiveToExtract)}...`);
    extractArchive(archiveToExtract, extractDir);

    const rootDir = findExtractedRoot(extractDir);
    const binDir = fs.existsSync(path.join(rootDir, 'bin')) ? path.join(rootDir, 'bin') : rootDir;
    const libDir = path.join(rootDir, 'lib');

    await fsp.rm(outDir, { recursive: true, force: true });
    await fsp.mkdir(outDir, { recursive: true });

    if (platform === 'win32') {
      // Windows: copy ffmpeg.exe, ffprobe.exe, and shared *.dll flat into outDir (skip unused ffplay.exe)
      await copyDirFiltered(binDir, outDir, (name) => {
        const lower = name.toLowerCase();
        return lower === 'ffmpeg.exe' || lower === 'ffprobe.exe' || lower.endsWith('.dll');
      });
    } else {
      // Linux / macOS: preserve bin/ and lib/ layout for $ORIGIN/../lib / @loader_path/../lib
      await copyDirFiltered(binDir, path.join(outDir, 'bin'), (name) => {
        return name === 'ffmpeg' || name === 'ffprobe';
      });
      if (fs.existsSync(libDir)) {
        await copyDirFiltered(libDir, path.join(outDir, 'lib'), (name) => {
          return name.includes('.so') || name.endsWith('.dylib');
        });
      }
    }

    // Copy upstream license file if present in archive
    for (const candidate of ['LICENSE.txt', 'LICENSE', 'COPYING.LGPLv3', 'COPYING.LGPLv2.1']) {
      const src = path.join(rootDir, candidate);
      if (fs.existsSync(src)) {
        await fsp.copyFile(src, path.join(outDir, 'LICENSE.txt'));
        break;
      }
    }

    let buildInfoLines = [
      `Cutaway Bundled FFmpeg / FFprobe Build Metadata`,
      `Target: ${key}`,
      `Source Archive: ${url ?? localArchive}`,
      `Installed At: ${new Date().toISOString()}`,
      `Upstream FFmpeg Source: https://ffmpeg.org/releases/`,
      `BtbN Build Scripts: https://github.com/BtbN/FFmpeg-Builds`,
      `Cutaway Source Archive: https://github.com/dringz/cutaway/releases`,
      ``,
    ];

    if (platform === process.platform && arch === process.arch) {
      const info = verifyLgplBinaries(expectedFfmpeg, expectedFfprobe);
      buildInfoLines = [
        ...buildInfoLines,
        `Verified License: ${info.license} (strictly no --enable-gpl, no --enable-nonfree)`,
        `Verified Encoders: libwebp present`,
        ``,
        `--- ffmpeg -version ---`,
        info.versionText,
        ``,
        `--- ffprobe -version ---`,
        info.probeVersionText,
        ``,
      ];
      console.log(`[setup:ffmpeg] Verified ${info.license} compliance & libwebp support.`);
      console.log(`[setup:ffmpeg] ${info.versionText.split(/\r?\n/)[0]}`);
    } else {
      console.log(
        `[setup:ffmpeg] Cross-platform install (${key}) complete. Runtime verification skipped on host ${process.platform}-${process.arch}.`,
      );
    }

    await fsp.writeFile(
      path.join(outDir, 'FFMPEG-BUILD-INFO.txt'),
      buildInfoLines.join('\n'),
      'utf8',
    );
    console.log(`[setup:ffmpeg] Installed LGPL FFmpeg bundle to ${outDir}`);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('[setup:ffmpeg] Failed:', err);
  process.exit(1);
});
