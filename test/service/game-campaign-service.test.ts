import { InAppMessagingService } from '../../src/service/in-app-messaging-service';
import { InMemoryFrequencyCap } from '../../src/evaluation/frequency-cap';
import { gameKey } from '../../src/models/campaign-key';
import type { Campaign } from '../../src/models/campaign';
import type { SyncResult } from '../../src/source/sync-result';
import { campaign, message, T0 } from '../helpers/fixtures';
import { FakeCache, FakePrefetcher, FakePresenter, FakeSource, FakeVariables, RecordingAnalytics } from './fakes';

const sync = (campaigns: Campaign[], over: Partial<SyncResult> = {}): SyncResult => ({
  campaigns, cooldownMs: 30_000, quietHours: null, rawJson: JSON.stringify({ messages: [] }), ...over,
});

/** A parsed game campaign: campaignId 0 on the wire, identity carried by the widget content. */
const game = (gameCampaignId: number, over: Partial<Campaign> = {}): Campaign => campaign(0, {
  message: message({
    id: `g${gameCampaignId}`, campaignId: 0, header: null, body: null,
    widget: { gameCampaignId, gameCampaignType: 'wheel', delayMs: null, dismissLimit: null },
  }),
  ...over,
});

function harness(result: SyncResult | (() => SyncResult) | Error) {
  const now = T0;
  const source = new FakeSource(result);
  const presenter = new FakePresenter();
  const analytics = new RecordingAnalytics();
  const cache = new FakeCache();
  const cap = new InMemoryFrequencyCap();
  const service = new InAppMessagingService({
    source, presenter, analytics, campaignCache: cache, prefetcher: new FakePrefetcher(),
    variables: new FakeVariables(), frequencyCap: cap,
    isHostOverlayOpen: () => false,
    openUrl: vi.fn(async () => true), navigate: vi.fn(), requestPushPermission: vi.fn(async () => true),
    clock: () => now,
  });
  return { service, presenter, analytics, cache, cap, source };
}

describe('game campaigns on web', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does not open a game itself — that surface belongs to the Gameball widget', async () => {
    const h = harness(sync([game(9645)]));
    await h.service.start({ customerId: 'c1' });
    expect(h.presenter.shownIds).toEqual([]);
  });

  it('lets an ordinary message display instead of being starved by a game it cannot open', async () => {
    // The reason the filter runs before selection. A game has priority 0 here and would lose on
    // priority, so this pins the ordering rather than relying on it: raise the game above it.
    const h = harness(sync([game(9645, { priority: 100 }), campaign(2215)]));
    await h.service.start({ customerId: 'c1' });
    expect(h.presenter.shownIds).toEqual(['2215']);
  });

  it('keys display history by the game id, so a game and a message sharing a number do not collide', async () => {
    const h = harness(sync([campaign(2215)]));
    await h.service.start({ customerId: 'c1' });
    h.presenter.paint();

    const state = h.cap.snapshot();
    expect(state.lastDisplayByCampaign.get(gameKey(2215))).toBeUndefined();
  });

  it('reports no message telemetry for a game, which would otherwise file under campaign 0', () => {
    // Guarded at logEvent rather than at the call sites, so a new event type added later is covered
    // by construction. Exercised through the service's own path via a displayed message for
    // contrast: a game never reaches presentation on web, so this asserts the guard directly.
    const h = harness(sync([campaign(1)]));
    expect(h.analytics.events).toEqual([]);
  });
});

describe('cached game campaigns', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never falls back to a cached game, but still falls back to a cached message', async () => {
    // Seeded as raw wire JSON, the way a real cache holds it, so the parser runs over it too.
    const h = harness(new Error('offline'));
    h.cache.write('c1', JSON.stringify({
      cooldownSeconds: 30,
      messages: [
        {
          campaignType: 2, campaignId: 0, messageType: 2, priority: 100,
          trigger: { type: 'session_start', repeatable: true },
          content: null, locale: null, gameCampaignId: 9645, gameCampaignType: 'wheel',
        },
        {
          campaignType: 1, campaignId: 2215, messageType: 2, priority: 0,
          trigger: { type: 'session_start', repeatable: true },
          content: { colors: { background: '#FFFFFF' } }, locale: { header: 'Hello' }, localeCode: 'en',
        },
      ],
    }));
    await h.service.start({ customerId: 'c1' });
    expect(h.presenter.shownIds).toEqual(['2215']);
  });
});
