import { iamLog } from '../log';
import { DEFAULT_WIDGET_SCRIPT_URL } from '../environment';

export { DEFAULT_WIDGET_SCRIPT_URL };
const REVEALED_EVENT = 'gb:revealed';
const CONTAINER_ID = 'gb_container_8247439015';
/** The widget never reveals itself when the program is off; a queued reload must not wait forever. */
const REVEAL_TIMEOUT_MS = 15_000;

/** Anything the widget's own `GbSdk.init` accepts, passed through as it is, plus where to load it from. */
export interface WidgetSettings extends Record<string, unknown> {
  scriptUrl?: string;
}

/** A widget page by name (`'wheel'`), or one campaign on it (`{ name: 'wheel', id: 123 }`). */
export type WidgetPage = string | { name: string; id?: string | number };

export interface WidgetCustomer {
  customerId: string;
  attributes?: Record<string, unknown>;
  lang: string;
  sessionToken?: string;
}

interface WidgetApp {
  openSpecificPage?: (page: string) => unknown;
}

interface GbSdkGlobal {
  app?: WidgetApp;
  init(settings: Record<string, unknown>): void;
  getSettings(): Record<string, unknown>;
  toggle(): void;
  toggleDeeps(e: unknown, hash: string): void;
}

type WidgetWindow = Window & { GbSdk?: GbSdkGlobal; GbLoadInit?: () => void };

/** Loads the Gameball widget and drives it through the public calls it already has. */
export class WidgetHost {
  private ready = false;
  private failed = false;
  private adopted = false;
  private reloadNeeded = false;
  private queue: (() => void)[] = [];
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private settings: Record<string, unknown>;
  private readonly scriptUrl: string;

  constructor(settings: WidgetSettings) {
    const { scriptUrl, ...rest } = settings;
    this.scriptUrl = scriptUrl ?? DEFAULT_WIDGET_SCRIPT_URL;
    this.settings = rest;
  }

  /** Waits one task, so an `identify()` right after `init()` starts the widget once, with that customer. */
  start(): void {
    setTimeout(() => {
      if (document.body) this.load();
      else document.addEventListener('DOMContentLoaded', () => this.load(), { once: true });
    }, 0);
  }

  setCustomer({ customerId, attributes, lang, sessionToken }: WidgetCustomer): void {
    // A page that still has the old widget snippet names its own customer there.
    if (this.adopted) return;
    const s = this.settings;
    const changed = s.playerUniqueId !== customerId || s.lang !== lang || s.sessionToken !== sessionToken;
    const patch: Record<string, unknown> = { playerUniqueId: customerId, lang, sessionToken };
    if (attributes) patch.playerAttributes = attributes;
    else if (s.playerUniqueId !== customerId) patch.playerAttributes = {};
    Object.assign(s, patch);

    const gb = widgetWindow().GbSdk;
    if (!gb) return; // load() reads the settings when it runs
    Object.assign(gb.getSettings(), patch);
    if (!changed || !gb.app) return; // the widget reads its settings when its own script starts
    if (this.ready) this.reload();
    else this.reloadNeeded = true;
  }

  /**
   * A new token for the same customer, swapped in place: the widget reads it on every request (its
   * ajax setup reads the settings object GbSdk.getSettings() returns; referrals and other features read
   * gb_data.settings), so there is no reload and nothing on screen changes.
   */
  setSessionToken(sessionToken: string): void {
    if (this.adopted) return;
    this.settings.sessionToken = sessionToken;
    const w = widgetWindow() as ReturnType<typeof widgetWindow> & { gb_data?: { settings?: Record<string, unknown> } };
    const live = w.GbSdk?.getSettings();
    if (live) live.sessionToken = sessionToken;
    if (w.gb_data?.settings) w.gb_data.settings.sessionToken = sessionToken;
  }

  /** Opens the widget on its first page, or on `page`. Waits for the widget if it is still loading. */
  open(page?: WidgetPage): void {
    this.whenReady(() => {
      const gb = widgetWindow().GbSdk;
      if (!gb) return;
      const route = page === undefined ? null : routeOf(page);
      // `home` opens the widget only if it is closed, unlike toggle().
      gb.toggleDeeps(undefined, 'home');
      if (route) void gb.app?.openSpecificPage?.(route);
    });
  }

  close(): void {
    this.queue = [];
    if (this.isOpen) widgetWindow().GbSdk?.toggle();
  }

  get isOpen(): boolean {
    return isWidgetOpen();
  }

  private load(): void {
    const w = widgetWindow();
    document.addEventListener(REVEALED_EVENT, () => this.onRevealed());
    if (w.GbSdk || w.GbLoadInit) {
      this.adopted = true;
      iamLog('widget: the page already loads it, so it is not loaded twice; remove the old widget snippet to let this SDK set its customer');
      if (w.GbSdk?.app && document.getElementById(CONTAINER_ID)) this.onRevealed();
      return;
    }
    w.GbLoadInit = () => { w.GbSdk?.init({ ...this.settings }); };
    const script = document.createElement('script');
    script.src = this.scriptUrl;
    script.async = true;
    script.onerror = () => {
      this.failed = true;
      this.queue = [];
      iamLog(`widget: could not load ${this.scriptUrl}`);
    };
    document.head.appendChild(script);
    this.waitForReveal();
  }

  private waitForReveal(): void {
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.revealTimer = null;
      if (this.ready || this.failed) return;
      iamLog('widget: it has not appeared yet (is the program active for this account?)');
      if (this.reloadNeeded && widgetWindow().GbSdk?.app) this.reload();
    }, REVEAL_TIMEOUT_MS);
  }

  private onRevealed(): void {
    if (this.revealTimer !== null) { clearTimeout(this.revealTimer); this.revealTimer = null; }
    if (this.reloadNeeded) { this.reload(); return; }
    this.ready = true;
    const queue = this.queue;
    this.queue = [];
    for (const run of queue) run();
  }

  private reload(): void {
    this.reloadNeeded = false;
    this.ready = false;
    this.waitForReveal();
    try {
      // Not GbSdk.initReload(): it starts the bundle already on the page and then a second copy of it, and
      // the two fight over the same container. init() loads one, with none of the last customer's data.
      document.getElementById(CONTAINER_ID)?.remove();
      widgetWindow().GbSdk?.init({ ...this.settings });
    } catch (error) {
      iamLog(`widget: could not switch customer (${String(error)})`);
    }
  }

  private whenReady(run: () => void): void {
    if (this.failed) { iamLog('widget: not available, its script did not load'); return; }
    if (this.ready) run();
    else this.queue.push(run);
  }
}

/** Read from the page, so it is right whoever opened the widget and whichever script loaded it. */
export function isWidgetOpen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('.gb_main_container.opened') !== null;
}

function routeOf(page: WidgetPage): string {
  const { name, id } = typeof page === 'string' ? { name: page, id: undefined } : page;
  const route = name.startsWith('details_') ? name : `details_${name}`;
  return id === undefined || id === '' ? route : `${route}_${id}`;
}

function widgetWindow(): WidgetWindow { return window as WidgetWindow; }
