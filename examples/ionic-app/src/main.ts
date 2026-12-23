import { bootstrapApplication } from '@angular/platform-browser';
import { RouteReuseStrategy, provideRouter, withComponentInputBinding, withPreloading, PreloadAllModules } from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { Gameball } from '@gameball/web-sdk';
import { capacitorAdapter } from '@gameball/web-sdk/capacitor';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { PushNotifications } from '@capacitor/push-notifications';

import { routes } from './app/app.routes';
import { AppComponent } from './app/app.component';
import { readConfig } from './gb-config';

// Configure the SDK once, before Angular bootstraps anything that could call it. No `platform`
// override: the adapter reports ios/android inside Capacitor and web under `ionic serve`.
const config = readConfig();
if (config) {
  document.documentElement.lang = config.lang;
  document.documentElement.dir = config.lang === 'ar' ? 'rtl' : 'ltr';
  const adapter = capacitorAdapter({ plugins: { App, Browser, PushNotifications } });
  // The QA panel's `probe` command reports which adapter members the runtime detection produced.
  (window as unknown as { __gbAdapter?: unknown }).__gbAdapter = adapter;
  Gameball.init({
    apiKey: config.apiKey,
    apiBaseUrl: config.apiBaseUrl,
    lang: config.lang,
    debug: true,
    widget: false,
    adapter,
  });
}

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular(),
    provideRouter(routes, withPreloading(PreloadAllModules), withComponentInputBinding()),
  ],
});
