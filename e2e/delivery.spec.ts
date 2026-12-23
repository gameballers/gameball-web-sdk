import { expect, test, type Page } from '@playwright/test';
import { QaPanel, note, wait, COOLDOWN_MS } from './support/qa-panel';
import { expectedWinner, matching, syncCampaigns } from './support/alpha';

/** Puts the tab in the background for `ms` by spoofing Page Visibility, then brings it back. */
async function hideFor(page: Page, ms: number): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(ms);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test.describe('delivery', () => {
  test('[D-02] Background < 30 s = same session', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    const syncs = (await panel.log()).filter((l) => /^synced /.test(l)).length;
    await hideFor(page, 5_000);
    const line = await panel.waitLog(/same session, no trigger/);
    expect((await panel.log()).filter((l) => /^synced /.test(l)).length).toBe(syncs);
    note(`Web: hidden 5 s → "${line}"; no re-sync.`);
  });

  test('[D-03] Background > 30 s = new session', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    const syncs = (await panel.log()).filter((l) => /^synced /.test(l)).length;
    await hideFor(page, 31_000);
    const line = await panel.waitLog(/new session$/);
    await expect.poll(async () => (await panel.log()).filter((l) => /^synced /.test(l)).length, { timeout: 30_000 }).toBe(syncs + 1);
    await panel.waitLog(/^session start evaluated/);
    note(`Web: hidden 31 s → "${line}", a second sync and a fresh session-start evaluation (no session-start campaign of ours is live, so nothing displays).`);
  });

  test('[D-04] Event trigger by name', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a', { amount: 150 });
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2152')).toBe(true);
    await panel.waitImpression(2152);
    note('Web: qa_event_a amount=150 → F-GT 2152 (amount ≥ 100) displays; the unrelated events did not.');
  });

  test('[D-05] Filter equals (string)', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a', { category: 'shoes' });
    const id = await panel.expectShown('slideup');
    await panel.waitImpression(Number(id.split('/')[0]));
    const shown = Number(id.split('/')[0]);
    expect([2156, 2157]).toContain(shown);
    const winner = expectedWinner(await syncCampaigns(), 'qa_event_a', { category: 'shoes' });
    expect(shown).toBe(winner?.campaignId);
    note(`Web: category=shoes matches F-STR-EQ 2156 (Equals) and F-STR-CONTAINS 2157; the first in response order (${shown}) displays, the other is parked as the runner-up.`);
  });

  test('[D-07] Filter greater-than', async ({ page }) => {
    // The dashboard's plain "Greater" is ≥ (its strict option is "Greater than"), so 100 is on the matching side.
    const panel = await QaPanel.open(page);
    await panel.start();
    expect(matching(await syncCampaigns(), 'qa_event_a', { amount: 100 }).map((c) => c.campaignId)).toContain(2152);
    await panel.fire('qa_event_a', { amount: 99 });
    await wait(2_000);
    await expect(panel.layer).toHaveCount(0);
    await panel.fire('qa_event_a', { amount: 100 });
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2152')).toBe(true);
    await panel.waitImpression(2152);
    note('Web: amount=99 shows nothing; amount=100 shows F-GT 2152 (the dashboard\'s plain Greater is ≥).');
  });

  test('[D-08] Filter <, ≥, ≤', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a', { amount: 5 });
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2154')).toBe(true);
    await panel.waitImpression(2154);
    note('Web: amount=5 → F-LT 2154 (amount ≤ 10, the dashboard\'s plain Less); the alpha fixtures carry no strict Greater than / Less than, so < and > are covered by the unit tests (property-filter.test.ts).');
  });

  test('[D-09] Filter contains', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a', { category: 'SHOes-2' });
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2157')).toBe(true);
    await panel.waitImpression(2157);
    note('Web: category="SHOes-2" fails Equals shoes (2156) but matches Contains "sho" case-insensitively (2157).');
  });

  test('[D-10] Missing property never matches', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a');
    await wait(2_500);
    await expect(panel.layer).toHaveCount(0);
    const passedOver = await panel.hasLog(/^campaign "2169" passed over: artwork not ready/);
    note(`Web: qa_event_a with no properties displays nothing — every filtered campaign needs amount/category, and the unfiltered 2169 is passed over for its cleartext artwork (${passedOver ? 'logged' : 'not logged'}).`);
  });

  test('[D-11] Two filters AND', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    const campaigns = await syncCampaigns();
    await panel.fire('qa_event_a', { amount: 50, category: 'shoes' });
    const id = await panel.expectShown('slideup');
    const shown = Number(id.split('/')[0]);
    expect(shown).not.toBe(2158);
    expect(matching(campaigns, 'qa_event_a', { amount: 50, category: 'shoes' }).map((c) => c.campaignId)).not.toContain(2158);
    await panel.waitImpression(shown);
    await panel.dismissAndSettle();
    await panel.fire('qa_event_a', { amount: 150, category: 'shoes' });
    const id2 = await panel.expectShown('slideup');
    const both = matching(campaigns, 'qa_event_a', { amount: 150, category: 'shoes' }).map((c) => c.campaignId);
    expect(both).toContain(2158);
    note(`Web: amount=50 + shoes → F-AND 2158 does not match (${shown} displayed); amount=150 + shoes → 2158 is among the ${both.length} matches (${id2.split('/')[0]} won the priority tie by response order).`);
  });

  test('[D-12] Between operator', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_event_a', { amount: 25 });
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2155')).toBe(true);
    await panel.waitImpression(2155);
    note('Web: amount=25 → F-BETWEEN 2155 ("20,30", inclusive) is the only match and displays — the operator that used to widen the campaign on the mobile SDKs (G12) is honoured.');
  });

  test('[D-13] Purchase trigger with price filter', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.purchase(120);
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2209')).toBe(true);
    await panel.waitImpression(2209);
    note('Web: logPurchase(price 120) fires the reserved "purchase" event and 2209 (price Is 120) displays.');
  });

  test('[D-14] Non-repeatable once ever', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_d14');
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2198')).toBe(true);
    await panel.waitImpression(2198);
    await panel.dismissAndSettle();
    await panel.fire('qa_d14');
    await wait(2_500);
    await expect(panel.layer).toHaveCount(0);
    note('Web: 2198 (repeatable off) displays once; the second qa_d14 after the cooldown displays nothing (local once-ever enforcement).');
  });

  test('[D-16] Repeatable interval 0', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await panel.waitImpression(2174);
    await panel.dismissAndSettle();
    await panel.fire('qa_r07');
    await panel.expectShown('slideup');
    await expect.poll(async () => (await panel.log()).filter((l) => /^impression: campaign=2174/.test(l)).length).toBe(2);
    note('Web: 2174 (repeatable, interval 0) displays on every qualifying fire once the cooldown lapses — two impressions.');
  });

  test('[D-17] Repeatable 2-minute interval', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_d17');
    await panel.expectShown('slideup');
    await panel.waitImpression(2194);
    await panel.dismissAndSettle();
    await panel.fire('qa_d17');
    await wait(2_500);
    await expect(panel.layer).toHaveCount(0);
    note('Web: 2194 (repeat every 120 s) does not display again 11 s after its first impression.');
  });

  test('[D-19] Global cooldown', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    await panel.dismiss();
    await wait(1_000);
    await panel.fire('qa_show');
    const line = await panel.waitLog(/cooldown has not elapsed/);
    await expect(panel.layer).toHaveCount(0);
    note(`Web: a second qa_show 1 s after dismissal is suppressed: "${line}" (account cooldown 10 s).`);
  });

  test('[D-20] Priority High > Normal > Low', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_show');
    const id = await panel.expectShown('slideup');
    expect(id.startsWith('2162')).toBe(true);
    note('Web: on qa_show the p100 P-HIGH 2162 beats the p50 baseline 2149 and the p10 P-LOW 2163 (and the p50 targeting fixtures).');
  });

  test('[D-21] Equal priority tie is stable', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    const campaigns = await syncCampaigns();
    const props = { amount: 150, category: 'shoes' };
    const winner = expectedWinner(campaigns, 'qa_event_a', props)!;
    await panel.fire('qa_event_a', props);
    const id = await panel.expectShown('slideup');
    expect(Number(id.split('/')[0])).toBe(winner.campaignId);
    const order = matching(campaigns, 'qa_event_a', props).map((c) => c.campaignId);
    note(`Web: four equal-priority matches in response order [${order.join(', ')}]; the SDK displayed ${winner.campaignId}, the first — ties follow the backend's campaignOrdering.`);
  });

  test('[D-31] Deferred behind another message', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_d31');
    const id = await panel.expectShown('modal');
    expect(id.startsWith('2195')).toBe(true);
    await panel.waitImpression(2195);
    await panel.waitLog(/^campaign "2196" deferred: campaign "2195" took this trigger first/);
    await wait(3_000);
    await panel.dismiss();
    await expect(panel.layer).toHaveCount(0);
    await expect(panel.layer).toHaveCount(1, { timeout: 15_000 });
    const next = (await panel.layer.getAttribute('data-gb-message')) ?? '';
    expect(next.startsWith('2196')).toBe(true);
    await panel.waitImpression(2196);
    const t1 = (await panel.logTime(/^impression: campaign=2195/))!;
    const t2 = (await panel.logTime(/^impression: campaign=2196/))!;
    expect(t2 - t1).toBeGreaterThanOrEqual(9_500);
    note(`Web: High modal 2195 wins qa_d31, Normal slide-up 2196 is parked ("took this trigger first"); after dismissal inside the floor it displays once the cooldown lapses (${t2 - t1} ms after 2195's impression).`);
  });

  test('[D-32] Deferred behind the widget (host overlay)', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.setOverlay(true);
    await panel.fire('qa_show');
    await panel.waitLog(/^campaign "2162" deferred: the host overlay is open/);
    await expect(panel.layer).toHaveCount(0);
    await panel.setOverlay(false);
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    note('Web: with setOverlayOpen(true) the message is parked ("the host overlay is open"); setOverlayOpen(false) displays it.');
  });

  test('[D-33] Newer deferral displaces older', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    // A modal stays up until dismissed (slide-ups auto-dismiss after 8 s), so the floor can lapse
    // while 2150 is still showing and the next trigger is deferred rather than suppressed.
    await panel.fire('qa_show_modal');
    await panel.expectShown('modal');
    await panel.waitImpression(2150);
    await wait(COOLDOWN_MS);
    await panel.fireDirect('qa_r07'); // the modal's scrim covers the panel, so fire through the SDK
    await panel.waitLog(/^campaign "2174" deferred: another message is showing/);
    await panel.fireDirect('qa_r04');
    await panel.waitLog(/^pending campaign "2174" displaced by "2172"/);
    await panel.dismiss();
    await expect(panel.layer).toHaveCount(1, { timeout: 15_000 });
    const next = (await panel.layer.getAttribute('data-gb-message')) ?? '';
    expect(next.startsWith('2172')).toBe(true);
    note('Web: with modal 2150 still up past the floor, qa_r07 parks 2174 ("another message is showing") and qa_r04 displaces it with 2172; on dismissal 2172 displays, 2174 is gone.');
  });

  test('[D-34] Retry re-checks cooldown', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.fire('qa_d31');
    await panel.expectShown('modal');
    await panel.waitImpression(2195);
    await panel.waitLog(/^campaign "2196" deferred/);
    await wait(2_000);
    await panel.dismiss();
    await wait(1_500);
    await expect(panel.layer).toHaveCount(0); // inside the floor: parked, not shown
    await expect(panel.layer).toHaveCount(1, { timeout: 15_000 });
    const t1 = (await panel.logTime(/^impression: campaign=2195/))!;
    const t2 = (await panel.logTime(/^impression: campaign=2196/))!;
    expect(t2 - t1).toBeGreaterThanOrEqual(9_500);
    note(`Web: the parked 2196 was not shown at 2195's dismissal 2 s into the floor; the floor-lapse timer displayed it ${t2 - t1} ms after 2195's impression (retry re-validated the cooldown).`);
  });

  test('[D-35] Sync failure → cache', async ({ page }) => {
    const panel = await QaPanel.open(page);
    await panel.start();
    await panel.stop();
    await page.route('**/inapp-messages/sync', (route) => route.fulfill({ status: 500, body: 'down' }));
    await page.getByTestId('qa-start').click();
    await panel.waitLog(/^sync failed/);
    const line = await panel.waitLog(/^falling back to \d+ cached campaign\(s\)/);
    await panel.waitLog(/^session start evaluated/, 45_000);
    // The cached session starts again, so a foreign session-start message can show once more: settle it first.
    await panel.settleForeign();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    note(`Web: with the sync answering 500 the SDK "${line}" and qa_show still displays 2162 from the cache.`);
  });
});

