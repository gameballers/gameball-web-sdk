# iOS WebView run (Ionic sample on the simulator)

Runs the Capacitor-specific half of the in-app QA plan against the Ionic Angular sample on an
iPhone simulator: the cases a browser cannot answer (native browser sheet, native push prompt,
orientation gating, app-state sessions, flush on background).

## Once

```bash
npm run build                                  # the SDK the sample links with file:../..
npm --prefix examples/ionic-app install        # needs .npmrc legacy-peer-deps (already there)
npm --prefix examples/ionic-app run ios        # web build → cap sync → xcodebuild → reinstall → launch
```

`run ios` **uninstalls before installing**: a plain reinstall can leave iOS with the previous
bundle's URL schemes registered.

## Every run

```bash
npm run e2e:ios                                # all cases, default simulator and bundle
npm run e2e:ios -- --cases R-01,S-01 --out e2e/results/probe.json
```

Useful flags: `--udid`, `--bundle`, `--customer`, `--port` (collector, default 4399),
`--cases`, `--out`, `--shots`, `--label`.

Output: the plan-page shape (`{ "<CASE-ID>": { "s": "pass|fail|blocked", "n": "note" } }`) at
`--out`, the full panel log beside it as `*-log.txt`, and one screenshot per step under `--shots`.

## How the driver talks to the app

- **Read**: the sample posts every QA-panel log line to `http://localhost:4399/log`
  (`reportUrl` in `examples/config.local.js`; `NSAllowsLocalNetworking` is set in the app's
  Info.plist so the WebView may reach the Mac).
- **Write**: the sample polls `GET /cmd` twice a second and runs whatever the driver queued
  (`fire`, `identify`, `start`, `stop`, `dismiss`, `tap-surface`, `tap-button`, `browser-close`,
  `purchase`, `overlay`, `clear`, `lang`, `ping`). A `gbqa://cmd/<name>` deep link works too, but
  only on a cold launch: Capacitor 8's SceneDelegate does not forward `openURLContexts` to JS.
- Neither channel exists in the SDK. They live in the sample, behind `reportUrl`.

## Environment notes

- The account cooldown is 10 s, so the runner waits 11 s between cases and after each dismissal.
- The shared alpha account carries other testers' once-ever session-start modals (2225/2226); the
  boot sequence settles them before the first case.
- Quiet hours 09:30–10:30 local are enabled on the alpha account: displays are blocked in that
  window, so do not run then.
- Answering the iOS push prompt needs a human tap. R-30 proves the native prompt was raised and
  relaunches the app to clear it.
- Rotation shortcuts are relative, and the Home shortcut is sometimes swallowed, so the driver
  verifies both against the app's own log (`orientation`, `app state background`) and retries.
- The plugin's `pause` reaches the WebView 3–8 s after the app actually leaves the foreground, so
  a 45 s background measures ~40–51 s. Assert the session boundary, never the exact number.
- Android is not wired here: this machine has no emulator, no system image and no JDK 21. The
  sample needs `npm i -D @capacitor/android@8 && npx cap add android` and `reportUrl` pointed at
  `http://10.0.2.2:4399` (the panel accepts `?report=`). The HTTP channel needs no manifest work.
