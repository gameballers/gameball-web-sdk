// @vitest-environment jsdom
import { WidgetHost } from '../../src/widget/widget-host';

type Win = Window & { GbSdk?: FakeGbSdk; GbLoadInit?: () => void };
const w = window as unknown as Win;

/** Same surface and order as js/gameball-init.js. */
class FakeGbSdk {
  settings: Record<string, unknown> = {};
  app: { openSpecificPage: (p: string) => void } | undefined;
  calls: string[] = [];
  reloads: Record<string, unknown>[] = [];
  init(s: Record<string, unknown>) {
    this.settings = Object.assign(this.settings, s);
    if (this.calls.includes('init')) this.reloads.push({ ...this.settings });
    this.calls.push('init');
  }
  getSettings() { return this.settings; }
  toggle() { this.calls.push('toggle'); }
  toggleDeeps(_e: unknown, hash: string) { this.calls.push(`deep:${hash}`); }
}

const loader = () => document.querySelector<HTMLScriptElement>('script[src*="gameball-init"]');
const loaderRuns = () => { w.GbSdk = new FakeGbSdk(); w.GbLoadInit!(); return w.GbSdk; };
const bundleBoots = (gb: FakeGbSdk) => { gb.app = { openSpecificPage: (p) => { gb.calls.push(`page:${p}`); } }; };
const revealed = () => document.dispatchEvent(new CustomEvent('gb:revealed'));

describe('WidgetHost', () => {
  beforeEach(() => { vi.useFakeTimers(); delete w.GbSdk; delete w.GbLoadInit; document.head.innerHTML = ''; document.body.innerHTML = ''; });
  afterEach(() => { vi.useRealTimers(); });

  it('starts once, with the customer identified right after init', () => {
    const host = new WidgetHost({ APIKey: 'KEY', lang: 'en', shop: 'x.myshopify.com' });
    host.start();
    host.setCustomer({ customerId: 'c1', attributes: { displayName: 'C' }, lang: 'ar', sessionToken: 'T' });
    vi.runOnlyPendingTimers();
    const gb = loaderRuns();
    expect(gb.settings).toMatchObject({ APIKey: 'KEY', lang: 'ar', shop: 'x.myshopify.com', playerUniqueId: 'c1', sessionToken: 'T', playerAttributes: { displayName: 'C' } });
    bundleBoots(gb); revealed();
    expect(gb.reloads).toHaveLength(0);
  });

  it('loads the given script and never passes its address to the widget', () => {
    new WidgetHost({ APIKey: 'KEY', scriptUrl: 'https://x.test/gameball-init.min.js' }).start();
    vi.advanceTimersByTime(0);
    expect(loader()?.src).toBe('https://x.test/gameball-init.min.js');
    expect(loaderRuns().settings).not.toHaveProperty('scriptUrl');
  });

  it('a customer identified while the widget downloads needs no reload', () => {
    const host = new WidgetHost({ APIKey: 'KEY', lang: 'en' });
    host.start(); vi.advanceTimersByTime(0);
    const gb = loaderRuns();
    host.setCustomer({ customerId: 'c1', lang: 'en' });
    expect(gb.settings.playerUniqueId).toBe('c1');
    bundleBoots(gb); revealed();
    expect(gb.reloads).toHaveLength(0);
  });

  it('a customer identified while the widget draws reloads it once it is ready', () => {
    const host = new WidgetHost({ APIKey: 'KEY', lang: 'en' });
    host.start(); vi.advanceTimersByTime(0);
    const gb = loaderRuns(); bundleBoots(gb);
    host.setCustomer({ customerId: 'c1', lang: 'en' });
    expect(gb.reloads).toHaveLength(0);
    revealed();
    expect(gb.reloads).toHaveLength(1);
  });

  it('reloads for another customer, drops the old token, and ignores a repeat', () => {
    const host = new WidgetHost({ APIKey: 'KEY', lang: 'en' });
    host.start();
    host.setCustomer({ customerId: 'c1', attributes: { displayName: 'One' }, lang: 'en', sessionToken: 'T1' });
    vi.advanceTimersByTime(0);
    const gb = loaderRuns(); bundleBoots(gb); revealed();
    host.setCustomer({ customerId: 'c1', attributes: { displayName: 'One' }, lang: 'en', sessionToken: 'T1' });
    expect(gb.reloads).toHaveLength(0);
    host.setCustomer({ customerId: 'c2', lang: 'en' });
    expect(gb.reloads).toEqual([{ APIKey: 'KEY', playerUniqueId: 'c2', playerAttributes: {}, sessionToken: undefined, lang: 'en' }]);
    expect(gb.settings.sessionToken).toBeUndefined();
  });

  it('opens once the widget is ready, on a page when asked, and closes only when open', () => {
    const host = new WidgetHost({ APIKey: 'KEY' });
    host.start(); vi.advanceTimersByTime(0);
    host.open({ name: 'wheel', id: 12 });
    const gb = loaderRuns(); bundleBoots(gb);
    expect(gb.calls).toEqual(['init']);
    revealed();
    expect(gb.calls).toEqual(['init', 'deep:home', 'page:details_wheel_12']);
    host.close();
    expect(gb.calls).not.toContain('toggle');
    document.body.innerHTML = '<div class="gb_main_container opened"></div>';
    host.close();
    expect(gb.calls).toContain('toggle');
  });

  it('never loads a second widget on a page that still has the old snippet', () => {
    const own = () => undefined;
    w.GbLoadInit = own;
    const host = new WidgetHost({ APIKey: 'KEY' });
    host.start(); vi.advanceTimersByTime(0);
    expect(loader()).toBeNull();
    expect(w.GbLoadInit).toBe(own);
  });
});
