import { iamLog } from '../log';

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryStore implements KeyValueStore {
  private readonly map = new Map<string, string>();
  get(key: string): string | null { return this.map.get(key) ?? null; }
  set(key: string, value: string): void { this.map.set(key, value); }
  remove(key: string): void { this.map.delete(key); }
}

/**
 * localStorage when it works (a probe write proves it), memory otherwise. Every call is
 * guarded so a quota error or a blocked-storage browser degrades to per-page-load state
 * instead of throwing into the display path.
 */
export function createBrowserStore(storage: Storage | null | undefined = defaultStorage()): KeyValueStore {
  if (!storage) {
    iamLog('storage unavailable; frequency history and caches live in memory for this page load');
    return new MemoryStore();
  }
  const probe = '__gameball_iam_probe__';
  try {
    storage.setItem(probe, '1');
    storage.removeItem(probe);
  } catch (error) {
    iamLog(`storage unavailable (${String(error)}); frequency history and caches live in memory for this page load`);
    return new MemoryStore();
  }
  const fallback = new MemoryStore();
  return {
    get(key) {
      // Prefer the fallback: if a later write to real storage failed and landed only in
      // memory, real storage still holds a stale value that must not shadow it.
      try { return fallback.get(key) ?? storage.getItem(key); } catch { return fallback.get(key); }
    },
    set(key, value) {
      try {
        storage.setItem(key, value);
        // The write reached real storage, so drop any stale value memory was holding for
        // this key from an earlier failed write — otherwise it would shadow this fresher one.
        fallback.remove(key);
      } catch (error) {
        iamLog(`storage write failed (${String(error)}); keeping "${key}" in memory`);
        fallback.set(key, value);
      }
    },
    remove(key) {
      fallback.remove(key);
      try { storage.removeItem(key); } catch { /* nothing to remove */ }
    },
  };
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // accessing localStorage itself throws in some sandboxed contexts
  }
}
