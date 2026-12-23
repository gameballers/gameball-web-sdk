import type { GameballAdapter, Platform } from '../adapter';
import { iamLog } from '../log';

/**
 * Capacitor adapter. Lives behind the `@gameball/web-sdk/capacitor` subpath so a website never
 * downloads it, and it has **no build-time dependency on Capacitor**: every plugin is described
 * by a structural type and detected at runtime. A plugin the app did not install leaves its
 * adapter member undefined, which is how the facade falls back to the web default (spec §9).
 */

export interface PluginListenerHandleLike {
  remove(): Promise<void> | void;
}

export interface AppPluginLike {
  addListener(
    event: 'appStateChange',
    listener: (state: { isActive: boolean }) => void,
  ): PluginListenerHandleLike | Promise<PluginListenerHandleLike>;
  addListener(
    event: 'pause' | 'resume',
    listener: () => void,
  ): PluginListenerHandleLike | Promise<PluginListenerHandleLike>;
  getInfo?(): Promise<{ version?: string }>;
}

export interface BrowserPluginLike {
  open(options: { url: string; presentationStyle?: 'fullscreen' | 'popover' }): Promise<void>;
  close?(): Promise<void>;
}

export interface PushNotificationsPluginLike {
  requestPermissions(): Promise<{ receive: string }>;
}

export interface CapacitorGlobalLike {
  getPlatform?(): string;
  isNativePlatform?(): boolean;
  isPluginAvailable?(name: string): boolean;
  Plugins?: Record<string, unknown>;
}

export interface CapacitorAdapterOptions {
  /** Plugins the app imported. Anything omitted is looked up in Capacitor's own registry. */
  plugins?: {
    App?: AppPluginLike;
    Browser?: BrowserPluginLike;
    PushNotifications?: PushNotificationsPluginLike;
  };
  /** Test seam; defaults to the `Capacitor` global the native bridge installs. */
  capacitor?: CapacitorGlobalLike;
}

/** Schemes a message must never reach the WebView with, whatever the caller says (the facade filters first). */
const BLOCKED_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);

