/**
 * The native half of the in-app QA plan: the cases a browser cannot answer.
 *
 * One list, two hosts. `--platform` says which is under the app, and the handful of cases whose
 * evidence differs branch on it; everything else asserts the same behaviour of both.
 * Each case gets a fresh floor (the runner waits out the account cooldown) and returns the note
 * that lands in the plan page. Throw `blocked(reason)` to record a case the environment cannot run.
 */
import { renderCases } from './cases-render.mjs';
import { deliveryCases } from './cases-delivery.mjs';
import { actionCases } from './cases-actions.mjs';

export { Blocked, blocked } from './blocked.mjs';
import { blocked } from './blocked.mjs';

/** Campaign ids on the shared alpha account (see the plan's fixture map). */
const C = {
  slideup: 2162, modal: 2150, fullscreen: 2151,
  surfaceUrl: 2214, buttonUrl: 2211, push: 2213,
  portrait: 2217, landscape: 2218, repeat: 2194,
};

/** How each host is named in the notes that land in the plan page. */
const HOSTS = { capacitor: 'the Capacitor WebView', 'react-native': 'the React Native view tree' };
const host = (ctx) => HOSTS[ctx.platform] ?? ctx.platform;

export const cases = [
  {
    id: 'R-01',
    title: 'slide-up baseline',
    async run(ctx) {
      await ctx.fire('qa_show');
      await ctx.waitFor(new RegExp(`^selected slideup ${C.slideup}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.slideup}`));
      await ctx.shot('slideup');
      return `qa_show → slide-up ${C.slideup} rendered in ${host(ctx)} and reported its impression.`;
    },
  },
  {
    id: 'R-20',
    title: 'modal baseline',
    async run(ctx) {
      await ctx.fire('qa_show_modal');
      await ctx.waitFor(new RegExp(`^selected modal ${C.modal}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.modal}`));
      await ctx.shot('modal');
      return `qa_show_modal → modal ${C.modal} rendered over the Ionic content with its scrim.`;
    },
  },
  {
    id: 'R-50',
    title: 'fullscreen baseline',
    async run(ctx) {
      await ctx.fire('qa_show_full');
      await ctx.waitFor(new RegExp(`^selected fullscreen ${C.fullscreen}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.fullscreen}`));
      await ctx.shot('fullscreen');
      return `qa_show_full → fullscreen ${C.fullscreen} covered the app; safe-area padding keeps the copy clear of the notch and the home indicator (see the screenshot).`;
    },
  },
  {
    id: 'R-08',
    title: 'surface open_url external opens the in-app browser sheet',
    async run(ctx) {
      await ctx.fire('qa_r08');
      await ctx.waitFor(new RegExp(`^selected \\w+ ${C.surfaceUrl}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.surfaceUrl}`));
      const mark = ctx.mark();
      await ctx.cmd('tap-surface');
      if (ctx.platform === 'react-native') {
        await ctx.waitFor(/^onAction .*→ open_url/, 20_000, mark);
        // React Native has no in-app browser, so the link leaves for Safari. The app going to the
        // background is the proof it left — and the proof it survived, since a WebView app that
        // navigated itself away would never come back to answer.
        await ctx.waitFor(/^app state (background|inactive)/, 20_000, mark);
        const file = await ctx.shot('browser');
        await ctx.foreground();
        if (!(await ctx.awaitResponsive())) throw new Error('the app never answered after the browser opened');
        await ctx.waitAbsent(/^could not open /, 3000, mark);
        return `A surface tap on ${C.surfaceUrl} reached the host as open_url and left for the system browser (${file}); the app was suspended, not navigated away, and answered again once it was foregrounded.`;
      }
      const opened = await ctx.waitFor(/^capacitor: opening .* in the browser sheet/, 20_000, mark);
      await ctx.shot('sheet');
      await ctx.cmd('browser-close');
      // The sheet throttles the WebView while it is up, so the app answers on its own schedule.
      if (!(await ctx.awaitResponsive())) throw new Error('the app never answered after the sheet closed');
      return `A surface tap on ${C.surfaceUrl} went to the Capacitor Browser plugin ("${opened}"), not the system browser, and the app was live again after the sheet closed.`;
    },
  },
  {
    id: 'R-09',
    title: 'open_url in-app opens the browser sheet and returns to the app',
    async run(ctx) {
      await ctx.fire('qa_r09');
      await ctx.waitFor(new RegExp(`^selected \\w+ ${C.buttonUrl}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.buttonUrl}`));
      const mark = ctx.mark();
      await ctx.cmd('tap-button', { index: '0' });
      await ctx.waitFor(/^click: campaign=/, 20_000, mark);
      if (ctx.platform === 'react-native') {
        await ctx.waitFor(/^onAction .*→ open_url/, 20_000, mark);
        await ctx.waitFor(/^app state (background|inactive)/, 20_000, mark);
        const file = await ctx.shot('browser');
        await ctx.foreground();
        if (!(await ctx.awaitResponsive())) throw new Error('the app never answered after the browser opened');
        await ctx.waitAbsent(/^could not open /, 3000, mark);
        return `A button link on ${C.buttonUrl} recorded its click, reached the host as open_url and opened the system browser (${file}). React Native ships no in-app browser, so both link kinds leave the app; a host that bundles one passes openUrl and decides for itself.`;
      }
      const opened = await ctx.waitFor(/^capacitor: opening .* in the browser sheet/, 20_000, mark);
      await ctx.shot('sheet');
      await ctx.cmd('browser-close');
      if (!(await ctx.awaitResponsive())) throw new Error('the app never answered after the sheet closed');
      return `An in-app button link on ${C.buttonUrl} opened the browser sheet ("${opened}"); the WebView still ran the app afterwards (the web default would have navigated it away).`;
    },
  },
  {
    id: 'R-30',
    title: 'push permission action raises the native prompt',
    async run(ctx) {
      await ctx.fire('qa_r30');
      await ctx.waitFor(new RegExp(`^selected \\w+ ${C.push}`));
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.push}`));
      const mark = ctx.mark();
      await ctx.cmd('tap-button', { index: '0' });
      await ctx.waitFor(/^click: campaign=/, 20_000, mark);
      // The action itself, not just a click: a button wired to anything else would otherwise
      // satisfy this case by never producing a permission result either.
      await ctx.waitFor(/^onAction .*→ request_push_permission/, 20_000, mark);
      if (ctx.platform === 'react-native') {
        // React Native has no notification API of its own, so the SDK asks the host's requester
        // and records what it answers. This sample declines, which is the outcome asserted here.
        await ctx.waitFor(/^push permission requested by the campaign/, 20_000, mark);
        await ctx.waitFor(/^push permission not granted/, 20_000, mark);
        const shot = await ctx.shot('prompt');
        return `The button reached the host's requestPushPermission hook and the SDK recorded its answer ("not granted", ${shot}). React Native carries no notification permission API, so an app that wants the native prompt supplies the requester — the campaign never talks to iOS directly.`;
      }
      await ctx.sleep(2500);
      const file = await ctx.shot('prompt');
      // A WKWebView has no Notification API, so the web fallback would answer "not granted" at
      // once. A pending prompt with no answer is the proof that the native plugin took the call.
      await ctx.waitAbsent(/^push permission /, 5000, mark);
      // The modal alert belongs to the app; relaunching clears it for the next case.
      await ctx.relaunch();
      return `The button reached @capacitor/push-notifications: iOS raised its own prompt (${file}) and no permission result arrived while it waited, where the web fallback would have answered "not granted" immediately. Answering the prompt needs a human tap, so the outcome line is not asserted.`;
    },
  },
  {
    id: 'R-52',
    title: 'a portrait-only message waits for portrait',
    needs: 'rotation',
    async run(ctx) {
      await ctx.rotate('landscape');
      const mark = ctx.mark();
      await ctx.fire('qa_r52');
      await ctx.waitFor(new RegExp(`needs portrait orientation; deferring`), 20_000, mark);
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${C.portrait}`), 4000, mark);
      await ctx.shot('landscape-deferred');
      await ctx.rotate('portrait');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.portrait}`), 25_000, mark);
      await ctx.shot('portrait-shown');
      return `In landscape, campaign ${C.portrait} was held ("needs portrait orientation; deferring") and nothing displayed; rotating back to portrait displayed it and counted the impression.`;
    },
  },
  {
    id: 'R-53',
    title: 'a landscape-only message waits for landscape',
    needs: 'rotation',
    async run(ctx) {
      // Explicit, rather than trusting the previous case's teardown to have rotated back.
      await ctx.rotate('portrait');
      const mark = ctx.mark();
      await ctx.fire('qa_r53');
      await ctx.waitFor(/needs landscape orientation; deferring/, 20_000, mark);
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${C.landscape}`), 4000, mark);
      await ctx.rotate('landscape');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.landscape}`), 25_000, mark);
      await ctx.shot('landscape-shown');
      await ctx.rotate('portrait');
      return `In portrait, campaign ${C.landscape} was held ("needs landscape orientation; deferring"); rotating to landscape displayed it and counted the impression.`;
    },
  },
  {
    id: 'D-03',
    title: 'a background over the session timeout starts a new session',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.background(45_000);
      const resumed = await ctx.waitFor(/^resumed after \d+s — new session/, 45_000, mark);
      await ctx.waitFor(/^synced \d+ campaign\(s\)/, 45_000, mark);
      await ctx.waitFor(/^session start evaluated/, 45_000, mark);
      return `A 45 s background produced "${resumed}", a fresh sync and a session-start evaluation on resume, from ${ctx.platform === 'react-native' ? "React Native's AppState" : "Capacitor's app-state events"}.`;
    },
  },
  {
    id: 'D-02',
    title: 'a background under the session timeout keeps the session',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.background(10_000);
      const resumed = await ctx.waitFor(/^resumed after \d+s — same session/, 45_000, mark);
      await ctx.waitAbsent(/^session start evaluated/, 6000, mark);
      await ctx.waitAbsent(/^selected /, 2000, mark);
      return `A 10 s background produced "${resumed}": no re-sync, no second session-start evaluation and nothing displayed.`;
    },
  },
  {
    id: 'A-11',
    title: 'the outbox survives a force-quit',
    async run(ctx) {
      await ctx.fire('qa_show');
      const impression = await ctx.waitFor(/^impression: campaign=\d+/);
      const campaignId = /campaign=(\d+)/.exec(impression)?.[1];
      // Quit straight away: the event is persisted as it is logged, and the batch interval can
      // fire within a couple of seconds of an impression, which would leave nothing to restore.
      await ctx.sleep(1500);
      const mark = ctx.mark();
      await ctx.forceQuit();
      await ctx.relaunch({ clear: false });
      const restored = await ctx.waitFor(/^analytics: restored \d+ unsent event\(s\)/, 45_000, mark);
      const sent = await ctx.waitFor(/^analytics: sent \d+ event\(s\) for/, 60_000, mark);
      return `The impression for ${campaignId} was force-quit before its batch left; the relaunched app logged "${restored}" and then "${sent}".`;
    },
  },
  {
    id: 'D-17',
    title: 'a repeatable campaign is suppressed at +1 min and displays again at +3 min',
    slow: true,
    async run(ctx) {
      await ctx.fire('qa_d17');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.repeat}`));
      await ctx.cmd('dismiss');
      const afterFirst = ctx.mark();
      await ctx.sleep(60_000);
      await ctx.fire('qa_d17');
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${C.repeat}`), 10_000, afterFirst);
      const suppressed = ctx.mark();
      await ctx.sleep(130_000);
      await ctx.fire('qa_d17');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.repeat}`), 40_000, suppressed);
      return `Campaign ${C.repeat} (120 s gap) was suppressed one minute after its first display and displayed again three minutes in, inside one session.`;
    },
  },
  ...renderCases,
  ...deliveryCases,
  ...actionCases,
];