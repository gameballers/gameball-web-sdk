import type { InAppMessage } from '../../models/message';
import { resolveCloseGlyphColor } from '../close-glyph';
import { buildButton, buildClose, buildImage, el } from '../dom';
import type { ViewHandlers } from './slideup';

/** Edge to edge, no scrim. Stacked: image 50 %, scrolling copy, full-width buttons. Image-only: art bleeds, buttons float. */
export function buildFullscreen(message: InAppMessage, handlers: ViewHandlers, closeLabel: string): HTMLElement {
  // tabindex lets a dialog with no controls still hold focus, so Escape and Tab reach the layer.
  const surface = el('div', { class: 'gb-fullscreen', role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'data-gb-surface': '' });
  surface.setAttribute('aria-label', message.header ?? message.body ?? closeLabel);
  const imageOnly = message.layout === 'image_only' && !!message.imageUrl;
  const buttons = () => el('div', { class: 'gb-fs-buttons' }, message.buttons.map((b) => buildButton(b, handlers.onButton)));

  if (imageOnly) {
    const bleed = el('div', { class: 'gb-fs-bleed' }, [buildImage(message.imageUrl!, '')]);
    if (message.buttons.length) bleed.append(buttons());
    surface.append(bleed);
  } else {
    if (message.imageUrl) surface.append(buildImage(message.imageUrl, 'gb-fs-image'));
    const copy = el('div', { class: 'gb-fs-copy' });
    if (message.header) copy.append(el('h2', { class: 'gb-header', 'data-gb-header': '' }, [message.header]));
    if (message.body) copy.append(el('p', { class: 'gb-body', 'data-gb-body': '' }, [message.body]));
    surface.append(copy);
    if (message.buttons.length) surface.append(buttons());
  }

  if (message.clickAction) {
    surface.classList.add('gb-tappable');
    surface.addEventListener('click', () => handlers.onTap());
  }
  if (message.showCloseButton) {
    surface.append(buildClose(resolveCloseGlyphColor(message.style.closeButtonColor, message.style.backgroundColor), closeLabel, handlers.onClose));
  }
  return surface;
}
