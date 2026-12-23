import React from 'react';
import { createRoot } from 'react-dom/client';
import { Gameball } from '@gameball/web-sdk';
import { capacitorAdapter } from '@gameball/web-sdk/capacitor';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { PushNotifications } from '@capacitor/push-notifications';
import App from './App';
import { readConfig } from './gb-config';

// Configure the SDK once, before React renders anything that could call it. No `platform`
// override: the adapter reports ios/android inside Capacitor and web in a browser.
const config = readConfig();
if (config) {
  document.documentElement.lang = config.lang;
  document.documentElement.dir = config.lang === 'ar' ? 'rtl' : 'ltr';
  Gameball.init({
    apiKey: config.apiKey,
    apiBaseUrl: config.apiBaseUrl,
    lang: config.lang,
    debug: true,
    widget: false,
    adapter: capacitorAdapter({ plugins: { App: CapacitorApp, Browser, PushNotifications } }),
  });
}

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);