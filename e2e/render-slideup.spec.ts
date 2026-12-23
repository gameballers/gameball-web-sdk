import { expect, test } from '@playwright/test';
import { QaPanel, note, wait, COOLDOWN_MS } from './support/qa-panel';

test.describe('slide-up rendering', () => {
  test('[R-01] Slide-up baseline: qa_show renders the High-priority slide-up and reports its impression', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    const id = await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    const text = await panel.slideup.locator('.gb-slideup-text').innerText();
    expect(text.length).toBeGreaterThan(0);
    const wrap = page.locator('gameball-iam .gb-slideup-wrap');
    await expect(wrap).toHaveAttribute('data-position', 'bottom');
    note(`Web: qa_show → slide-up ${id} (P-HIGH 2162) at the bottom edge, copy "${text.slice(0, 40)}", log "impression: campaign=2162".`);
  });

  test('[R-02] Slide-up from top', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r02');
    await panel.expectShown('slideup');
    await panel.waitImpression(2171);
    await expect(page.locator('gameball-iam .gb-slideup-wrap')).toHaveAttribute('data-position', 'top');
    const box = (await panel.slideup.boundingBox())!;
    expect(box.y).toBeLessThan(120);
    note(`Web: 2171 rests against the top edge (y=${Math.round(box.y)}px in a 800px viewport).`);
  });

  test('[R-03] Swipe only toward its own edge', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    const box = (await panel.slideup.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    // Upwards (away from the bottom edge) must not dismiss.
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps: 6 });
    await page.mouse.up();
    await wait(400);
    await expect(panel.layer).toHaveCount(1);
    // Towards the edge dismisses.
    await panel.swipeSlideup();
    await expect(panel.layer).toHaveCount(0);
    await panel.waitLog(/^dismiss: campaign=2162/);
    note('Web: an 80 px drag upwards left the bottom banner in place; an 80 px drag downwards dismissed it and logged "dismiss: campaign=2162".');
  });

  test('[R-04] Auto-dismiss 3 s', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r04');
    await panel.expectShown('slideup');
    await panel.waitImpression(2172);
    await expect(panel.layer).toHaveCount(0, { timeout: 6_000 });
    const shownAt = await panel.logTime(/^impression: campaign=2172/);
    const goneAt = await panel.logTime(/^dismiss: campaign=2172/);
    expect(shownAt).not.toBeNull();
    expect(goneAt).not.toBeNull();
    const elapsed = goneAt! - shownAt!;
    expect(elapsed).toBeGreaterThan(2_500);
    expect(elapsed).toBeLessThan(4_500);
    note(`Web: 2172 left the screen ${elapsed} ms after its impression (campaign autoDismissSeconds 3).`);
  });

  test('[R-06] Slide-up icon', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r06');
    await panel.expectShown('slideup');
    await panel.waitImpression(2173);
    const icon = panel.slideup.locator('.gb-slideup-icon');
    await expect(icon).toBeVisible();
    const box = (await icon.boundingBox())!;
    expect(Math.round(box.width)).toBe(40);
    expect(Math.round(box.height)).toBe(40);
    note(`Web: 2173 draws its icon as a 40×40 square beside the copy (src ${await icon.getAttribute('src')}).`);
  });

  test('[R-07] Slide-up colours', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await panel.waitImpression(2174);
    const bg = await panel.slideup.evaluate((el) => getComputedStyle(el).backgroundColor);
    const fg = await panel.slideup.locator('.gb-slideup-text').evaluate((el) => getComputedStyle(el).color);
    expect(bg).toBe('rgb(31, 41, 55)');
    expect(fg).toBe('rgb(251, 191, 36)');
    note(`Web: 2174 paints background ${bg} (#1F2937) and text ${fg} (#FBBF24).`);
  });

  test('[R-08] Surface tap → open_url external', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r08');
    await panel.expectShown('slideup');
    await panel.waitImpression(2214);
    const message = (await panel.lastMessage())!;
    expect(message.clickAction?.type).toBe('open_url');
    await panel.slideup.click();
    await expect(panel.layer).toHaveCount(0);
    await expect.poll(() => panel.openedUrls()).toContain(new URL(message.clickAction!.url!).href);
    await panel.waitLog(/^click: campaign=2214/);
    note(`Web: tapping 2214 opened ${message.clickAction!.url} in a new tab (window.open, noopener) and logged the click before dismissing.`);
  });

  test('[R-09] Surface tap → open_url in-app', async ({ page }) => {
    const panel = await QaPanel.open(page);
    // Any top-level navigation away from the sample is answered with a stub page, so the
    // same-tab open_url can be observed without leaving localhost for real.
    await page.route(() => true, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.isNavigationRequest() && url.hostname !== 'localhost') {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stub destination</title>arrived' });
        return;
      }
      await route.continue();
    });
    await panel.start();
    await panel.fire('qa_r09');
    await panel.expectShown('modal');
    await panel.waitImpression(2211);
    const message = (await panel.lastMessage())!;
    const button = message.buttons.find((b) => b.action.type === 'open_url' && !b.action.external);
    expect(button).toBeDefined();
    await panel.button(button!.id).click();
    await page.waitForURL((u) => u.hostname !== 'localhost', { timeout: 15_000 });
    expect(page.url()).toBe(new URL(button!.action.url!).href);
    note(`Web: button "${button!.text}" on 2211 navigated the same tab to ${button!.action.url} (in-app on the web = same tab).`);
  });

  test('[R-10] Surface tap → navigate', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r10');
    await panel.expectShown('modal');
    await panel.waitImpression(2212);
    const message = (await panel.lastMessage())!;
    const button = message.buttons.find((b) => b.action.type === 'navigate')!;
    await panel.button(button.id).click();
    const line = await panel.waitLog(/^onNavigate /);
    expect(line).toMatch(/offers/);
    await expect(panel.layer).toHaveCount(0);
    note(`Web: 2212's navigate button dismissed the modal and called the host's onNavigate hook: "${line}".`);
  });

  test('[R-11] No surface action is inert', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    const message = (await panel.lastMessage())!;
    expect(message.clickAction).toBeNull();
    await panel.slideup.click();
    await wait(500);
    await expect(panel.layer).toHaveCount(1);
    expect(await panel.hasLog(/^onAction /)).toBe(false);
    expect(await panel.hasLog(/^click: campaign=2162/)).toBe(false);
    note('Web: 2162 carries no message action; a click on the banner neither dismissed it nor logged a click.');
  });

  test('[R-13] Long copy clamps to three lines', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r13');
    await panel.expectShown('slideup');
    await panel.waitImpression(2175);
    const metrics = await panel.slideup.locator('.gb-slideup-text').evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      scrollHeight: el.scrollHeight,
      lineHeight: parseFloat(getComputedStyle(el).lineHeight),
      chars: (el.textContent ?? '').length,
    }));
    expect(metrics.height).toBeLessThanOrEqual(metrics.lineHeight * 3 + 2);
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.height);
    note(`Web: ${metrics.chars} chars clamp to ${Math.round(metrics.height)} px (3 × ${metrics.lineHeight} px lines) with an ellipsis; the banner does not grow (accepted product decision R-13).`);
  });

  test('[R-14] Slide-up in Arabic', async ({ page }) => {
    const panel = await QaPanel.open(page, { lang: 'ar' });
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    await expect(panel.layer).toHaveAttribute('dir', 'rtl');
    const direction = await panel.slideup.evaluate((el) => getComputedStyle(el).direction);
    expect(direction).toBe('rtl');
    const text = await panel.slideup.locator('.gb-slideup-text').innerText();
    const arabic = /[؀-ۿ]/.test(text);
    note(`Web: with lang=ar the layer is dir="rtl" and the banner lays out right-to-left; 2162 ${arabic ? 'has Arabic copy' : 'has EN-only copy, shown as the fallback'} ("${text.slice(0, 40)}").`);
  });

  test('[R-38] Token substituted', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r38');
    await panel.expectShown('slideup');
    await panel.waitImpression(2185);
    const text = await panel.slideup.locator('.gb-slideup-text').innerText();
    expect(text).not.toContain('{');
    expect(text).not.toContain('}');
    note(`Web: 2185 rendered "${text.slice(0, 60)}" — no {token} reached the screen (resolved from the variables endpoint or blanked).`);
    await panel.dismiss();
    await wait(COOLDOWN_MS);
  });
});
