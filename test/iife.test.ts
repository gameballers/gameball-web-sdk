// @vitest-environment jsdom
import { Gameball } from '../src/facade';

describe('script build entry', () => {
  it('exposes window.Gameball', async () => {
    await import('../src/iife');
    const w = window as unknown as { Gameball?: { init: unknown; version: string } };
    expect(typeof w.Gameball?.init).toBe('function');
    expect(typeof w.Gameball?.version).toBe('string');
    expect(w.Gameball).toBe(Gameball); // the script build and the module export are one instance
  });
});
