import type { GameballAdapter, Platform } from './adapter';
import { BatchedMessageAnalytics } from './analytics/analytics';
import { GameballApiClient, DEFAULT_API_BASE_URL } from './api/client';
import { DISPLAY_HISTORY_KEY, StoredFrequencyCap } from './evaluation/frequency-cap';
import { iamLog, setLogEnabled, integrationError } from './log';
import { checkCustomer } from './models/customer-checks';
import type { ClickAction, InAppMessage, MessageButton } from './models/message';
import { PURCHASE_EVENT_NAME } from './models/trigger';
import { CachingVariableSource } from './personalisation/variable-source';
import { detectPlatform, osTypeFor, platformCode, resolveLanguage, resolveWidgetLanguage } from './platform';
import { ImageArtworkPrefetcher } from './presentation/artwork-prefetcher';
import { DomPresenter } from './presentation/dom-presenter';
import type { ArtworkPrefetcher, MessagePresenter } from './presentation/presenter';
import { InAppMessagingService, type BeforeDisplay, type DisplayDecision, type OnAction } from './service/in-app-messaging-service';
import { attachVisibilitySession } from './service/session';
import { StoredCampaignCache } from './source/campaign-cache';
import { HttpMessageSource } from './source/message-source';
import { createBrowserStore, type KeyValueStore } from './storage/key-value-store';
import { StoredSessionMarker } from './service/session-marker';
import { SDK_VERSION } from './version';
import { WidgetHost, isWidgetOpen, type WidgetPage, type WidgetSettings } from './widget/widget-host';

export type { BeforeDisplay, DisplayDecision, OnAction, WidgetPage, WidgetSettings };

export interface GameballInitConfig {
  apiKey: string;
  /** Two-letter code, or one with a region (`pt-BR`, which messages read as `pt`); default `en`. It wins over the identified customer's `preferredLanguage`, which is used only when this is not set. */
  lang?: string;
  apiBaseUrl?: string;
  /** Override the detected platform (`web` in browsers, `ios`/`android` through the Capacitor adapter). */
  platform?: Platform;
  appVersion?: string;
  adapter?: GameballAdapter;
  /** Console diagnostics, prefixed `[GameballIAM]`. Default true during the beta. */
  debug?: boolean;
  /** The customer's token, created by your server. Sent with the widget's and the SDK's requests; with one, every SDK call uses the v4.1 API. */
  sessionToken?: string;
  /**
   * Called when Gameball refuses the token (it expired, or it belongs to another customer). Return a new
   * one (or a promise of it): the SDK and the widget switch to it and the refused request is retried once.
   * Return nothing to give up; one console error says so. Called once for any number of requests refused together.
   */
  onSessionTokenExpired?: () => string | null | undefined | Promise<string | null | undefined>;
  /** The Gameball widget. On by default in browsers and off in Capacitor apps; `false` turns it off, an object passes settings to it. */
  widget?: boolean | WidgetSettings;
}

export interface IdentifyOptions {
  /** This customer's token. A new customer without one never inherits the previous customer's. */
  sessionToken?: string;
}

export interface StartInAppMessagingOptions {
  /** Defaults to the last identified customer. */
  customerId?: string;
  sessionTimeoutSeconds?: number;
  beforeDisplay?: BeforeDisplay;
  onAction?: OnAction;
  onNavigate?: (route: string, args?: Record<string, unknown>) => void;
  /** Every selected message, whatever the host then decides. */
  onMessage?: (message: InAppMessage) => void;
  openUrl?: (url: string, external: boolean) => boolean | Promise<boolean>;
  requestPushPermission?: () => Promise<boolean>;
}

export interface PurchaseInput {
  productId: string;
  price: number;
  currency: string;
  quantity?: number;
  properties?: Record<string, unknown>;
}

/** Test seam: everything that touches the network, storage or the DOM can be replaced. */
export interface FacadeDeps {
  fetchImpl?: typeof fetch;
  store?: KeyValueStore;
  presenter?: MessagePresenter;
  prefetcher?: ArtworkPrefetcher;
  attachSession?: typeof attachVisibilitySession;
  createWidget?: (settings: WidgetSettings) => Pick<WidgetHost, 'start' | 'setCustomer' | 'open' | 'close'> & Partial<Pick<WidgetHost, 'setSessionToken'>>;
}

const WIDGET_CLOSE_POLL_MS = 300;

const CLOSE_LABELS: Record<string, string> = { en: 'Close', ar: 'إغلاق', fr: 'Fermer' };

