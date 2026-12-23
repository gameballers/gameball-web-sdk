// @vitest-environment jsdom
import { attachVisibilitySession } from '../../src/service/session';

describe('attachVisibilitySession', () => {
  let state: DocumentVisibilityState = 'visible';
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  });

  it('maps hidden/visible and pagehide onto pause/resume, and detaches', () => {
    const target = { onAppPaused: vi.fn(), onAppResumed: vi.fn() };
    const detach = attachVisibilitySession(target, document, window);
    state = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(target.onAppPaused).toHaveBeenCalledTimes(1);
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(target.onAppResumed).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(target.onAppPaused).toHaveBeenCalledTimes(2);
    detach();
    state = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(target.onAppPaused).toHaveBeenCalledTimes(2);
  });
});
