/* The build prepends a CUTAWAY_ASSETS constant with paths, sizes and hashes. */
const scope = new URL(self.registration.scope);
const prefix = `cutaway:${scope.pathname}:`;
const shellName = `${prefix}shell:${CUTAWAY_ASSETS.version}`;
const engineName = `${prefix}engine`;
const indexUrl = scope.href;
const indexPath = new URL('index.html', scope).pathname;
const manifestUrl = new URL('engine/manifest.json', scope).href;
const shell = new Map(CUTAWAY_ASSETS.shell.map((asset) => [asset.path === 'index.html' ? indexUrl : new URL(asset.path, scope).href, asset]));
const engine = new Map(CUTAWAY_ASSETS.engine.map((asset) => [new URL(asset.path, scope).href, asset]));
const inFlight = new Map();

async function fetchAsset(url, asset) {
  const mutable = asset.path === 'index.html';
  const response = await fetch(url, { cache: mutable ? 'reload' : 'default', credentials: 'same-origin', redirect: 'error' });
  if (!response.ok || response.type === 'opaque') throw new Error('Static asset unavailable');
  return response;
}

async function verifyAsset(response, asset) {
  const bytes = await response.arrayBuffer();
  const checksum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(checksum, (value) => value.toString(16).padStart(2, '0')).join('');
  if (bytes.byteLength !== asset.bytes || hex !== asset.sha256) throw new Error('Static asset integrity check failed');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(shellName);
      for (const [url, asset] of shell) {
        if (await cache.match(url)) continue;
        const response = await fetchAsset(url, asset);
        await verifyAsset(response.clone(), asset);
        await cache.put(url, response);
      }
    } catch (error) {
      await caches.delete(shellName);
      throw error;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Normal service worker waiting semantics let old tabs finish using their installed build.
    const oldShells = (await caches.keys()).filter((key) => key.startsWith(`${prefix}shell:`) && key !== shellName);
    await Promise.all(oldShells.map((key) => caches.delete(key)));
    const lazy = await caches.open(engineName);
    await Promise.all((await lazy.keys()).filter((request) => !engine.has(request.url)).map((request) => lazy.delete(request)));
    await self.clients.claim();
  })());
});

async function notifyStatus() {
  const windows = await self.clients.matchAll({ type: 'window' });
  for (const client of windows) client.postMessage({ kind: 'cutaway-offline-updated' });
}

async function cacheEngine(url, asset) {
  const cache = await caches.open(engineName);
  const saved = await cache.match(url);
  if (saved) return { response: saved, stored: Promise.resolve(true) };
  let download = inFlight.get(url);
  if (!download) {
    download = (async () => {
      const response = await fetchAsset(url, asset);
      const stored = (async () => {
        await verifyAsset(response.clone(), asset);
        const cached = await cache.put(url, response.clone()).then(() => true, () => false);
        if (cached) await notifyStatus().catch(() => {});
        return cached;
      })();
      return { response, stored };
    })();
    inFlight.set(url, download);
    void download.then(({ stored }) => stored).catch(() => {}).finally(() => inFlight.delete(url));
  }
  const { response, stored } = await download;
  return { response: response.clone(), stored };
}

async function shellResponse(url, request) {
  const cache = await caches.open(shellName);
  const saved = await cache.match(url);
  return saved ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === indexPath)) {
    event.respondWith(shellResponse(indexUrl, request));
    return;
  }
  if (shell.has(url.href)) {
    event.respondWith(shellResponse(url.href, request));
    return;
  }
  if (url.href === manifestUrl) {
    // A waiting upgrade must not change the engine manifest seen by an open older page.
    event.respondWith(new Response(CUTAWAY_ASSETS.engineManifest, { headers: { 'Content-Type': 'application/json' } }));
    return;
  }
  const asset = engine.get(url.href);
  if (asset) {
    const download = cacheEngine(url.href, asset);
    // The engine verifies the restored model hash. Stream its packed bytes while this worker
    // independently checks a copy before committing it to Cache Storage.
    const model = asset.path.endsWith('.onnx.shuffled.pack');
    event.waitUntil(download.then(({ stored }) => stored).catch(() => {}));
    event.respondWith(download.then(async ({ response, stored }) => {
      if (!model) await stored;
      return response;
    }));
  }
});

async function offlineStatus() {
  const installedShell = await caches.open(shellName);
  for (const url of shell.keys()) if (!await installedShell.match(url)) return 'unavailable';
  const installedEngine = await caches.open(engineName);
  for (const url of engine.keys()) if (!await installedEngine.match(url)) return 'shell';
  return 'ready';
}

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port || !event.source?.url || !event.source.url.startsWith(scope.href)) return;
  if (event.data?.kind === 'cutaway-offline-status') {
    event.waitUntil(offlineStatus().then((status) => port.postMessage({ kind: 'status', status })));
  } else if (event.data?.kind === 'cutaway-offline-prepare') {
    event.waitUntil((async () => {
      try {
        let completed = 0;
        for (const [url, asset] of engine) {
          const { response, stored } = await cacheEngine(url, asset);
          void response.body?.cancel().catch(() => {});
          if (!await stored) throw new Error('Static asset could not be stored');
          port.postMessage({ kind: 'progress', completed: ++completed, total: engine.size });
        }
        if (await offlineStatus() !== 'ready') throw new Error('Offline assets incomplete');
        port.postMessage({ kind: 'complete' });
      } catch {
        port.postMessage({ kind: 'error' });
      }
    })());
  }
});
