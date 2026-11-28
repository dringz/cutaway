import type { AnalysisDetail } from '@shared/types';
import { getAnalysis, getCoverUrl } from './api';

export class AnalysisLRUCache {
  private readonly capacity: number;
  private readonly store = new Map<string, AnalysisDetail>();

  constructor(capacity = 6) {
    this.capacity = Math.max(1, capacity);
  }

  get size(): number {
    return this.store.size;
  }

  has(id: string): boolean {
    return this.store.has(id);
  }

  get(id: string): AnalysisDetail | undefined {
    const entry = this.store.get(id);
    if (!entry) return undefined;
    // Promote to most-recently-used
    this.store.delete(id);
    this.store.set(id, entry);
    return entry;
  }

  set(id: string, detail: AnalysisDetail): void {
    if (this.store.has(id)) {
      this.store.delete(id);
    }
    this.store.set(id, detail);
    while (this.store.size > this.capacity) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  delete(id: string): boolean {
    return this.store.delete(id);
  }

  clear(): void {
    this.store.clear();
  }
}

export const analysisCache = new AnalysisLRUCache(6);

const decodedImageUrls = new Set<string>();

/**
 * Preloads and decodes an image URL with a hard timeout fallback so UI
 * transitions never stall on slow images or network errors.
 */
export function preloadImage(url: string | undefined, timeoutMs = 300): Promise<void> {
  if (!url || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  if (decodedImageUrls.has(url)) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let settled = false;
    const done = (markDecoded: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (markDecoded) {
        decodedImageUrls.add(url);
      }
      resolve();
    };

    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      done(false);
    }, Math.max(0, timeoutMs));

    const img = new Image();
    img.decoding = 'async';

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => done(true))
          .catch(() => done(true));
      } else {
        done(true);
      }
    };

    img.onerror = () => {
      done(false);
    };

    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => done(true))
          .catch(() => done(true));
      } else {
        done(true);
      }
    }
  });
}

const inflightPrefetches = new Map<string, Promise<void>>();
const pendingPrefetchTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Debounced and deduplicated analysis prefetch (e.g., on library item hover).
 * Populates the LRU cache and warms both sprite sheet and cover image decoding.
 * Returns a cancel function to abort the debounce timer before fetch starts.
 */
export function prefetchAnalysis(id: string, delayMs = 150): () => void {
  if (!id) return () => {};

  const cached = analysisCache.get(id);
  if (cached) {
    void preloadImage(cached.sprite?.url, 500);
    void preloadImage(getCoverUrl(id), 500);
    return () => {};
  }

  if (inflightPrefetches.has(id)) {
    return () => {};
  }

  const existingTimer = pendingPrefetchTimers.get(id);
  if (existingTimer !== undefined) {
    clearTimeout(existingTimer);
    pendingPrefetchTimers.delete(id);
  }

  const runFetch = () => {
    pendingPrefetchTimers.delete(id);
    if (analysisCache.has(id) || inflightPrefetches.has(id)) return;

    const task = getAnalysis(id)
      .then((detail) => {
        analysisCache.set(id, detail);
        void preloadImage(detail.sprite?.url, 500);
        void preloadImage(getCoverUrl(id), 500);
      })
      .catch(() => {
        // Ignore prefetch failures silently
      })
      .finally(() => {
        inflightPrefetches.delete(id);
      });

    inflightPrefetches.set(id, task);
  };

  if (delayMs <= 0) {
    runFetch();
    return () => {};
  }

  const timer = setTimeout(runFetch, delayMs);
  pendingPrefetchTimers.set(id, timer);

  return () => {
    const activeTimer = pendingPrefetchTimers.get(id);
    if (activeTimer === timer) {
      clearTimeout(timer);
      pendingPrefetchTimers.delete(id);
    }
  };
}

export function clearPrefetchState(): void {
  for (const timer of pendingPrefetchTimers.values()) {
    clearTimeout(timer);
  }
  pendingPrefetchTimers.clear();
  inflightPrefetches.clear();
  decodedImageUrls.clear();
}
