/**
 * The switch lives on the global, not in this module's scope: the CommonJS build gives the
 * `@gameball/web-sdk/capacitor` subpath its own copy of this file, so a module-local flag left
 * the adapter's `capacitor:` lines — including the URLs it opens — printing after
 * `init({ debug: false })` had silenced everything else.
 */
const FLAG = '__gameballIamLogEnabled';
type LogHost = { [FLAG]?: boolean };

/**
 * Whether the module writes diagnostics to the console when `init` was given no `debug`.
 *
 * True only on a local development origin. On a customer's site these lines would print into
 * every visitor's console and say nothing that visitor or the page can act on, so the default
 * there is silence — pass `debug: true` to `init` to turn them on against production.
 */
function defaultEnabled(): boolean {
  try {
    const host = globalThis.location?.hostname ?? '';
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host === '' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost')
    );
  } catch {
    return false;
  }
}

/** Local diagnostics for the in-app messaging module. Never sent anywhere. */
export function iamLog(message: string): void {
  if (!isLogEnabled()) return;
  console.log(`[GameballIAM] ${message}`);
}

export function setLogEnabled(value: boolean): void {
  (globalThis as LogHost)[FLAG] = value;
}

export function isLogEnabled(): boolean {
  return (globalThis as LogHost)[FLAG] ?? defaultEnabled();
}

/**
 * An integration mistake the site has to fix (a value the API would refuse). Printed whatever the
 * debug setting, on a live site too: unlike a diagnostic, the integrator can act on it.
 */
export function integrationError(message: string): void {
  console.error(`[Gameball] ${message}`);
}
