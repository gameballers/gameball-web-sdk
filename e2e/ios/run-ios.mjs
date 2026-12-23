import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { startCollector } from './collector.mjs';
import { Blocked, cases } from './cases.mjs';

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The account's floor between two displays (10 s) plus a margin. */
const COOLDOWN_MS = 11_000;
/** A display can take this long to appear: artwork prefetch plus the account floor. */
const QUIET_MS = 13_000;
const DEFAULT_UDID = 'B998C5B1-70C3-409D-B16C-983C112F14B0'; // iPhone 17 Pro

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const arg = process.argv[i];
  if (!arg.startsWith('--')) continue;
  const [name, inline] = arg.slice(2).split('=');
  args.set(name, inline ?? process.argv[++i] ?? '');
}
const opt = (name, fallback) => args.get(name) ?? fallback;

const udid = opt('udid', DEFAULT_UDID);
const bundle = opt('bundle', 'co.gameball.qa.ionic');
const port = Number(opt('port', '4399'));
const outFile = opt('out', 'e2e/results/ios-webview-results.json');
const shotsDir = opt('shots', 'e2e/results/ios-shots');
const only = opt('cases', '').split(',').map((s) => s.trim()).filter(Boolean);
const label = opt('label', 'IOS-WEBVIEW');
/**
 * Which SDK is under the app. Most cases are identical across the two; a handful assert evidence
 * only one platform can produce — a Capacitor plugin's browser sheet has no counterpart in a React
 * Native app, which leaves for the system browser instead.
 */
const platform = opt('platform', 'capacitor');

/** The alpha credentials live in the gitignored sample config; they never reach stdout. */
function readSampleConfig() {
  const src = readFileSync('examples/config.local.js', 'utf8');
  const field = (name) => {
    const match = new RegExp(`${name}:\\s*'([^']+)'`).exec(src);
    if (!match) throw new Error(`examples/config.local.js has no ${name}`);
    return match[1];
  };
  return { apiKey: field('apiKey'), apiBaseUrl: field('apiBaseUrl') };
}

const simctl = (...argv) => run('xcrun', ['simctl', ...argv], { maxBuffer: 8 * 1024 * 1024 });

/**
 * Every QA sample this driver has ever driven. They all poll the same collector for commands, and
 * the queue hands each command to whoever asks first — so a sample left running from an earlier
 * session silently eats half the run's instructions and answers with its own log lines. Anything
 * that is not the app under test is shut down before a run starts.
 */
const QA_BUNDLES = [
  'co.gameball.qa.ionic',
  'co.gameball.qa.ionicreact',
  'co.gameball.SmartShopper',
  'org.reactjs.native.example.GameballIAMSample',
];

async function clearTheField() {
  for (const other of QA_BUNDLES.filter((b) => b !== bundle)) {
    await simctl('terminate', udid, other).catch(() => undefined);
  }
}

