import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { RUN_FILE, type RunInfo } from './global-setup';

// `window.Gameball` is already declared by src/iife.ts (the same tsconfig program); only the panel's
// own state needs a declaration here.
/** What both sample panels publish for scripted control (the SDK instance they imported or loaded). */
interface PanelState {
  log: string[];
  lastMessage: unknown;
  sdk: {
    sendEvent(name: string, properties?: Record<string, unknown>): Promise<void>;
    stopInAppMessaging(): void;
  };
}

declare global {
  interface Window {
    __gbQA?: PanelState;
  }
}

export const run: RunInfo = JSON.parse(readFileSync(RUN_FILE, 'utf8')) as RunInfo;

/** The public message shape the panel stores from onInAppMessage (the fields the tests read). */
export interface SelectedMessage {
  id: string;
  campaignId: number;
  type: 'slideup' | 'modal' | 'fullscreen' | 'unsupported';
  header: string | null;
  body: string | null;
  imageUrl: string | null;
  clickAction: { type: string; url?: string; external?: boolean; route?: string } | null;
  buttons: { id: string; text: string; action: { type: string; url?: string; external?: boolean; route?: string } }[];
  showCloseButton: boolean;
  dismissOnScrimTap: boolean;
  autoDismissMs: number | null;
  layout: string;
}

/** One captured `POST …/inapp-messages/events` body. */
export interface EventsPost {
  customerId: string;
  platform: number;
  events: { type: string; campaignId: number; buttonId?: string; url?: string; eventUid: string }[];
}

/** Adds evidence to the current test's result note (picked up by the results reporter). */
export function note(text: string): void {
  test.info().annotations.push({ type: 'note', description: text });
}

/**
 * A button whose action keeps the test page alive: dismiss, then navigate (host hook), then push
 * permission (stubbed), then an external open_url (window.open stubbed). An in-app open_url would
 * navigate the tab away, so it is never chosen here.
 */
export function safeButton(message: SelectedMessage): SelectedMessage['buttons'][number] | undefined {
  const order = ['dismiss', 'navigate', 'request_push_permission'];
  for (const type of order) {
    const b = message.buttons.find((x) => x.action.type === type);
    if (b) return b;
  }
  return message.buttons.find((x) => x.action.type === 'open_url' && x.action.external);
}

/** The account's cooldown between two displays, plus a margin. */
export const COOLDOWN_MS = 11_000;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Page object over examples/vanilla-site: the panel controls, the SDK log and the overlay. */
export class QaPanel {
  readonly eventsPosts: EventsPost[] = [];
  readonly layer: Locator;
  readonly slideup: Locator;
  readonly card: Locator;
  readonly fullscreen: Locator;
  readonly close: Locator;
  readonly scrim: Locator;

  private constructor(readonly page: Page) {
    this.layer = page.locator('gameball-iam .gb-layer');
    this.slideup = page.locator('gameball-iam .gb-slideup');
    this.card = page.locator('gameball-iam .gb-card');
    this.fullscreen = page.locator('gameball-iam .gb-fullscreen');
    this.close = page.locator('gameball-iam .gb-close');
    this.scrim = page.locator('gameball-iam .gb-scrim');
  }

  /**
   * Opens the sample for this run's customer with a clean SDK storage, captures every analytics
   * request, and waits for the panel to be ready. Does not start messaging.
   */
  static async open(page: Page, opts: { lang?: string; customer?: string; freshHistory?: boolean; keepOutbox?: boolean } = {}): Promise<QaPanel> {
    const panel = new QaPanel(page);
    // Stubs the two browser APIs a campaign action can reach, so tests observe them instead of
    // opening tabs or prompting: window.open records its URL, Notification grants permission.
    await page.addInitScript(() => {
      const w = window as unknown as { __gbOpened: string[]; open: (url?: string | URL) => Window | null; Notification: unknown };
      w.__gbOpened = [];
      w.open = (url?: string | URL) => { w.__gbOpened.push(String(url)); return null; };
      w.Notification = { permission: 'default', requestPermission: () => Promise.resolve('granted') };
    });
    await page.route('**/inapp-messages/events', async (route) => {
      const body = route.request().postDataJSON() as EventsPost | null;
      if (body) panel.eventsPosts.push(body);
      await route.continue();
    });
    const params = new URLSearchParams({ customer: opts.customer ?? run.customerId, lang: opts.lang ?? 'en', widget: 'off' });
    // Each Playwright project points at a different sample (vanilla, React, …); the panel path comes from its metadata.
    const panelPath = (test.info().project.metadata as { panelPath?: string }).panelPath ?? '/examples/vanilla-site/';
    await page.goto(`${panelPath}?${params.toString()}`);
    // Each test gets a fresh browser context, so the display history is normally empty here and the
    // shared account's foreign once-ever session-start campaigns show (and are settled) once per test;
    // `freshHistory` only matters when a context is reused (--ui, --repeat-each). Everything else starts clean, and the account
    // cooldown left by the previous test is waited out before the page is handed over.
    await panel.clearStorage(opts.freshHistory ? 'all' : opts.keepOutbox ? 'keep-history-and-outbox' : 'keep-history');
    await panel.waitForFloor();
    await panel.waitLog(/^ready/);
    return panel;
  }

