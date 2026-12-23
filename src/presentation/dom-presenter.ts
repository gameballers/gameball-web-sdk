import { iamLog } from '../log';
import type { InAppMessage } from '../models/message';
import { applyMessageVars } from './dom';
import type { MessagePresenter, PresentCallbacks } from './presenter';
import { EXIT_MS, HOST_TAG, STYLES } from './styles';
import { buildFullscreen } from './views/fullscreen';
import { buildModal } from './views/modal';
import { buildSlideup, type ViewHandlers } from './views/slideup';

export interface DomPresenterOptions {
  document?: Document;
  /** Text direction for the layer; defaults to the document's `dir`, else ltr. */
  dir?: () => 'ltr' | 'rtl';
  /** Only Capacitor hosts provide this; websites never gate on orientation. */
  orientation?: () => 'portrait' | 'landscape' | undefined;
  /** Injected for tests; defaults to two animation frames (the message is painted by then). */
  raf?: (fn: () => void) => void;
  closeLabel?: () => string;
  /**
   * Whether the visitor asked for reduced motion; a closing message is then removed at once instead
   * of faded. Defaults to the browser's media query — and to reduced where there is no matchMedia to
   * ask, since a preference that cannot be read cannot be honoured.
   */
  reducedMotion?: () => boolean;
}

interface Current {
  message: InAppMessage;
  layer: HTMLElement;
  callbacks: PresentCallbacks;
  autoDismiss: ReturnType<typeof setTimeout> | null;
  /** Reveals a message whose artwork never settles; cleared once it is revealed or dismissed. */
  revealCap: ReturnType<typeof setTimeout> | null;
  previousFocus: HTMLElement | null;
  keyHandler: ((e: KeyboardEvent) => void) | null;
}

/** The longest a message waits for its artwork to decode before it is shown regardless. */
export const REVEAL_CAP_MS = 3000;

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Renders messages into one Shadow DOM host above the page. Knows nothing about analytics or caps. */
export class DomPresenter implements MessagePresenter {
  private readonly doc: Document;
  private readonly dir: () => 'ltr' | 'rtl';
  private readonly orientation: (() => 'portrait' | 'landscape' | undefined) | null;
  private readonly raf: (fn: () => void) => void;
  private readonly closeLabel: () => string;
  private readonly reducedMotion: () => boolean;
  /** Removal timers of layers still fading out, so dispose() can take them down at once. */
  private readonly fading = new Set<ReturnType<typeof setTimeout>>();
  private hostEl: HTMLElement | null = null;
  /** Set by the first Tab and kept: a keyboard visitor needs the ring on every message, not just the one they tabbed in. */
  private keyboardNavigating = false;
  private shadow: ShadowRoot | null = null;
  private observer: MutationObserver | null = null;
  private current: Current | null = null;

