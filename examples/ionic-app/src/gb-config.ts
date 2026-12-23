/** The shared alpha config, loaded from the gitignored `config.local.js` as a plain script. */
export interface GbConfig {
  apiKey: string;
  apiBaseUrl: string;
  customerId: string;
  lang: string;
  /** Where the QA driver collects the panel's log lines (the iOS run posts to the Mac). */
  reportUrl?: string;
  /** Identify + start without a tap, for a driver that only sends deep links. */
  autostart?: boolean;
}

declare global {
  interface Window {
    GB_CONFIG?: GbConfig;
    __gbQA?: { log: string[]; lastMessage: unknown; pending: string | null; sdk: unknown };
  }
}

/**
 * `?customer=`, `?lang=` and `?report=` override the local file so one build can serve every run.
 * No `platform`: inside Capacitor the adapter reports ios/android, and in a browser it reports web.
 */
export function readConfig(): GbConfig | null {
  const base = window.GB_CONFIG;
  if (!base || !base.apiKey || base.apiKey.startsWith('PASTE')) return null;
  const params = new URLSearchParams(window.location.search);
  return {
    ...base,
    customerId: params.get('customer') ?? base.customerId,
    lang: params.get('lang') ?? base.lang,
    reportUrl: params.get('report') ?? base.reportUrl,
    autostart: params.get('autostart') === '1' || base.autostart === true,
  };
}
