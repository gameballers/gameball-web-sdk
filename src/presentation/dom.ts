import type { ButtonStyle, InAppMessage, MessageButton } from '../models/message';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(child);
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const PATHS: Record<'close' | 'chevron', string> = {
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M9 6l6 6-6 6',
};

export function svgIcon(kind: 'close' | 'chevron'): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[kind]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/** Only the colours a campaign gave become custom properties; unset ones inherit the host page. */
export function applyMessageVars(target: HTMLElement, message: InAppMessage): void {
  const s = message.style;
  const set = (name: string, value: string | undefined) => { if (value) target.style.setProperty(name, value); };
  set('--gb-bg', s.backgroundColor);
  set('--gb-header', s.headerColor);
  set('--gb-body', s.bodyColor);
  set('--gb-scrim', s.scrimColor);
  set('--gb-header-align', s.headerAlign);
  set('--gb-body-align', s.bodyAlign);
}

export function applyButtonVars(button: HTMLElement, style: ButtonStyle): void {
  if (style.backgroundColor) button.style.setProperty('--gb-btn-bg', style.backgroundColor);
  if (style.textColor) button.style.setProperty('--gb-btn-fg', style.textColor);
  if (style.borderColor) button.style.setProperty('--gb-btn-border', style.borderColor);
}

export function buildButton(button: MessageButton, onPress: (b: MessageButton) => void): HTMLButtonElement {
  const node = el('button', { type: 'button', class: 'gb-btn', 'data-gb-button': button.id }, [button.text]);
  applyButtonVars(node, button.style);
  node.addEventListener('click', (event) => { event.stopPropagation(); onPress(button); });
  return node;
}

export function buildClose(color: string | null, label: string, onClose: () => void): HTMLButtonElement {
  const node = el('button', { type: 'button', class: 'gb-close', 'aria-label': label, 'data-gb-close': '' }, [svgIcon('close')]);
  if (color) node.style.setProperty('--gb-close', color);
  node.addEventListener('click', (event) => { event.stopPropagation(); onClose(); });
  return node;
}

/** Image that removes itself when it fails, so a broken URL never leaves a hole. */
export function buildImage(url: string, className: string, alt = ''): HTMLImageElement {
  const img = el('img', { src: url, class: className, alt, decoding: 'async', draggable: 'false' });
  img.addEventListener('error', () => img.remove());
  return img;
}
