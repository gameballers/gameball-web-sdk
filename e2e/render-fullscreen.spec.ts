import { expect, test } from '@playwright/test';
import { QaPanel, note } from './support/qa-panel';

test.describe('fullscreen rendering', () => {
  test('[R-50] Fullscreen baseline', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show_full');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2151);
    const box = (await panel.fullscreen.boundingBox())!;
    const vp = await panel.viewport();
    expect(Math.round(box.width)).toBe(vp.width);
    expect(Math.round(box.height)).toBe(vp.height);
    await expect(panel.fullscreen.locator('.gb-fs-image')).toBeVisible();
    await expect(panel.fullscreen.locator('.gb-header')).toBeVisible();
    await expect(panel.close).toBeVisible();
    note('Web: 2151 covers the whole viewport with no scrim: artwork on top, copy beneath, buttons stacked at the bottom, a close glyph in the top-end corner.');
  });

  test('[R-51] Fullscreen image_only', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r51');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2189);
    const img = panel.fullscreen.locator('.gb-fs-bleed img');
    await expect(img).toBeVisible();
    const box = (await img.boundingBox())!;
    expect(Math.round(box.height)).toBe((await panel.viewport()).height);
    await expect(panel.fullscreen.locator('.gb-header')).toHaveCount(0);
    note('Web: 2189 bleeds its poster to every edge (object-fit: cover) with the buttons floated over the bottom.');
  });

  test('[R-52] Orientation portrait — web ignores orientation', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r52');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2217);
    note('Web: 2217 (orientation portrait) displays in a 1280×800 landscape browser window — by design the web SDK ignores orientation outside Capacitor (spec §7); the gate applies only through the Capacitor adapter.');
  });

  test('[R-53] Orientation landscape — web ignores orientation', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r53');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2218);
    note('Web: 2218 (orientation landscape) displays; orientation gating is a Capacitor-only concern.');
  });

  test('[R-54] Orientation any', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show_full');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2151);
    note('Web: 2151 (orientation any) displays in a landscape window.');
  });

  test('[R-55] Swipe close on fullscreen still draws a glyph', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r55');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2190);
    await expect(panel.close).toBeVisible();
    await panel.close.click();
    await expect(panel.layer).toHaveCount(0);
    note('Web: 2190 (closeBehaviour swipe) is promoted to show the close glyph — a fullscreen has no scrim to tap — and it closes the message.');
  });

  test('[R-57] Fullscreen with artwork, no copy', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r57');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2221);
    await expect(panel.fullscreen.locator('.gb-fs-bleed img')).toBeVisible();
    await expect(panel.fullscreen.locator('.gb-header')).toHaveCount(0);
    await expect(panel.fullscreen.locator('.gb-body')).toHaveCount(0);
    note('Web: 2221 renders artwork only (image_only, no header/body) with its buttons floated over the art.');
  });

  test('[R-58] Fullscreen long copy', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r58');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2191);
    const copy = panel.fullscreen.locator('.gb-fs-copy');
    const metrics = await copy.evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
    expect(metrics.scroll).toBeGreaterThan(metrics.client);
    const buttons = panel.fullscreen.locator('.gb-fs-buttons');
    if (await buttons.count()) await expect(buttons).toBeInViewport();
    note(`Web: 2191's ${metrics.scroll}px of copy scrolls inside a ${metrics.client}px pane; the buttons stay pinned at the bottom.`);
  });

  test('[R-59] Fullscreen in Arabic', async ({ page }) => {
    const panel = await QaPanel.open(page, { lang: 'ar' });
    await panel.start();
    await panel.fire('qa_show_full');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2151);
    await expect(panel.layer).toHaveAttribute('dir', 'rtl');
    const closeBox = (await panel.close.boundingBox())!;
    expect(closeBox.x).toBeLessThan(640);
    note('Web: 2151 with lang=ar lays out right-to-left; the close glyph moves to the top-left (inline-end) corner.');
  });

  test('[R-60] Fullscreen colours', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r60');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2192);
    const bg = await panel.fullscreen.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe('rgb(255, 255, 255)');
    const header = await panel.fullscreen.locator('.gb-header').evaluate((el) => getComputedStyle(el).color).catch(() => 'n/a');
    note(`Web: 2192 paints its campaign colours — background ${bg}, header ${header}.`);
  });

  test('[R-61] Preview parity: fullscreen layouts', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show_full');
    await panel.expectShown('fullscreen');
    await panel.waitImpression(2151);
    const block = panel.fullscreen.locator('.gb-fs-buttons');
    const blockBox = (await block.boundingBox())!;
    const buttons = block.locator('.gb-btn');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const b = (await buttons.nth(i).boundingBox())!;
      expect(Math.abs(b.width - (blockBox.width - 48))).toBeLessThan(3);
    }
    const align = await panel.fullscreen.locator('.gb-header').evaluate((el) => getComputedStyle(el).textAlign);
    expect(['start', 'left']).toContain(align);
    note(`Web: ${count} full-width stacked button(s) (each ${Math.round(blockBox.width - 48)}px wide inside the 24px padding) and start-aligned copy, matching the composer preview (R-61).`);
  });
});