test.describe('delivery — not runnable on the web harness', () => {
  const blocked: [string, string][] = [
    ['[D-06] Filter not-equals', 'no IsNot fixture exists on alpha (unit-tested in property-filter.test.ts)'],
    ['[D-15] Non-repeatable is per customer', 'needs a second customer identity in the same run; deferred to the multi-customer run'],
    ['[D-18] Re-eligibility units on the wire', 'backend/dashboard contract, verified in the Flutter run'],
    ['[D-22] End date passed while cached', 'needs a campaign whose end date lapses during the run (dashboard edit)'],
    ['[D-23] Future start not synced', 'dashboard/backend behaviour (sync omits 2160/2170 until their start); not an SDK case'],
    ['[D-24] Cap 1 per day', 'backend-enforced after analytics ingestion (~10–30 min); out of a single run'],
    ['[D-25] Cap 2 per week', 'backend-enforced after analytics ingestion; out of a single run'],
    ['[D-26] Cap counts reported impressions', 'backend-enforced; out of a single run'],
    ['[D-27] Goal conversion', 'dashboard analytics case (conversions ingest in ~5 min); not an SDK case'],
    ['[D-28] Suppress after conversion', 'backend-enforced after conversion ingestion'],
    ['[D-29] Conversion outside window', 'needs a day-long window'],
    ['[D-30] Quiet hours', 'needs the account quiet-hours setting toggled around the run (dashboard); the SDK rule is unit-tested and was verified on device'],
    ['[D-36] Pause leaves at next sync', 'needs a dashboard pause during the run'],
    ['[D-37] Starvation by design', 'needs a High repeatable-0 campaign on the fixture event; documented behaviour'],
    ['[D-38] Live edit reaches device at next sync', 'backend gap B2 (armsEditable), tracked in the backend report'],
    ['[D-01] Session-start on Start', 'no session-start campaign of ours is live for this customer (2159/2223/2224 paused or ended); the two foreign ones were settled and recorded in R-01'],
  ];
  for (const [title, reason] of blocked) {
    test(title, async () => {
      test.skip(true, reason);
    });
  }
});
