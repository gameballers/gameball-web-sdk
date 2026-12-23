import type { InAppMessage } from '../../models/message';
import { resolveCloseGlyphColor } from '../close-glyph';
import { buildButton, buildClose, buildImage, el } from '../dom';
import type { ViewHandlers } from './slideup';

/** Centred card over a scrim. Copy scrolls; image and buttons stay put. Image-only floats buttons over the art. */
export function buildModal(message: InAppMessage, handlers: ViewHandlers, closeLabel: string): HTMLElement {
  const scrim = el('div', { class: 'gb-scrim', 'data-gb-scrim': '' });
  scrim.addEventListener('click', () => handlers.onScrim());

  // tabindex lets a dialog with no controls still hold focus, so Escape and Tab reach the layer.
  const card = el('div', { class: 'gb-card', role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'data-gb-surface': '' });
  card.setAttribute('aria-label', message.header ?? message.body ?? closeLabel);
  const imageOnly = message.layout === 'image_only' && !!message.imageUrl;

  if (imageOnly) {
    const bleed = el('div', { class: 'gb-card-bleed' }, [buildImage(message.imageUrl!, '')]);
    if (message.buttons.length) bleed.append(el('div', { class: 'gb-overlay-buttons' }, message.buttons.map((b) => buildButton(b, handlers.onButton))));
    card.append(bleed);
  } else {
    if (message.imageUrl) card.append(buildImage(message.imageUrl, 'gb-card-image'));
    if (message.header || message.body) {
      const copy = el('div', { class: 'gb-card-copy' });
      if (message.header) copy.append(el('h2', { class: 'gb-header', 'data-gb-header': '' }, [message.header]));
      if (message.body) copy.append(el('p', { class: 'gb-body', 'data-gb-body': '' }, [message.body]));
      card.append(copy);
    }
    if (message.buttons.length) card.append(el('div', { class: 'gb-card-buttons' }, message.buttons.map((b) => buildButton(b, handlers.onButton))));
  }

  if (message.clickAction) {
    card.classList.add('gb-tappable');
    card.addEventListener('click', () => handlers.onTap());
  }
  if (message.showCloseButton) {
    card.append(buildClose(resolveCloseGlyphColor(message.style.closeButtonColor, message.style.backgroundColor), closeLabel, handlers.onClose));
  }
  return el('div', { class: 'gb-modal-wrap' }, [scrim, card]);
}
