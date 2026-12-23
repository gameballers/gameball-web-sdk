// @vitest-environment jsdom
import { el, svgIcon, applyMessageVars, buildButton } from '../../src/presentation/dom';
import { message } from '../helpers/fixtures';

describe('dom helpers', () => {
  it('el builds elements with attributes and children', () => {
    const node = el('div', { class: 'x', 'data-qa': 'y' }, ['hi', el('span')]);
    expect(node.className).toBe('x');
    expect(node.getAttribute('data-qa')).toBe('y');
    expect(node.childNodes).toHaveLength(2);
  });
  it('icons are inline svg', () => {
    expect(svgIcon('close').tagName.toLowerCase()).toBe('svg');
    expect(svgIcon('chevron').getAttribute('aria-hidden')).toBe('true');
  });
  it('applyMessageVars sets only the colours a campaign gave', () => {
    const node = el('div');
    applyMessageVars(node, message({ style: { backgroundColor: '#111827', headerAlign: 'center' } }));
    expect(node.style.getPropertyValue('--gb-bg')).toBe('#111827');
    expect(node.style.getPropertyValue('--gb-header-align')).toBe('center');
    expect(node.style.getPropertyValue('--gb-body')).toBe('');
  });
  it('buildButton wires the press handler and styles', () => {
    const onPress = vi.fn();
    const btn = buildButton({ id: 'b1', text: 'Go', action: { type: 'dismiss' }, style: { backgroundColor: '#ff0000' } }, onPress);
    btn.click();
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
    expect(btn.style.getPropertyValue('--gb-btn-bg')).toBe('#ff0000');
    expect(btn.getAttribute('data-gb-button')).toBe('b1');
  });
});
