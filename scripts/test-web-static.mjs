import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const channel = process.argv[2] ?? 'chrome';
if (!['chrome', 'msedge'].includes(channel)) throw new Error('Choose chrome or msedge');
const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'web-dist');
const temporary = await mkdtemp(path.join(tmpdir(), 'cutaway-web-test-'));
const privateOutput = path.join(temporary, 'site');
const prefix = '/preview/editor/';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.gz': 'application/gzip' };
const requests = [];
const payloads = new Map();
const server = createServer(async (req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  const request = { route, method: req.method, bytes: 0 };
  requests.push(request);
  if (route === '/neighbor/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<title>Neighbor</title>');
    return;
  }
  const nested = route.startsWith(prefix);
  if (nested) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  }
  const relative = route.slice(nested ? prefix.length : 1) || 'index.html';
  const base = nested ? privateOutput : output;
  const file = path.resolve(base, relative);
  try {
    if (!file.startsWith(base + path.sep)) throw new Error();
    const ext = path.extname(file);
    const compress = /\.(html|js|mjs|css|json|wasm)$/.test(file) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const key = file + (compress ? ':gzip' : ':raw');
    if (!payloads.has(key)) {
      const bytes = await readFile(file);
      payloads.set(key, compress ? gzipSync(bytes, { level: 9 }) : bytes);
    }
    const payload = payloads.get(key);
    const immutable = relative.startsWith('assets/') || relative.startsWith('engine/') && relative !== 'engine/manifest.json';
    res.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream', 'Content-Length': payload.length,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(compress && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }) });
    request.bytes = payload.length;
    res.end(payload);
  } catch {
    res.writeHead(404).end();
  }
});

function makeFixture(file) {
  const scenes = [
    'testsrc2=duration=2:size=320x180:rate=30,format=yuv420p[v0]',
    'mandelbrot=size=320x180:rate=30,trim=duration=2.5,setpts=PTS-STARTPTS,format=yuv420p[v1]',
    'life=size=320x180:rate=30:seed=18,trim=duration=2,setpts=PTS-STARTPTS,format=yuv420p[v2]',
    'smptebars=duration=2.5:size=320x180:rate=30,format=yuv420p[v3]',
    '[v0][v1][v2][v3]concat=n=4:v=1:a=0[v]',
    'sine=frequency=440:sample_rate=48000:duration=9[a]',
  ];
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-filter_complex_threads', '2', '-filter_complex',
    scenes.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-movflags', '+faststart', file]);
}

async function about(page) {
  await page.getByRole('menuitem', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: 'About Cutaway' }).click();
  return page.getByRole('dialog');
}

async function inspectAppearance(page, file) {
  const themes = ['paper', 'mist', 'graphite', 'obsidian', 'paper-neutral', 'mist-neutral', 'graphite-neutral', 'obsidian-neutral'];
  for (const theme of themes) {
    for (const density of ['comfortable', 'compact']) {
      for (const language of ['en', 'zh-CN']) {
        await page.evaluate(settings => {
          const key = 'cutaway.web.prefs.v1';
          const prefs = JSON.parse(localStorage.getItem(key));
          Object.assign(prefs.state, settings);
          localStorage.setItem(key, JSON.stringify(prefs));
        }, { theme, density, language });
        await page.reload();
        const chinese = language === 'zh-CN';
        await page.getByRole('menuitem', { name: chinese ? '帮助' : 'Help', exact: true }).click();
        await page.getByRole('menuitem', { name: chinese ? '关于 Cutaway' : 'About Cutaway' }).click();
        const dialog = page.getByRole('dialog');
        const license = dialog.getByRole('link', { name: chinese ? '开源许可' : 'Open-source licenses' });
        await license.focus();
        assert.ok(await license.evaluate(node => node.matches(':focus') && node.getBoundingClientRect().height > 0));
        assert.ok(await page.locator('html').evaluate((el, expected) => el.dataset.theme === expected.theme
          && el.dataset.density === expected.density && el.lang === expected.language, { theme, density, language }));
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
        await page.keyboard.press('Escape');
        await page.keyboard.press('Control+o');
        await dialog.locator('input[type=file]').setInputFiles(file);
        await dialog.locator('video[src^="blob:"]').waitFor();
        const keep = dialog.getByRole('switch');
        await keep.focus();
        await page.keyboard.press('Space');
        assert.equal(await keep.getAttribute('aria-checked'), 'true');
        assert.equal(await dialog.getByRole('link').count(), 0);
        await page.keyboard.press('Escape');
      }
    }
  }
}

