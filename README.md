# Gameball Web SDK

The Gameball widget and in-app messaging for websites and hybrid apps. One package, three ways in:

```html
<!-- script tag -->
<script src="https://cdn.gameball.co/web-sdk/v1/gameball.min.js"></script>
<script>
  Gameball.init({ apiKey: 'YOUR_API_KEY', lang: 'en' });
  Gameball.identify('customer-123', { preferredLanguage: 'en' })
    .catch((e) => console.warn(e.message)) // e.g. a displayName over 100 characters
    .finally(() => Gameball.startInAppMessaging());
</script>
```

```ts
// npm (ESM / CJS, typed)
import { Gameball } from '@gameball/web-sdk';
Gameball.init({ apiKey: 'YOUR_API_KEY' });
await Gameball.identify('customer-123');
Gameball.startInAppMessaging({
  onNavigate: (route, args) => router.navigate(route, args),
  beforeDisplay: (message) => (checkoutOpen ? 'later' : 'show'),
});
```

Capacitor apps add `import { capacitorAdapter } from '@gameball/web-sdk/capacitor'` and pass `adapter: capacitorAdapter()` to `init`. Do not also pass `platform`: the adapter reports the real `ios`/`android` at runtime, and an explicit value overrides it.

## Before you integrate

- **Platform.** Browsers report `web` and receive campaigns that target Web. To test one that targets an app from a browser, pass `platform: 'android'` (or `'ios'`) to `init`; `examples/vanilla-site` does this unless the link says `?platform=web`.
- **Content Security Policy.** Allow `connect-src` for your Gameball API origin (`https://api.gameball.co`) and `img-src` for the CDN your campaign artwork is hosted on. The overlay's CSS is injected as a constructable stylesheet inside a shadow root, so `style-src` needs no change.
- **Identify first.** `sendEvent()` and `logPurchase()` are ignored until `identify()` has named a customer; `startInAppMessaging()` accepts a `customerId` of its own if you start before identifying.
- **Server-side rendering.** `init()` is safe to call on the server (it touches no browser API). `startInAppMessaging()` no-ops without a `document` — call it from a client-only effect, or just call it again after hydration.
- **Storage.** The SDK writes five `localStorage` keys: `gameball_iam_display_history` (frequency caps), `gameball_iam_campaign_cache` (the last sync, for offline starts) and `gameball_iam_variables` (personalisation values) and `gameball_iam_session` (when the customer last left a page) are scoped to the identified customer and dropped when another customer signs in; `gameball_iam_analytics_outbox` (unsent impressions, clicks and dismissals) keeps each event pinned to the customer who saw the message, so a switch never re-attributes it. When storage is blocked (private mode, a strict cookie policy), everything falls back to memory for that page load — nothing throws.
- **The CDN URL in the snippet above is not live yet.** During the beta, install the npm package or serve the built `dist/gameball.min.js` from your own origin.

## API