  constructor(options: DomPresenterOptions = {}) {
    this.doc = options.document ?? document;
    this.dir = options.dir ?? (() => (this.doc.documentElement.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr'));
    this.orientation = options.orientation ?? null;
    this.raf = options.raf ?? ((fn) => {
      const r = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 16);
      r(() => r(fn));
    });
    this.closeLabel = options.closeLabel ?? (() => 'Close');
    this.reducedMotion = options.reducedMotion
      ?? (() => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  get host(): HTMLElement | null { return this.hostEl; }
  get root(): ShadowRoot | null { return this.shadow; }
  get isShowing(): boolean { return this.current !== null; }

  present(message: InAppMessage, callbacks: PresentCallbacks): boolean {
    if (this.current) { iamLog('presenter busy: a message is already showing'); return false; }
    if (!this.doc.body) { iamLog('no document body yet; deferring'); return false; }
    if (!this.orientationAllows(message)) {
      iamLog(`message "${message.id}" needs ${message.orientation} orientation; deferring`);
      return false;
    }
    const root = this.ensureHost();

    const handlers: ViewHandlers = {
      onButton: (button) => callbacks.onButtonPressed(button),
      onTap: () => callbacks.onMessagePressed(),
      onClose: () => this.dismiss(),
      onScrim: () => { if (message.dismissOnScrimTap) this.dismiss(); },
    };
    const layer = this.doc.createElement('div');
    layer.className = 'gb-layer';
    layer.setAttribute('data-type', message.type);
    layer.setAttribute('data-gb-message', message.id);
    layer.setAttribute('dir', this.dir());
    applyMessageVars(layer, message);
    const view = message.type === 'slideup' ? buildSlideup(message, handlers)
      : message.type === 'fullscreen' ? buildFullscreen(message, handlers, this.closeLabel())
      : buildModal(message, handlers, this.closeLabel());
    layer.append(view);

    const entry: Current = { message, layer, callbacks, autoDismiss: null, revealCap: null, previousFocus: null, keyHandler: null };
    this.current = entry;
    if (this.keyboardNavigating) layer.setAttribute('data-gb-keyboard', '');

    // A message must never paint with a hole where its artwork belongs, nor grow when the artwork
    // lands: the mobile SDKs draw from a decoded image cache, but a new <img> here decodes on its
    // own schedule. So it is mounted out of the layout until every image has decoded — instant
    // when the sync's prefetch is still in memory, a short wait on a cold cache — and the entrance,
    // focus and impression all start at the reveal.
    const images = Array.from(layer.querySelectorAll('img')).filter((img) => typeof img.decode === 'function');
    if (images.length === 0) {
      root.append(layer);
      this.reveal(entry);
      return true;
    }
    layer.setAttribute('data-gb-pending', '');
    root.append(layer);
    const settle = () => {
      if (this.current !== entry || !layer.hasAttribute('data-gb-pending')) return;
      if (entry.revealCap !== null) clearTimeout(entry.revealCap);
      entry.revealCap = null;
      layer.removeAttribute('data-gb-pending');
      this.reveal(entry);
    };
    entry.revealCap = setTimeout(settle, REVEAL_CAP_MS);
    // A failed decode reveals too: buildImage drops a broken image, so the message shows without it.
    void Promise.all(images.map((img) => img.decode().catch(() => undefined))).then(settle);
    return true;
  }

  /** The message becomes visible: dialogs take focus, and the impression counts at first paint. */
  private reveal(entry: Current): void {
    if (entry.message.type !== 'slideup') this.trapFocus(entry);
    this.raf(() => {
      if (this.current !== entry) return; // dismissed before it ever painted
      entry.callbacks.onShown();
      if (entry.message.autoDismissMs !== null) entry.autoDismiss = setTimeout(() => this.dismiss(), entry.message.autoDismissMs);
    });
  }

  dismiss(): void {
    const entry = this.current;
    if (!entry) return;
    this.current = null; // cleared first so a re-entrant call cannot double-dismiss
    if (entry.autoDismiss !== null) clearTimeout(entry.autoDismiss);
    if (entry.revealCap !== null) clearTimeout(entry.revealCap);
    if (entry.keyHandler) entry.layer.removeEventListener('keydown', entry.keyHandler);
    this.retire(entry.layer);
    if (entry.previousFocus && typeof entry.previousFocus.focus === 'function') {
      try { entry.previousFocus.focus(); } catch { /* element may be gone */ }
    }
    entry.callbacks.onDismissed();
  }

  /** Full teardown: dismisses, stops observing and removes the host. A later present() rebuilds it. */
  dispose(): void {
    this.dismiss();
    for (const timer of this.fading) clearTimeout(timer);
    this.fading.clear();
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
    this.hostEl?.remove();
    this.hostEl = null;
    this.shadow = null;
  }

  /**
   * Takes a dismissed message off screen. The dismissal itself is already complete and synchronous,
   * as on every platform — the slot is free and onDismissed fires at once — so only the pixels
   * linger, inert, for a short fade instead of vanishing in one frame. Reduced motion skips it.
   */
  private retire(layer: HTMLElement): void {
    // A message still waiting for its artwork was never on screen, so there is nothing to fade.
    if (this.reducedMotion() || layer.hasAttribute('data-gb-pending')) {
      layer.remove();
      return;
    }
    layer.setAttribute('data-gb-leaving', '');
    layer.inert = true;
    const timer = setTimeout(() => {
      this.fading.delete(timer);
      layer.remove();
    }, EXIT_MS);
    this.fading.add(timer);
  }

  private orientationAllows(message: InAppMessage): boolean {
    if (message.type !== 'fullscreen' || message.orientation === 'any' || !this.orientation) return true;
    const current = this.orientation();
    return current === undefined || current === message.orientation;
  }

  private ensureHost(): ShadowRoot {
    if (this.hostEl && this.shadow && this.hostEl.isConnected) return this.shadow;
    if (!this.hostEl) {
      this.hostEl = this.doc.createElement(HOST_TAG);
      this.shadow = this.hostEl.attachShadow({ mode: 'open' });
      this.applyStyles(this.shadow);
    }
    this.doc.body.append(this.hostEl);
    if (!this.observer && typeof MutationObserver === 'function') {
      // Frameworks that replace body children would otherwise silently remove the overlay.
      this.observer = new MutationObserver(() => {
        if (this.hostEl && !this.hostEl.isConnected && this.current) this.doc.body.append(this.hostEl);
      });
      this.observer.observe(this.doc.body, { childList: true });
    }
    return this.shadow!;
  }

  private applyStyles(root: ShadowRoot): void {
    const Sheet = (globalThis as { CSSStyleSheet?: typeof CSSStyleSheet }).CSSStyleSheet;
    if (Sheet && 'replaceSync' in Sheet.prototype && 'adoptedStyleSheets' in root) {
      const sheet = new Sheet();
      sheet.replaceSync(STYLES);
      root.adoptedStyleSheets = [sheet];
      return;
    }
    const style = this.doc.createElement('style');
    style.textContent = STYLES;
    root.append(style);
  }

  /** Dialog semantics: focus the close glyph (or first button), trap Tab, close on Escape, restore focus on dismiss. */
  private trapFocus(entry: Current): void {
    const active = this.doc.activeElement;
    entry.previousFocus = active instanceof HTMLElement ? active : null;
    const focusables = () => Array.from(entry.layer.querySelectorAll<HTMLElement>(FOCUSABLE));
    // Falling back to the surface itself: an unfocused dialog never receives Escape or Tab.
    const first = entry.layer.querySelector<HTMLElement>('.gb-close') ?? focusables()[0] ?? entry.layer.querySelector<HTMLElement>('[role="dialog"]');
    first?.focus();
    entry.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); this.dismiss(); return; }
      if (e.key !== 'Tab') return;
      // From here on this visitor is navigating by keyboard, so the focus ring should be visible.
      this.keyboardNavigating = true;
      entry.layer.setAttribute('data-gb-keyboard', '');
      const list = focusables();
      if (list.length === 0) { e.preventDefault(); return; }
      const currentIndex = list.indexOf(this.shadow?.activeElement as HTMLElement);
      const next = e.shiftKey
        ? (currentIndex <= 0 ? list[list.length - 1] : list[currentIndex - 1])
        : (currentIndex === -1 || currentIndex === list.length - 1 ? list[0] : list[currentIndex + 1]);
      e.preventDefault();
      next?.focus();
    };
    entry.layer.addEventListener('keydown', entry.keyHandler);
  }
}