export function capacitorAdapter(options: CapacitorAdapterOptions = {}): GameballAdapter {
  const runtime = options.capacitor ?? (globalThis as { Capacitor?: CapacitorGlobalLike }).Capacitor;
  if (!runtime) {
    iamLog('capacitor: Capacitor runtime not found; web defaults apply');
    return { platform: () => 'web' };
  }

  const reported = safely(() => runtime.getPlatform?.()) ?? 'web';
  const platform: Platform = reported === 'ios' ? 'ios' : reported === 'android' ? 'android' : 'web';
  if (platform === 'web') {
    // An Ionic app served in a browser (`ionic serve`) is a website: Page Visibility, new tabs and
    // the browser's own permission prompt are the right behaviours, so define nothing.
    iamLog(reported === 'web' ? 'capacitor: running in a browser; web defaults apply' : `capacitor: platform "${reported}" is not native; web defaults apply`);
    return { platform: () => 'web' };
  }

  const app = plugin<AppPluginLike>('App', options.plugins?.App, runtime, '@capacitor/app', 'app state falls back to Page Visibility');
  const browser = plugin<BrowserPluginLike>('Browser', options.plugins?.Browser, runtime, '@capacitor/browser', 'links open in the system browser');
  const push = plugin<PushNotificationsPluginLike>('PushNotifications', options.plugins?.PushNotifications, runtime, '@capacitor/push-notifications', 'the push prompt falls back to Notification.requestPermission');

  const adapter: GameballAdapter = { platform: () => platform };

  if (app) {
    adapter.onAppState = (listener) => {
      // All three events, because on iOS none of them is complete on its own: a Capacitor 8 app is
      // scene-based, so UIKit does not post willResignActive and `appStateChange` only ever reports
      // `active`. didEnterBackground is still posted, and that is what `pause`/`resume` observe.
      // A repeated pause, and a resume with no pause, are no-ops in the service.
      const offs = [
        subscribe(() => app.addListener('appStateChange', (state) => listener(state.isActive ? 'active' : 'background'))),
        subscribe(() => app.addListener('pause', () => listener('background'))),
        subscribe(() => app.addListener('resume', () => listener('active'))),
      ];
      return () => { for (const off of offs) off(); };
    };
  }

  // Always defined on a native platform: the web default navigates the current tab for an in-app
  // link, which inside a WebView would replace the running app.
  adapter.openUrl = async (url, external) => {
    if (!openable(url)) return false;
    if (browser) {
      try {
        await browser.open({ url, presentationStyle: external ? 'fullscreen' : 'popover' });
        iamLog(`capacitor: opening ${url} in the browser sheet`);
        return true;
      } catch (error) {
        iamLog(`capacitor: browser sheet failed (${String(error)}); opening in the system browser`);
      }
    }
    if (typeof window === 'undefined') return false;
    iamLog(`capacitor: opening ${url} in the system browser`);
    // Capacitor's WKUIDelegate opens a _blank window natively and returns null for it, so the
    // return value cannot be read as failure the way it can on the web.
    window.open(url, '_blank');
    return true;
  };

  if (push) {
    adapter.requestPushPermission = async () => {
      try {
        const status = await push.requestPermissions();
        return status.receive === 'granted';
      } catch (error) {
        iamLog(`capacitor: push permission request failed (${String(error)})`);
        return false;
      }
    };
  }

  if (app?.getInfo) {
    adapter.appVersion = async () => {
      try {
        return (await app.getInfo!()).version;
      } catch (error) {
        iamLog(`capacitor: app version unavailable (${String(error)})`);
        return undefined;
      }
    };
  }

  adapter.orientation = () => {
    if (typeof matchMedia !== 'function') return undefined;
    return matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait';
  };

  return adapter;
}

/** One plugin event subscription that tolerates a sync handle, a promised handle and a failure. */
function subscribe(register: () => PluginListenerHandleLike | Promise<PluginListenerHandleLike>): () => void {
  let handle: PluginListenerHandleLike | null = null;
  let cancelled = false;
  const failed = (error: unknown) => iamLog(`capacitor: app state listener failed (${String(error)}); sessions fall back to Page Visibility`);
  try {
    const result = register();
    if (isPromise(result)) result.then((resolved) => { handle = resolved; if (cancelled) void remove(resolved); }, failed);
    else handle = result;
  } catch (error) {
    failed(error);
  }
  return () => { cancelled = true; if (handle) void remove(handle); };
}

function plugin<T>(name: string, passed: T | undefined, runtime: CapacitorGlobalLike, pkg: string, fallback: string): T | undefined {
  if (passed) return passed;
  const available = safely(() => runtime.isPluginAvailable?.(name));
  const registered = available === false ? undefined : (runtime.Plugins?.[name] as T | undefined);
  if (!registered) iamLog(`capacitor: ${pkg} not installed; ${fallback}`);
  return registered;
}

function openable(url: string): boolean {
  let resolved: URL;
  try {
    resolved = new URL(url, typeof window !== 'undefined' ? window.location.href : undefined);
  } catch {
    iamLog(`capacitor: refusing to open "${url}": it is not a valid URL`);
    return false;
  }
  if (BLOCKED_SCHEMES.has(resolved.protocol)) {
    iamLog(`capacitor: refusing to open "${url}": unsupported scheme`);
    return false;
  }
  return true;
}

function isPromise<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { then?: unknown } | null)?.then === 'function';
}

function remove(handle: PluginListenerHandleLike): void {
  try {
    const result = handle.remove();
    if (isPromise(result)) result.then(undefined, () => undefined);
  } catch {
    // A bridge that is already gone cannot be unsubscribed from; nothing to do.
  }
}

function safely<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}