  async clearStorage(mode: 'all' | 'keep-history' | 'keep-history-and-outbox' = 'all'): Promise<void> {
    const keep = mode === 'all' ? [] : mode === 'keep-history' ? ['gameball_iam_display_history'] : ['gameball_iam_display_history', 'gameball_iam_analytics_outbox'];
    await this.page.evaluate((kept) => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('gameball_iam_') && !kept.includes(k))
        .forEach((k) => localStorage.removeItem(k));
    }, keep);
  }

  /** Waits until the account cooldown since the last stored display has lapsed. */
  async waitForFloor(): Promise<void> {
    const last = await this.page.evaluate(() => {
      try {
        const raw = localStorage.getItem('gameball_iam_display_history');
        if (!raw) return null;
        const envelope = JSON.parse(raw) as { campaigns?: Record<string, string> };
        const stamps = Object.values(envelope.campaigns ?? {}).map((v) => Date.parse(v)).filter((n) => !Number.isNaN(n));
        return stamps.length ? Math.max(...stamps) : null;
      } catch {
        return null;
      }
    });
    if (last === null) return;
    const remaining = COOLDOWN_MS - (Date.now() - last);
    if (remaining > 0) await wait(remaining);
  }

  log(): Promise<string[]> {
    return this.page.evaluate(() => (window.__gbQA?.log ?? []).map((l) => l.replace(/^\d\d:\d\d:\d\d\.\d{3} /, '')));
  }

  /** Log lines with their `HH:mm:ss.mmm` stamps, for timing assertions. */
  rawLog(): Promise<string[]> {
    return this.page.evaluate(() => (window.__gbQA?.log ?? []).slice());
  }

  /** Milliseconds-of-day of the first log line matching `pattern`, or null. */
  async logTime(pattern: RegExp): Promise<number | null> {
    const line = (await this.rawLog()).find((l) => pattern.test(l.replace(/^\d\d:\d\d:\d\d\.\d{3} /, '')));
    if (!line) return null;
    const [h, m, s] = line.slice(0, 12).split(':');
    return Number(h) * 3_600_000 + Number(m) * 60_000 + Math.round(Number(s) * 1000);
  }

  /** The message the SDK last selected, as the panel recorded it from onInAppMessage. */
  lastMessage(): Promise<SelectedMessage | null> {
    return this.page.evaluate(() => (window.__gbQA?.lastMessage ?? null) as SelectedMessage | null);
  }

  /** URLs handed to window.open by the SDK (the stub records instead of opening). */
  openedUrls(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as { __gbOpened: string[] }).__gbOpened);
  }

  /** Waits for a log line matching `pattern` and returns it. */
  async waitLog(pattern: RegExp, timeoutMs = 15_000): Promise<string> {
    await expect.poll(async () => (await this.log()).some((l) => pattern.test(l)), { timeout: timeoutMs }).toBe(true);
    return (await this.log()).filter((l) => pattern.test(l)).pop()!;
  }

  async hasLog(pattern: RegExp): Promise<boolean> {
    return (await this.log()).some((l) => pattern.test(l));
  }

  async identify(): Promise<void> {
    await this.page.getByTestId('qa-identify').click();
    await this.waitLog(/^identified /);
  }

  /**
   * Starts messaging, waits for the sync, and settles any session-start message another tester
   * has live on the shared alpha account (dismisses it and waits out the cooldown) so the case
   * under test starts from an empty screen. Returns the id of the settled message, if any.
   */
  async start(opts: { settle?: boolean } = {}): Promise<string | null> {
    await this.page.getByTestId('qa-start').click();
    await this.waitLog(/^synced \d+ campaign\(s\)/, 30_000);
    // Artwork for every campaign is prefetched before session start is evaluated, which can take
    // several seconds on the shared account; this line is logged once that evaluation ran.
    await this.waitLog(/^session start evaluated/, 45_000);
    if (opts.settle === false) return null;
    return this.settleForeign();
  }

  /**
   * Dismisses any session-start message another tester has live on the shared alpha account and
   * waits out the cooldown, until the screen stays empty. Returns the settled ids, if any.
   */
  async settleForeign(): Promise<string | null> {
    const settled: string[] = [];
    // A dismissed session-start message can reveal its runner-up once the cooldown lapses, so
    // keep settling until the screen stays empty past the floor.
    for (let round = 0; round < 4; round++) {
      await this.page.waitForTimeout(700);
      if ((await this.layer.count()) === 0) break;
      const id = (await this.layer.getAttribute('data-gb-message')) ?? 'unknown';
      await this.waitLog(new RegExp(`^impression: campaign=${id.split('/')[0]}`));
      await this.dismiss();
      await expect(this.layer).toHaveCount(0);
      settled.push(id);
      await wait(COOLDOWN_MS);
    }
    if (settled.length) note(`Settled foreign session-start message(s) ${settled.join(', ')} before the case.`);
    return settled.length ? settled.join(', ') : null;
  }

  async stop(): Promise<void> {
    await this.page.getByTestId('qa-stop').click();
    await this.waitLog(/^in-app messaging stopped/);
  }

  /** Fires an event through the panel's own controls (numeric-looking values are sent as numbers). */
  async fire(event: string, meta: Record<string, string | number> = {}): Promise<void> {
    await this.page.getByTestId('qa-event-name').fill(event);
    const entries = Object.entries(meta);
    for (let i = 1; i <= 3; i++) {
      const [k, v] = entries[i - 1] ?? ['', ''];
      await this.page.getByTestId(`qa-meta-key-${i}`).fill(k);
      await this.page.getByTestId(`qa-meta-value-${i}`).fill(String(v));
    }
    await this.page.getByTestId('qa-fire').click();
  }

  /** Fires an event straight through the SDK — for the moments a modal's scrim covers the panel's buttons. */
  async fireDirect(event: string, meta: Record<string, string | number> = {}): Promise<void> {
    await this.page.evaluate(([name, props]) => window.__gbQA!.sdk.sendEvent(name, props), [event, meta] as [string, Record<string, string | number>]);
  }

  async purchase(price: number, productId = 'sku-e2e'): Promise<void> {
    await this.page.getByTestId('qa-purchase-product').fill(productId);
    await this.page.getByTestId('qa-purchase-price').fill(String(price));
    await this.page.getByTestId('qa-purchase').click();
  }

  async setOverlay(open: boolean): Promise<void> {
    await this.page.getByTestId('qa-overlay').setChecked(open);
  }

  button(id: string): Locator {
    return this.page.locator(`gameball-iam [data-gb-button="${id}"]`);
  }

  /** Asserts a message of `type` is on screen and returns its campaign id from the layer attribute. */
  async expectShown(type: 'slideup' | 'modal' | 'fullscreen'): Promise<string> {
    await expect(this.layer).toHaveAttribute('data-type', type);
    return (await this.layer.getAttribute('data-gb-message')) ?? '';
  }

  async expectNothingShown(): Promise<void> {
    await expect(this.layer).toHaveCount(0);
  }

  /** Waits for the impression line of a campaign (the moment the message painted). */
  async waitImpression(campaignId: number): Promise<void> {
    await this.waitLog(new RegExp(`^impression: campaign=${campaignId}(\\s|$)`));
  }

  /** Dismisses whatever is showing through its close glyph or, for a slide-up, a swipe towards its edge. */
  async dismiss(): Promise<void> {
    if (await this.close.count()) { await this.close.first().click(); return; }
    if (await this.slideup.count()) { await this.swipeSlideup(); return; }
    if (await this.scrim.count()) { await this.scrim.click({ position: { x: 5, y: 5 } }); return; }
  }

  /** Drags the banner towards its own edge by 80 px. */
  async swipeSlideup(): Promise<void> {
    const box = await this.slideup.boundingBox();
    if (!box) throw new Error('no slide-up on screen');
    const wrap = this.page.locator('gameball-iam .gb-slideup-wrap');
    const fromTop = (await wrap.getAttribute('data-position')) === 'top';
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x, y + (fromTop ? -40 : 40), { steps: 4 });
    await this.page.mouse.move(x, y + (fromTop ? -80 : 80), { steps: 4 });
    await this.page.mouse.up();
  }

  /** Every analytics event posted so far for this run's customer, flattened. */
  postedEvents(): EventsPost['events'] {
    return this.eventsPosts.filter((p) => p.customerId === run.customerId).flatMap((p) => p.events);
  }

  /** Forces the outbox out (the SDK flushes on stop) and waits until nothing is left unsent. */
  async flushAnalytics(): Promise<void> {
    await this.page.evaluate(() => window.__gbQA!.sdk.stopInAppMessaging());
    await expect.poll(() => this.page.evaluate(() => localStorage.getItem('gameball_iam_analytics_outbox')), { timeout: 15_000 }).toBeNull();
  }

  /**
   * Dismisses the current message and settles what follows it: an event with several matching
   * campaigns parks a runner-up, which displays once the cooldown lapses; waiting it out (and
   * dismissing it) leaves the screen empty and the floor lapsed for the next step of a test.
   */
  async dismissAndSettle(): Promise<string[]> {
    await this.dismiss();
    await expect(this.layer).toHaveCount(0);
    const settled: string[] = [];
    for (let round = 0; round < 3; round++) {
      await wait(COOLDOWN_MS + 1_500);
      if ((await this.layer.count()) === 0) break;
      const id = (await this.layer.getAttribute('data-gb-message')) ?? 'unknown';
      await this.waitLog(new RegExp(`^impression: campaign=${id.split('/')[0]}`));
      await this.dismiss();
      await expect(this.layer).toHaveCount(0);
      settled.push(id);
    }
    return settled;
  }

  /** The viewport Playwright actually gave this page (device presets override the config). */
  async viewport(): Promise<{ width: number; height: number }> {
    return this.page.viewportSize() ?? { width: 1280, height: 720 };
  }
}