async function bootSimulator() {
  const list = execFileSync('xcrun', ['simctl', 'list', 'devices'], { encoding: 'utf8' });
  const line = list.split('\n').find((l) => l.includes(udid));
  if (!line) throw new Error(`simulator ${udid} not found`);
  if (!line.includes('Booted')) {
    await simctl('boot', udid);
    await sleep(6000);
  }
  await run('open', ['-a', 'Simulator']).catch(() => undefined);
  const model = /iPhone [^(]*/.exec(line)?.[0]?.trim() ?? udid;
  // `simctl list devices` groups by runtime heading, so the nearest heading above the device is its OS.
  const heading = list.split('\n').slice(0, list.split('\n').indexOf(line)).reverse().find((l) => l.startsWith('-- '));
  const os = heading ? heading.replace(/^-- | --$/g, '').trim() : '';
  return os ? `${model}, ${os}` : model;
}

/** Set once the collector is up: commands are queued for the app's next poll. */
let sendCommand = async () => { throw new Error('collector not started'); };
/** Held at module scope so a boot that never reaches the case loop still leaves its evidence. */
let liveCollector = null;

async function main() {
  const cfg = readSampleConfig();
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
  const customerId = opt('customer', process.env.GB_IOS_CUSTOMER ?? `qa-ionic-${stamp}`);
  const headers = { 'Content-Type': 'application/json; charset=UTF-8', ApiKey: cfg.apiKey, Lang: 'en' };

  process.stdout.write(`run customer ${customerId} on ${udid} (${bundle})\n`);
  const registered = await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/customers`, {
    method: 'POST', headers,
    body: JSON.stringify({ customerId, osType: 'iOS', customerAttributes: { preferredLanguage: 'en' } }),
  });
  if (!registered.ok) throw new Error(`could not register ${customerId}: HTTP ${registered.status}`);

  // A brand-new customer can 404 on the sync for ~20 s (alpha eventual consistency).
  let campaigns = -1;
  for (let attempt = 0; attempt < 20 && campaigns < 1; attempt += 1) {
    const sync = await fetch(`${cfg.apiBaseUrl}/api/v4.0/integrations/inapp-messages/sync`, {
      method: 'POST', headers,
      body: JSON.stringify({ customerId, platform: 1, locale: 'en', appVersion: 'ios-webview', sdkVersion: 'web/ios-driver' }),
    });
    if (sync.ok) campaigns = (await sync.json())?.messages?.length ?? 0;
    if (campaigns < 1) await sleep(3000);
  }
  if (campaigns < 1) throw new Error(`alpha never served campaigns to ${customerId}`);
  process.stdout.write(`alpha serves ${campaigns} campaign(s)\n`);

  const collector = startCollector(port);
  liveCollector = collector;
  await collector.ready;
  sendCommand = async (name, params = {}) => {
    collector.enqueue(name, params);
    // The app polls twice a second; give it a beat so a command and its assertion do not race.
    await sleep(700);
  };
  const runtime = await bootSimulator();
  await clearTheField();
  mkdirSync(shotsDir, { recursive: true });
  mkdirSync('e2e/results', { recursive: true });

  let currentCase = 'boot';
  const shot = async (name) => {
    const file = `${shotsDir}/${currentCase}-${name}.png`;
    await simctl('io', udid, 'screenshot', file).catch(() => undefined);
    return file;
  };

  /** Launches the app and takes it to "started, screen clear". */
  async function boot(options = {}) {
    await clearTheField();
    await simctl('terminate', udid, bundle).catch(() => undefined);
    await sleep(1500);
    let mark = collector.length;
    await simctl('launch', udid, bundle);
    await collector.waitFor(/^ready — Identify, then Start/, 60_000, mark);
    {
      // Always stated, never inherited. forceRTL survives a relaunch, so one Arabic case used to
      // leave every later case running in a mirrored app — and passing, with evidence taken from
      // a layout no default install has.
      const wanted = options.rtl ?? false;
      const flip = collector.length;
      await sendCommand('rtl', { on: wanted ? '1' : '0' });
      const answer = await collector.waitFor(/^rtl /, 20_000, flip);
      if (!/already/.test(answer)) {
        // The app reloads to pick the direction up, and comes back as a fresh JS context.
        await collector.waitFor(/^ready — Identify, then Start/, 90_000, flip);
        mark = collector.length;
      }
    }
    // A-11 needs the stored outbox to survive the relaunch, so clearing is optional.
    if (options.clear !== false) await sendCommand('clear');
    await sendCommand('identify', { customer: customerId, lang: options.lang ?? 'en' });
    await collector.waitFor(new RegExp(`^identified ${customerId}`), 30_000, mark);
    await sendCommand('start');
    await collector.waitFor(/^synced \d+ campaign\(s\)/, 40_000, mark);
    await collector.waitFor(/^session start evaluated/, 40_000, mark);
    await settle();
  }

  /**
   * Waits until the screen has been clear for a whole quiet window, dismissing whatever shows.
   * The shared alpha account carries other testers' once-ever session-start modals (2225/2226),
   * and any multi-campaign trigger parks a runner-up that displays once the 10 s floor lapses —
   * so "nothing appeared for the last QUIET_MS" is the only reliable start condition for a case.
   */
  /** Asks the app what is on screen. Returns the layer type, or 'none', or null if it did not answer. */
  async function showingType() {
    const mark = collector.length;
    await sendCommand('probe-dom');
    const line = await collector.waitFor(/^probe-dom /, 20_000, mark).catch(() => null);
    return line ? (/layer=(\S+)/.exec(line)?.[1] ?? null) : null;
  }

  async function settle(rounds = 6) {
    for (let round = 0; round < rounds; round += 1) {
      // The window opens *before* the dismissal, not after it: closing one message lets the
      // runner-up behind it display within a second, and a mark taken after the command has
      // already settled would miss exactly that arrival and call the screen quiet.
      const before = collector.length;
      // Dismiss first: a message selected before this call (a foreign session-start modal lands
      // during `start`) would otherwise sit on screen while we watch for the next arrival.
      await sendCommand('dismiss');
      const deadline = Date.now() + QUIET_MS;
      let appeared = false;
      while (Date.now() < deadline) {
        // An impression counts as well as a selection: a campaign deferred behind another one
        // displays later without a second `selected` line, and the account floor is measured
        // from that display, so a window with no impressions is the only true quiet window.
        if (collector.has(/^selected |^impression: campaign=/, before)) { appeared = true; break; }
        await sleep(500);
      }
      if (!appeared) {
        // Silence is not proof: a message the ladder failed to close sits there quietly and
        // would make every later "nothing displayed" assertion vacuous. Ask the app.
        const showing = await showingType();
        if (showing === 'none' || showing === null) return;
        process.stdout.write(`  ! a ${showing} is still on screen; dismissing again\n`);
        await sleep(COOLDOWN_MS);
        continue;
      }
      await sleep(COOLDOWN_MS);
    }
    process.stdout.write('  ! the account never went quiet; the next case starts anyway\n');
  }

  // Every wait is scoped to the lines this case produced, so an earlier case's impression of the
  // same campaign cannot satisfy it.
  let caseMark = 0;
  const ctx = {
    platform,
    mark: () => collector.length,
    sleep,
    shot,
    cmd: sendCommand,
    /** `meta` may be an object; the app's command channel takes `k:v,k:v`. */
    fire: async (event, meta) => {
      const encoded = meta && typeof meta === 'object'
        ? Object.entries(meta).map(([k, v]) => `${k}:${v}`).join(',')
        : meta;
      await sendCommand('fire', encoded ? { event, meta: encoded } : { event });
    },
    waitFor: (pattern, timeoutMs, from) => collector.waitFor(pattern, timeoutMs ?? 30_000, from ?? caseMark),
    waitAbsent: (pattern, windowMs, from) => collector.waitAbsent(pattern, windowMs, from ?? caseMark),
    /** The app's own clock for a line it logged, so a case can time one of its own events. */
    stampOf: (pattern, from) => collector.stampOf(pattern, from ?? caseMark),
    /**
     * Suspends the app for `ms`, then foregrounds it. The Home shortcut is sent through System
     * Events and is silently dropped often enough to matter (a busy Simulator window swallows it),
     * so the pause is confirmed from the app's own log before the clock starts; a second failure
     * falls back to launching another app over it.
     */
    background: async (ms) => {
      const home = () => run('osascript', [
        '-e', 'tell application "Simulator" to activate',
        '-e', 'tell application "System Events" to keystroke "h" using {shift down, command down}',
      ]).catch(() => undefined);
      let paused = false;
      for (let attempt = 0; attempt < 3 && !paused; attempt += 1) {
        const mark = collector.length;
        if (attempt < 2) await home();
        else await simctl('launch', udid, 'com.apple.mobileslideshow');
        paused = await collector.waitFor(/^app state background/, 9000, mark).then(() => true, () => false);
      }
      if (!paused) process.stdout.write('  ! the app never reported a background\n');
      await sleep(ms);
      await simctl('launch', udid, bundle);
      // The buffered log lines reach the collector on the next poll tick after the resume.
      await sleep(3000);
    },
    /**
     * Rotates until the app reports the wanted orientation. ⌘← / ⌘→ are *relative*, so a blind
     * press can rotate a portrait device into landscape; the app is the only reliable authority.
     *
     * Every press turns the same way, deliberately. Alternating looks like it should converge
     * faster and does the opposite: an app that does not list upside-down stays put for that
     * quarter turn, so left-right-left oscillates between the one orientation it holds and the
     * one it refuses, forever. A full circle is four presses and passes through every orientation
     * the app does support.
     */
    rotate: async (target) => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const mark = collector.length;
        await sendCommand('orientation');
        const line = await collector.waitFor(/^orientation /, 20_000, mark).catch(() => '');
        if (line.includes(target)) return;
        await run('osascript', [
          '-e', 'tell application "Simulator" to activate',
          '-e', 'tell application "System Events" to key code 124 using {command down}',
        ]).catch(() => undefined);
        await sleep(2500);
      }
      // The loop probes before each press, so its last press is never checked. Ask once more
      // before crying failure, or a rotation that worked is reported as one that did not.
      const mark = collector.length;
      await sendCommand('orientation');
      const last = await collector.waitFor(/^orientation /, 20_000, mark).catch(() => '');
      if (last.includes(target)) return;
      process.stdout.write(`  ! the device never reported ${target}\n`);
    },
    /**
     * Brings the app back to the front without restarting it — `simctl launch` on an app that is
     * merely suspended resumes it. A case that sent the app away (a link opening Safari) uses this
     * to get it back with its state, and its unsent log lines, intact.
     */
    foreground: async () => {
      await simctl('launch', udid, bundle);
      await sleep(3000);
    },
    /**
     * What the SDK decided to draw, as the app itself reports it. A screenshot says how a message
     * looks; this says what it is, so a case can assert a layout, a button count or the copy
     * without anyone reading pixels.
     */
    message: async () => {
      const mark = collector.length;
      await sendCommand('probe-message');
      const line = await collector.waitFor(/^probe-message /, 20_000, mark);
      const body = line.slice(line.indexOf(' ', line.indexOf('probe-message')) + 1).trim();
      if (body === 'none') return null;
      return JSON.parse(body);
    },
    /**
     * Two screenshots a second apart. Identical bytes mean nothing moved — which is how a still
     * frame can answer a question about animation.
     */
    animates: async (name) => {
      const a = `${shotsDir}/${currentCase}-${name}-1.png`;
      const b = `${shotsDir}/${currentCase}-${name}-2.png`;
      await simctl('io', udid, 'screenshot', a);
      await sleep(900);
      await simctl('io', udid, 'screenshot', b);
      const [x, y] = [readFileSync(a), readFileSync(b)];
      return { moved: !x.equals(y), files: [a, b] };
    },
    /** The device's preferred text size, for the accessibility cases. */
    contentSize: async (size) => {
      await simctl('ui', udid, 'content_size', size);
      await sleep(1500);
    },
    /** The customer this run registered, so a case can derive a second one. */
    customerId,
    /** Waits until the screen has been clear for a whole quiet window. */
    settleQuiet: () => settle(),
    relaunch: boot,
    /**
     * Restarts the app in a language, with the layout direction to match.
     *
     * Arabic is the host app's business on this platform, as it is on Flutter: the SDK draws into
     * whichever direction the app lays out in. Flipping that needs a reload, so this is a boot.
     */
    setLanguage: async (lang) => boot({ lang, rtl: lang === 'ar', clear: false }),
    showingType,
    /**
     * Waits until the app answers again. An open browser sheet throttles the WebView's timers the
     * way a background does — commands have been seen arriving 20 to 45 s late — so a case that
     * opened one must let the app catch up before it asserts anything else.
     */
    awaitResponsive: async (timeoutMs = 120_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const mark = collector.length;
        await sendCommand('ping');
        const answered = await collector.waitFor(/^pong/, 20_000, mark).then(() => true, () => false);
        if (answered) return true;
      }
      process.stdout.write('  ! the app never became responsive again\n');
      return false;
    },
    /** Kills the app without a chance to flush, the way a user swiping it away would. */
    forceQuit: async () => { await simctl('terminate', udid, bundle).catch(() => undefined); await sleep(2000); },
  };

  await boot();

  const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases;
  const results = {};
  const started = new Date();
  for (const testCase of selected) {
    currentCase = testCase.id;
    caseMark = collector.length;
    const timeoutMs = testCase.slow ? 260_000 : 120_000;
    process.stdout.write(`\n▶ ${testCase.id} ${testCase.title}\n`);
    try {
      const note = await Promise.race([
        testCase.run(ctx),
        sleep(timeoutMs).then(() => { throw new Error(`case timed out after ${timeoutMs / 1000}s`); }),
      ]);
      results[testCase.id] = { s: 'pass', n: String(note) };
      process.stdout.write(`  ✓ pass\n`);
    } catch (error) {
      const status = error instanceof Blocked ? 'blocked' : 'fail';
      results[testCase.id] = { s: status, n: status === 'blocked' ? `Blocked: ${error.message}` : `Failed: ${error.message}` };
      process.stdout.write(`  ${status === 'blocked' ? '•' : '✗'} ${status}: ${error.message}\n`);
      // A timed-out case is abandoned, not stopped: its remaining awaits keep firing commands
      // into the next case. Relaunching is the only way to cut them off.
      if (/timed out/.test(String(error.message))) { await shot('end'); await boot(); }
    }
    await shot('end');
    // Leave the next case a clear screen, an idle floor and a portrait device.
    try {
      await sendCommand('browser-close');
      await ctx.awaitResponsive(60_000);
      await sendCommand('dismiss');
      await ctx.rotate('portrait');
      await sleep(COOLDOWN_MS);
      await settle();
    } catch {
      // A teardown that cannot run is reported by the next case, not by this one.
    }
  }

  const host = platform === 'react-native' ? 'React Native 0.87' : 'Ionic Angular + Capacitor 8';
  const header = `${label} (${started.toISOString().slice(0, 10)}, ${host}, ${runtime} simulator)`;
  writeFileSync(outFile, JSON.stringify(results, null, 1));
  writeFileSync(`${outFile.replace(/\.json$/, '')}-log.txt`, collector.stamped().join('\n'));
  const counts = Object.values(results).reduce((acc, r) => ({ ...acc, [r.s]: (acc[r.s] ?? 0) + 1 }), {});
  process.stdout.write(`\n${outFile}: ${Object.keys(results).length} case(s) — ${JSON.stringify(counts)}\n${header}\n`);
  await collector.close();
  process.exit(Object.values(results).some((r) => r.s === 'fail') ? 1 : 0);
}

main().catch(async (error) => {
  process.stderr.write(`\ndriver failed: ${error.message}\n`);
  // A failure during boot is the case most in need of the app's own account of it.
  if (liveCollector) {
    const file = `${outFile.replace(/\.json$/, '')}-log.txt`;
    mkdirSync('e2e/results', { recursive: true });
    writeFileSync(file, liveCollector.stamped().join('\n'));
    process.stderr.write(`the app's log is in ${file}\n`);
  }
  process.exit(2);
});
