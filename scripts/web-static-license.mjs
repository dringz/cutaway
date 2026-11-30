import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { modelRevision, modelSha256, ortVersion } from './web-static-model.mjs';

const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const link = (label, href) => `<a href="${escape(href)}">${escape(label)}</a>`;

async function copyRepositoryLicense(root, output, filename, source = `LICENSES/${filename}`) {
  await copyFile(path.join(root, source), path.join(output, filename));
  return filename;
}

async function packageDirectory(root, name, version) {
  const modules = path.join(root, 'node_modules');
  const direct = path.join(modules, name);
  const manifest = await readFile(path.join(direct, 'package.json'), 'utf8').then(JSON.parse, () => null);
  if (manifest && (!version || manifest.version === version)) return { directory: direct, manifest };
  const store = path.join(modules, '.pnpm');
  const prefix = `${name.replace('/', '+')}@${version ?? ''}`;
  for (const folder of (await readdir(store)).filter((entry) => entry.startsWith(prefix))) {
    const directory = path.join(store, folder, 'node_modules', name);
    const candidate = await readFile(path.join(directory, 'package.json'), 'utf8').then(JSON.parse, () => null);
    if (candidate?.name === name && (!version || candidate.version === version)) return { directory, manifest: candidate };
  }
  throw new Error(`License manifest unavailable for public npm package ${name}`);
}

async function packageLicense(root, output, dependency, ortLicense) {
  const { name } = dependency;
  const { directory, manifest } = await packageDirectory(root, name, dependency.version);
  const { version, license } = manifest;
  const files = [];
  if (name === 'onnxruntime-web' || name === 'onnxruntime-common') {
    files.push(ortLicense);
  } else {
    const id = name.replace(/[^a-z0-9-]+/gi, '-').replace(/^-/, '');
    for (const file of (await readdir(directory)).filter((file) => /^(?:licen[cs]e|copying|notice)(?:\..*)?$/i.test(file))) {
      const outputName = `${id}-${version}-${file.replace(/\.[^.]+$/, '')}.txt`;
      await copyFile(path.join(directory, file), path.join(output, outputName));
      files.push(outputName);
    }
    if (!files.length && name === 'react-remove-scroll-bar' && version === '2.3.8') {
      files.push(await copyRepositoryLicense(root, output, 'react-remove-scroll-bar-MIT.txt'));
    }
    if (!files.length) throw new Error(`License text unavailable for public npm package ${name} ${version}`);
  }
  const links = [...files.map((file) => link('License and notices', file))];
  if (name === 'mediabunny') {
    // npm publishes src but omits the shared TypeScript sources. The package gitHead identifies the complete source.
    if (version !== '1.66.5') throw new Error('Update the Mediabunny corresponding source revision for this version');
    links.push(link('Corresponding source archive', 'https://codeload.github.com/Vanilagy/mediabunny/tar.gz/52ca0157194bad6ae3f2a4238cf7cffaa7b8449a'));
  }
  return `<li>${escape(name)} ${escape(version)} (${escape(license)})${name === 'lucide-react' ? ', including Feather (MIT)' : ''} — ${links.join(', ')}</li>`;
}

export async function writeLicenses(root, outDir, dependencies) {
  const output = path.join(outDir, 'licenses');
  await mkdir(output, { recursive: true });
  const copies = await Promise.all([
    copyRepositoryLicense(root, output, 'Cutaway-MIT.txt', 'LICENSE'),
    copyRepositoryLicense(root, output, 'Cutaway-Trademarks.txt', 'TRADEMARKS.md'),
    copyRepositoryLicense(root, output, 'ONNX-Runtime-MIT.txt'),
    copyRepositoryLicense(root, output, 'ONNX-Runtime-ThirdPartyNotices.txt'),
    copyRepositoryLicense(root, output, 'TransNetV2-MIT.txt'),
    copyRepositoryLicense(root, output, 'TransNetV2-Apache-2.0.txt'),
  ]);
  const [project, trademarks, ortLicense, ortNotices, transnet, apache] = copies;
  const records = await Promise.all(dependencies.map((entry) => packageLicense(root, output, entry, ortLicense)));
  await writeFile(path.join(output, 'index.html'), `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Licenses — Cutaway</title>
<style>
  body { max-width: 55rem; margin: 3rem auto; padding: 0 1.25rem; font: 1rem/1.6 system-ui; color-scheme: light dark }
  li { margin: .3rem 0 }
</style>
<main>
<p><a href="../">Back to Cutaway</a></p>
<h1>Licenses</h1>
<p>Cutaway source code is available under the ${link('MIT License', project)}. See the ${link('trademark and brand policy', trademarks)}.</p>
<h2>Browser analysis</h2>
<p>ONNX Runtime Web ${ortVersion} uses the CPU WebAssembly execution provider. See the ${link('ONNX Runtime MIT license', ortLicense)} and ${link('ONNX Runtime third-party notices', ortNotices)}.</p>
<p>The original ${link('TransNetV2 model', 'https://github.com/soCzech/TransNetV2')} is available under the ${link('MIT license', transnet)} (copyright 2020 Tomáš Souček). The ${link('PyTorch weights used for conversion', 'https://huggingface.co/Sn4kehead/TransNetV2/tree/db6ceabeb692ec71ecc6beb6d00db67ad1412d7f')} are designated ${link('Apache License 2.0', apache)}. The ${link('ONNX conversion', `https://huggingface.co/elya5/transnetv2/tree/${modelRevision}`)} is designated MIT.</p>
<p>Cutaway reversibly byte-shuffles the float32 initializers before gzip compression. The restored ONNX has SHA-256 <code>${modelSha256}</code>.</p>
<h2>Included browser packages</h2>
<ul>
${records.join('\n')}
</ul>
</main>
</html>
`);
}
