import { readSampleConfig } from './global-setup';
import { run } from './qa-panel';

/** A campaign as the sync returns it, reduced to what the specs reason about. */
export interface SyncCampaign {
  campaignId: number;
  priority: number;
  messageType: number;
  trigger: { type: string; name: string | null; metadataFilters: { name: string; operator: string; value: unknown }[] | null };
  content: { imageUrl?: string | null; media?: { type?: string; url?: string } | null } | null;
  name: string;
}

const platformCode = (p: string): number => (p === 'ios' ? 1 : p === 'android' ? 2 : 3);

/** Fetches the sync for this run's customer straight from alpha (the oracle for response order). */
export async function syncCampaigns(locale = 'en'): Promise<SyncCampaign[]> {
  const cfg = readSampleConfig();
  const res = await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/inapp-messages/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', ApiKey: cfg.apiKey, Lang: locale },
    body: JSON.stringify({ customerId: run.customerId, platform: platformCode(run.platform), locale, appVersion: 'e2e', sdkVersion: 'web/e2e' }),
  });
  if (!res.ok) throw new Error(`sync HTTP ${res.status}`);
  const body = (await res.json()) as { messages: SyncCampaign[] };
  return body.messages;
}

const num = (v: unknown): number | null => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);

/** The operators the alpha fixtures use, matched as the SDK does, for predicting a winner from the raw sync. */
export function filterMatches(filter: { name: string; operator: string; value: unknown }, props: Record<string, unknown>): boolean {
  const actual = props[filter.name];
  if (actual === undefined || actual === null) return false;
  const op = filter.operator.toLowerCase();
  const a = num(actual);
  const b = num(filter.value);
  switch (op) {
    case 'is': case 'equals': return a !== null && b !== null ? a === b : String(actual) === String(filter.value);
    // The dashboard's plain Greater / Less are "or equal"; GreaterThan / LessThan are the strict ones.
    case 'greater': return a !== null && b !== null && a >= b;
    case 'less': return a !== null && b !== null && a <= b;
    case 'greaterthan': return a !== null && b !== null && a > b;
    case 'lessthan': return a !== null && b !== null && a < b;
    case 'contains': return String(actual).toLowerCase().includes(String(filter.value).toLowerCase());
    case 'between': {
      const [lo, hi] = String(filter.value).split(',').map((x) => Number(x.trim()));
      return a !== null && lo !== undefined && hi !== undefined && a >= Math.min(lo, hi) && a <= Math.max(lo, hi);
    }
    default: return false;
  }
}

/** Campaigns that match an event in response order (what the SDK ranks by priority, ties kept in this order). */
export function matching(campaigns: SyncCampaign[], event: string, props: Record<string, unknown> = {}): SyncCampaign[] {
  return campaigns.filter((c) => c.trigger.type === 'event' && c.trigger.name === event && (c.trigger.metadataFilters ?? []).every((f) => filterMatches(f, props)));
}

/** True when the campaign's artwork would be refused by the SDK (cleartext). */
export function hasCleartextArtwork(c: SyncCampaign): boolean {
  const urls = [c.content?.imageUrl, c.content?.media?.url].filter((u): u is string => typeof u === 'string');
  return urls.some((u) => u.startsWith('http://'));
}

/** The campaign the SDK is expected to display for an event: highest priority among displayable matches, response order breaking ties. */
export function expectedWinner(campaigns: SyncCampaign[], event: string, props: Record<string, unknown> = {}): SyncCampaign | null {
  const eligible = matching(campaigns, event, props).filter((c) => [1, 2, 3].includes(c.messageType) && !hasCleartextArtwork(c));
  if (!eligible.length) return null;
  const top = Math.max(...eligible.map((c) => c.priority));
  return eligible.find((c) => c.priority === top) ?? null;
}
