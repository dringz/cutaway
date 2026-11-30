export type OfflineStatus = 'ready' | 'shell' | 'unavailable';

type WorkerReply =
  | { kind: 'status'; status: OfflineStatus }
  | { kind: 'progress'; completed: number; total: number }
  | { kind: 'complete' }
  | { kind: 'error' };

const listeners = new Set<() => void>();
let registration: Promise<void> | undefined;
let observing = false;

function notifyStatus(): void {
  for (const listener of listeners) listener();
}

function serviceWorkers(): ServiceWorkerContainer | undefined {
  if (typeof navigator === 'undefined' || typeof window === 'undefined' || import.meta.env.DEV) return undefined;
  return navigator.serviceWorker;
}

function workerUrl(): URL {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI);
  return new URL('sw.js', base);
}

function controller(): ServiceWorker | null {
  const active = serviceWorkers()?.controller;
  return active && active.scriptURL === workerUrl().href ? active : null;
}

export function initializeOffline(): Promise<void> {
  const workers = serviceWorkers();
  if (!workers) return Promise.resolve();
  if (!observing) {
    observing = true;
    workers.addEventListener('controllerchange', notifyStatus);
    workers.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (event.source !== controller()) return;
      const data = event.data as { kind?: string } | undefined;
      if (data?.kind === 'cutaway-offline-updated') notifyStatus();
    });
    window.addEventListener('online', () => {
      if (!controller()) void initializeOffline();
    });
  }
  if (!registration) {
    const script = workerUrl();
    registration = workers.register(script, { scope: new URL('./', script).href, updateViaCache: 'none' })
      .then(() => {}, () => {})
      .finally(() => {
        registration = undefined;
        notifyStatus();
      });
  }
  return registration;
}

export function subscribeOfflineStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function exchange<T>(
  worker: ServiceWorker,
  kind: string,
  timeoutMs: number,
  handle: (reply: WorkerReply, done: (value: T) => void, fail: (error: Error) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    let timer: ReturnType<typeof setTimeout>;
    const close = () => {
      clearTimeout(timer);
      port1.close();
    };
    const fail = (error: Error) => { close(); reject(error); };
    const done = (value: T) => { close(); resolve(value); };
    const armTimeout = () => {
      clearTimeout(timer);
      timer = setTimeout(() => fail(new Error('Offline cache did not respond')), timeoutMs);
    };
    port1.onmessage = (event: MessageEvent<WorkerReply>) => {
      armTimeout();
      handle(event.data, done, fail);
    };
    armTimeout();
    try {
      worker.postMessage({ kind }, [port2]);
    } catch {
      fail(new Error('Offline cache could not be reached'));
    }
  });
}

export async function getOfflineStatus(): Promise<OfflineStatus> {
  const worker = controller();
  if (!worker) return 'unavailable';
  return exchange<OfflineStatus>(worker, 'cutaway-offline-status', 5_000, (reply, done) => {
    if (reply.kind === 'status') done(reply.status);
  }).catch(() => 'unavailable');
}

async function waitForController(timeoutMs: number): Promise<ServiceWorker> {
  const workers = serviceWorkers();
  if (!workers) throw new Error('Offline cache is unavailable');
  const current = controller();
  if (current) return current;
  void initializeOffline();
  return new Promise((resolve, reject) => {
    const onChange = () => {
      const worker = controller();
      if (worker) {
        cleanup();
        resolve(worker);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      workers.removeEventListener('controllerchange', onChange);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Offline cache is unavailable'));
    }, timeoutMs);
    workers.addEventListener('controllerchange', onChange);
    onChange();
  });
}

export async function waitForOfflineControl(): Promise<void> {
  if (serviceWorkers()) await waitForController(4_000).catch(() => {});
}

export async function prepareOfflineAnalysis(onProgress?: (completed: number, total: number) => void): Promise<void> {
  const worker = await waitForController(15_000);
  await exchange<void>(worker, 'cutaway-offline-prepare', 120_000, (reply, done, fail) => {
    if (reply.kind === 'progress') onProgress?.(reply.completed, reply.total);
    if (reply.kind === 'complete') done(undefined);
    if (reply.kind === 'error') fail(new Error('Could not save the analysis engine for offline use'));
  });
  notifyStatus();
}