async function openEntry(page, url) {
  await page.goto(url);
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

async function analyze(page, file) {
  await page.keyboard.press('Control+o');
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles(file);
  await dialog.locator('video[src^="blob:"]').waitFor();
  await dialog.getByRole('button', { name: 'Start Analysis' }).click();
}

async function exportedShots(page) {
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  const submenu = page.getByRole('menuitem', { name: 'Export Shot List', exact: true });
  await submenu.focus();
  await page.keyboard.press('ArrowRight');
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export Shot List (JSON)' }).click();
  return JSON.parse(await readFile(await (await download).path(), 'utf8'));
}

let browser;
try {
  const fixture = path.join(temporary, 'synthetic-cuts.mp4');
  makeFixture(fixture);
  const unsupported = path.join(temporary, 'unsupported-test.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-i', fixture, '-t', '0.5', '-an', '-c:v', 'mpeg4', unsupported]);
  const silent = path.join(temporary, 'offline-silent.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-i', fixture, '-t', '1', '-an', '-c:v', 'copy', silent]);
  await cp(output, privateOutput, { recursive: true });
  const entry = path.join(privateOutput, 'index.html');
  const meta = '<meta name="cutaway-desktop-download-url" content="../download-test/">';
  await writeFile(entry, (await readFile(entry, 'utf8')).replace('</head>', meta + '</head>'));
  execFileSync(process.execPath, [path.join(root, 'scripts/web-static.mjs'), 'finalize', '--private', privateOutput]);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ channel, headless: true });
  // Separate origins in production can use separate profiles. Here separate contexts also isolate root scope.
  for (const mount of ['/', prefix]) {
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
    const forbidden = [];
    const early = requests.length;
    context.on('request', req => {
      if (req.url().startsWith('http') && new URL(req.url()).origin !== origin) forbidden.push('external request');
    });
    let page = await context.newPage();
    page.setDefaultTimeout(15000);
    await openEntry(page, origin + mount);
    assert.equal(await page.evaluate(() => crossOriginIsolated), mount === prefix);
    const info = await about(page);
    await info.getByText('Ready offline', { exact: true }).waitFor();
    const link = info.getByRole('link', { name: 'Download the desktop app' });
    if (mount === '/') {
      assert.equal(await link.count(), 0);
    } else {
      assert.equal(await link.getAttribute('href'), origin + '/preview/download-test/');
      assert.equal(await link.getAttribute('target'), '_blank');
      await link.focus();
      assert.ok(await link.evaluate(node => node === document.activeElement));
    }
    assert.ok(await info.getByRole('link', { name: 'Open-source licenses' }).isVisible());
    assert.ok(requests.slice(early).every(({ route }) => !route.includes('/engine/') && !route.includes('engine.worker')));
    const shellBytes = requests.slice(early).reduce((sum, request) => sum + request.bytes, 0);
    assert.ok(shellBytes <= 1024 ** 2, 'Cold shell exceeded the network budget');
    await page.keyboard.press('Escape');
    if (mount === '/') {
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('button', { name: 'Open video', exact: true }).waitFor();
      await context.setOffline(false);
      await analyze(page, silent);
      await page.waitForFunction(() => document.title.includes('offline-silent') && !document.title.startsWith('('), undefined, { timeout: 90000 });
      assert.ok((await exportedShots(page)).analysis.totalFrames > 0);
    } else {
      await analyze(page, fixture);
      await page.waitForFunction(() => document.title.includes('synthetic-cuts') && !document.title.startsWith('('), undefined, { timeout: 180000 });
      const result = await exportedShots(page);
      const engineBytes = requests.slice(early).filter(({ route }) => route.includes('/engine/') || route.includes('engine.worker'))
        .reduce((sum, request) => sum + request.bytes, 0);
      assert.ok(engineBytes > 0 && engineBytes <= 30 * 1024 ** 2, 'Cold analysis exceeded the network budget');
      console.log('[web] Cold HTTP payloads for shell and analysis (bytes)', shellBytes, engineBytes);
      assert.equal(result.analysis.sourceType, 'browser-file');
      assert.equal(result.analysis.totalFrames, 270);
      assert.equal(result.shots.length, 4);
      for (const [i, seconds] of [2, 4.5, 6.5].entries()) assert.ok(Math.abs(result.shots[i + 1].startSec - seconds) <= 0.15);
      const previous = page;
      await context.setOffline(true);
      page = await context.newPage();
      await previous.close();
      await openEntry(page, origin + mount);
      await page.getByRole('button', { name: 'Locate original video' }).first().waitFor();
      const statuses = (await about(page)).getByText('Ready offline', { exact: true });
      await statuses.nth(1).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('input[type=file]').first().setInputFiles(fixture);
      await page.locator('video[src^="blob:"]').first().waitFor();
      await analyze(page, silent);
      await page.waitForFunction(() => document.title.includes('offline-silent') && !document.title.startsWith('('), undefined, { timeout: 90000 });
      assert.ok((await exportedShots(page)).analysis.totalFrames > 0);
      await analyze(page, unsupported);
      await page.getByRole('link', { name: 'Download the desktop app' }).waitFor();
      if (channel === 'chrome') await inspectAppearance(page, fixture);
      await context.setOffline(false);
      await page.goto(origin + '/neighbor/');
      assert.equal(await page.title(), 'Neighbor');
      assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null);
    }
    assert.deepEqual(forbidden, []);
    assert.ok(requests.slice(early).every(({ route, method }) => method === 'GET' && !route.includes('/api/') && !route.includes('synthetic-cuts')));
    await context.close();
    console.log('[web] Passed ' + channel + ' at ' + mount);
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await rm(temporary, { recursive: true, force: true });
}
