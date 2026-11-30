const localLocks = new Map<string, Promise<unknown>>();

export function hasBrowserLocks(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.locks);
}

export async function withBrowserLock<T>(name: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (hasBrowserLocks()) {
    return navigator.locks.request(`cutaway:${name}`, { signal }, () => work());
  }

  const previous = localLocks.get(name) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(() => {
    signal?.throwIfAborted();
    return work();
  });
  localLocks.set(name, current);
  try {
    return await current;
  } finally {
    if (localLocks.get(name) === current) localLocks.delete(name);
  }
}

export async function withIdleBrowserLock(name: string, work: () => Promise<void>): Promise<void> {
  if (hasBrowserLocks()) {
    await navigator.locks.request(`cutaway:${name}`, { ifAvailable: true }, async (lock) => {
      if (lock) await work();
    });
  } else if (!localLocks.has(name)) {
    await withBrowserLock(name, work);
  }
}
