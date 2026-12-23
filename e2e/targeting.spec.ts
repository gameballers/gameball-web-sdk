import { expect, test } from '@playwright/test';
import { QaPanel, note, run } from './support/qa-panel';
import { syncCampaigns } from './support/alpha';

test.describe('targeting and language', () => {
  test('[T-10] Android only', async ({ page }) => {
    const campaigns = await syncCampaigns();
    const androidOnly = campaigns.find((c) => c.campaignId === 2165);
    expect(androidOnly).toBeDefined();
    const panel = await QaPanel.open(page);
    await panel.start();
    note(`Web: syncing as platform "${run.platform}" (the beta masquerade) returns the Android-only fixture 2165 among ${campaigns.length} campaigns; browsers reporting platform 3 receive nothing until the composer can target Web.`);
  });

  test('[T-12] AR device gets AR copy', async ({ page }) => {
    const panel = await QaPanel.open(page, { lang: 'ar' });
    await panel.start();
    await panel.fire('qa_r46');
    await panel.expectShown('modal');
    await panel.waitImpression(2219);
    const header = await panel.card.locator('.gb-header').innerText();
    expect(/[؀-ۿ]/.test(header)).toBe(true);
    note(`Web: Lang ar → 2219 (EN+AR) displays its Arabic copy "${header.slice(0, 30)}".`);
  });

  test('[T-13] Fallback to EN', async ({ page }) => {
    const panel = await QaPanel.open(page, { lang: 'ar' });
    await panel.start();
    await panel.fire('qa_show');
    await panel.expectShown('slideup');
    await panel.waitImpression(2162);
    const text = await panel.slideup.locator('.gb-slideup-text').innerText();
    expect(/[؀-ۿ]/.test(text)).toBe(false);
    note(`Web: Lang ar → the EN-only 2162 still displays with its English copy ("${text.slice(0, 30)}").`);
  });
});

test.describe('targeting — not runnable on the web harness', () => {
  const blocked: [string, string][] = [
    ['[T-01] All', 'backend targeting oracle (presence in the sync); verified in the Flutter run'],
    ['[T-02] Registered only', 'backend targeting oracle'],
    ['[T-03] Guest only', 'backend targeting oracle'],
    ['[T-04] Segment', 'backend targeting oracle'],
    ['[T-05] Tag', 'backend targeting oracle'],
    ['[T-06] Player attribute', 'backend targeting oracle'],
    ['[T-07] Level, RFM', 'backend targeting oracle'],
    ['[T-08] Rules AND', 'backend targeting oracle'],
    ['[T-09] iOS only', 'needs a platform 1 sync; the web SDK sends one platform per init'],
    ['[T-11] Both platforms', 'backend targeting oracle'],
    ['[T-14] Player preference vs device', 'needs a customer with preferredLanguage ar; covered by the facade unit tests'],
    ['[T-15] Per-variant locale', 'experiment fixture; needs several customers'],
    ['[X-01] 50 / 50', 'experiments need many fresh customers; out of the web run'],
    ['[X-02] Control group', 'experiments need many fresh customers'],
    ['[X-03] 90 / 10', 'experiments need many fresh customers'],
    ['[X-04] Assignment is sticky', 'experiments need many fresh customers'],
    ['[X-05] Per-variant style', 'experiments need many fresh customers'],
    ['[S-01] Shows on next trigger', 'test sends never reach the sync (backend B3)'],
    ['[S-02] Each type', 'backend B3'],
    ['[S-03] From a draft', 'dashboard case'],
    ['[R-05] Auto-dismiss 0 stays', 'no fixture with autoDismissSeconds 0 on alpha (parser rule unit-tested)'],
    ['[R-12] Slide-up text alignment', 'no alignment fixture on alpha (styles unit-tested)'],
    ['[R-34] Border and overlay', 'accepted: the message-level border is API-only and never sent by the composer'],
    ['[R-36] Alignment header / body', 'no alignment fixture on alpha'],
    ['[R-44] 2× text scale', 'browser zoom is not scriptable in Playwright; rem-based sizes verified by inspection'],
    ['[R-49] Preview parity: modal layouts', 'visual comparison against the composer preview is a manual step'],
  ];
  for (const [title, reason] of blocked) {
    test(title, async () => {
      test.skip(true, reason);
    });
  }
});
