import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';

interface WorkerFetchEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
  waitUntil(task: Promise<unknown>): void;
}

test('streams packed model bytes before integrity checks and only caches a complete verified transfer', async () => {
  const scope = 'http://localhost/editor/';
  const path = 'engine/transnetv2-fixture.onnx.shuffled.pack';
  const url = new URL(path, scope);
  const engineManifest = '{"model":"old-revision"}';
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const asset = { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  const saved = new Map<string, Response>();
  const cache = {
    async match(key: string) { return saved.get(key)?.clone(); },
    async put(key: string, response: Response) { saved.set(key, new Response(await response.arrayBuffer())); },
  };
  let networkResponse: Response;
  let listen: ((event: WorkerFetchEvent) => void) | undefined;
  runInNewContext(await readFile(new URL('../../../scripts/web-static-worker.js', import.meta.url), 'utf8'), {
    CUTAWAY_ASSETS: { version: 'fixture', shell: [], engine: [asset], engineManifest },
    self: {
      registration: { scope },
      clients: { async matchAll() { return []; } },
      addEventListener(kind: string, listener: (event: WorkerFetchEvent) => void) {
        if (kind === 'fetch') listen = listener;
      },
    },
    URL,
    Response,
    crypto: webcrypto,
    caches: { async open() { return cache; } },
    fetch: async () => networkResponse,
  });

  function requestAsset(requestUrl = url) {
    const result: { response?: Response | Promise<Response>; done?: Promise<unknown> } = {};
    if (!listen) throw new Error('Worker fetch handler missing');
    listen({
      request: new Request(requestUrl),
      respondWith(response) { result.response = response; },
      waitUntil(done) { result.done = done; },
    });
    if (!result.response) throw new Error('Worker did not handle the request');
    return { response: result.response, done: result.done };
  }

  networkResponse = new Response('{"model":"new-revision"}');
  const manifest = requestAsset(new URL('engine/manifest.json', scope));
  expect(await (await manifest.response).text()).toBe(engineManifest);

  let networkStream: ReadableStreamDefaultController<Uint8Array> | undefined;
  networkResponse = new Response(new ReadableStream<Uint8Array>({
    start(controller) { networkStream = controller; },
  }));
  const interrupted = requestAsset();
  const consumer = (await interrupted.response).body!.getReader();
  networkStream!.enqueue(bytes.subarray(0, 2));
  expect((await consumer.read()).value).toEqual(bytes.subarray(0, 2));
  const failedRead = consumer.read();
  networkStream!.error(new Error('Interrupted download'));
  await expect(failedRead).rejects.toThrow('Interrupted download');
  await interrupted.done;
  expect(saved.size).toBe(0);

  networkResponse = new Response(bytes);
  const retry = requestAsset();
  expect(new Uint8Array(await (await retry.response).arrayBuffer())).toEqual(bytes);
  await retry.done;
  expect(new Uint8Array(await saved.get(url.href)!.arrayBuffer())).toEqual(bytes);
});
