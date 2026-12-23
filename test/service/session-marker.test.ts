import { SESSION_MARKER_KEY, StoredSessionMarker } from '../../src/service/session-marker';
import { createBrowserStore } from '../../src/storage/key-value-store';

describe('StoredSessionMarker', () => {
  it('returns the last page this customer left, and nothing for another customer', () => {
    const marker = new StoredSessionMarker(createBrowserStore(null));
    expect(marker.lastPage('c1')).toBeNull();
    marker.markLeft('c1', 1_000, true);
    expect(marker.lastPage('c1')).toEqual({ leftAt: 1_000, sessionStartEvaluated: true });
    expect(marker.lastPage('c2')).toBeNull();
    marker.markLeft('c1', 2_000, false);
    expect(marker.lastPage('c1')).toEqual({ leftAt: 2_000, sessionStartEvaluated: false });
  });
  it('a stored value without the flag counts as not evaluated', () => {
    const store = createBrowserStore(null);
    store.set(SESSION_MARKER_KEY, JSON.stringify({ customerId: 'c1', leftAt: 1_000 }));
    expect(new StoredSessionMarker(store).lastPage('c1')).toEqual({ leftAt: 1_000, sessionStartEvaluated: false });
  });
  it('ignores a damaged value', () => {
    const store = createBrowserStore(null);
    const marker = new StoredSessionMarker(store);
    for (const raw of ['not json', 'null', '{"customerId":"c1","leftAt":"x"}', '[1]']) {
      store.set(SESSION_MARKER_KEY, raw);
      expect(marker.lastPage('c1')).toBeNull();
    }
  });
});
