import type { InAppMessage, MessageButton } from '../../models/message';
import { buildImage, el, svgIcon } from '../dom';

export interface ViewHandlers {
  onButton(button: MessageButton): void;
  onTap(): void;
  onClose(): void;
  onScrim(): void;
}

/** Swipe distance towards the banner's own edge that counts as a dismissal. */
const SWIPE_THRESHOLD_PX = 40;

/** A non-blocking banner: no scrim, no buttons, whole surface is the tap target, swipe to dismiss. */
export function buildSlideup(message: InAppMessage, handlers: ViewHandlers): HTMLElement {
  const fromTop = message.slidePosition === 'top';
  const band = el('div', { class: 'gb-slideup', role: 'status', 'data-gb-slideup': '' });
  if (message.iconUrl) band.append(buildImage(message.iconUrl, 'gb-slideup-icon'));
  band.append(el('p', { class: 'gb-slideup-text' }, [message.body ?? message.header ?? '']));
  if (message.clickAction) {
    band.classList.add('gb-tappable');
    band.setAttribute('data-tappable', 'true');
    const chevron = svgIcon('chevron');
    chevron.classList.add('gb-slideup-chevron');
    band.append(chevron);
  }

  // Drag towards the edge; sideways would fight horizontal scrolling underneath.
  let startY: number | null = null;
  let moved = false;
  band.addEventListener('pointerdown', (e) => {
    if ((e as MouseEvent).button !== 0) return; // secondary and middle clicks are not drags
    startY = e.clientY;
    moved = false;
    // Keep the gesture even when the pointer leaves the band, or a release outside would strand the drag.
    if (typeof band.setPointerCapture === 'function' && typeof (e as PointerEvent).pointerId === 'number') {
      try { band.setPointerCapture((e as PointerEvent).pointerId); } catch { /* not a pointer event */ }
    }
  });
  band.addEventListener('pointermove', (e) => {
    if (startY === null) return;
    const delta = e.clientY - startY;
    const towardsEdge = fromTop ? Math.min(0, delta) : Math.max(0, delta);
    if (towardsEdge !== 0) { moved = true; band.style.transform = `translateY(${towardsEdge}px)`; }
  });
  const finish = (e: MouseEvent) => {
    if (startY === null) return;
    const delta = e.clientY - startY;
    const distance = fromTop ? -delta : delta;
    startY = null;
    band.style.transform = '';
    if (distance >= SWIPE_THRESHOLD_PX) { handlers.onClose(); return; }
    if (!moved && message.clickAction) handlers.onTap();
  };
  band.addEventListener('pointerup', finish);
  band.addEventListener('pointercancel', () => { startY = null; moved = false; band.style.transform = ''; });
  // Keyboard/assistive tap when no pointer sequence ran.
  band.addEventListener('click', (e) => { if (startY === null && !moved && message.clickAction && e.detail === 0) handlers.onTap(); });

  return el('div', { class: 'gb-slideup-wrap', 'data-position': fromTop ? 'top' : 'bottom' }, [band]);
}
