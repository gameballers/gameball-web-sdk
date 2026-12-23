export const HOST_TAG = 'gameball-iam';
export const Z_INDEX = 2147483000;
/** How long a closing message takes to fade out. Web only: the native SDKs remove it at once. */
export const EXIT_MS = 150;

/** Geometry from message_view_metrics.dart: modal 24/420/16/20/8, slideup 12/480/12/14x12/40/8, fullscreen 24/50%/12/16. */
export const STYLES = `
:host { all: initial; font: unset; color: unset; }
/**
 * The three -webkit rules keep a WebView looking like the native SDKs: iOS otherwise paints a grey
 * block over a tapped button and offers a copy/look-up bubble on a long press, and neither has a
 * counterpart in the Flutter, iOS or Android renderers.
 */
.gb-layer { position: fixed; inset: 0; z-index: ${Z_INDEX}; font-family: inherit; font-size: 16px; line-height: 1.5; color: inherit; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; }
.gb-layer[data-type="slideup"] { pointer-events: none; }
.gb-layer[data-type="slideup"] .gb-slideup { pointer-events: auto; }
/**
 * A closing message. Its dismissal is already complete — reported, slot freed — so only the pixels
 * linger, fading, instead of vanishing in one frame. Untouchable while they go: the slideup rule
 * above would otherwise hand its band pointer events back.
 */
.gb-layer[data-gb-leaving] { pointer-events: none; animation: gb-fade-out ${EXIT_MS}ms ease-in forwards; }
.gb-layer[data-gb-leaving] .gb-slideup { pointer-events: none; }
/** Waiting for its artwork to decode: out of the layout, so nothing paints and no entrance runs yet. */
.gb-layer[data-gb-pending] { display: none; }
/** Fades in with the card: an instant dim of the whole page reads as no entrance at all. */
.gb-scrim { position: absolute; inset: 0; background: var(--gb-scrim, rgba(0, 0, 0, 0.6)); animation: gb-fade 200ms cubic-bezier(0.33, 1, 0.68, 1); }
/**
 * The type scale is the composer preview's, which is the Flutter text theme's: modal 22/28 over
 * 14/20, fullscreen 24/32 over 16/24, buttons 14/20 and 16/20. In px, never rem — rem resolves
 * against the host document's root size, so a site that sets 20px there would render every
 * message a quarter larger than the marketer previewed.
 */
.gb-header { margin: 0; font-size: 22px; line-height: 28px; font-weight: 700; color: var(--gb-header, inherit); text-align: var(--gb-header-align, start); overflow-wrap: anywhere; }
.gb-body { margin: 0; font-size: 14px; line-height: 20px; color: var(--gb-body, inherit); text-align: var(--gb-body-align, start); white-space: pre-line; overflow-wrap: anywhere; }
.gb-header + .gb-body { margin-top: 8px; }
.gb-btn { appearance: none; -webkit-appearance: none; border: 1px solid var(--gb-btn-border, transparent); border-radius: 8px; padding: 12px 20px; font-family: inherit; font-size: 14px; line-height: 20px; font-weight: 500; cursor: pointer; background: var(--gb-btn-bg, transparent); color: var(--gb-btn-fg, inherit); max-width: 100%; overflow-wrap: anywhere; }
/**
 * The focus ring appears once the visitor navigates by keyboard, never merely because the presenter
 * focused the close glyph to give the dialog Escape and Tab: WebKit treats a programmatic focus with
 * no prior pointer interaction as focus-visible, which drew a box around the glyph on every message
 * and matched nothing in the mobile SDKs (their close button is a bare icon). Chromium does the same
 * after a key press such as a reload shortcut, so the browser's own ring is switched off here and
 * only the keyboard ring below, more specific and declared later, ever draws one.
 */
.gb-btn:focus, .gb-close:focus, .gb-layer [role="dialog"]:focus { outline: none; }
.gb-layer[data-gb-keyboard] .gb-btn:focus-visible, .gb-layer[data-gb-keyboard] .gb-close:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.gb-close { position: absolute; top: 4px; inset-inline-end: 4px; width: 48px; height: 48px; display: grid; place-items: center; border: 0; padding: 0; background: transparent; cursor: pointer; color: var(--gb-close, inherit); }
.gb-close svg { width: 24px; height: 24px; }
.gb-tappable { cursor: pointer; }
/** The press feedback the suppressed tap flash used to stand in for; all three native renderers draw one. */
.gb-btn:active, .gb-close:active, .gb-tappable:active { opacity: 0.7; }

.gb-modal-wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
.gb-card { position: relative; width: 100%; max-width: 420px; max-height: 100%; display: flex; flex-direction: column; background: var(--gb-bg, #ffffff); color: var(--gb-body, #1b1f27); border-radius: 16px; overflow: hidden; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24); animation: gb-pop 200ms cubic-bezier(0.33, 1, 0.68, 1); }
/** Copy-reserve cap: 168 = ModalMetrics.copyReserve 120 + 2 × margin 24. Ratio cap: 763 ≈ maxWidth 420 / minImageRatio 0.55. */
.gb-card-image { display: block; width: 100%; height: auto; flex: 0 1 auto; min-height: 0; object-fit: contain; max-height: min(calc(100vh - 168px), 763px); max-height: min(calc(100dvh - 168px), 763px); }
.gb-card-copy { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 20px 20px 0; }
.gb-card-buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 20px 20px 16px; }
.gb-card-bleed { position: relative; }
.gb-card-bleed img { display: block; width: 100%; max-height: 65vh; max-height: 65dvh; object-fit: cover; }
.gb-overlay-buttons { position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 8px; padding: 0 20px 20px; }
.gb-overlay-buttons .gb-btn, .gb-fs-buttons .gb-btn { width: 100%; }

.gb-slideup-wrap { position: absolute; left: 0; right: 0; display: flex; justify-content: center; padding: 12px; box-sizing: border-box; }
.gb-slideup-wrap[data-position="top"] { top: 0; padding-top: max(12px, env(safe-area-inset-top)); }
.gb-slideup-wrap[data-position="bottom"] { bottom: 0; padding-bottom: max(12px, env(safe-area-inset-bottom)); }
.gb-slideup { display: flex; align-items: center; width: 100%; max-width: 480px; padding: 12px 14px; box-sizing: border-box; border-radius: 12px; background: var(--gb-bg, #ffffff); color: var(--gb-body, #1b1f27); box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2); touch-action: pan-x; user-select: none; -webkit-user-select: none; animation: gb-slide-bottom 220ms cubic-bezier(0.33, 1, 0.68, 1); }
.gb-slideup-wrap[data-position="top"] .gb-slideup { animation-name: gb-slide-top; }
.gb-slideup-icon { width: 40px; height: 40px; border-radius: 8px; object-fit: cover; margin-inline-end: 12px; flex: 0 0 auto; }
.gb-slideup-text { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 14px; line-height: 20px; color: var(--gb-body, inherit); text-align: var(--gb-body-align, start); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.gb-slideup-chevron { width: 20px; height: 20px; margin-inline-start: 8px; flex: 0 0 auto; color: var(--gb-body, inherit); }
.gb-layer[dir="rtl"] .gb-slideup-chevron { transform: scaleX(-1); }

.gb-fullscreen { position: absolute; inset: 0; display: flex; flex-direction: column; box-sizing: border-box; padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); background: var(--gb-bg, #ffffff); color: var(--gb-body, #1b1f27); animation: gb-fade 200ms ease-out; }
.gb-fs-image { flex: 0 0 50%; width: 100%; min-height: 0; object-fit: cover; }
.gb-fs-copy { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 24px 24px 0; display: flex; flex-direction: column; justify-content: center; }
.gb-fs-copy .gb-header { font-size: 24px; line-height: 32px; text-align: var(--gb-header-align, start); }
.gb-fs-copy .gb-body { font-size: 16px; line-height: 24px; text-align: var(--gb-body-align, start); }
.gb-fs-copy .gb-header + .gb-body { margin-top: 12px; }
.gb-fs-buttons { display: flex; flex-direction: column; gap: 12px; padding: 28px 24px 24px; }
.gb-fs-buttons .gb-btn { padding: 16px 0; font-size: 16px; line-height: 20px; font-weight: 600; }
.gb-fs-bleed { position: absolute; inset: 0; }
.gb-fs-bleed img { display: block; width: 100%; height: 100%; object-fit: cover; }
.gb-fs-bleed .gb-fs-buttons { position: absolute; left: 0; right: 0; bottom: 0; padding: 0 24px calc(32px + env(safe-area-inset-bottom)); }
.gb-fullscreen .gb-close { top: calc(8px + env(safe-area-inset-top)); inset-inline-end: 8px; }

@keyframes gb-pop { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: scale(1); } }
@keyframes gb-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes gb-fade-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes gb-slide-bottom { from { transform: translateY(100%); } to { transform: translateY(0); } }
@keyframes gb-slide-top { from { transform: translateY(-100%); } to { transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) { .gb-card, .gb-slideup, .gb-fullscreen, .gb-scrim, .gb-layer[data-gb-leaving] { animation: none; } }
`;
