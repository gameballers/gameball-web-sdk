# Changelog

## Unreleased

- With a session token, In-App sync, events and variables use the v4.1 API too, like customers and
  events already did; without a token they stay on v4.0.
- `setSessionToken(token)` swaps the token for the identified customer in place: the next requests
  carry it and the widget takes it without a reload or a new sync.
- `init({ onSessionTokenExpired })`: when Gameball refuses the token, the SDK asks this callback for a
  new one (once for every request refused together), switches to it and retries each refused request
  once. With no new token, one console error says so and nothing loops.
- A message whose artwork is still loading waits for it, up to 10 s, instead of being skipped. It
  then shows under the usual rules (cooldown, caps, quiet hours, the open widget); after 10 s it is
  dropped. A newer trigger replaces the one waiting. Artwork that failed (a 404, an `http://` URL)
  is still passed over at once.
- `identify()` refuses values the customers API would reject (an empty or over-long `customerId`,
  over-long name, email or address fields, a date that is not a date). Nothing is sent, the
  previous customer stays, the promise rejects with a `GameballValidationError` naming the field,
  and the reason is printed to the console even when debug output is off.
- `startInAppMessaging()` returns a promise that resolves once the first sync and the session-start
  check are done, so a site can hold an event that must see the synced campaigns. It never rejects;
  calls that ignore the result are unaffected.
- A modal's scrim fades in with its card, and a closing message fades out over 150 ms. Dismissal is
  still synchronous (reported, slot freed); only the departing layer lingers, inert. Reduced motion
  removes it at once.
- A message with artwork is shown only once its images are decoded (after 3 s at most), and the
  browser's own focus ring no longer appears on the close glyph when a message opens.
- Full screens show in apps only. On a website the SDK skips them, since they don't suit a browser
  window, and the campaign doesn't take the place of one that can show. Ionic and other Capacitor
  apps report `ios` or `android` and keep them.
- Event filters give the same answer as the server. "Greater than or equal to" and "less than or equal
  to" include the number itself; "does not contain", "starts with", "ends with", "is empty" and "is not
  empty" work; text ignores case; a list property is checked item by item.
- A campaign with a filter this version can't evaluate is skipped. The filter used to be ignored, which
  showed the campaign to people it was meant to leave out.

## 0.1.0 — 7 September 2026

First release. In-app messaging for websites, React, Angular and Ionic apps: the same slide-ups,
modals and full screens the Flutter, iOS and Android SDKs render, from the same dashboard
campaigns and the same sync and events contract.

### Diagnostics
- Console output is off on a live site and on automatically from `localhost`, `127.0.0.1` and
  `.local` hosts. `init({ debug })` overrides both directions.

### Messaging
- Session-start and custom-event triggers, with property filters evaluated in the browser before
  the event request goes out, so a matching message can display immediately.
- Selection matches the mobile SDKs: priority with the dashboard's tie-break order, one message at
  a time through a pending slot, a runner-up held behind the winner, the account cooldown, quiet
  hours on the visitor's own clock, and once-ever and repeat rules enforced locally.
- Personalisation resolves `{token}` placeholders in the browser, with a 2 s budget and a 60 s
  cache, refreshed after every event.

### Rendering
- Every message is drawn in a Shadow DOM overlay with its own stylesheet, so the host page's CSS
  cannot reach it and its CSS cannot reach the page. Sizes are in pixels, so a page with a large
  root font renders messages exactly as the composer previewed them.
- Geometry and the type scale match the composer preview and the mobile SDKs.
- Modals and full screens are dialogs: they take focus, trap Tab, close on Escape, and return
  focus on dismissal. Slide-ups are status regions and never steal focus. Reduce-motion and RTL
  are honoured.

### Delivery and privacy
- Impressions, clicks and dismissals are batched, persisted, and always sent under the customer
  who saw the message, so a closed tab or a force-quit loses nothing.
- Storage keys mirror the mobile SDKs and fall back to memory when `localStorage` is unavailable.
- Campaign URLs are opened only for `http`, `https`, `mailto` and `tel`, on every route out of the
  SDK. Artwork must be `https`.

### Capacitor and Ionic
- `@gameball/web-sdk/capacitor` adapts the SDK to a native shell: the real platform, the in-app
  browser sheet, the native push prompt, the app version, orientation gating, and app-state
  sessions taken from the plugin's events *and* Page Visibility.
- Every plugin is detected at runtime; a missing one falls back to the web default. No build-time
  dependency on Capacitor, so a website's bundle is unaffected.

### Package
- ESM, CommonJS and a script build (`dist/gameball.min.js`, global `Gameball`), around 21 KB
  gzipped, with no runtime dependencies. Per-condition types for both entry points.
