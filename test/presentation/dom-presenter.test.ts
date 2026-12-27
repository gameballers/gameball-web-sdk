// @vitest-environment jsdom
import { DomPresenter, REVEAL_CAP_MS } from '../../src/presentation/dom-presenter';
import type { PresentCallbacks } from '../../src/presentation/presenter';
import { EXIT_MS } from '../../src/presentation/styles';
import { message } from '../helpers/fixtures';

function callbacks(): PresentCallbacks & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    onShown: () => calls.push('shown'),
    onButtonPressed: (b) => calls.push(`button:${b.id}`),
    onMessagePressed: () => calls.push('tap'),
    onDismissed: () => calls.push('dismissed'),
  };
}
const btn = (id: string) => ({ id, text: id.toUpperCase(), action: { type: 'dismiss' as const }, style: {} });
const q = (p: DomPresenter, sel: string) => p.root!.querySelector<HTMLElement>(sel);

describe('DomPresenter', () => {
  let presenter: DomPresenter;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="before">before</button>';
    presenter = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr', reducedMotion: () => true });
  });
  afterEach(() => { presenter.dismiss(); vi.useRealTimers(); });

  it('mounts one host with a shadow root and reports shown after paint', () => {
    const cb = callbacks();
    expect(presenter.present(message({ type: 'modal' }), cb)).toBe(true);
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(1);
    expect(presenter.root).not.toBeNull();
    expect(q(presenter, '.gb-layer')!.getAttribute('data-type')).toBe('modal');
    expect(cb.calls).toEqual(['shown']);
    expect(presenter.isShowing).toBe(true);
  });

  it('refuses a second message while one is showing', () => {
    presenter.present(message(), callbacks());
    expect(presenter.present(message({ id: '2' }), callbacks())).toBe(false);
  });

  it('modal: close glyph, scrim (when allowed), Escape and buttons; focus is trapped and restored', () => {
    (document.getElementById('before') as HTMLButtonElement).focus();
    const cb = callbacks();
    presenter.present(message({ type: 'modal', buttons: [btn('a'), btn('b')] }), cb);
    const dialog = q(presenter, '[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(presenter.root!.activeElement).toBe(q(presenter, '.gb-close'));
    // Tab from the last button wraps to the close glyph
    const last = presenter.root!.querySelector<HTMLElement>('[data-gb-button="b"]')!;
    last.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(presenter.root!.activeElement).toBe(q(presenter, '.gb-close'));
    q(presenter, '[data-gb-button="a"]')!.click();
    expect(cb.calls).toEqual(['shown', 'button:a']);
    expect(presenter.isShowing).toBe(true); // the service decides
    q(presenter, '.gb-layer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(cb.calls).toEqual(['shown', 'button:a', 'dismissed']);
    expect(document.activeElement?.id).toBe('before');
    expect(presenter.isShowing).toBe(false);
  });

  it('scrim click respects dismissOnScrimTap; close glyph hidden when showCloseButton is false', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'modal', dismissOnScrimTap: false }), cb);
    q(presenter, '.gb-scrim')!.click();
    expect(presenter.isShowing).toBe(true);
    presenter.dismiss();
    const cb2 = callbacks();
    presenter.present(message({ type: 'modal', showCloseButton: false }), cb2);
    expect(q(presenter, '.gb-close')).toBeNull();
    q(presenter, '.gb-scrim')!.click();
    expect(cb2.calls).toEqual(['shown', 'dismissed']);
  });

  it('a tappable surface reports taps; an inert one does not', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'modal', clickAction: { type: 'dismiss' } }), cb);
    q(presenter, '.gb-card')!.click();
    expect(cb.calls).toContain('tap');
    presenter.dismiss();
    const cb2 = callbacks();
    presenter.present(message({ type: 'modal' }), cb2);
    q(presenter, '.gb-card')!.click();
    expect(cb2.calls).not.toContain('tap');
  });

  it('slideup: role status, no focus steal, clamps text, chevron only when tappable, auto-dismiss after paint', () => {
    (document.getElementById('before') as HTMLButtonElement).focus();
    const cb = callbacks();
    presenter.present(message({ type: 'slideup', header: null, body: 'Nice pick', iconUrl: 'https://cdn/i.png', clickAction: { type: 'dismiss' }, autoDismissMs: 8000, slidePosition: 'top' }), cb);
    expect(q(presenter, '.gb-slideup')!.getAttribute('role')).toBe('status');
    expect(document.activeElement?.id).toBe('before');
    expect(q(presenter, '.gb-slideup-wrap')!.getAttribute('data-position')).toBe('top');
    expect(q(presenter, '.gb-slideup-icon')).not.toBeNull();
    expect(q(presenter, '.gb-slideup-chevron')).not.toBeNull();
    expect(q(presenter, '.gb-slideup-text')!.textContent).toBe('Nice pick');
    vi.advanceTimersByTime(8000);
    expect(cb.calls).toEqual(['shown', 'dismissed']);
  });

  it('slideup swipe towards its edge dismisses; a short drag snaps back', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'slideup', body: 'x', slidePosition: 'bottom', autoDismissMs: null }), cb);
    const band = q(presenter, '.gb-slideup')!;
    const pointer = (type: string, clientY: number) => band.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
    pointer('pointerdown', 100); pointer('pointermove', 110); pointer('pointerup', 110);
    expect(presenter.isShowing).toBe(true);
    pointer('pointerdown', 100); pointer('pointermove', 160); pointer('pointerup', 160);
    expect(cb.calls).toEqual(['shown', 'dismissed']);
  });

  it('fullscreen: stacked layout with image, copy and stacked buttons; image-only floats buttons over the art', () => {
    presenter.present(message({ type: 'fullscreen', imageUrl: 'https://cdn/a.png', buttons: [btn('a'), btn('b')] }), callbacks());
    expect(q(presenter, '.gb-fullscreen [role="dialog"], .gb-fullscreen[role="dialog"]')).not.toBeNull();
    expect(q(presenter, '.gb-fs-image')).not.toBeNull();
    expect(presenter.root!.querySelectorAll('.gb-fs-buttons .gb-btn')).toHaveLength(2);
    presenter.dismiss();
    presenter.present(message({ type: 'fullscreen', layout: 'image_only', header: null, body: null, imageUrl: 'https://cdn/a.png', buttons: [btn('a')] }), callbacks());
    expect(q(presenter, '.gb-fs-bleed .gb-fs-buttons')).not.toBeNull();
    expect(q(presenter, '.gb-header')).toBeNull();
  });

  it('gates a fullscreen on orientation only when a provider says so', () => {
    const gated = new DomPresenter({ raf: (fn) => fn(), orientation: () => 'landscape' });
    expect(gated.present(message({ type: 'fullscreen', orientation: 'portrait' }), callbacks())).toBe(false);
    expect(gated.present(message({ type: 'fullscreen', orientation: 'landscape' }), callbacks())).toBe(true);
    gated.dismiss();
    expect(presenter.present(message({ type: 'fullscreen', orientation: 'portrait' }), callbacks())).toBe(true);
  });

  it('applies dir and campaign colours to the layer and the close glyph contrast', () => {
    const rtl = new DomPresenter({ raf: (fn) => fn(), dir: () => 'rtl' });
    rtl.present(message({ type: 'modal', style: { backgroundColor: '#111827' } }), callbacks());
    const layer = rtl.root!.querySelector<HTMLElement>('.gb-layer')!;
    expect(layer.getAttribute('dir')).toBe('rtl');
    expect(layer.style.getPropertyValue('--gb-bg')).toBe('#111827');
    expect(rtl.root!.querySelector<HTMLElement>('.gb-close')!.style.getPropertyValue('--gb-close')).toBe('#ffffff');
    rtl.dismiss();
  });

  it('shows the focus ring only once the visitor tabs, so the close glyph is bare like the mobile SDKs', () => {
    presenter.present(message({ type: 'modal', buttons: [btn('a')] }), callbacks());
    const layer = q(presenter, '.gb-layer')!;
    // The presenter focuses the close glyph for dialog semantics; that must not paint a ring.
    expect(presenter.root!.activeElement).toBe(q(presenter, '.gb-close'));
    expect(layer.hasAttribute('data-gb-keyboard')).toBe(false);
    layer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(layer.hasAttribute('data-gb-keyboard')).toBe(true);
    // A keyboard visitor stays one: the next message shows the ring without tabbing again.
    presenter.dismiss();
    presenter.present(message({ id: '2', type: 'modal', buttons: [btn('b')] }), callbacks());
    expect(q(presenter, '.gb-layer')!.hasAttribute('data-gb-keyboard')).toBe(true);
  });

  it('a dialog with no controls still takes focus, so Escape reaches it', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'modal', showCloseButton: false, buttons: [] }), cb);
    const dialog = q(presenter, '[role="dialog"]')!;
    expect(presenter.root!.activeElement).toBe(dialog);
    q(presenter, '.gb-layer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(cb.calls).toEqual(['shown', 'dismissed']);
    expect(presenter.isShowing).toBe(false);
  });

  it('a dialog is named from the body when the campaign sent no header', () => {
    presenter.present(message({ type: 'modal', header: null, body: 'Body only' }), callbacks());
    expect(q(presenter, '[role="dialog"]')!.getAttribute('aria-label')).toBe('Body only');
  });

  it('re-attaches the host when the page removes it mid-message', async () => {
    vi.useRealTimers(); // the observer callback lands on a real microtask
    presenter.present(message({ type: 'modal' }), callbacks());
    presenter.host!.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(1);
    expect(presenter.host!.isConnected).toBe(true);
  });

  it('dispose tears the host down and a later present rebuilds it', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'modal' }), cb);
    presenter.dispose();
    expect(cb.calls).toEqual(['shown', 'dismissed']);
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(0);
    expect(presenter.host).toBeNull();
    expect(presenter.root).toBeNull();
    expect(presenter.isShowing).toBe(false);
    expect(() => presenter.dispose()).not.toThrow();
    expect(presenter.present(message({ id: '2', type: 'modal' }), callbacks())).toBe(true);
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(1);
    expect(q(presenter, '.gb-layer')!.getAttribute('data-gb-message')).toBe('2');
  });

  it('dismiss is idempotent and fires onDismissed once; a removed host is re-attached', () => {
    const cb = callbacks();
    presenter.present(message(), cb);
    presenter.dismiss();
    presenter.dismiss();
    expect(cb.calls.filter((c) => c === 'dismissed')).toHaveLength(1);
    presenter.host!.remove();
    presenter.present(message({ id: '2' }), callbacks());
    expect(document.querySelectorAll('gameball-iam')).toHaveLength(1);
  });
});

