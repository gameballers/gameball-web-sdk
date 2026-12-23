import { bootstrapApplication } from '@angular/platform-browser';
import { Gameball } from '@gameball/web-sdk';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { QaPanelComponent } from './app/qa-panel.component';

// init once, before Angular bootstraps anything that could call the SDK.
const config = QaPanelComponent.readConfig();
if (config) {
  document.documentElement.lang = config.lang;
  document.documentElement.dir = config.lang === 'ar' ? 'rtl' : 'ltr';
  Gameball.init({ apiKey: config.apiKey, apiBaseUrl: config.apiBaseUrl, lang: config.lang, platform: config.platform, debug: true, widget: false });
}

bootstrapApplication(AppComponent, appConfig).catch((err) => console.error(err));
