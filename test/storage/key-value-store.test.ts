import { MemoryStore, createBrowserStore } from '../../src/storage/key-value-store';

function fakeStorage(state: { throwOnSet?: boolean } = {}): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    // Reads state.throwOnSet at call time, so a caller holding the same `state` object can
    // flip the flag after the store is created to simulate a quota failure mid-session.
    setItem: (k: string, v: string) => { if (state.throwOnSet) throw new Error('QuotaExceeded'); map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  } as Storage;
}

describe('MemoryStore', () => {
  it('round-trips and removes', () => {
    const s = new MemoryStore();
    expect(s.get('a')).toBeNull();
    s.set('a', '1');
    expect(s.get('a')).toBe('1');
    s.remove('a');
    expect(s.get('a')).toBeNull();
  });
});

describe('createBrowserStore', () => {
  it('uses the given storage when it works and leaves no probe key behind', () => {
    const storage = fakeStorage();
    const s = createBrowserStore(storage);
    s.set('k', 'v');
    expect(storage.getItem('k')).toBe('v');
    expect(storage.length).toBe(1);
  });
  it('falls back to memory when storage throws', () => {
    const s = createBrowserStore(fakeStorage({ throwOnSet: true }));
    s.set('k', 'v');
    expect(s.get('k')).toBe('v');
  });
  it('falls back to memory when there is no storage at all', () => {
    const s = createBrowserStore(null);
    s.set('k', 'v');
    expect(s.get('k')).toBe('v');
  });
  it('never returns a stale persisted value after a later write fails on quota', () => {
    const state: { throwOnSet?: boolean } = {};
    const storage = fakeStorage(state);
    const s = createBrowserStore(storage);
    s.set('k', 'v1');
    state.throwOnSet = true;
    s.set('k', 'v2');
    expect(s.get('k')).toBe('v2');
  });
  it('remove clears both the persisted value and the in-memory fallback', () => {
    const state: { throwOnSet?: boolean } = {};
    const storage = fakeStorage(state);
    const s = createBrowserStore(storage);
    s.set('k', 'v1');
    state.throwOnSet = true;
    s.set('k', 'v2'); // lands only in the fallback because storage now throws
    s.remove('k');
    expect(storage.getItem('k')).toBeNull();
    expect(s.get('k')).toBeNull();
  });
});
