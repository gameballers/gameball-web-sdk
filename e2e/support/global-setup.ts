import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

/** What the sample page reads from examples/config.local.js (the key never leaves this process). */
export interface SampleConfig {
  apiKey: string;
  apiBaseUrl: string;
  platform: 'web' | 'ios' | 'android';
  lang: string;
}

/** Written by global setup, read by every spec: the identity this run belongs to. */
export interface RunInfo {
  customerId: string;
  apiBaseUrl: string;
  platform: SampleConfig['platform'];
  startedAt: string;
}

export const RUN_FILE = 'e2e/.run.json';

export function readSampleConfig(): SampleConfig {
  const src = readFileSync('examples/config.local.js', 'utf8');
  const field = (name: string): string => {
    const match = new RegExp(`${name}:\\s*'([^']+)'`).exec(src);
    if (!match) throw new Error(`examples/config.local.js has no ${name}`);
    return match[1]!;
  };
  return { apiKey: field('apiKey'), apiBaseUrl: field('apiBaseUrl'), platform: field('platform') as SampleConfig['platform'], lang: field('lang') };
}

const platformCode = (p: SampleConfig['platform']): number => (p === 'ios' ? 1 : p === 'android' ? 2 : 3);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Registers a fresh customer for this run and waits until alpha serves it a sync: a brand-new
 * customer can 404 on the sync for ~20 s after registration (eventual consistency on alpha).
 * Override the identity with GB_E2E_CUSTOMER to reuse one across runs.
 */
export default async function globalSetup(): Promise<void> {
  const cfg = readSampleConfig();
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
  const customerId = process.env.GB_E2E_CUSTOMER ?? `qa-web-${stamp}`;
  const headers = { 'Content-Type': 'application/json; charset=UTF-8', ApiKey: cfg.apiKey, Lang: 'en' };

  const registered = await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/customers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ customerId, osType: cfg.platform === 'ios' ? 'iOS' : cfg.platform === 'android' ? 'Android' : 'Web', customerAttributes: { preferredLanguage: 'en' } }),
  });
  if (!registered.ok) throw new Error(`could not register ${customerId}: HTTP ${registered.status}`);

  let campaigns = -1;
  for (let attempt = 0; attempt < 20 && campaigns < 1; attempt++) {
    const sync = await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/inapp-messages/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ customerId, platform: platformCode(cfg.platform), locale: 'en', appVersion: 'e2e', sdkVersion: 'web/e2e' }),
    });
    if (sync.ok) {
      const body = (await sync.json()) as { messages?: unknown[] };
      campaigns = body.messages?.length ?? 0;
    }
    if (campaigns < 1) await sleep(3000);
  }
  if (campaigns < 1) throw new Error(`alpha never served campaigns to ${customerId}`);

  mkdirSync('e2e/results', { recursive: true });
  const run: RunInfo = { customerId, apiBaseUrl: cfg.apiBaseUrl, platform: cfg.platform, startedAt: new Date().toISOString() };
  writeFileSync(RUN_FILE, JSON.stringify(run, null, 2));
  process.stdout.write(`e2e run customer ${customerId}: alpha serves ${campaigns} campaign(s)\n`);
}
