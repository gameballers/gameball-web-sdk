import { expect, test } from '@playwright/test';
import { ATTRIBUTE_MAX_LENGTH, CUSTOMER_ID_MAX_LENGTH } from '../src/models/customer-checks';
import { readSampleConfig } from './support/global-setup';

/**
 * The SDK copies the customers API's length limits (src/models/customer-checks.ts) so identify() can
 * refuse a bad value before sending it. This fails when the API moves one, so the copy cannot go
 * stale unnoticed. It creates throwaway customers on the account in examples/config.local.js.
 */
test.describe('customer limits match the API', () => {
  const cfg = readSampleConfig();
  const stamp = Date.now().toString(36);
  let n = 0;
  const status = async (body: Record<string, unknown>) => (await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/customers`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ApiKey: cfg.apiKey }, body: JSON.stringify(body),
  })).status;
  const value = (field: string, length: number) => field === 'email' ? `${'a'.repeat(length - 6)}@x.com` : 'a'.repeat(length);

  for (const [field, limit] of Object.entries(ATTRIBUTE_MAX_LENGTH)) {
    test(`${field}: ${limit} passes, ${limit + 1} is refused`, async () => {
      expect(await status({ customerId: `qa-limit-${stamp}-${n++}`, customerAttributes: { [field]: value(field, limit) } })).toBeLessThan(400);
      expect(await status({ customerId: `qa-limit-${stamp}-${n++}`, customerAttributes: { [field]: value(field, limit + 1) } })).toBe(400);
    });
  }
  test(`customerId: ${CUSTOMER_ID_MAX_LENGTH} passes, ${CUSTOMER_ID_MAX_LENGTH + 1} is refused`, async () => {
    const id = (length: number) => `${stamp}${'q'.repeat(length - stamp.length)}`;
    expect(await status({ customerId: id(CUSTOMER_ID_MAX_LENGTH) })).toBeLessThan(400);
    expect(await status({ customerId: id(CUSTOMER_ID_MAX_LENGTH + 1) })).toBe(400);
  });
});