| Call | Purpose |
|---|---|
| `init({ apiKey, lang?, widget?, sessionToken?, onSessionTokenExpired?, apiBaseUrl?, platform?, appVersion?, adapter?, debug? })` | Configure once at page load. Also loads the widget (see [Widget](#widget)). |
| `identify(customerId, attributes?, { sessionToken? }?)` | Register/update the customer, for messages and the widget. Their `preferredLanguage` sets the language of both only when `init` has no `lang`: the page's language wins. Values the API would refuse are refused before anything is sent: the promise rejects with a `GameballValidationError` (`field`, `limit`, `length`) and the reason is always printed to the console. Limits: `customerId` and `displayName` 100 characters; `firstName`, `lastName`, `email` and `gender` 50; `mobile`, `country`, `city`, `zip` and `preferredLanguage` 1,000; `dateOfBirth` and `joinDate` must be dates. |
| `setSessionToken(token)` | A new token for the customer already identified (your session renewed). The next requests carry it and the widget takes it in place: no reload, no new sync. A different customer goes through `identify()`. |
| `showProfile(page?)` | Open the widget, or a page of it: `'faq'`, `{ name: 'wheel', id: 123 }`. |
| `openWidget()` / `closeWidget()` | Open or close the widget. |
| `sendEvent(name, properties?)` | Send a custom event; matching campaigns display immediately. |
| `logPurchase({ productId, price, currency, quantity?, properties? })` | Report a purchase (the reserved `purchase` event). |
| `startInAppMessaging(options?)` | Sync campaigns and start evaluating session start and events. Returns a promise that resolves once the first sync and session-start check are done; it never rejects. |
| `stopInAppMessaging()` | Call on logout. |
| `setOverlayOpen(boolean)` | Hold messages while your own modal is open. |
| `onInAppMessage(listener)` | Observe every selected message; returns an unsubscribe function. |

`startInAppMessaging` options: `customerId`, `sessionTimeoutSeconds` (30), `beforeDisplay(message) → 'show' | 'later' | 'discard'`, `onAction(message, button, action) → boolean` (true = you handled it; the click is still reported and the message still closes), `onNavigate(route, args)`, `onMessage(message)`, `openUrl(url, external)`, `requestPushPermission()`.

## Widget

`init` loads the Gameball widget with the same key and language, so a page needs no other Gameball script.

- **On by default in browsers, off in Capacitor apps.** `widget: false` turns it off; `widget: true` turns it on in an app.
- **Settings.** An object is passed to the widget as it is: `widget: { shopify: true, shop: 'x.myshopify.com' }`. `scriptUrl` picks the script (default: the production widget); `gb_shopify.js` passes its own to keep the widget's `?v=` version.
- **Identify right after `init`** when you know the customer. The widget then starts once, with them; a later `identify` reloads it.
- **Remove the old widget snippet.** If it is still on the page, the SDK leaves that widget and its customer alone instead of loading a second one.
- **Events.** Send them with `Gameball.sendEvent` only. Sending them through `GbSdk.sendEvent` too would count them twice.
- **Customer token.** If your server creates one ([session tokens](https://docs.gameball.co/api-reference/overview/session-tokens)), pass it as `sessionToken` to `init` or `identify`. Every call then uses the v4.1 API, In-App messages included; without a token the SDK uses v4.0. A new customer never inherits the previous one's token.
- **Refreshing the token.** When your session renews, call `Gameball.setSessionToken(newToken)`. If a token expires mid-visit, give `init` an `onSessionTokenExpired` callback that returns a new one: the SDK asks once for every request refused together, switches the widget to it in place and retries each refused request once. If the callback returns nothing, one console error says so and requests that need the token fail until `setSessionToken()` is called.
  ```js
  Gameball.init({ apiKey, sessionToken, onSessionTokenExpired: async () => (await fetch('/my/gameball-token')).text() });
  ```
- **Messages wait for the open widget** and show after it closes. The widget's own popups and notifications don't wait for messages, so the two can overlap.

## Capacitor and Ionic

Ionic apps import the adapter from the `capacitor` subpath and pass it to `init`. Nothing else changes.

```ts
import { Gameball } from '@gameball/web-sdk';
import { capacitorAdapter } from '@gameball/web-sdk/capacitor';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { PushNotifications } from '@capacitor/push-notifications';

Gameball.init({ apiKey, lang: 'en', adapter: capacitorAdapter({ plugins: { App, Browser, PushNotifications } }) });
```

| Concern | Web default | With the adapter | Optional plugin |
|---|---|---|---|
| Platform | `web` | `ios` / `android` | `@capacitor/core` |
| App state | Page Visibility | `appStateChange` | `@capacitor/app` |
| Links | new tab / same tab | in-app browser sheet | `@capacitor/browser` |
| Push permission | `Notification.requestPermission` | native prompt | `@capacitor/push-notifications` |
| App version | none | `App.getInfo().version` | `@capacitor/app` |
| Orientation | ignored | gated on the WebView orientation | none |

Every plugin is detected at runtime and a missing one falls back to the web default with a log line, so the
`plugins` argument is optional when Capacitor's own registry already has them. The adapter has no build-time
dependency on Capacitor, and the script build (`dist/gameball.min.js`) does not contain it. Served in a browser
with `ionic serve`, the adapter reports `web` and every web default applies.

Sessions come from the plugin's `appStateChange`, `pause` and `resume` events *and* from Page Visibility,
because on iOS none of them is complete on its own: a Capacitor 8 app is scene-based, so UIKit stops posting
the `willResignActive` notification `appStateChange` relies on, and the WebView delivers `visibilitychange`
for a background only after the app is in front again. A repeated pause is a no-op, so the overlap is free.

Working samples: `examples/ionic-app` (Ionic Angular + Capacitor iOS) and `examples/ionic-react-check`
(Ionic React, the same core). `e2e/ios/README.md` documents the simulator run.

## Behaviour

Identical to the mobile SDKs: one message at a time with a pending slot, highest priority wins with ties broken by the dashboard order, account cooldown between messages, quiet hours on the visitor's clock, once-ever and repeat rules enforced locally, artwork prefetched (https only), impressions counted at first paint, analytics batched and persisted, test sends report nothing, `{tokens}` personalised before display.

A session starts on the first page load and after the visitor has been away (tab hidden or no page open) for 30 seconds or more, as when a mobile app comes back from the background. Moving to another page sooner continues the session, so session-start messages don't show again on every page.

### Diagnostics

Every decision the module makes is logged to the console with a `[GameballIAM]` prefix — which
campaign was chosen, which was passed over and why. These are **off on a live site**, so your
visitors never see them, and on automatically when the page is served from `localhost`,
`127.0.0.1` or a `.local` host. Pass `debug: true` to `init` to turn them on anywhere, or
`debug: false` to silence them everywhere.

## Development

```bash
npm install
npm run check          # typecheck, lint, tests, build, size budget
npm run serve          # http://127.0.0.1:4310/examples/vanilla-site/?platform=web
npm run build:env -- alpha   # hosted script for alpha → dist/alpha/gameball.min.js
```

**Environments.** The npm package and `dist/gameball.min.js` talk to production. `npm run build:env -- <name>`
builds the hosted script for another environment (alpha, staging, pirates, sigma, listed in `environments.json`), with
its API and widget addresses built in, so pages on that environment pass neither `apiBaseUrl` nor `scriptUrl`. Each
environment hosts its own copy. `npm run build` empties `dist/`, so run it first. `apiBaseUrl` and `scriptUrl` stay as
overrides for testing from npm.

Copy `examples/config.example.js` to `examples/config.local.js` (gitignored) and fill in the alpha API key.