describe('DomPresenter exit', () => {
  const layers = (p: DomPresenter) => [...p.root!.querySelectorAll<HTMLElement>('.gb-layer')].map((l) => l.getAttribute('data-gb-message'));
  let presenter: DomPresenter;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    presenter = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr', reducedMotion: () => false });
  });
  afterEach(() => { presenter.dispose(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('reports the dismissal at once but lets the layer fade out, inert, before removing it', () => {
    const cb = callbacks();
    presenter.present(message({ type: 'modal' }), cb);
    presenter.dismiss();
    expect(cb.calls).toEqual(['shown', 'dismissed']);
    expect(presenter.isShowing).toBe(false);
    const leaving = q(presenter, '.gb-layer')!;
    expect(leaving.hasAttribute('data-gb-leaving')).toBe(true);
    expect(leaving.inert).toBe(true);
    vi.advanceTimersByTime(EXIT_MS - 1);
    expect(q(presenter, '.gb-layer')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(q(presenter, '.gb-layer')).toBeNull();
  });

  it('lets the next message present while the previous one fades out', () => {
    presenter.present(message({ id: '1' }), callbacks());
    presenter.dismiss();
    expect(presenter.present(message({ id: '2' }), callbacks())).toBe(true);
    expect(layers(presenter)).toEqual(['1', '2']);
    vi.advanceTimersByTime(EXIT_MS);
    expect(layers(presenter)).toEqual(['2']);
  });

  it('removes the layer at once for a visitor who asked for reduced motion', () => {
    const still = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr', reducedMotion: () => true });
    still.present(message(), callbacks());
    still.dismiss();
    expect(still.root!.querySelector('.gb-layer')).toBeNull();
    still.dispose();
  });

  it('reads the reduced-motion preference from the browser by default', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }));
    const still = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr' });
    still.present(message(), callbacks());
    still.dismiss();
    expect(still.root!.querySelector('.gb-layer')).toBeNull();
    still.dispose();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const moving = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr' });
    moving.present(message(), callbacks());
    moving.dismiss();
    expect(moving.root!.querySelector('.gb-layer[data-gb-leaving]')).not.toBeNull();
    moving.dispose();
  });

  it('tears a fading layer down with everything else on dispose', () => {
    presenter.present(message(), callbacks());
    presenter.dismiss();
    presenter.dispose();
    expect(document.querySelector('gameball-iam')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('DomPresenter artwork', () => {
  const art = 'https://cdn.example/art.png';
  const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  let presenter: DomPresenter;
  let decodes: { resolve: () => void; reject: (error: unknown) => void }[];
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="before">before</button>';
    document.getElementById('before')!.focus();
    decodes = [];
    // jsdom has no decode(); a browser's resolves once the image is ready to paint.
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: () => new Promise<void>((resolve, reject) => { decodes.push({ resolve, reject }); }),
    });
    presenter = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr', reducedMotion: () => true });
  });
  afterEach(() => {
    presenter.dispose();
    delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
    vi.useRealTimers();
  });

  it('keeps a message with artwork out of view, unfocused and unreported until its image is decoded', async () => {
    const cb = callbacks();
    expect(presenter.present(message({ imageUrl: art }), cb)).toBe(true);
    const layer = q(presenter, '.gb-layer')!;
    expect(layer.hasAttribute('data-gb-pending')).toBe(true);
    expect(presenter.isShowing).toBe(true);
    expect(cb.calls).toEqual([]);
    expect(document.activeElement!.id).toBe('before');
    decodes.forEach((d) => d.resolve());
    await flush();
    expect(layer.hasAttribute('data-gb-pending')).toBe(false);
    expect(cb.calls).toEqual(['shown']);
    expect(presenter.root!.activeElement).toBe(q(presenter, '.gb-close'));
  });

  it('shows a message whose image fails to decode rather than holding it back', async () => {
    const cb = callbacks();
    presenter.present(message({ imageUrl: art }), cb);
    decodes.forEach((d) => d.reject(new Error('EncodingError')));
    await flush();
    expect(q(presenter, '.gb-layer')!.hasAttribute('data-gb-pending')).toBe(false);
    expect(cb.calls).toEqual(['shown']);
  });

  it('reveals the message after the cap so an image that never settles cannot hold the slot', () => {
    const cb = callbacks();
    presenter.present(message({ imageUrl: art }), cb);
    vi.advanceTimersByTime(REVEAL_CAP_MS - 1);
    expect(cb.calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(q(presenter, '.gb-layer')!.hasAttribute('data-gb-pending')).toBe(false);
    expect(cb.calls).toEqual(['shown']);
  });

  it('never shows or focuses a message dismissed while its artwork decodes', async () => {
    const cb = callbacks();
    presenter.present(message({ imageUrl: art }), cb);
    presenter.dismiss();
    expect(q(presenter, '.gb-layer')).toBeNull();
    decodes.forEach((d) => d.resolve());
    await flush();
    vi.advanceTimersByTime(REVEAL_CAP_MS);
    expect(cb.calls).toEqual(['dismissed']);
    expect(document.activeElement!.id).toBe('before');
  });

  it('removes a still-hidden message at once, even when the exit would fade', () => {
    const moving = new DomPresenter({ raf: (fn) => fn(), dir: () => 'ltr', reducedMotion: () => false });
    moving.present(message({ imageUrl: art }), callbacks());
    moving.dismiss();
    expect(moving.root!.querySelector('.gb-layer')).toBeNull();
    moving.dispose();
  });

  it('reveals a message without artwork at once', () => {
    const cb = callbacks();
    presenter.present(message({ imageUrl: null }), cb);
    expect(q(presenter, '.gb-layer')!.hasAttribute('data-gb-pending')).toBe(false);
    expect(cb.calls).toEqual(['shown']);
  });
});