export class GameballSdk {
  readonly version = SDK_VERSION;

  private config: GameballInitConfig | null = null;
  private api: GameballApiClient | null = null;
  private service: InAppMessagingService | null = null;
  private detachSession: (() => void) | null = null;
  private customerId: string | null = null;
  /** Set as soon as identify() is called; `customerId` follows once the request has settled. */
  private identifiedId: string | null = null;
  private preferredLanguage: string | null = null;
  private appVersion = '';
  private overlayOpen = false;
  private readonly listeners = new Set<(message: InAppMessage) => void>();
  private store: KeyValueStore | null = null;
  private presenter: MessagePresenter | null = null;
  private sessionToken: string | undefined;
  /** One refresh at a time, shared by every request refused together. */
  private refreshing: Promise<boolean> | null = null;
  /** A token that was refused and could not be replaced: not asked about again until the token changes. */
  private refusedToken: string | undefined;
  private widget: ReturnType<NonNullable<FacadeDeps['createWidget']>> | null = null;
  private widgetCloseWatch: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: FacadeDeps = {}) {}

  init(config: GameballInitConfig): void {
    if (!config.apiKey) { iamLog('init ignored: apiKey is required'); return; }
    this.config = { ...config };
    if (config.debug !== undefined) setLogEnabled(config.debug);
    this.appVersion = config.appVersion ?? '';
    if (!config.appVersion && config.adapter?.appVersion) {
      config.adapter.appVersion().then((v) => { if (v) this.appVersion = v; }, () => undefined);
    }
    this.sessionToken = config.sessionToken;
    this.store = this.deps.store ?? createBrowserStore();
    this.api = new GameballApiClient({
      apiKey: () => this.config?.apiKey ?? '',
      baseUrl: () => this.config?.apiBaseUrl ?? DEFAULT_API_BASE_URL,
      lang: () => this.lang(),
      platformCode: () => platformCode(this.platform()),
      appVersion: () => this.appVersion,
      sdkVersion: SDK_VERSION,
      sessionToken: () => this.sessionToken,
      onTokenRefused: () => this.refreshToken(),
      fetchImpl: this.deps.fetchImpl,
    });
    iamLog(`init: platform ${this.platform()}, sdk web/${SDK_VERSION}`);
    if (typeof window === 'undefined') return;
    this.startWidget(config);
  }

  /** Opens the widget on the customer's profile, or on a page of it (`'wheel'`, `{ name: 'wheel', id: 123 }`). */
  showProfile(page?: WidgetPage): void { this.requireWidget('showProfile')?.open(page); }
  openWidget(): void { this.requireWidget('openWidget')?.open(); }
  closeWidget(): void { this.requireWidget('closeWidget')?.close(); }

  /**
   * A new token for the customer already identified, for example when your session renews. The next SDK
   * requests carry it and the widget takes it in place: no reload, no new sync, nothing on screen changes.
   * A different customer goes through identify().
   */
  setSessionToken(sessionToken: string): void {
    if (typeof sessionToken !== 'string' || !sessionToken) { integrationError('setSessionToken: pass the token as a non-empty string. Nothing changed.'); return; }
    this.sessionToken = sessionToken;
    this.refusedToken = undefined;
    this.widget?.setSessionToken?.(sessionToken);
  }

  private refreshToken(): Promise<boolean> {
    const refused = this.sessionToken;
    if (!refused || refused === this.refusedToken) return Promise.resolve(false);
    return this.refreshing ??= (async () => {
      const provide = this.config?.onSessionTokenExpired;
      let next: string | null | undefined;
      if (provide) {
        try { next = await provide(); } catch (error) { iamLog(`onSessionTokenExpired threw (${String(error)})`); }
      }
      if (this.sessionToken !== refused) return true; // setSessionToken() ran meanwhile
      if (typeof next === 'string' && next && next !== refused) { this.setSessionToken(next); return true; }
      this.refusedToken = refused;
      integrationError(provide
        ? 'the session token was refused (expired, or another customer\'s) and onSessionTokenExpired gave no new one. Requests that need it fail until setSessionToken() is called.'
        : 'the session token was refused (expired, or another customer\'s). Pass a new one with Gameball.setSessionToken(), or give init() an onSessionTokenExpired callback.');
      return false;
    })().finally(() => { this.refreshing = null; });
  }

  /** Registers or updates the customer and makes them the target of messaging. */
  async identify(customerId: string, attributes: Record<string, unknown> = {}, options: IdentifyOptions = {}): Promise<void> {
    const api = this.requireApi('identify');
    if (!api) return;
    // Checked before any state changes: a refused customer leaves messaging and the widget as they were.
    const problem = checkCustomer(customerId, attributes);
    if (problem) { integrationError(problem.message); throw problem; }
    // Both before the request: the token has to be on it, and the widget starts in the next task
    // and has to start with this customer.
    const isNew = this.identifiedId !== null && this.identifiedId !== customerId;
    this.identifiedId = customerId;
    if (options.sessionToken) this.sessionToken = options.sessionToken;
    else if (isNew) this.sessionToken = undefined;
    const preferredNow = preferredLanguageOf(attributes) ?? (isNew ? null : this.preferredLanguage);
    this.widget?.setCustomer({ customerId, attributes, lang: resolveWidgetLanguage(this.config?.lang, preferredNow), sessionToken: this.sessionToken });
    // Register before repointing, so the switch never happens while the registration is still in
    // flight. A failed request still switches (the client never throws) — the mobile SDKs do the
    // same — but the order is now deterministic either way.
    const ok = await api.initializeCustomer(customerId, attributes, osTypeFor(this.platform()));
    if (!ok) iamLog(`identify: the customers request failed; messaging continues for "${customerId}" with the local state`);
    const previous = this.customerId;
    this.customerId = customerId;
    if (this.identifiedId !== customerId) return; // a later identify() already took over
    const preferred = preferredLanguageOf(attributes);
    // A language belongs to the customer who declared it: a new customer with no preference
    // falls back to init({ lang }), never to whatever the previous one preferred.
    if (preferred) this.preferredLanguage = preferred;
    else if (previous !== customerId) this.preferredLanguage = null;
    this.service?.onCustomerChanged(customerId);
  }

  /** Sends a custom event; the same properties feed the trigger engine locally, before the request. */
  async sendEvent(name: string, properties: Record<string, unknown> = {}): Promise<void> {
    const api = this.requireApi('sendEvent');
    if (!api) return;
    if (!this.customerId) { iamLog('sendEvent ignored: identify a customer first'); return; }
    try { this.service?.onCustomEvent(name, properties); } catch (error) { iamLog(`onCustomEvent hook failed (${String(error)})`); }
    await api.sendEvent(this.customerId, name, properties);
  }

  /** A purchase is the reserved event `purchase` with its details as metadata (any-purchase and price-filtered campaigns match it). */
  logPurchase(input: PurchaseInput): Promise<void> {
    return this.sendEvent(PURCHASE_EVENT_NAME, {
      productId: input.productId, price: input.price, currency: input.currency, quantity: input.quantity ?? 1, ...(input.properties ?? {}),
    });
  }

  /**
   * Resolves once the first sync and the session-start check are done — at once when nothing
   * starts — so a host can hold an event that must see the synced campaigns. Never rejects.
   */
  startInAppMessaging(options: StartInAppMessagingOptions = {}): Promise<void> {
    if (typeof document === 'undefined' && !this.deps.presenter) { iamLog('startInAppMessaging ignored: no document (server-side render?)'); return Promise.resolve(); }
    const api = this.requireApi('startInAppMessaging');
    if (!api || !this.config || !this.store) return Promise.resolve();
    const customerId = options.customerId ?? this.customerId;
    if (!customerId) { iamLog('startInAppMessaging ignored: no customerId — pass one or call identify() first'); return Promise.resolve(); }
    this.customerId = customerId;
    if (this.identifiedId === null) {
      this.identifiedId = customerId;
      this.widget?.setCustomer({ customerId, lang: resolveWidgetLanguage(this.config.lang, this.preferredLanguage), sessionToken: this.sessionToken });
    }

    if (!this.service) {
      const adapter = this.config.adapter;
      const store = this.store;
      const cap = new StoredFrequencyCap(store);
      this.presenter = this.deps.presenter ?? new DomPresenter({
        dir: () => (this.lang() === 'ar' ? 'rtl' : document.documentElement.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr'),
        orientation: adapter?.orientation ? () => adapter.orientation!() : undefined,
        closeLabel: () => CLOSE_LABELS[this.lang()] ?? 'Close',
      });
      this.service = new InAppMessagingService({
        source: new HttpMessageSource((id) => api.sync(id), () => this.platform()),
        presenter: this.presenter,
        frequencyCap: cap,
        hasSurface: () => typeof document !== 'undefined' && !!document.body,
        campaignCache: new StoredCampaignCache(store, () => this.platform()),
        sessionMarker: new StoredSessionMarker(store),
        // Every event is pinned to the customer who saw the message when it is logged, so a
        // batch is always sent under that customer, whoever is identified when it drains.
        analytics: new BatchedMessageAnalytics({ store, send: (customerId, events) => api.sendMessageEvents(customerId, events) }),
        prefetcher: this.deps.prefetcher ?? new ImageArtworkPrefetcher(),
        variables: new CachingVariableSource({ store, fetcher: (id) => api.fetchVariables(id) }),
        isHostOverlayOpen: () => this.isScreenTaken(),
        navigate: (route, args) => {
          if (options.onNavigate) options.onNavigate(route, args);
          else iamLog(`navigate to "${route}" ignored: pass onNavigate to startInAppMessaging()`);
        },
        openUrl: async (url, external) => {
          // The allowlist guards every route out of the SDK, not only the built-in one: a host
          // hook and a platform adapter are handed campaign-authored URLs too, and an adapter
          // that opens `intent://` or `javascript:` on its platform would be doing it on our word.
          if (!isOpenable(url)) return false;
          if (options.openUrl) return options.openUrl(url, external);
          if (adapter?.openUrl) return adapter.openUrl(url, external);
          return defaultOpenUrl(url, external);
        },
        requestPushPermission: async () => {
          if (options.requestPushPermission) return options.requestPushPermission();
          if (adapter?.requestPushPermission) return adapter.requestPushPermission();
          return defaultRequestPushPermission();
        },
        emit: (message) => {
          try { options.onMessage?.(message); } catch (error) { iamLog(`onMessage threw (${String(error)})`); }
          for (const listener of this.listeners) { try { listener(message); } catch (error) { iamLog(`onInAppMessage listener threw (${String(error)})`); } }
        },
        sessionTimeoutMs: options.sessionTimeoutSeconds !== undefined ? options.sessionTimeoutSeconds * 1000 : undefined,
      });
      const attach = this.deps.attachSession ?? attachVisibilitySession;
      const service = this.service;
      // Both signals feed the service, because neither is sufficient alone: a native adapter is
      // precise (an app can background with no visibility change) but not always delivered — a
      // Capacitor 8 iOS app is scene-based, and @capacitor/app listens for the application-level
      // notifications UIKit no longer posts there — while Page Visibility always fires in the
      // WebView and `pagehide` is the last chance to flush. A second pause and a resume with no
      // pause are no-ops in the service, so the overlap costs nothing.
      const detachers: (() => void)[] = [];
      if (typeof document !== 'undefined' || this.deps.attachSession) detachers.push(attach(service));
      if (adapter?.onAppState) detachers.push(adapter.onAppState((state) => (state === 'background' ? service.onAppPaused() : service.onAppResumed())));
      this.detachSession = () => { for (const detach of detachers) detach(); };
      if (typeof window !== 'undefined') {
        // Another tab displaying a message must not be invisible to this one, or both would
        // spend the same cooldown slot (spec §8).
        const onStorage = (e: StorageEvent) => { if (e.key === DISPLAY_HISTORY_KEY) cap.reload(); };
        window.addEventListener('storage', onStorage);
        const previous = this.detachSession;
        this.detachSession = () => { previous?.(); window.removeEventListener('storage', onStorage); };
      }
      if (adapter?.orientation && typeof matchMedia === 'function') {
        const query = matchMedia('(orientation: portrait)');
        const onChange = () => service.onDisplayOpportunity();
        query.addEventListener('change', onChange);
        const previous = this.detachSession;
        this.detachSession = () => { previous?.(); query.removeEventListener('change', onChange); };
      }
    } else {
      if (options.beforeDisplay || options.onAction || options.onNavigate || options.onMessage || options.openUrl || options.requestPushPermission) {
        iamLog('startInAppMessaging: hooks ignored — messaging is already running; call stopInAppMessaging() first to change them');
      }
      if (options.sessionTimeoutSeconds !== undefined && options.sessionTimeoutSeconds * 1000 !== this.service.sessionTimeoutMs) {
        iamLog(`sessionTimeoutSeconds ignored: messaging is already running with ${this.service.sessionTimeoutMs / 1000}s. Call stopInAppMessaging() first to change it`);
      }
    }

    return this.service.start({ customerId, beforeDisplay: options.beforeDisplay, onAction: options.onAction })
      .catch((error: unknown) => { iamLog(`start failed (${String(error)})`); });
  }

  /** Call on logout. Dismisses anything on screen, clears per-customer state, flushes analytics. */
  stopInAppMessaging(): void {
    this.service?.stop();
    this.detachSession?.();
    this.detachSession = null;
    // The DomPresenter this facade built owns a host element and a MutationObserver; a host
    // presenter passed through deps only gets this if it opted in with a dispose().
    const presenter = this.presenter;
    if (presenter && typeof presenter.dispose === 'function') presenter.dispose();
    this.presenter = null;
    this.service = null;
    this.stopWatchingWidget();
  }

  get isInAppMessagingStarted(): boolean { return this.service?.isStarted ?? false; }

  /** Tell the SDK a host modal is open so messages wait; closing it retries the pending message. */
  setOverlayOpen(open: boolean): void {
    this.overlayOpen = open;
    if (!open) this.service?.onHostOverlayClosed();
  }

  /** Observation only: impression and click logging stay inside the SDK. Returns an unsubscribe function. */
  onInAppMessage(listener: (message: InAppMessage) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private lang(): string { return resolveLanguage(this.config?.lang, this.preferredLanguage); }
  private platform(): Platform { return this.config?.platform ?? detectPlatform(this.config?.adapter); }

  private startWidget(config: GameballInitConfig): void {
    if (this.widget) { iamLog('init: the widget is already running with its first settings'); return; }
    // The detected platform, not `config.platform`: that one only says which campaigns to ask for.
    const wanted = config.widget ?? detectPlatform(config.adapter) === 'web';
    if (!wanted || (typeof document === 'undefined' && !this.deps.createWidget)) return;
    const own = typeof wanted === 'object' ? wanted : {};
    if (config.apiBaseUrl && !own.scriptUrl) iamLog('init: apiBaseUrl does not move the widget; pass widget.scriptUrl to load the one for that environment');
    const settings: WidgetSettings = { ...own, APIKey: config.apiKey, lang: resolveWidgetLanguage(config.lang, this.preferredLanguage), sessionToken: this.sessionToken };
    this.widget = this.deps.createWidget?.(settings) ?? new WidgetHost(settings);
    this.widget.start();
  }

  private requireWidget(method: string) {
    if (!this.widget) iamLog(`${method} ignored: ${this.api ? 'the widget is off' : 'call init({ apiKey }) first'}`);
    return this.widget;
  }

  private isScreenTaken(): boolean {
    if (this.overlayOpen) return true;
    if (!isWidgetOpen()) return false;
    // The widget can be closed by its own buttons, so a message that waited for it has to look.
    this.widgetCloseWatch ??= setInterval(() => {
      if (isWidgetOpen()) return;
      this.stopWatchingWidget();
      this.service?.onHostOverlayClosed();
    }, WIDGET_CLOSE_POLL_MS);
    return true;
  }

  private stopWatchingWidget(): void {
    if (this.widgetCloseWatch !== null) clearInterval(this.widgetCloseWatch);
    this.widgetCloseWatch = null;
  }

  private requireApi(method: string): GameballApiClient | null {
    if (!this.api) iamLog(`${method} ignored: call init({ apiKey }) first`);
    return this.api;
  }
}

function preferredLanguageOf(attributes: Record<string, unknown>): string | null {
  const preferred = attributes.preferredLanguage;
  return typeof preferred === 'string' && preferred.length === 2 ? preferred : null;
}

/** Everything a link on the host page could do, and nothing a campaign should be able to script. */
const OPENABLE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** The one scheme policy, applied before any opener — built-in, host hook or platform adapter. */
export function isOpenable(url: string): boolean {
  const base = typeof window !== 'undefined' ? window.location.href : undefined;
  let resolved: URL;
  try {
    resolved = new URL(url, base);
  } catch {
    iamLog(`refusing to open "${url}": it is not a valid URL`);
    return false;
  }
  if (!OPENABLE_SCHEMES.has(resolved.protocol)) {
    iamLog(`refusing to open "${url}": unsupported scheme`);
    return false;
  }
  return true;
}

/** external → new tab (noopener); in-app → same tab. The scheme was checked by the caller. */
function defaultOpenUrl(url: string, external: boolean): boolean {
  if (typeof window === 'undefined') return false;
  const resolved = new URL(url, window.location.href);
  if (external) return window.open(resolved.href, '_blank', 'noopener,noreferrer') !== null;
  window.location.assign(resolved.href);
  return true;
}

async function defaultRequestPushPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

export type { ClickAction, InAppMessage, MessageButton };

/** The one instance both `import { Gameball }` and `window.Gameball` refer to. */
export const Gameball = new GameballSdk();
