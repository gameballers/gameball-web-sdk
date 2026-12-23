import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { Gameball, type InAppMessage } from '@gameball/web-sdk';
import type { GbConfig } from '../gb-config';

/**
 * The same QA driver panel as examples/vanilla-site/qa-panel.js, as a standalone Angular component:
 * identical `data-qa` ids and `window.__gbQA` so the Playwright suite drives every sample with one
 * page object. The SDK is framework-agnostic — this component only forwards clicks to it.
 */
@Component({
  selector: 'app-qa-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="qa" aria-label="QA driver panel">
      <div class="qa-row">
        <span class="qa-chip" data-qa="qa-status">{{ status() }}</span>
        <label>Customer <input data-qa="qa-customer" [value]="customer()" (input)="customer.set($any($event.target).value)"></label>
        <button data-qa="qa-identify" type="button" (click)="identify()">Identify</button>
        <button data-qa="qa-start" type="button" (click)="start()">Start</button>
        <button data-qa="qa-stop" type="button" (click)="stop()">Stop</button>
        <label>Lang
          <select data-qa="qa-lang" [value]="lang()" (change)="changeLang($any($event.target).value)">
            <option value="en">en</option><option value="ar">ar</option><option value="fr">fr</option>
          </select>
        </label>
        <label><input type="checkbox" data-qa="qa-overlay" (change)="overlay($any($event.target).checked)"> Host overlay open</label>
      </div>
      <div class="qa-row">
        <label>Event <input data-qa="qa-event-name" placeholder="qa_show" [value]="eventName()" (input)="eventName.set($any($event.target).value)"></label>
        @for (i of [0, 1, 2]; track i) {
          <label>k{{ i + 1 }} <input [attr.data-qa]="'qa-meta-key-' + (i + 1)" [value]="meta[i][0]" (input)="meta[i][0] = $any($event.target).value"></label>
          <label>v{{ i + 1 }} <input [attr.data-qa]="'qa-meta-value-' + (i + 1)" [value]="meta[i][1]" (input)="meta[i][1] = $any($event.target).value"></label>
        }
        <button data-qa="qa-fire" type="button" (click)="fire()">Fire</button>
        <button data-qa="qa-fire-delayed" type="button" (click)="fireDelayed()">Fire in 5 s</button>
      </div>
      <div class="qa-row">
        <label>Product <input data-qa="qa-purchase-product" [value]="product()" (input)="product.set($any($event.target).value)"></label>
        <label>Price <input data-qa="qa-purchase-price" [value]="price()" (input)="price.set($any($event.target).value)"></label>
        <button data-qa="qa-purchase" type="button" (click)="purchase()">Log purchase</button>
        <button data-qa="qa-clear-storage" type="button" (click)="clearStorage()">Clear SDK storage</button>
        <button data-qa="qa-show-cache" type="button" (click)="toggleCache()">Show cached sync</button>
      </div>
      <pre class="qa-log" data-qa="qa-log" aria-live="polite" #logEl>{{ lines().join('\n') }}</pre>
      <pre class="qa-cache" data-qa="qa-cache" [hidden]="cache() === null">{{ cache() ?? '' }}</pre>
    </section>
  `,
})
export class QaPanelComponent implements OnInit, OnDestroy {
  @ViewChild('logEl') logEl?: ElementRef<HTMLPreElement>;

  private readonly zone = inject(NgZone);
  private readonly config: GbConfig | null = QaPanelComponent.readConfig();
  private readonly state = { log: [] as string[], lastMessage: null as unknown, pending: null as string | null, sdk: Gameball };
  private nativeLog: typeof console.log | null = null;
  private unsubscribe: (() => void) | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;

  readonly lines = signal<string[]>([]);
  readonly status = signal('Messages off');
  readonly customer = signal(this.config?.customerId ?? '');
  readonly lang = signal(this.config?.lang ?? 'en');
  readonly eventName = signal('');
  readonly product = signal('sku-1');
  readonly price = signal('120');
  readonly cache = signal<string | null>(null);
  readonly meta: [string, string][] = [['', ''], ['', ''], ['', '']];

  /** ?customer= and ?lang= override the local config so a test run can pick its identity. */
  static readConfig(): GbConfig | null {
    const base = window.GB_CONFIG;
    if (!base || !base.apiKey || base.apiKey.startsWith('PASTE')) return null;
    const params = new URLSearchParams(window.location.search);
    return { ...base, customerId: params.get('customer') ?? base.customerId, lang: params.get('lang') ?? base.lang };
  }

  ngOnInit(): void {
    window.__gbQA = this.state;
    if (!this.config) {
      this.log('examples/config.local.js is missing or unfilled — copy examples/config.example.js and add the alpha API key');
      return;
    }
    // Mirror the SDK's console diagnostics into the panel (outside Angular's zone: the SDK logs a lot).
    this.nativeLog = console.log.bind(console);
    const native = this.nativeLog;
    console.log = (...args: unknown[]) => {
      native(...args);
      if (typeof args[0] === 'string' && args[0].startsWith('[GameballIAM]')) this.log(args.join(' ').replace('[GameballIAM] ', ''));
    };
    this.unsubscribe = Gameball.onInAppMessage((m: InAppMessage) => {
      this.state.lastMessage = m;
      this.log(`selected ${m.type} ${m.id}: ${m.header ?? ''} ${m.body ?? ''}`.trim());
    });
    this.zone.runOutsideAngular(() => {
      this.tick = setInterval(() => this.zone.run(() => this.status.set(Gameball.isInAppMessagingStarted ? 'Messages on' : 'Messages off')), 1000);
    });
    this.log('ready — Identify, then Start');
  }

  ngOnDestroy(): void {
    if (this.nativeLog) console.log = this.nativeLog;
    this.unsubscribe?.();
    if (this.tick) clearInterval(this.tick);
  }

  private log(line: string): void {
    const stamped = `${new Date().toISOString().slice(11, 23)} ${line}`;
    this.state.log.push(stamped);
    this.zone.run(() => this.lines.update((prev) => [...prev.slice(-199), stamped]));
    queueMicrotask(() => { const el = this.logEl?.nativeElement; if (el) el.scrollTop = el.scrollHeight; });
  }

  private startOptions() {
    return {
      onNavigate: (route: string, args?: Record<string, unknown>) => this.log(`onNavigate ${route} ${JSON.stringify(args ?? {})}`),
      onAction: (m: InAppMessage, button: { id: string } | null, action: { type: string }) => { this.log(`onAction ${m.id} ${button ? `button ${button.id}` : 'surface'} → ${action.type}`); return false; },
      beforeDisplay: (m: InAppMessage) => { this.log(`beforeDisplay ${m.id} → show`); return 'show' as const; },
    };
  }

  private metadata(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of this.meta) {
      const key = k.trim();
      if (!key) continue;
      const value = v.trim();
      out[key] = value !== '' && !Number.isNaN(Number(value)) ? Number(value) : value;
    }
    return out;
  }

  async identify(): Promise<void> {
    await Gameball.identify(this.customer().trim(), { preferredLanguage: this.lang() });
    this.log(`identified ${this.customer().trim()}`);
  }
  start(): void { Gameball.startInAppMessaging({ customerId: this.customer().trim(), ...this.startOptions() }); }
  stop(): void { Gameball.stopInAppMessaging(); }
  fire(): void {
    const m = this.metadata();
    this.log(`fire ${this.eventName().trim()} ${JSON.stringify(m)}`);
    void Gameball.sendEvent(this.eventName().trim(), m);
  }
  fireDelayed(): void { this.log('firing in 5 s'); setTimeout(() => this.fire(), 5000); }
  purchase(): void { void Gameball.logPurchase({ productId: this.product(), price: Number(this.price()), currency: 'EGP' }); }
  overlay(open: boolean): void { Gameball.setOverlayOpen(open); this.log(`host overlay ${open ? 'open' : 'closed'}`); }
  async changeLang(next: string): Promise<void> {
    this.lang.set(next);
    document.documentElement.lang = next;
    document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
    await Gameball.identify(this.customer().trim(), { preferredLanguage: next });
    this.log(`language → ${next} (applies at the next session)`);
  }
  clearStorage(): void {
    Object.keys(localStorage).filter((k) => k.startsWith('gameball_iam_')).forEach((k) => localStorage.removeItem(k));
    this.log('SDK storage cleared');
  }
  toggleCache(): void { this.cache.update((c) => (c === null ? localStorage.getItem('gameball_iam_campaign_cache') ?? '(no cache)' : null)); }
}
