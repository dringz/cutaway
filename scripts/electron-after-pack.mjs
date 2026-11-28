import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * electron-builder afterPack hook: prunes non-target platform/arch binaries
 * from unpacked onnxruntime-node and ffprobe-static so installers stay lean.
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

  // Prune onnxruntime-node/bin/napi-v6/<os>/<arch>
  const ortBinDir = path.join(unpackedNm, 'onnxruntime-node', 'bin');
  try {
    const napiDirs = await fs.readdir(ortBinDir, { withFileTypes: true });
    for (const d of napiDirs) {
      if (d.isDirectory()) {
        await pruneByOsAndArch(path.join(ortBinDir, d.name));
      }
    }
  } catch {
    // Ignore if missing
  }

  // Prune ffprobe-static/bin/<os>/<arch>
  await pruneByOsAndArch(path.join(unpackedNm, 'ffprobe-static', 'bin'));
}
