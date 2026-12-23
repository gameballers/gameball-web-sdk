/** The shared alpha config, loaded from the gitignored `config.local.js` as a plain script. */
export interface GbConfig {
  apiKey: string;
  apiBaseUrl: string;
  customerId: string;
  lang: string;
  /** Where the QA driver collects the panel's log lines and serves its commands. */
  reportUrl?: string;
}

declare global {
  interface Window {
    GB_CONFIG?: GbConfig;
    __gbQA?: { log: string[]; lastMessage: unknown; pending: string | null; sdk: unknown };
  }
}

/** `?customer=`, `?lang=` and `?report=` override the local file so one build serves every run. */
export function readConfig(): GbConfig | null {
  const base = window.GB_CONFIG;
  if (!base || !base.apiKey || base.apiKey.startsWith('PASTE')) return null;
  const params = new URLSearchParams(window.location.search);
  return {
    ...base,
    customerId: params.get('customer') ?? base.customerId,
    lang: params.get('lang') ?? base.lang,
    reportUrl: params.get('report') ?? base.reportUrl,
  };
}
