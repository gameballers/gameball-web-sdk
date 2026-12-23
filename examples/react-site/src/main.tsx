import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Gameball } from '@gameball/web-sdk';
import { App } from './App';
import type { GbConfig } from './gb-config';

// ?customer= and ?lang= override the local config so a test run can pick its identity.
const params = new URLSearchParams(window.location.search);
const base = window.GB_CONFIG;
export const config: GbConfig | null = base && base.apiKey && !base.apiKey.startsWith('PASTE')
  ? { ...base, customerId: params.get('customer') ?? base.customerId, lang: params.get('lang') ?? base.lang }
  : null;

if (config) {
  document.documentElement.lang = config.lang;
  document.documentElement.dir = config.lang === 'ar' ? 'rtl' : 'ltr';
  // init once, at module load — before React renders anything that could call the SDK.
  Gameball.init({ apiKey: config.apiKey, apiBaseUrl: config.apiBaseUrl, lang: config.lang, platform: config.platform, debug: true, widget: false });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App config={config} />
  </StrictMode>,
);
