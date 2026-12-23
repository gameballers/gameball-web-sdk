import { readFileSync } from 'node:fs';
import { MemoryStore } from '../../src/storage/key-value-store';
import { StoredCampaignCache } from '../../src/source/campaign-cache';

const fixture = readFileSync(new URL('../fixtures/v4-sync-response.json', import.meta.url), 'utf8');

describe('StoredCampaignCache', () => {
  it('writes and re-parses for the same customer, dropping rawJson', () => {
    const cache = new StoredCampaignCache(new MemoryStore());
    cache.write('c1', fixture);
    const r = cache.read('c1');
    expect(r.campaigns).toHaveLength(8);
    expect(r.cooldownMs).toBe(30_000);
    expect(r.rawJson).toBeNull();
  });
  it('applies the website rule to a payload cached earlier', () => {
    const store = new MemoryStore();
    new StoredCampaignCache(store).write('c1', fixture);
    const types = (platform: 'web' | 'ios') => new StoredCampaignCache(store, () => platform).read('c1').campaigns.map((c) => c.message.type);
    expect(types('ios')).toContain('fullscreen');
    expect(types('web')).not.toContain('fullscreen');
  });
  it('returns empty for another customer and clears the entry', () => {
    const store = new MemoryStore();
    const cache = new StoredCampaignCache(store);
    cache.write('c1', fixture);
    expect(cache.read('c2').campaigns).toEqual([]);
    expect(store.get('gameball_iam_campaign_cache')).toBeNull();
  });
  it('returns empty on corrupt or missing data and on clear', () => {
    const store = new MemoryStore();
    const cache = new StoredCampaignCache(store);
    expect(cache.read('c1').campaigns).toEqual([]);
    store.set('gameball_iam_campaign_cache', '[1,2]');
    expect(cache.read('c1').campaigns).toEqual([]);
    cache.write('c1', fixture);
    cache.clear();
    expect(cache.read('c1').campaigns).toEqual([]);
  });
});
