import { EXIT_MS, STYLES } from '../../src/presentation/styles';

describe('styles', () => {
  it('fades a modal scrim in with its card instead of darkening the page in one frame', () => {
    expect(STYLES).toContain('.gb-scrim { position: absolute; inset: 0; background: var(--gb-scrim, rgba(0, 0, 0, 0.6)); animation: gb-fade 200ms cubic-bezier(0.33, 1, 0.68, 1); }');
  });
  it('fades a closing message out over the exit duration, untouchable while it goes', () => {
    expect(EXIT_MS).toBe(150);
    expect(STYLES).toContain(`.gb-layer[data-gb-leaving] { pointer-events: none; animation: gb-fade-out ${EXIT_MS}ms ease-in forwards; }`);
    expect(STYLES).toContain('.gb-layer[data-gb-leaving] .gb-slideup { pointer-events: none; }');
    expect(STYLES).toContain('@keyframes gb-fade-out { from { opacity: 1; } to { opacity: 0; } }');
  });
  it("hides the browser's own focus ring until the visitor navigates by keyboard", () => {
    const suppress = '.gb-btn:focus, .gb-close:focus, .gb-layer [role="dialog"]:focus { outline: none; }';
    const keyboardRing = '.gb-layer[data-gb-keyboard] .gb-btn:focus-visible, .gb-layer[data-gb-keyboard] .gb-close:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }';
    expect(STYLES).toContain(suppress);
    // Declared later and more specific, so a keyboard visitor still gets the ring after their first Tab.
    expect(STYLES.indexOf(keyboardRing)).toBeGreaterThan(STYLES.indexOf(suppress));
  });
  it('keeps a message out of the layout until its artwork is decoded', () => {
    expect(STYLES).toContain('.gb-layer[data-gb-pending] { display: none; }');
  });
  it('stops every entrance and exit animation for a visitor who asked for reduced motion', () => {
    expect(STYLES).toContain('@media (prefers-reduced-motion: reduce) { .gb-card, .gb-slideup, .gb-fullscreen, .gb-scrim, .gb-layer[data-gb-leaving] { animation: none; } }');
  });
  it('lets the host page font/colour reach the overlay via unset, not a dead --gb-font variable', () => {
    expect(STYLES).toContain(':host { all: initial; font: unset; color: unset; }');
    expect(STYLES).not.toContain('--gb-font');
  });
  it('pairs every dvh height with a vh fallback for browsers without dynamic viewport units', () => {
    expect(STYLES).toContain('max-height: 65vh;');
    expect(STYLES).toContain('max-height: min(calc(100vh - 168px), 763px);');
  });
  it('matches the fullscreen button vertical-only padding from FullscreenMetrics.buttonPadding', () => {
    expect(STYLES).toContain('.gb-fs-buttons .gb-btn { padding: 16px 0;');
  });
  it('fullscreen copy defaults to start alignment like the composer preview (R-61), not centre', () => {
    expect(STYLES).toContain('.gb-fs-copy .gb-header { font-size: 24px; line-height: 32px; text-align: var(--gb-header-align, start); }');
    expect(STYLES).toContain('.gb-fs-copy .gb-body { font-size: 16px; line-height: 24px; text-align: var(--gb-body-align, start); }');
    expect(STYLES).not.toContain('center); }');
  });
  it('uses the composer preview type scale in px, so a host root font size cannot rescale a message', () => {
    expect(STYLES).not.toMatch(/\d(\.\d+)?rem/);
    expect(STYLES).toContain('.gb-header { margin: 0; font-size: 22px; line-height: 28px; font-weight: 700;');
    expect(STYLES).toContain('.gb-body { margin: 0; font-size: 14px; line-height: 20px;');
    expect(STYLES).toContain('.gb-slideup-text { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 14px; line-height: 20px;');
  });
  it('keeps the close glyph bare unless the visitor is navigating by keyboard', () => {
    expect(STYLES).toContain('.gb-layer[data-gb-keyboard] .gb-close:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }');
    expect(STYLES).toContain('-webkit-tap-highlight-color: transparent');
  });
});
