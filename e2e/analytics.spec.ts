import { expect, test } from '@playwright/test';
import { QaPanel, note, wait, COOLDOWN_MS, run, safeButton } from './support/qa-panel';

test.describe('analytics', () => {
  test('[A-01] Impression counted', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    await panel.dismiss();
    await panel.flushAnalytics();
    const events = panel.postedEvents();
    const impression = events.find((e) => e.type === 'impression' && e.campaignId === 2162);
    expect(impression).toBeDefined();
    expect(impression!.eventUid).toMatch(/^[0-9a-f-]{36}$/);
    const post = panel.eventsPosts.find((p) => p.events.some((e) => e.eventUid === impression!.eventUid))!;
    expect(post.customerId).toBe(run.customerId);
    expect(post.platform).toBe(run.platform === 'android' ? 2 : run.platform === 'ios' ? 1 : 3);
    note(`Web: POST /inapp-messages/events carried {type: impression, campaignId: 2162, eventUid} under customer ${run.customerId} (HTTP 202).`);
  });

  test('[A-02] Body click', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r08');
    await panel.expectShown('slideup');
    await panel.waitImpression(2214);
    await panel.slideup.click();
    await expect(panel.layer).toHaveCount(0);
    await panel.flushAnalytics();
    const click = panel.postedEvents().find((e) => e.type === 'click' && e.campaignId === 2214);
    expect(click).toBeDefined();
    expect(click!.buttonId).toBeUndefined();
    expect(click!.url).toBeTruthy();
    expect(panel.postedEvents().some((e) => e.type === 'dismiss' && e.campaignId === 2214)).toBe(false);
    note(`Web: tapping 2214's surface posted a click with no buttonId and url=${click!.url}; no dismiss followed it.`);
  });

  test('[A-03] Button clicks per button', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show_modal');
    await panel.expectShown('modal');
    await panel.waitImpression(2150);
    const message = (await panel.lastMessage())!;
    const target = safeButton(message) ?? message.buttons[0]!;
    await panel.button(target.id).click();
    await expect(panel.layer).toHaveCount(0);
    await panel.flushAnalytics();
    const click = panel.postedEvents().find((e) => e.type === 'click' && e.campaignId === 2150);
    expect(click?.buttonId).toBe(target.id);
    note(`Web: clicking button "${target.text}" posted {type: click, campaignId: 2150, buttonId: ${target.id}}.`);
  });

  test('[A-04] Dismissal only when not engaged', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show_modal');
    await panel.expectShown('modal');
    await panel.waitImpression(2150);
    await panel.close.click();
    await expect(panel.layer).toHaveCount(0);
    await wait(COOLDOWN_MS + 1_500); // 2150 is qa_show_modal's only campaign: no runner-up follows
    await panel.fire('qa_show_modal');
    await panel.expectShown('modal');
    await expect.poll(async () => (await panel.log()).filter((l) => /^impression: campaign=2150/.test(l)).length).toBe(2);
    const message = (await panel.lastMessage())!;
    await panel.button((safeButton(message) ?? message.buttons[0]!).id).click();
    await expect(panel.layer).toHaveCount(0);
    await panel.flushAnalytics();
    const events = panel.postedEvents().filter((e) => e.campaignId === 2150);
    expect(events.filter((e) => e.type === 'impression')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'dismiss')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'click')).toHaveLength(1);
    note('Web: 2150 closed by the glyph posted a dismiss; 2150 closed by a button posted a click and no dismiss.');
  });

  test('[A-05] impressions = clicks + dismissals', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await panel.waitImpression(2174);
    await panel.dismissAndSettle();
    await panel.fire('qa_show_modal');
    await panel.expectShown('modal');
    await panel.waitImpression(2150);
    const message = (await panel.lastMessage())!;
    await panel.button((safeButton(message) ?? message.buttons[0]!).id).click();
    await expect(panel.layer).toHaveCount(0);
    await wait(COOLDOWN_MS + 1_500);
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await expect.poll(async () => (await panel.log()).filter((l) => /^impression: campaign=2174/.test(l)).length).toBe(2);
    await panel.close.count().then(async (n) => { if (n) await panel.close.click(); else await panel.swipeSlideup(); });
    await expect(panel.layer).toHaveCount(0);
    await panel.flushAnalytics();
    const events = panel.postedEvents();
    const impressions = events.filter((e) => e.type === 'impression').length;
    const clicks = events.filter((e) => e.type === 'click').length;
    const dismissals = events.filter((e) => e.type === 'dismiss').length;
    expect(impressions).toBe(clicks + dismissals);
    note(`Web: over three displays the posted events hold impressions (${impressions}) = clicks (${clicks}) + dismissals (${dismissals}).`);
  });

  test('[A-11] Outbox survives a reload', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await page.route('**/inapp-messages/events', (route) => route.abort());
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    await panel.dismiss();
    await page.evaluate(() => window.__gbQA!.sdk.stopInAppMessaging());
    await panel.waitLog(/^analytics: send failed/);
    await page.unroute('**/inapp-messages/events');
    const reopened = await QaPanel.open(page, { keepOutbox: true });
    await reopened.start();
    const line = await reopened.waitLog(/^analytics: restored \d+ unsent event\(s\)/);
    await reopened.flushAnalytics();
    const types = reopened.postedEvents().filter((e) => e.campaignId === 2162).map((e) => e.type).sort();
    expect(types).toEqual(['dismiss', 'impression']);
    note(`Web: with the events endpoint unreachable the impression and dismiss stayed in localStorage; after a reload the SDK logged "${line}" and posted them (HTTP 202) under the same customer.`);
  });

  test('[A-12] Re-display is a new impression', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await panel.waitImpression(2174);
    await panel.dismissAndSettle();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await expect.poll(async () => (await panel.log()).filter((l) => /^impression: campaign=2174/.test(l)).length).toBe(2);
    await panel.flushAnalytics();
    const impressions = panel.postedEvents().filter((e) => e.type === 'impression' && e.campaignId === 2174);
    expect(impressions).toHaveLength(2);
    expect(new Set(impressions.map((e) => e.eventUid)).size).toBe(2);
    note('Web: two displays of 2174 posted two impressions with distinct eventUids.');
  });
});

test.describe('analytics — dashboard-side cases', () => {
  const blocked: [string, string][] = [
    ['[A-06] Unique per customer per day', 'dashboard aggregation; the SDK side (distinct eventUids per display) is A-12'],
    ['[A-07] CTR', 'dashboard aggregation'],
    ['[A-08] Conversion rate ÷ unique impressions', 'dashboard aggregation (copy fixed in Tolgee)'],
    ['[A-09] Conversion anchors to impression', 'backend conversion ingestion (~5 min); out of a single run'],
    ['[A-10] Test send reports nothing', 'test sends never reach the sync (backend B3); the SDK rule is unit-tested'],
  ];
  for (const [title, reason] of blocked) {
    test(title, async () => {
      test.skip(true, reason);
    });
  }
});
