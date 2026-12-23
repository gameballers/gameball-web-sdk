// @vitest-environment jsdom
import { capacitorAdapter } from '../../src/adapters/capacitor';
import type {
  AppPluginLike, BrowserPluginLike, CapacitorGlobalLike, PluginListenerHandleLike, PushNotificationsPluginLike,
} from '../../src/adapters/capacitor';

const logs: string[] = [];
const logged = (needle: string): boolean => logs.some((l) => l.includes(needle));

type Global = typeof globalThis & { Capacitor?: CapacitorGlobalLike };
// The console spy is re-installed per test: the teardown restores window.open and matchMedia too.
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation((line: unknown) => { logs.push(String(line).replace('[GameballIAM] ', '')); }); });
afterEach(() => { logs.length = 0; delete (globalThis as Global).Capacitor; vi.restoreAllMocks(); });

/** A Capacitor global whose registry holds exactly the plugins the app imported. */
function capacitor(platform: string, plugins: Record<string, unknown> = {}): CapacitorGlobalLike {
  return {
    getPlatform: () => platform,
    isNativePlatform: () => platform !== 'web',
    isPluginAvailable: (name: string) => name in plugins,
    Plugins: plugins,
  };
}

function appPlugin(): AppPluginLike & { fire(isActive: boolean): void; emit(event: 'pause' | 'resume'): void; listeners: number; removals: number } {
  const state: ((payload: { isActive: boolean }) => void)[] = [];
  const simple: Record<'pause' | 'resume', (() => void)[]> = { pause: [], resume: [] };
  let removals = 0;
  const handle = (): PluginListenerHandleLike => ({ remove: () => { removals++; } });
  return {
    addListener(event: 'appStateChange' | 'pause' | 'resume', listener: ((payload: { isActive: boolean }) => void) & (() => void)): PluginListenerHandleLike {
      if (event === 'appStateChange') state.push(listener);
      else simple[event].push(listener);
      return handle();
    },
    async getInfo() { return { version: '4.2.0' }; },
    fire(isActive: boolean) { for (const l of state) l({ isActive }); },
    emit(event: 'pause' | 'resume') { for (const l of simple[event]) l(); },
    get listeners() { return state.length + simple.pause.length + simple.resume.length; },
    get removals() { return removals; },
  };
}

