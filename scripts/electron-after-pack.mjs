import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

/**
 * electron-builder afterPack hook:
 * 1. Prunes non-target platform/arch binaries from unpacked onnxruntime-node.
 * 2. Prunes unused proprietary DirectML.dll & dxcompiler.dll on Windows
 *    (Cutaway runs TransNetV2 strictly with the CPU execution provider).
 * 3. Copies the pre-verified LGPL FFmpeg/FFprobe bundle from
 *    data/ffmpeg/<platform>-<arch>/ into resources/bin/ and verifies compliance.
 */
export default async function afterPack(context) {
  const { appOutDir, electronPlatformName, arch } = context;
  const archMap = {
    0: 'ia32',
    1: 'x64',
    2: 'armv7l',
    3: 'arm64',
    4: 'universal',
  };
  const targetArch = typeof arch === 'string' ? arch : (archMap[arch] ?? 'x64');
  const resourcesDir =
    electronPlatformName === 'darwin'
      ? path.join(appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(appOutDir, 'resources');

  const unpackedNm = path.join(resourcesDir, 'app.asar.unpacked', 'node_modules');

  const pruneByOsAndArch = async (binRoot) => {
    let osDirs;
    try {
      osDirs = await fs.readdir(binRoot, { withFileTypes: true });
    } catch {
      return;
    }

    for (const osEntry of osDirs) {
      if (!osEntry.isDirectory()) continue;
      const osDirPath = path.join(binRoot, osEntry.name);
      if (osEntry.name !== electronPlatformName) {
        await fs.rm(osDirPath, { recursive: true, force: true });
        continue;
      }
      if (targetArch === 'universal') continue;
      let archDirs;
      try {
        archDirs = await fs.readdir(osDirPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const archEntry of archDirs) {
        if (!archEntry.isDirectory()) continue;
        if (archEntry.name !== targetArch) {
          await fs.rm(path.join(osDirPath, archEntry.name), { recursive: true, force: true });
        }
      }
    }
  };

  // 1. Prune onnxruntime-node/bin/napi-v*/<os>/<arch>
  const ortBinDir = path.join(unpackedNm, 'onnxruntime-node', 'bin');
  try {
    const napiDirs = await fs.readdir(ortBinDir, { withFileTypes: true });
    for (const d of napiDirs) {
      if (!d.isDirectory()) continue;
      const napiPath = path.join(ortBinDir, d.name);
      await pruneByOsAndArch(napiPath);

      // 2. Remove unused DirectML.dll (Microsoft proprietary) & dxcompiler.dll on Windows
      if (electronPlatformName === 'win32') {
        const winArchDir = path.join(napiPath, 'win32', targetArch);
        for (const unusedDll of ['DirectML.dll', 'dxcompiler.dll']) {
          await fs.rm(path.join(winArchDir, unusedDll), { force: true }).catch(() => undefined);
        }
      }

      // 2b. Deduplicate identical libonnxruntime.<major>.dylib & libonnxruntime.<x.y.z>.dylib copies on macOS
      if (electronPlatformName === 'darwin') {
        const macArchDir = path.join(napiPath, 'darwin', targetArch);
        const entries = await fs.readdir(macArchDir, { withFileTypes: true }).catch(() => []);
        const versioned = entries.find(
          (e) => e.isFile() && /^libonnxruntime\.\d+\.\d+\.\d+\.dylib$/.test(e.name),
        );
        if (versioned) {
          const majorMatch = versioned.name.match(/^libonnxruntime\.(\d+)\./);
          const majorName = majorMatch ? `libonnxruntime.${majorMatch[1]}.dylib` : null;
          if (majorName) {
            const versionedPath = path.join(macArchDir, versioned.name);
            const majorPath = path.join(macArchDir, majorName);
            try {
              const [vStat, mStat] = await Promise.all([fs.lstat(versionedPath), fs.lstat(majorPath)]);
              if (vStat.isFile() && mStat.isFile() && !mStat.isSymbolicLink() && vStat.size === mStat.size) {
                await fs.rm(majorPath, { force: true });
                await fs.symlink(versioned.name, majorPath);
              }
            } catch {
              // Ignore if major dylib is not present
            }
          }
        }
      }
    }
  } catch {
    // Ignore if missing
  }

  // 3. Bundle strictly-LGPL FFmpeg & FFprobe into resources/bin/
  const platformKey = `${electronPlatformName}-${targetArch}`;
  const ffmpegSrcDir = path.resolve(process.cwd(), 'data', 'ffmpeg', platformKey);
  if (!fsSync.existsSync(ffmpegSrcDir)) {
    throw new Error(
      `[afterPack] Missing LGPL FFmpeg bundle at ${ffmpegSrcDir}. Run "pnpm run setup:ffmpeg" first.`,
    );
  }

  const ffmpegDstDir = path.join(resourcesDir, 'bin');
  await fs.rm(ffmpegDstDir, { recursive: true, force: true });
  await fs.cp(ffmpegSrcDir, ffmpegDstDir, { recursive: true, verbatimSymlinks: true });

  // Verify bundled FFmpeg & FFprobe compliance when packaging on matching host OS/arch
  if (electronPlatformName === process.platform && targetArch === process.arch) {
    const exeExt = electronPlatformName === 'win32' ? '.exe' : '';
    const ffmpegBin =
      electronPlatformName === 'win32'
        ? path.join(ffmpegDstDir, `ffmpeg${exeExt}`)
        : path.join(ffmpegDstDir, 'bin', `ffmpeg${exeExt}`);
    const ffprobeBin =
      electronPlatformName === 'win32'
        ? path.join(ffmpegDstDir, `ffprobe${exeExt}`)
        : path.join(ffmpegDstDir, 'bin', `ffprobe${exeExt}`);

    for (const binPath of [ffmpegBin, ffprobeBin]) {
      const res = spawnSync(binPath, ['-version'], { encoding: 'utf8', windowsHide: true });
      if (res.status !== 0) {
        throw new Error(`[afterPack] Failed to run bundled binary ${binPath}: ${res.stderr}`);
      }
      if (res.stdout.includes('--enable-gpl') || res.stdout.includes('--enable-nonfree')) {
        throw new Error(
          `[afterPack] Compliance violation: ${binPath} contains --enable-gpl or --enable-nonfree!`,
        );
      }
    }
  }
}
