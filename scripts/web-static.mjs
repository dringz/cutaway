import { cp, lstat, mkdir, readFile, readdir, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeLicenses } from './web-static-license.mjs';
import { gzip, maxAssetBytes, modelSha256, ortSha256, prepareEngine, sha256, verifyModelPack } from './web-static-model.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const mib = 1024 * 1024;
const manifestPath = 'engine/manifest.json';
const webWorker = 'sw.js';
const workerPrefix = 'const CUTAWAY_ASSETS = ';
const auditFiles = ['.vite/cutaway-audit-main.json', '.vite/cutaway-audit-worker.json', '.vite/manifest.json'];
const licenseExtras = ['@fontsource-variable/geist', '@fontsource-variable/geist-mono', 'tailwindcss', 'onnxruntime-web', 'vite'];

async function readJson(filename, optional = false) {
  try {
    return JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function prepareDevLicenses(stage) {
  const { build } = await import('vite');
  const result = await build({
    configFile: path.join(root, 'vite.config.ts'),
    mode: 'web-static',
    publicDir: false,
    logLevel: 'error',
    build: { write: false },
  });
  const audits = auditFiles.slice(0, 2).map((file) => {
    const record = result.output?.find((asset) => asset.type === 'asset' && asset.fileName === file);
    if (!record) throw new Error('Could not read the development license inventory');
    return JSON.parse(Buffer.from(record.source).toString('utf8'));
  });
  await writeLicenses(root, stage, browserDependencies(audits));
}

async function prepare(development) {
  const stage = path.join(root, development ? 'data/web-static-dev' : 'web-assets-tmp');
  const engine = path.join(stage, 'engine');
  await mkdir(stage, { recursive: true });
  await cp(path.join(root, 'client/public'), stage, { recursive: true });
  await prepareEngine(root, engine);
  const manifest = await readJson(path.join(stage, manifestPath));
  const keep = new Set(['manifest.json', manifest.model.file, ...Object.values(manifest.ort)]);
  for (const name of await readdir(engine)) {
    if (!keep.has(name) && /^(transnetv2|ort-wasm-simd-threaded)-[a-f0-9]+\./.test(name)) {
      await rm(path.join(engine, name));
    }
  }
  if (development) await prepareDevLicenses(stage);
}

async function filesIn(dir, prefix = '') {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`;
    if (name === '.vite') continue;
    if (entry.isDirectory()) files.push(...await filesIn(path.join(dir, entry.name), `${name}/`));
    else if (entry.isFile()) files.push(name);
    else throw new Error('Unexpected non-file in static output');
  }
  return files.sort();
}

async function previousConfig(directory) {
  const lines = await readFile(path.join(directory, webWorker), 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  if (!lines) return null;
  const first = lines.slice(0, lines.indexOf('\n'));
  if (!first.startsWith(workerPrefix) || !first.endsWith(';')) throw new Error('Invalid generated service worker');
  return JSON.parse(first.slice(workerPrefix.length, -1));
}

function packageFromModule(moduleId) {
  const id = `/${moduleId.replaceAll('\\', '/')}`;
  const marker = '/node_modules/';
  const last = id.lastIndexOf(marker);
  if (last < 0) return null;
  const relative = id.slice(last + marker.length);
  const name = relative.match(/^(@[\w.-]+\/[\w.-]+|[\w.-]+)\//)?.[1];
  if (!name || name.startsWith('.')) return null;
  const store = id.slice(0, last).split('/.pnpm/').at(-1);
  const versionTag = `${name.replace('/', '+')}@`;
  const version = store.startsWith(versionTag) ? store.slice(versionTag.length).split(/[_ (]/, 1)[0] : undefined;
  return { name, version };
}

function browserDependencies(audits) {
  const packageMap = new Map();
  for (const id of audits.flatMap((audit) => audit?.modules ?? [])) {
    const dependency = packageFromModule(id);
    if (dependency) packageMap.set(`${dependency.name}@${dependency.version ?? ''}`, dependency);
  }
  for (const name of licenseExtras) {
    if (![...packageMap.values()].some((item) => item.name === name)) packageMap.set(`${name}@`, { name });
  }
  return [...packageMap.values()].sort((first, second) => first.name.localeCompare(second.name, 'en'));
}

function validateDesktopLink(html, privateBuild) {
  const tags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), (match) => match[0]);
  const matches = tags.filter((tag) => /\bname\s*=\s*(['"])cutaway-desktop-download-url\1/i.test(tag));
  if (!privateBuild) {
    if (matches.length !== 0) throw new Error('index.html contains private desktop link metadata');
    return html;
  }
  if (matches.length !== 1) throw new Error('Expected one private desktop link meta element');
  const attribute = /\bcontent\s*=\s*(["'])([^"']+)\1/i;
  const content = matches[0].match(attribute)?.[2];
  try {
    if (!content?.trim()) throw new Error();
    const url = new URL(content.replaceAll('&amp;', '&'), 'https://example.invalid/app/');
    const authParameter = /^(?:access[_-]?token|api[_-]?key|token|(?:x-amz-|x-goog-)?signature|password|client[_-]?secret|session)$/i;
    if (url.protocol !== 'https:' || url.username || url.password || [...url.searchParams.keys()].some((key) => authParameter.test(key)) ||
      [...content.matchAll(privacyRules['access credentials'])].length) throw new Error();
  } catch {
    throw new Error('Private desktop link must be an HTTPS URL without embedded credentials');
  }
  return html.replace(matches[0], matches[0].replace(attribute, 'content=""'));
}

const privacyRules = {
  'access credentials': /\b(?:A(?:KIA|SIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|xox[baprs]-[A-Za-z0-9-]{15,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  'deployment identifiers': /\b[a-z\d][a-z\d-]*(?:\.[a-z\d][a-z\d-]*)*\.(?:pages\.dev|workers\.dev|cloudflareaccess\.com)\b/gi,
  'configured secrets': /\b(?:CLOUDFLARE_(?:API_TOKEN|ACCOUNT_ID)|CF_ACCESS_CLIENT_(?:ID|SECRET)|AWS_SECRET_ACCESS_KEY|GITHUB_TOKEN)["']?\s*[:=]\s*["']?[a-z\d_-]{12,}/gi,
  'workspace paths': /\b[a-z]:[/\\]+(?:[^/\\\r\n"'<>:]+[/\\]+){2,}|\/home\/runner\/work\//gi,
};

async function inspectArtifacts(directory, files, privateBuild) {
  const findings = [];
  for (const file of files) {
    if (!privateBuild && /^_(?:headers|redirects)$/.test(file)) throw new Error(`${file} is deployment-specific configuration`);
    if (!/^(index\.html|sw\.js|favicon\.(?:png|ico|svg)|robots\.txt|_headers|_redirects|assets\/[\w.-]+\.(?:js|mjs|css|json|woff2?|png|svg|ico|webp|jpg|jpeg|avif)|engine\/[\w.-]+|licenses\/[\w.-]+\.(?:html|txt|gz))$/.test(file)) {
      throw new Error('Unexpected file type or directory in static output');
    }
    const bytes = await readFile(path.join(directory, file));
    if (bytes.length > maxAssetBytes) throw new Error('A raw static asset exceeds the 25 MiB limit');
    if (!/\.(?:html|js|mjs|css|json|svg|txt)$|^_(?:headers|redirects)$/.test(file)) continue;
    const raw = bytes.toString('utf8');
    const value = file === 'index.html' ? validateDesktopLink(raw, privateBuild) : raw;
    const matches = Object.entries(privacyRules).filter(([, regex]) => [...file.matchAll(regex)].length);
    const reportedFile = matches.length ? '[redacted filename]' : file;
    for (const [label] of matches) findings.push(`${reportedFile} (${label} in filename)`);
    for (const [label, regex] of Object.entries(privacyRules)) {
      if ([...value.matchAll(regex)].length) findings.push(`${reportedFile} (${label})`);
    }
  }
  if (findings.length) throw new Error(`Privacy scan found ${findings.join(', ')}`);
}

async function engineAssets(directory, files, workerAudit, old) {
  const { version, model, ort } = await readJson(path.join(directory, manifestPath));
  if (version !== 1 || model.sha256 !== modelSha256 || !/^transnetv2-[a-f0-9]{16}\.onnx\.shuffled\.pack$/.test(model.file) ||
      !/^ort-wasm-simd-threaded-[a-f0-9]{16}\.mjs$/.test(ort.mjs) || !/^ort-wasm-simd-threaded-[a-f0-9]{16}\.wasm$/.test(ort.wasm)) {
    throw new Error('Unexpected browser engine manifest');
  }
  const binaries = [model.file, ort.mjs, ort.wasm];
  const payload = new Set([manifestPath, ...binaries.map((file) => `engine/${file}`)]);
  const actual = files.filter((file) => file.startsWith('engine/') || /\.(?:wasm|onnx)(?:\.|$)|ort-wasm-simd-threaded/.test(file));
  if (actual.length !== payload.size || actual.some((file) => !payload.has(file))) {
    throw new Error('Unexpected engine copies or variants in static output');
  }
  const packed = await readFile(path.join(directory, 'engine', model.file));
  verifyModelPack(packed, model);
  if (!model.file.includes(`-${model.packedSha256.slice(0, 16)}.`)) throw new Error('Packed model filename checksum mismatch');
  for (const [ext, checksum] of Object.entries(ortSha256)) {
    const bytes = await readFile(path.join(directory, 'engine', ort[ext]));
    if (!ort[ext].includes(`-${checksum.slice(0, 16)}.`) || sha256(bytes) !== checksum) {
      throw new Error(`ONNX Runtime ${ext} SHA-256 mismatch`);
    }
  }
  const chunks = workerAudit?.chunks ?? old?.engine.map((asset) => asset.path).filter((file) => file.startsWith('assets/')) ?? [];
  if (!chunks.some((file) => /^assets\/engine\.worker-[\w-]+\.js$/.test(file))) {
    throw new Error('Analysis worker bundle was not found');
  }
  for (const file of chunks) {
    if (!files.includes(file) || !/^assets\/[\w.-]+\.(?:js|mjs)$/.test(file)) throw new Error('Unexpected worker chunk output');
    payload.add(file);
  }
  return payload;
}

async function record(directory, file) {
  const bytes = await readFile(path.join(directory, file));
  const transfer = /\.(?:png|ico|woff2?|webp|jpe?g|avif|gz|pack)$/.test(file) ? bytes.length : gzip(bytes).length;
  return { path: file, bytes: bytes.length, sha256: sha256(bytes), transfer };
}

async function assembled(directory, mode, privateBuild) {
  const finalize = mode === 'finalize';
  const output = await filesIn(directory);
  const metadata = await lstat(path.join(directory, '.vite')).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (metadata && (!finalize || !metadata.isDirectory() || (await filesIn(path.join(directory, '.vite'), '.vite/'))
    .some((file) => !auditFiles.includes(file)))) throw new Error('Unexpected static build metadata');
  if (!output.includes('index.html') || !output.includes(manifestPath)) throw new Error('Static build entry or engine manifest is missing');
  const old = await previousConfig(directory);
  const [mainAudit, workerAudit] = await Promise.all(auditFiles.slice(0, 2).map((file) => readJson(path.join(directory, file), true)));
  if (finalize && mainAudit && workerAudit) {
    await writeLicenses(root, directory, browserDependencies([mainAudit, workerAudit]));
  } else if (mainAudit || workerAudit || !old) {
    throw new Error('Build the web-static Vite target before finalizing or checking');
  }
  const files = await filesIn(directory);
  if (!files.includes('index.html') || !files.includes('licenses/index.html')) throw new Error('Static entry page or license index is missing');
  await inspectArtifacts(directory, files, privateBuild);
  const lazy = await engineAssets(directory, files, workerAudit, old);
  const records = await Promise.all(files.filter((file) => file === 'index.html' || file === manifestPath ||
    file.startsWith('assets/') || file.startsWith('engine/') || file.startsWith('favicon.')).map((file) => record(directory, file)));
  const shell = records.filter((asset) => !lazy.has(asset.path));
  const engine = records.filter((asset) => lazy.has(asset.path) && asset.path !== manifestPath);
  const implementation = await readFile(new URL('web-static-worker.js', import.meta.url), 'utf8');
  const include = ({ path: file, bytes, sha256: checksum }) => ({ path: file, bytes, sha256: checksum });
  const engineManifest = await readFile(path.join(directory, manifestPath), 'utf8');
  const configuration = { shell: shell.map(include), engine: engine.map(include), engineManifest };
  const version = sha256(`${JSON.stringify(configuration)}\n${implementation}`).slice(0, 24);
  const worker = `${workerPrefix}${JSON.stringify({ version, ...configuration })};\n${implementation}`;
  const transfers = (assets) => assets.reduce((total, asset) => total + asset.transfer, 0);
  const shellSize = transfers(shell) + gzip(worker).length;
  const engineSize = transfers(engine);
  if (shellSize > mib) throw new Error('Shell exceeds the 1 MiB compressed transfer budget');
  if (engineSize > 30 * mib) throw new Error('Analysis engine exceeds the 30 MiB compressed transfer budget');
  if (finalize) {
    await writeFile(path.join(directory, webWorker), worker);
    if (metadata) {
      await Promise.all(auditFiles.map((file) => rm(path.join(directory, file), { force: true })));
      await rmdir(path.join(directory, '.vite'));
    }
  } else if (await readFile(path.join(directory, webWorker), 'utf8') !== worker) {
    throw new Error('Service worker does not match the assembled build');
  }
  console.log(`[web] Shell ${(shellSize / mib).toFixed(2)} MiB, analysis engine ${(engineSize / mib).toFixed(2)} MiB estimated compressed transfer`);
  console.log('[web] Asset budget, engine integrity, and privacy scans passed');
}

try {
  const [mode, ...options] = process.argv.slice(2);
  const privateBuild = options.includes('--private');
  const destinations = options.filter((option) => option !== '--private');
  if (mode === 'prepare' && (options.length === 0 || (options.length === 1 && options[0] === '--dev'))) {
    await prepare(options[0] === '--dev');
  } else if ((mode === 'finalize' || mode === 'check') && destinations.length <= 1) {
    const output = destinations[0] ? path.resolve(destinations[0]) : path.join(root, 'web-dist');
    const directory = await realpath(output);
    if (directory === await realpath(root) || !(await lstat(output)).isDirectory()) throw new Error('Specify the assembled static output directory');
    await assembled(directory, mode, privateBuild);
  } else {
    throw new Error('Usage: web-static.mjs prepare [--dev] | finalize [--private] [directory] | check [--private] [directory]');
  }
} catch (error) {
  const message = error.code || error instanceof SyntaxError ? 'Could not read or write the expected static build files' : error.message;
  console.error(`[web] ${message}`);
  process.exitCode = 1;
}