describe('capacitorAdapter', () => {
  describe('detection', () => {
    it('with no Capacitor runtime reports web and defines nothing else', () => {
      const adapter = capacitorAdapter();
      expect(adapter.platform?.()).toBe('web');
      expect(Object.keys(adapter)).toEqual(['platform']);
      expect(logged('capacitor: Capacitor runtime not found; web defaults apply')).toBe(true);
    });

    it('reports the native platform Capacitor reports', () => {
      expect(capacitorAdapter({ capacitor: capacitor('ios') }).platform?.()).toBe('ios');
      expect(capacitorAdapter({ capacitor: capacitor('android') }).platform?.()).toBe('android');
    });

    it('reads the Capacitor global off globalThis when no seam is passed', () => {
      (globalThis as Global).Capacitor = capacitor('ios');
      expect(capacitorAdapter().platform?.()).toBe('ios');
    });

    it('inside a browser (ionic serve) keeps every web default', () => {
      const adapter = capacitorAdapter({ capacitor: capacitor('web', { App: appPlugin() }) });
      expect(adapter.platform?.()).toBe('web');
      expect(Object.keys(adapter)).toEqual(['platform']);
      expect(logged('capacitor: running in a browser; web defaults apply')).toBe(true);
    });

    it('treats an unknown platform string as web', () => {
      expect(capacitorAdapter({ capacitor: capacitor('electron') }).platform?.()).toBe('web');
    });
  });

  describe('plugin lookup', () => {
    it('prefers the plugins the app passed over the Capacitor registry', () => {
      const passed = appPlugin();
      const registered = appPlugin();
      const adapter = capacitorAdapter({ capacitor: capacitor('ios', { App: registered }), plugins: { App: passed } });
      adapter.onAppState?.(() => {});
      expect(passed.listeners).toBe(3);
      expect(registered.listeners).toBe(0);
    });

    it('falls back to the Capacitor registry when the app passed nothing', () => {
      const registered = appPlugin();
      capacitorAdapter({ capacitor: capacitor('ios', { App: registered }) }).onAppState?.(() => {});
      expect(registered.listeners).toBe(3);
    });

    it('ignores a registry entry Capacitor reports as unavailable', () => {
      const cap = { ...capacitor('ios', { App: appPlugin() }), isPluginAvailable: () => false };
      expect(capacitorAdapter({ capacitor: cap }).onAppState).toBeUndefined();
    });

    it('names every missing plugin and the web default that takes over', () => {
      const adapter = capacitorAdapter({ capacitor: capacitor('ios') });
      expect(adapter.onAppState).toBeUndefined();
      expect(adapter.requestPushPermission).toBeUndefined();
      expect(adapter.appVersion).toBeUndefined();
      expect(logged('capacitor: @capacitor/app not installed; app state falls back to Page Visibility')).toBe(true);
      expect(logged('capacitor: @capacitor/browser not installed; links open in the system browser')).toBe(true);
      expect(logged('capacitor: @capacitor/push-notifications not installed; the push prompt falls back to Notification.requestPermission')).toBe(true);
    });
  });

  describe('app state', () => {
    it('maps isActive to the SDK states and stops on unsubscribe', () => {
      const app = appPlugin();
      const seen: string[] = [];
      const off = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).onAppState!((s) => seen.push(s));
      app.fire(false);
      app.fire(true);
      expect(seen).toEqual(['background', 'active']);
      // appStateChange, pause and resume: iOS delivers only some of them (see the adapter's note).
      expect(app.listeners).toBe(3);
      off();
      expect(app.removals).toBe(3);
    });

    it('also takes the plugin pause and resume events, the only background signal on iOS', () => {
      const app = appPlugin();
      const seen: string[] = [];
      capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).onAppState!((s) => seen.push(s));
      app.emit('pause');
      app.emit('resume');
      expect(seen).toEqual(['background', 'active']);
    });

    it('removes a handle the plugin returned as a promise', async () => {
      let removals = 0;
      const app: AppPluginLike = { addListener: () => Promise.resolve({ remove: () => { removals++; } }) };
      const off = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).onAppState!(() => {});
      off();
      await new Promise((r) => setTimeout(r, 0));
      expect(removals).toBe(3);
    });

    it('survives a plugin whose listener registration rejects', async () => {
      const app: AppPluginLike = { addListener: () => Promise.reject(new Error('no bridge')) };
      const off = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).onAppState!(() => {});
      await new Promise((r) => setTimeout(r, 0));
      expect(() => off()).not.toThrow();
      expect(logged('capacitor: app state listener failed')).toBe(true);
    });
  });

  describe('open url', () => {
    const browser = (): BrowserPluginLike & { opened: { url: string; presentationStyle?: string }[] } => {
      const opened: { url: string; presentationStyle?: string }[] = [];
      return { opened, async open(options) { opened.push(options); } };
    };

    it('opens an external link in a fullscreen sheet and an in-app link in a popover sheet', async () => {
      const b = browser();
      const adapter = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { Browser: b } });
      expect(await adapter.openUrl!('https://gameball.co/a', true)).toBe(true);
      expect(await adapter.openUrl!('https://gameball.co/b', false)).toBe(true);
      expect(b.opened).toEqual([
        { url: 'https://gameball.co/a', presentationStyle: 'fullscreen' },
        { url: 'https://gameball.co/b', presentationStyle: 'popover' },
      ]);
      expect(logged('capacitor: opening https://gameball.co/a in the browser sheet')).toBe(true);
    });

    it('without the browser plugin opens a new window, never navigating the WebView away from the app', async () => {
      // null is what Capacitor's WKUIDelegate returns for a window it opened natively, so the
      // adapter must not read it as failure.
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      const before = window.location.href;
      const adapter = capacitorAdapter({ capacitor: capacitor('ios') });
      expect(await adapter.openUrl!('https://gameball.co/c', false)).toBe(true);
      expect(open).toHaveBeenCalledWith('https://gameball.co/c', '_blank');
      // The WebView still shows the app: an in-app link never becomes a same-document navigation.
      expect(window.location.href).toBe(before);
      expect(logged('capacitor: opening https://gameball.co/c in the system browser')).toBe(true);
    });

    it('falls back to the system browser when the sheet fails', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(window);
      const b: BrowserPluginLike = { open: () => Promise.reject(new Error('no sheet')) };
      const adapter = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { Browser: b } });
      expect(await adapter.openUrl!('https://gameball.co/d', true)).toBe(true);
      expect(open).toHaveBeenCalledWith('https://gameball.co/d', '_blank');
      expect(logged('capacitor: browser sheet failed')).toBe(true);
    });

    it('refuses a scripted url even though the facade filters first', async () => {
      const b = browser();
      const open = vi.spyOn(window, 'open').mockReturnValue(window);
      const adapter = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { Browser: b } });
      // eslint-disable-next-line no-script-url -- the point of the test
      expect(await adapter.openUrl!('javascript:alert(1)', true)).toBe(false);
      expect(await adapter.openUrl!('data:text/html,<script>alert(1)</script>', false)).toBe(false);
      expect(b.opened).toHaveLength(0);
      expect(open).not.toHaveBeenCalled();
      expect(logged('refusing to open')).toBe(true);
    });
  });

  describe('push permission', () => {
    const push = (receive: string): PushNotificationsPluginLike => ({ requestPermissions: async () => ({ receive }) });

    it('is granted only when the native prompt says so', async () => {
      const granted = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { PushNotifications: push('granted') } });
      const denied = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { PushNotifications: push('denied') } });
      expect(await granted.requestPushPermission!()).toBe(true);
      expect(await denied.requestPushPermission!()).toBe(false);
    });

    it('is denied when the plugin throws', async () => {
      const plugin: PushNotificationsPluginLike = { requestPermissions: () => Promise.reject(new Error('no bridge')) };
      const adapter = capacitorAdapter({ capacitor: capacitor('ios'), plugins: { PushNotifications: plugin } });
      expect(await adapter.requestPushPermission!()).toBe(false);
      expect(logged('capacitor: push permission request failed')).toBe(true);
    });
  });

  describe('app version and orientation', () => {
    it('reads the native app version, and reports undefined when the plugin fails', async () => {
      const app = appPlugin();
      expect(await capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).appVersion!()).toBe('4.2.0');
      const broken: AppPluginLike = { addListener: () => ({ remove: () => {} }), getInfo: () => Promise.reject(new Error('x')) };
      expect(await capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: broken } }).appVersion!()).toBeUndefined();
    });

    it('has no appVersion when the plugin cannot report one', () => {
      const app: AppPluginLike = { addListener: () => ({ remove: () => {} }) };
      expect(capacitorAdapter({ capacitor: capacitor('ios'), plugins: { App: app } }).appVersion).toBeUndefined();
    });

    it('reads the WebView orientation from the media query', () => {
      const adapter = capacitorAdapter({ capacitor: capacitor('ios') });
      const query = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
      expect(adapter.orientation?.()).toBe('landscape');
      query.mockReturnValue({ matches: false } as MediaQueryList);
      expect(adapter.orientation?.()).toBe('portrait');
    });
  });
});
