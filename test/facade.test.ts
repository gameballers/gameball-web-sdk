// @vitest-environment jsdom
import { GameballSdk } from '../src/facade';
import { capacitorAdapter } from '../src/adapters/capacitor';
import { MemoryStore } from '../src/storage/key-value-store';
import { FakePrefetcher, FakePresenter } from './service/fakes';

const syncPayload = (messages: unknown[]) => JSON.stringify({ cooldownSeconds: 30, quietHours: null, messages });
const modal = (campaignId: number, trigger: Record<string, unknown>) => ({
  campaignId, variationId: 1, dispatchId: `d${campaignId}`, name: `C${campaignId}`, priority: 0, messageType: 2, trigger,
  contentMode: 'prerendered', content: { closeBehaviour: 'both' }, locale: { header: 'Hello', message: 'World' }, isTest: false,
});

function sdk(messages: unknown[] = []) {
  const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: JSON.parse(String(init?.body ?? '{}')), headers: (init?.headers ?? {}) as Record<string, string> });
    if (u.endsWith('/inapp-messages/sync')) return new Response(syncPayload(messages), { status: 200 });
    if (u.endsWith('/inapp-messages/events')) return new Response('{"accepted":1}', { status: 202 });
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  const presenter = new FakePresenter();
  const store = new MemoryStore();
  const g = new GameballSdk({ fetchImpl, store, presenter, prefetcher: new FakePrefetcher(), attachSession: () => () => {} });
  return { g, calls, presenter, store, byPath: (suffix: string) => calls.filter((c) => c.url.endsWith(suffix)) };
}
/** A campaign whose single button carries `action`. */
const modalWithButton = (campaignId: number, action: Record<string, unknown>) => ({
  ...modal(campaignId, { type: 'session_start' }),
  content: { closeBehaviour: 'both', buttons: [{ id: 'go', action }] },
  locale: { header: 'Hello', message: 'World', buttons: [{ id: 'go', text: 'Go' }] },
});
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('GameballSdk', () => {
  it('refuses to start before init and before a customer is known', async () => {
    const { g, calls } = sdk();
    g.startInAppMessaging();
    expect(g.isInAppMessagingStarted).toBe(false);
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging();
    expect(g.isInAppMessagingStarted).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('listens for app state through the adapter and Page Visibility together, and detaches both', async () => {
    const { g } = sdk([modal(1, { type: 'session_start' })]);
    let visibilityAttached = 0;
    let visibilityDetached = 0;
    let adapterDetached = 0;
    const listeners: ((state: 'active' | 'background') => void)[] = [];
    const g2 = new GameballSdk({
      fetchImpl: (async () => new Response('{"messages":[]}', { status: 200 })) as unknown as typeof fetch,
      store: new MemoryStore(),
      presenter: new FakePresenter(),
      prefetcher: new FakePrefetcher(),
      attachSession: () => { visibilityAttached += 1; return () => { visibilityDetached += 1; }; },
    });
    g2.init({
      apiKey: 'KEY',
      adapter: { onAppState: (listener) => { listeners.push(listener); return () => { adapterDetached += 1; }; } },
    });
    g2.startInAppMessaging({ customerId: 'c1' });
    await settle();
    // A native adapter does not replace the web signal: an undelivered appStateChange (Capacitor 8
    // on iOS) would otherwise leave the SDK with no session boundaries at all.
    expect(visibilityAttached).toBe(1);
    expect(listeners).toHaveLength(1);
    g2.stopInAppMessaging();
    expect(visibilityDetached).toBe(1);
    expect(adapterDetached).toBe(1);
    expect(g.isInAppMessagingStarted).toBe(false);
  });

  it('refuses an unsupported scheme before any opener sees it, adapter or host hook included', async () => {
    const opened: string[] = [];
    const { g } = sdk([modalWithButton(1, { type: 'open_url', url: 'javascript:alert(1)', external: true })]);
    g.init({ apiKey: 'KEY', adapter: { openUrl: async (url) => { opened.push(`adapter:${url}`); return true; } } });
    await g.identify('c1');
    g.startInAppMessaging({ openUrl: async (url) => { opened.push(`hook:${url}`); return true; } });
    await settle();
    // Neither the host's hook nor the platform adapter is handed a scripted URL to run.
    expect(opened).toEqual([]);
  });

  it('with the Capacitor adapter it registers as iOS, syncs as platform 1, and takes app state from the plugin', async () => {
    const { g, byPath } = sdk([modal(1, { type: 'session_start' })]);
    const listeners: unknown[] = [];
    let removals = 0;
    const App = {
      addListener(_event: 'appStateChange' | 'pause' | 'resume', listener: unknown) {
        listeners.push(listener);
        return { remove: () => { removals++; } };
      },
    } as unknown as Parameters<typeof capacitorAdapter>[0] extends { plugins?: { App?: infer A } } ? A : never;
    const capacitor = { getPlatform: () => 'ios', isNativePlatform: () => true, isPluginAvailable: () => false, Plugins: {} };
    g.init({ apiKey: 'KEY', lang: 'en', adapter: capacitorAdapter({ capacitor, plugins: { App } }) });
    await g.identify('c1');
    g.startInAppMessaging();
    await settle();
    expect(byPath('/customers')[0]!.body).toMatchObject({ osType: 'iOS' });
    expect(byPath('/inapp-messages/sync')[0]!.body).toMatchObject({ platform: 1 });
    // appStateChange, pause and resume are all subscribed, and stopping removes all three.
    expect(listeners).toHaveLength(3);
    g.stopInAppMessaging();
    expect(removals).toBe(3);
  });

  it('identify posts the customer as Web, then start syncs with platform 3, the language and the sdk version', async () => {
    const { g, byPath, presenter } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY', lang: 'en', apiBaseUrl: 'https://api.alpha.gameball.app' });
    await g.identify('c1', { preferredLanguage: 'ar' });
    expect(byPath('/customers')[0]!.body).toEqual({ customerId: 'c1', osType: 'Web', customerAttributes: { preferredLanguage: 'ar' } });
    g.startInAppMessaging();
    await settle();
    const sync = byPath('/inapp-messages/sync')[0]!;
    expect(sync.url).toBe('https://api.alpha.gameball.app/api/v4.0/integrations/inapp-messages/sync');
    expect(sync.body).toMatchObject({ customerId: 'c1', platform: 3, locale: 'en' });
    expect(String(sync.body.sdkVersion)).toMatch(/^web\//);
    expect(sync.headers.Lang).toBe('en');
    expect(g.isInAppMessagingStarted).toBe(true);
    expect(presenter.shownIds).toEqual(['1/1']);
  });

  it('the platform override changes the wire code', async () => {
    const { g, byPath } = sdk();
    g.init({ apiKey: 'KEY', platform: 'android' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    expect(byPath('/inapp-messages/sync')[0]!.body.platform).toBe(2);
  });

  it('sendEvent posts the event and triggers a matching campaign; logPurchase reports a purchase event', async () => {
    const { g, byPath, presenter } = sdk([modal(2, { type: 'event', name: 'add_to_cart', metadataFilters: [{ name: 'price', operator: 'Greater', value: 100 }] })]);
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    await g.sendEvent('add_to_cart', { price: 50 });
    expect(presenter.shownIds).toEqual([]);
    await g.sendEvent('add_to_cart', { price: 150 });
    expect(presenter.shownIds).toEqual(['2/1']);
    expect(byPath('/integrations/events')[0]!.body).toEqual({ customerId: 'c1', events: { add_to_cart: { price: 50 } } });
    await g.logPurchase({ productId: 'sku', price: 9.5, currency: 'USD' });
    expect(byPath('/integrations/events')[2]!.body).toEqual({ customerId: 'c1', events: { purchase: { productId: 'sku', price: 9.5, currency: 'USD', quantity: 1 } } });
  });

  it('observers see selected messages and can unsubscribe; the host overlay defers display', async () => {
    const { g, presenter } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY' });
    const seen: string[] = [];
    const off = g.onInAppMessage((m) => seen.push(m.id));
    g.setOverlayOpen(true);
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    expect(seen).toEqual(['1/1']);
    expect(presenter.shownIds).toEqual([]);
    g.setOverlayOpen(false);
    expect(presenter.shownIds).toEqual(['1/1']);
    off();
  });

  it('impressions reach the events endpoint with the platform code, and stop tears down', async () => {
    const { g, presenter, byPath, store } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    presenter.paint();
    g.stopInAppMessaging();
    await settle();
    const events = byPath('/inapp-messages/events')[0]!;
    expect(events.body).toMatchObject({ customerId: 'c1', platform: 3 });
    expect((events.body.events as { type: string }[]).map((e) => e.type)).toEqual(['impression', 'dismiss']);
    expect(g.isInAppMessagingStarted).toBe(false);
    expect(presenter.isShowing).toBe(false);
    // The stop-time flush must leave nothing behind, or the next start would resend it.
    expect(store.get('gameball_iam_analytics_outbox')).toBeNull();
  });

  it("switching customers keeps the previous customer's events attributed to them", async () => {
    const { g, presenter, byPath } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    presenter.paint();
    await g.identify('c2');
    await settle();
    expect(byPath('/inapp-messages/sync').map((c) => c.body.customerId)).toEqual(['c1', 'c2']);
    g.stopInAppMessaging();
    await settle();
    const first = byPath('/inapp-messages/events')[0]!.body;
    expect(first.customerId).toBe('c1');
    expect((first.events as { type: string }[]).map((e) => e.type)).toEqual(['impression', 'dismiss']);
  });

  it('a throwing onMessage neither blocks display nor starves listeners', async () => {
    const { g, presenter } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY' });
    const seen: string[] = [];
    g.onInAppMessage((m) => seen.push(m.id));
    g.startInAppMessaging({ customerId: 'c1', onMessage: () => { throw new Error('x'); } });
    await settle();
    expect(seen).toEqual(['1/1']);
    expect(presenter.shownIds).toEqual(['1/1']);
  });

  it('refuses a javascript: url from a campaign, in the same tab and in a new one, and still logs the click', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      for (const external of [false, true]) {
        const { g, presenter, byPath } = sdk([modalWithButton(1, { type: 'open_url', url: 'javascript:alert(1)', external })]);
        g.init({ apiKey: 'KEY' }); // no openUrl hook: the SDK's own opener has to refuse it
        g.startInAppMessaging({ customerId: 'c1' });
        await settle();
        presenter.paint();
        const before = window.location.href;
        presenter.tapButton();
        await settle();
        await settle();
        expect(window.location.href).toBe(before);
        expect(open).not.toHaveBeenCalled();
        expect(logs.mock.calls.flat()).toContain('[GameballIAM] refusing to open "javascript:alert(1)": unsupported scheme');
        const events = byPath('/inapp-messages/events')[0]!.body.events as { type: string; url?: string }[];
        expect(events.map((e) => e.type)).toEqual(['impression', 'click']);
        expect(events[1]!.url).toBe('javascript:alert(1)');
      }
    } finally {
      logs.mockRestore();
      open.mockRestore();
    }
  });

  it('opens an https url in a new tab when the campaign asks for one', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      const { g, presenter } = sdk([modalWithButton(1, { type: 'open_url', url: 'https://gameball.co/offers', external: true })]);
      g.init({ apiKey: 'KEY' });
      g.startInAppMessaging({ customerId: 'c1' });
      await settle();
      presenter.paint();
      presenter.tapButton();
      await settle();
      await settle();
      expect(open).toHaveBeenCalledWith('https://gameball.co/offers', '_blank', 'noopener,noreferrer');
    } finally {
      open.mockRestore();
    }
  });

  it('leaves no overlay behind when the real DOM presenter is torn down', async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.endsWith('/inapp-messages/sync')) return new Response(syncPayload([modal(1, { type: 'session_start' })]), { status: 200 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const g = new GameballSdk({ fetchImpl, store: new MemoryStore(), prefetcher: new FakePrefetcher(), attachSession: () => () => {} });
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(1);
    g.stopInAppMessaging();
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(0);
  });

  it('a start for another customer keeps the first customer on their own events', async () => {
    const { g, presenter, byPath } = sdk([modal(1, { type: 'session_start' })]);
    g.init({ apiKey: 'KEY' });
    g.startInAppMessaging({ customerId: 'c1' });
    await settle();
    presenter.paint();
    g.startInAppMessaging({ customerId: 'c2' });
    await settle();
    g.stopInAppMessaging();
    await settle();
    const first = byPath('/inapp-messages/events')[0]!.body;
    expect(first.customerId).toBe('c1');
    expect((first.events as { type: string }[]).map((e) => e.type)).toEqual(['impression', 'dismiss']);
  });

  it('a second identify for another customer refetches under the new id and drops the old language', async () => {
    const { g, byPath } = sdk();
    g.init({ apiKey: 'KEY' });
    await g.identify('c1', { preferredLanguage: 'ar' });
    g.startInAppMessaging();
    await settle();
    await g.identify('c2');
    await settle();
    expect(byPath('/inapp-messages/sync').map((c) => c.body.customerId)).toEqual(['c1', 'c2']);
    expect(byPath('/inapp-messages/sync').map((c) => c.body.locale)).toEqual(['ar', 'en']);
  });

  it('identify refuses a value the API would reject: logs it whatever the debug setting, sends nothing, changes nothing', async () => {
    const { g, calls } = sdk();
    g.init({ apiKey: 'KEY', debug: false });
    await g.identify('c1');
    const before = calls.length;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(g.identify('c2', { displayName: 'x'.repeat(500) })).rejects.toMatchObject({ name: 'GameballValidationError', field: 'displayName', limit: 100, length: 500 });
    expect(error).toHaveBeenCalledWith('[Gameball] identify: displayName is 500 characters; the limit is 100. Nothing was sent.');
    expect(calls.length).toBe(before);
    await g.sendEvent('e');
    expect(calls[calls.length - 1]!.body.customerId).toBe('c1'); // still the previous customer
    error.mockRestore();
  });

  it('startInAppMessaging resolves once the first sync and the session-start check are done', async () => {
    let releaseSync!: () => void;
    const syncHeld = new Promise<void>((resolve) => { releaseSync = resolve; });
    const presenter = new FakePresenter();
    const g = new GameballSdk({
      fetchImpl: (async (url: RequestInfo | URL) => {
        if (String(url).endsWith('/inapp-messages/sync')) {
          await syncHeld;
          return new Response(syncPayload([modal(3, { type: 'event', name: 'dashboard_page_view' })]), { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
      store: new MemoryStore(),
      presenter,
      prefetcher: new FakePrefetcher(),
      attachSession: () => () => {},
    });
    g.init({ apiKey: 'KEY' });
    let resolved = false;
    const started = g.startInAppMessaging({ customerId: 'c1' }).then(() => { resolved = true; });
    await settle();
    expect(resolved).toBe(false);
    // Sent while the sync is still in flight there is nothing to match yet — the reason a host waits.
    await g.sendEvent('dashboard_page_view');
    expect(presenter.shownIds).toEqual([]);
    releaseSync();
    await started;
    await g.sendEvent('dashboard_page_view');
    expect(presenter.shownIds).toEqual(['3/1']);
  });

  it('startInAppMessaging resolves at once when there is nothing to start', async () => {
    const { g, calls } = sdk();
    await expect(g.startInAppMessaging()).resolves.toBeUndefined();
    g.init({ apiKey: 'KEY' });
    await expect(g.startInAppMessaging()).resolves.toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it('the page language wins over the customer preference for messages and the widget', async () => {
    const { g, byPath } = sdk();
    g.init({ apiKey: 'KEY', lang: 'en' });
    await g.identify('c1', { preferredLanguage: 'ar' });
    g.startInAppMessaging();
    await settle();
    expect(byPath('/inapp-messages/sync').map((c) => c.body.locale)).toEqual(['en']);
  });
});

describe('GameballSdk session token refresh', () => {
  function tokenSdk(valid: Set<string>) {
    const calls: { path: string; token?: string }[] = [];
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const token = (init?.headers as Record<string, string>)['X-GB-Token'];
      calls.push({ path: String(url).replace(/^https:\/\/[^/]+\/api\//, ''), token });
      if (token && !valid.has(token)) return new Response('{"message":"the authorization token has expired"}', { status: 401 });
      return new Response(String(url).endsWith('/sync') ? syncPayload([]) : '{"variables":{}}', { status: 200 });
    }) as unknown as typeof fetch;
    const widgetTokens: string[] = [];
    const g = new GameballSdk({
      fetchImpl, store: new MemoryStore(), presenter: new FakePresenter(), prefetcher: new FakePrefetcher(), attachSession: () => () => {},
      createWidget: () => ({ start: () => {}, setCustomer: () => {}, open: () => {}, close: () => {}, setSessionToken: (t: string) => { widgetTokens.push(t); } }),
    });
    return { g, calls, widgetTokens };
  }

  it('setSessionToken swaps the token for the next requests and hands it to the widget, without a new sync', async () => {
    const { g, calls, widgetTokens } = tokenSdk(new Set(['A', 'B']));
    g.init({ apiKey: 'KEY', sessionToken: 'A', widget: true });
    await g.identify('c1'); g.startInAppMessaging(); await settle();
    const syncs = calls.filter((c) => c.path.endsWith('/sync')).length;
    g.setSessionToken('B');
    expect(widgetTokens).toEqual(['B']);
    await g.sendEvent('e');
    expect(calls[calls.length - 1]).toEqual({ path: 'v4.1/integrations/events', token: 'B' });
    expect(calls.filter((c) => c.path.endsWith('/sync')).length).toBe(syncs);
  });

  it('an expired token asks onSessionTokenExpired once for requests refused together, then retries each once', async () => {
    const valid = new Set(['FRESH']);
    let asked = 0;
    const { g, calls, widgetTokens } = tokenSdk(valid);
    g.init({ apiKey: 'KEY', sessionToken: 'STALE', widget: true, onSessionTokenExpired: async () => { asked++; return 'FRESH'; } });
    await Promise.all([g.identify('c1'), g.sendEvent('e')]);
    await g.identify('c1');
    expect(asked).toBe(1);
    expect(widgetTokens).toEqual(['FRESH']);
    expect(calls.filter((c) => c.token === 'FRESH').length).toBeGreaterThanOrEqual(2);
  });

  it('with no new token it gives up with one console error and does not ask again for the same token', async () => {
    let asked = 0;
    const { g, calls } = tokenSdk(new Set());
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    g.init({ apiKey: 'KEY', sessionToken: 'STALE', widget: false, onSessionTokenExpired: () => { asked++; return null; } });
    await g.identify('c1');
    await g.identify('c1');
    expect(asked).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain('the session token was refused');
    expect(calls.filter((c) => c.path.endsWith('customers'))).toHaveLength(2); // one each, no retry loop
    error.mockRestore();
  });
});

describe('GameballSdk and the widget', () => {
  function withWidget(messages: unknown[] = []) {
    const headers: Record<string, string>[] = [];
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(String(url).endsWith('/sync') ? syncPayload(messages) : '{}', { status: 200 });
    }) as unknown as typeof fetch;
    const presenter = new FakePresenter();
    const widget = { settings: null as Record<string, unknown> | null, customers: [] as Record<string, unknown>[], calls: [] as string[] };
    const g = new GameballSdk({
      fetchImpl, store: new MemoryStore(), presenter, prefetcher: new FakePrefetcher(), attachSession: () => () => {},
      createWidget: (settings) => {
        widget.settings = settings;
        return { start: () => { widget.calls.push('start'); }, setCustomer: (c) => { widget.customers.push({ ...c }); }, open: (p) => { widget.calls.push(`open:${JSON.stringify(p)}`); }, close: () => { widget.calls.push('close'); } };
      },
    });
    return { g, widget, presenter, headers };
  }
  afterEach(() => { document.body.innerHTML = ''; });

  it('starts the widget with the same key, language and token, and passes settings through', () => {
    const { g, widget } = withWidget();
    g.init({ apiKey: 'KEY', lang: 'fr', sessionToken: 'T', widget: { shopify: true, shop: 's', APIKey: 'OTHER' } });
    expect(widget.settings).toEqual({ shopify: true, shop: 's', APIKey: 'KEY', lang: 'fr', sessionToken: 'T' });
    expect(widget.calls).toEqual(['start']);
  });

  it('stays off with widget: false and in a native app, unless the app asks for it', () => {
    const off = withWidget(); off.g.init({ apiKey: 'KEY', widget: false });
    off.g.showProfile();
    expect(off.widget.settings).toBeNull();
    const adapter = { platform: () => 'ios' as const };
    const native = withWidget(); native.g.init({ apiKey: 'KEY', adapter });
    expect(native.widget.settings).toBeNull();
    const asked = withWidget(); asked.g.init({ apiKey: 'KEY', adapter, widget: true });
    expect(asked.widget.settings).not.toBeNull();
  });

  it('identify reaches the widget at once, and a new customer never keeps the old token', async () => {
    const { g, widget, headers } = withWidget();
    g.init({ apiKey: 'KEY', sessionToken: 'T0' });
    const first = g.identify('c1', { preferredLanguage: 'ar' });
    expect(widget.customers).toEqual([{ customerId: 'c1', attributes: { preferredLanguage: 'ar' }, lang: 'ar', sessionToken: 'T0' }]);
    await first;
    expect(headers[headers.length - 1]!['X-GB-Token']).toBe('T0');
    await g.identify('c2');
    expect(widget.customers[widget.customers.length - 1]).toMatchObject({ customerId: 'c2', lang: 'en', sessionToken: undefined });
    expect(headers[headers.length - 1]).not.toHaveProperty('X-GB-Token');
    await g.identify('c2', {}, { sessionToken: 'T2' });
    expect(headers[headers.length - 1]!['X-GB-Token']).toBe('T2');
  });

  it('a store that names the customer in the widget settings starts messages without registering them again', async () => {
    const { g, widget, headers } = withWidget();
    g.init({ apiKey: 'KEY', lang: 'pt-BR', sessionToken: 'T', widget: { playerUniqueId: '7', playerAttributes: { email: 'a@b.c' } } });
    expect(widget.settings).toMatchObject({ playerUniqueId: '7', playerAttributes: { email: 'a@b.c' }, lang: 'pt-BR' });
    g.startInAppMessaging({ customerId: '7' }); await settle();
    expect(widget.customers).toEqual([{ customerId: '7', lang: 'pt-BR', sessionToken: 'T' }]);
    expect(headers).toHaveLength(1); // the sync, and no customers request
    expect(headers[0]!.Lang).toBe('pt');
    g.stopInAppMessaging();
  });

  it('a message waits while the widget is open and shows after it closes', async () => {
    const { g, presenter } = withWidget([modal(1, { type: 'session_start' })]);
    document.body.innerHTML = '<div class="gb_main_container opened"></div>';
    g.init({ apiKey: 'KEY' });
    await g.identify('c1');
    g.startInAppMessaging(); await settle(); await settle();
    expect(presenter.isShowing).toBe(false);
    document.body.innerHTML = '';
    await new Promise((r) => setTimeout(r, 350));
    expect(presenter.isShowing).toBe(true);
    g.stopInAppMessaging();
  });
});
