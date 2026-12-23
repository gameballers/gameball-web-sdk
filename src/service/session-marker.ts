import { iamLog } from '../log';
import type { KeyValueStore } from '../storage/key-value-store';

/**
 * When the customer last left a page, so the next page load can tell a new session from the same
 * one. A website reloads the SDK on every page; without this, each click to another page would be a
 * new session and session-start messages would show again on page after page.
 *
 * It also says whether that page got as far as evaluating session start. A page left before its
 * sync answered never did, and the next page must evaluate it instead of continuing a session
 * whose start was never checked (seen on Shopify, where the sync took 6 s and shoppers moved on).
 */
export interface LastPage {
  leftAt: number;
  sessionStartEvaluated: boolean;
}

export interface SessionMarker {
  /** The last page this customer left, or null if unknown or another customer left it. */
  lastPage(customerId: string): LastPage | null;
  markLeft(customerId: string, leftAt: number, sessionStartEvaluated: boolean): void;
}

export const SESSION_MARKER_KEY = 'gameball_iam_session';

export class StoredSessionMarker implements SessionMarker {
  constructor(private readonly store: KeyValueStore) {}

  lastPage(customerId: string): LastPage | null {
    try {
      const raw = this.store.get(SESSION_MARKER_KEY);
      if (!raw) return null;
      const value: unknown = JSON.parse(raw);
      if (typeof value !== 'object' || value === null) return null;
      const { customerId: owner, leftAt, sessionStartEvaluated } = value as {
        customerId?: unknown;
        leftAt?: unknown;
        sessionStartEvaluated?: unknown;
      };
      if (owner !== customerId || typeof leftAt !== 'number' || !Number.isFinite(leftAt)) return null;
      // A value without the flag can't vouch for a session start: treat it as not evaluated.
      return { leftAt, sessionStartEvaluated: sessionStartEvaluated === true };
    } catch (error) {
      iamLog(`could not read the session marker (${String(error)})`);
      return null;
    }
  }

  markLeft(customerId: string, leftAt: number, sessionStartEvaluated: boolean): void {
    try {
      this.store.set(SESSION_MARKER_KEY, JSON.stringify({ customerId, leftAt, sessionStartEvaluated }));
    } catch (error) {
      iamLog(`could not write the session marker (${String(error)})`);
    }
  }
}
