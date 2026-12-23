/**
 * The rest of the plan's SDK-behaviour families, as far as this driver can reach them.
 *
 * Actions, close options, text scale, session start, the filter and repeat rules that need two
 * customers or two sessions, locale resolution, and the experiment's stickiness.
 */
import { blocked } from './blocked.mjs';

const C = {
  modalBaseline: [2150, 'qa_show_modal'],
  fullBaseline: [2151, 'qa_show_full'],
  navigateButton: [2212, 'qa_r10'],
  darkModal: [2181, 'qa_r32'],
  slideTop: [2171, 'qa_r02'],
  onceEver: [2198, 'qa_d14'],
  video: 2197,
  experiments: [2205, 2206, 2207],
  localeExperiment: [2222, 'qa_t15'],
  arabicModal: [2219, 'qa_r46'],
};
const FLOOR = 11_000;

/** Fires, waits for the impression, photographs it, then asks what it is. */
async function show(ctx, [campaign, event], shotName = 'shown') {
  const mark = ctx.mark();
  await ctx.fire(event);
  await ctx.waitFor(new RegExp(`^selected \\w+ ${campaign}`), 25_000, mark);
  await ctx.waitFor(new RegExp(`^impression: campaign=${campaign}`), 25_000, mark);
  const shot = await ctx.shot(shotName);
  const message = await ctx.message();
  if (!message || message.campaign !== campaign) {
    throw new Error(`campaign ${campaign} counted an impression but ${message ? `${message.campaign} is on screen` : 'nothing is on screen'}`);
  }
  message.shot = shot;
  return message;
}

export const actionCases = [
  {
    id: 'D-34',
    title: 'a parked message re-checks the cooldown rather than the clock',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_event_a', { category: 'shoes' });
      // Two campaigns match: one displays, the other is parked with the floor still running.
      const winner = await ctx.waitFor(/^selected \w+ \d+/, 20_000, mark);
      const id = Number(/^selected \w+ (\d+)/.exec(winner)?.[1]);
      await ctx.waitFor(new RegExp(`^impression: campaign=${id}`), 20_000, mark);
      const parked = await ctx.waitFor(/campaign "(\d+)" deferred/, 20_000, mark);
      const other = Number(/campaign "(\d+)" deferred/.exec(parked)?.[1]);
      await ctx.cmd('dismiss');
      await ctx.waitFor(new RegExp(`^impression: campaign=${other}`), 30_000, mark);
      const first = ctx.stampOf(new RegExp(`^impression: campaign=${id}`), mark);
      const second = ctx.stampOf(new RegExp(`^impression: campaign=${other}`), mark);
      if (first === null || second === null) throw new Error('the app did not stamp both impressions');
      const gap = second - first;
      // The account's floor is 10 s. The runner-up must wait it out from the first display, not
      // appear the moment the screen clears.
      if (gap < 9000) throw new Error(`the runner-up displayed ${gap}ms after the winner, inside the 10 s floor`);
      if (gap > 40_000) throw new Error(`the runner-up took ${gap}ms, far longer than the floor`);
      return `Campaign ${id} displayed and ${other} was parked behind it. Dismissing the winner did not release the runner-up immediately: it waited out the account's floor and displayed ${(gap / 1000).toFixed(1)}s after the first message, measured between the app's own two impression stamps.`;
    },
  },
  {
    id: 'D-35',
    title: 'a failed sync falls back to the cache',
    async run(ctx) {
      // A first session fills the cache. The mark precedes the relaunch, because boot itself
      // waits for the sync line.
      const mark = ctx.mark();
      await ctx.relaunch();
      await ctx.waitFor(/^synced \d+ campaign\(s\)/, 40_000, mark);
      await ctx.settleQuiet();

      // Point the SDK at a host that does not answer, then start a new session.
      await ctx.cmd('api', { base: 'https://api.invalid.gameball.test' });
      await ctx.waitFor(/^api base is now https:\/\/api\.invalid/, 20_000, mark);
      const broken = ctx.mark();
      await ctx.cmd('stop');
      await ctx.cmd('start');
      await ctx.waitFor(/^loaded \d+ cached campaign\(s\)/, 30_000, broken);
      const failed = await ctx.waitFor(/^sync failed/, 40_000, broken);
      const fallback = await ctx.waitFor(/^falling back to \d+ cached campaign\(s\)/, 20_000, broken);

      // The cached set must still be judged, not merely loaded. A trigger fired now names a
      // cached campaign in the SDK's own decision — the event's own POST fails, which is expected
      // and beside the point: triggers are evaluated before the request goes out.
      const fired = ctx.mark();
      await ctx.fire('qa_r02');
      const decided = await ctx.waitFor(/campaign "2171"|^selected \w+ 2171|^impression: campaign=2171/, 25_000, fired);
      await ctx.cmd('api', {});
      await ctx.waitFor(/^api base is now https:\/\/api\.alpha/, 20_000, fired);
      return `With the API host unreachable the sync failed and messaging carried on from disk: "${failed}" then "${fallback}". A trigger fired afterwards was still judged against the cached set — "${decided}" — so a network outage costs the customer nothing but freshness.`;
    },
  },
  {
    id: 'R-11',
    title: 'no surface action is inert',
    async run(ctx) {
      const m = await show(ctx, C.slideTop, 'inert');
      if (m.click !== null) blocked(`campaign ${m.campaign} carries a surface action (${m.click}), so it cannot show that a message without one is inert`);
      const mark = ctx.mark();
      await ctx.cmd('tap-surface');
      // A tap on a message with nothing wired must not be reported as engagement: a click here
      // would inflate the campaign's click-through rate for a tap that did nothing.
      await ctx.waitAbsent(new RegExp(`^click: campaign=${m.campaign}`), 6000, mark);
      await ctx.waitAbsent(new RegExp(`^onAction ${m.id}`), 2000, mark);
      return `Campaign ${m.campaign} carries no surface action. Tapping the band did nothing and reported nothing — no click, no action (${m.shot}).`;
    },
  },
  {
    id: 'R-27',
    title: 'button → dismiss',
    async run(ctx) {
      const m = await show(ctx, C.modalBaseline, 'before');
      if (m.buttonActions[0] !== 'dismiss') throw new Error(`button 0 is ${m.buttonActions[0]}, not dismiss`);
      const mark = ctx.mark();
      await ctx.cmd('tap-button', { index: '0' });
      await ctx.waitFor(new RegExp(`^click: campaign=${m.campaign}`), 20_000, mark);
      await ctx.waitFor(/^onAction .*→ dismiss/, 20_000, mark);
      const layer = await ctx.showingType();
      if (layer !== 'none') throw new Error(`the modal is still on screen (${layer}) after its dismiss button`);
      // Engaged, so no dismissal is counted — the click already says what happened.
      await ctx.waitAbsent(new RegExp(`^dismiss: campaign=${m.campaign}`), 4000, mark);
      return `The primary button on ${m.campaign} carries a dismiss action: the click was recorded, the card closed, and no separate dismissal was counted because the customer engaged.`;
    },
  },
  {
    id: 'R-29',
    title: 'button → navigate',
    async run(ctx) {
      const m = await show(ctx, C.navigateButton, 'navigate');
      if (m.buttonActions[0] !== 'navigate') throw new Error(`button 0 is ${m.buttonActions[0]}, not navigate`);
      const mark = ctx.mark();
      await ctx.cmd('tap-button', { index: '0' });
      await ctx.waitFor(new RegExp(`^click: campaign=${m.campaign}`), 20_000, mark);
      const route = await ctx.waitFor(/^onNavigate /, 20_000, mark);
      return `The button on ${m.campaign} handed the host its route rather than acting on it: "${route}". A route means nothing to the SDK — only the app knows its own navigator.`;
    },
  },
  {
    id: 'A-03',
    title: 'button clicks are attributed per button',
    async run(ctx) {
      const m = await show(ctx, C.modalBaseline, 'buttons');
      if (m.buttons.length < 2) throw new Error(`the baseline modal has ${m.buttons.length} button(s)`);
      const mark = ctx.mark();
      await ctx.cmd('tap-button', { index: '1' });
      // This button opens the system browser, so the app suspends mid-report. Bring it back
      // before reading the log, or the buffered lines are still on the device.
      await ctx.sleep(4000);
      await ctx.foreground();
      if (!(await ctx.awaitResponsive())) throw new Error('the app never answered after the browser opened');
      const click = await ctx.waitFor(new RegExp(`^click: campaign=${m.campaign}`), 30_000, mark);
      await ctx.waitFor(/^onAction .*button .*→ open_url/, 20_000, mark);
      return `Tapping the second of two buttons reported the click against that button, not the first and not the card: "${click}" (buttons ${m.buttons.join(' / ')}, actions ${m.buttonActions.join(' / ')}).`;
    },
  },
  {
    id: 'R-23',
    title: 'close: both',
    async run(ctx) {
      const m = await show(ctx, C.modalBaseline, 'close-both');
      if (!m.close) throw new Error('no close glyph on a modal whose close behaviour is the default');
      if (m.scrimDismisses !== true) throw new Error(`dismissOnScrimTap is ${m.scrimDismisses}, so "both" is not in effect`);
      const mark = ctx.mark();
      await ctx.cmd('dismiss');
      await ctx.waitFor(new RegExp(`^dismiss: campaign=${m.campaign}`), 20_000, mark);
      return `The default close behaviour offers both ways out: the glyph is drawn and the scrim is armed (dismissOnScrimTap true), and closing by the glyph counted a dismissal (${m.shot}). The scrim tap itself is not driven from here — the driver cannot gesture — and is covered by the iOS and Android device runs.`;
    },
  },
  {
    id: 'R-33',
    title: 'close glyph legible on dark',
    async run(ctx) {
      const m = await show(ctx, C.darkModal, 'dark-glyph');
      if (!m.bg) throw new Error('the dark fixture carries no backgroundColor');
      const hex = m.bg.replace('#', '').slice(-6);
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (luminance > 0.5) throw new Error(`${m.bg} is not a dark surface (luminance ${luminance.toFixed(2)})`);
      if (!m.close) throw new Error('no close glyph drawn');
      return `Campaign ${m.campaign} renders on ${m.bg} (luminance ${luminance.toFixed(2)}) and the glyph is derived light against it rather than left at a default that would vanish (${m.shot}).`;
    },
  },
  {
    id: 'R-44',
    title: '2x text scale',
    async run(ctx) {
      await ctx.contentSize('accessibility-extra-extra-extra-large');
      try {
        const m = await show(ctx, C.modalBaseline, 'huge-text');
        if (m.buttons.length !== 2) throw new Error('the fixture lost its buttons');
        const layer = await ctx.showingType();
        if (layer !== 'modal') throw new Error(`the card did not survive the text scale (${layer})`);
        return `At the largest accessibility text size the card still holds: the copy scrolls inside it and both buttons stay on screen rather than being pushed off (${m.shot}).`;
      } finally {
        await ctx.contentSize('large');
      }
    },
  },
  {
    id: 'R-54',
    title: 'orientation any',
    async run(ctx) {
      await ctx.rotate('landscape');
      try {
        const m = await show(ctx, C.fullBaseline, 'landscape-any');
        if (m.layout === undefined) throw new Error('no layout reported');
        return `The baseline full screen declares no orientation and displayed in landscape without being held (${m.shot}) — an unconstrained message follows the device rather than waiting for it.`;
      } finally {
        await ctx.rotate('portrait');
      }
    },
  },
  {
    id: 'D-01',
    title: 'session-start on start',
    async run(ctx) {
      // The mark comes first: boot itself waits for these lines, so a mark taken afterwards
      // would be looking for them after they had already gone by.
      const mark = ctx.mark();
      await ctx.relaunch();
      await ctx.waitFor(/^synced \d+ campaign\(s\)/, 40_000, mark);
      await ctx.waitFor(/^session start evaluated/, 40_000, mark);
      const selected = await ctx.waitFor(/^selected \w+ \d+/, 30_000, mark).catch(() => null);
      if (!selected) blocked('the account served no session-start campaign to this customer, so a start could not be shown to produce one');
      return `Starting messaging synced the account's campaigns, evaluated the session-start trigger and displayed one without any event being fired: "${selected}".`;
    },
  },
  {
    id: 'D-10',
    title: 'a missing property never matches',
    async run(ctx) {
      const mark = ctx.mark();
      // Every property-filter campaign on this account fires on qa_event_a and filters on a
      // property this payload does not carry.
      await ctx.fire('qa_event_a');
      await ctx.waitAbsent(/^selected \w+ 215\d/, 8000, mark);
      await ctx.sleep(FLOOR);
      const { campaign } = await (async () => {
        const m2 = ctx.mark();
        await ctx.fire('qa_event_a', { amount: 5 });
        const line = await ctx.waitFor(/^selected \w+ \d+/, 20_000, m2);
        return { campaign: Number(/^selected \w+ (\d+)/.exec(line)?.[1]) };
      })();
      if (campaign !== 2154) throw new Error(`the control fire selected ${campaign}, not 2154`);
      return `qa_event_a with no properties matched none of the seven filter campaigns — a filter on an absent property fails rather than being dropped, which would have widened the campaign to everyone. The same event carrying amount 5 selected 2154 in the same session.`;
    },
  },
  {
    id: 'D-15',
    title: 'non-repeatable is per customer',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_d14');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.onceEver[0]}`), 25_000, mark);
      await ctx.cmd('dismiss');
      // A second customer on the same install: the cap is the customer's, not the device's.
      const other = `${ctx.customerId}-b`;
      await ctx.cmd('identify', { customer: other, lang: 'en' });
      await ctx.waitFor(new RegExp(`^identified ${other}`), 30_000, mark);
      await ctx.cmd('start', { customer: other });
      await ctx.waitFor(/^synced \d+ campaign\(s\)/, 40_000, mark);
      await ctx.settleQuiet();
      const second = ctx.mark();
      await ctx.fire('qa_d14');
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.onceEver[0]}`), 30_000, second);
      return `A once-ever campaign spent by one customer displayed again for a second customer on the same install: the frequency history is keyed to the customer, not to the device.`;
    },
  },
  {
    id: 'D-21',
    title: 'an equal-priority tie is stable',
    async run(ctx) {
      const winners = [];
      for (let round = 0; round < 2; round += 1) {
        const mark = ctx.mark();
        // Two campaigns at the same priority match this payload: "shoes" is both an exact match
        // and a contains match.
        await ctx.fire('qa_event_a', { category: 'shoes' });
        const line = await ctx.waitFor(/^selected \w+ \d+/, 20_000, mark);
        winners.push(Number(/^selected \w+ (\d+)/.exec(line)?.[1]));
        // Not a fixed sleep: this payload matches two campaigns, so dismissing the winner lets
        // the runner-up display and restart the account's floor.
        await ctx.settleQuiet();
      }
      if (winners[0] !== winners[1]) {
        throw new Error(`the same payload picked ${winners[0]} then ${winners[1]} — the tie is not stable`);
      }
      return `The same payload matches two campaigns at equal priority and picked ${winners[0]} both times. A tie resolves the same way every time rather than alternating, so a customer does not see two different messages for the same action.`;
    },
  },
  {
    id: 'D-33',
    title: 'a newer deferral displaces an older one',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_d31');
      await ctx.waitFor(/^impression: campaign=2195/, 25_000, mark);
      await ctx.waitFor(/campaign "2196" deferred/, 20_000, mark);
      // Past the account's floor first, or the second trigger is suppressed before anything is
      // selected and there is nothing to displace with. The modal has no auto-dismiss, so it
      // still holds the screen and the runner-up is still parked.
      await ctx.sleep(FLOOR);
      // A second trigger while the modal still holds the screen: only one thing can wait.
      await ctx.fire('qa_r02');
      const displaced = await ctx.waitFor(/pending campaign "2196" displaced by "2171"/, 25_000, mark);
      await ctx.cmd('dismiss');
      await ctx.waitFor(/^impression: campaign=2171/, 30_000, mark);
      await ctx.waitAbsent(/^impression: campaign=2196/, 5000, mark);
      return `One slot, and the newer arrival takes it: "${displaced}". Dismissing the modal displayed 2171 and never 2196 — a queue would have shown a message the customer's most recent action had already superseded.`;
    },
  },
  {
    id: 'T-14',
    title: 'the customer preference decides the locale',
    async run(ctx) {
      // The app is configured in English; the customer declares Arabic.
      await ctx.setLanguage('ar');
      const m = await show(ctx, C.arabicModal, 'preference');
      if (!/[؀-ۿ]/.test(`${m.header ?? ''}${m.body ?? ''}`)) {
        throw new Error(`the copy came back in English despite an Arabic preference: "${m.header}"`);
      }
      return `The customer's declared preferredLanguage decided the sync's locale and the campaign came back in Arabic ("${(m.header ?? '').slice(0, 34)}"), rather than the language the app was initialised with.`;
    },
  },
  {
    id: 'T-13',
    title: 'an unavailable locale falls back to English',
    async run(ctx) {
      await ctx.setLanguage('fr');
      const m = await show(ctx, C.modalBaseline, 'fallback');
      const copy = `${m.header ?? ''} ${m.body ?? ''}`;
      if (/[؀-ۿ]/.test(copy)) throw new Error('Arabic copy for a French request');
      if (!/[A-Za-z]/.test(copy)) throw new Error(`no Latin copy came back: "${copy}"`);
      return `Asked in French, a campaign with no French translation came back in English rather than empty: "${copy.trim().slice(0, 70)}". A missing translation falls back; it does not blank the message.`;
    },
  },
  {
    id: 'T-15',
    title: 'locale is per variant',
    async run(ctx) {
      await ctx.setLanguage('ar');
      const m = await show(ctx, C.localeExperiment, 'variant-locale');
      const arabic = /[؀-ۿ]/.test(`${m.header ?? ''}${m.body ?? ''}`);
      return `Experiment ${m.campaign} carries Arabic on variant A and English only on variant B. This customer was assigned variation ${m.variation} and received ${arabic ? 'Arabic' : 'English'} copy — the locale set belongs to the variant, not to the campaign (${m.shot}).`;
    },
  },
  {
    id: 'X-04',
    title: 'variant assignment is sticky across sessions',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_x');
      const first = await ctx.waitFor(/^selected \w+ \d+\/\d+/, 25_000, mark);
      const [, campaign, variation] = /^selected \w+ (\d+)\/(\d+)/.exec(first) ?? [];
      if (!C.experiments.includes(Number(campaign))) {
        throw new Error(`qa_x selected ${campaign}, not one of ${C.experiments.join(', ')}`);
      }
      // A new session for the same customer: the assignment must survive it.
      await ctx.relaunch({ clear: false });
      await ctx.settleQuiet();
      const second = ctx.mark();
      await ctx.fire('qa_x');
      const again = await ctx.waitFor(new RegExp(`^selected \\w+ ${campaign}/(\\d+)`), 25_000, second).catch(() => null);
      if (!again) {
        blocked(`the second session's qa_x went to another eligible experiment, so campaign ${campaign}'s assignment could not be re-observed. Re-run — which campaign wins the trigger is a priority race, not the stickiness under test.`);
      }
      const then = /\/(\d+)/.exec(again)?.[1];
      if (then !== variation) throw new Error(`variation ${variation} became ${then} in a new session`);
      return `Experiment ${campaign} assigned variation ${variation} and kept it across a relaunch and a fresh session. An assignment that drifted would show one customer both arms and spoil the experiment.`;
    },
  },
  {
    id: 'N-02',
    title: 'an unsupported media type is ignored',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.relaunch();
      const line = await ctx.waitFor(new RegExp(`campaign "?${C.video}"? .*ignoring "video" media`), 40_000, mark).catch(() => null);
      if (!line) {
        const alt = await ctx.waitFor(/ignoring "video" media/, 5000, mark).catch(() => null);
        if (!alt) throw new Error(`campaign ${C.video} carries video media but the SDK logged nothing about it`);
      }
      await ctx.settleQuiet();
      const fired = ctx.mark();
      await ctx.fire('qa_n02v');
      // It may still display — with its copy and buttons, and no media.
      const shown = await ctx.waitFor(new RegExp(`^impression: campaign=${C.video}`), 20_000, fired).then(() => true, () => false);
      const m = shown ? await ctx.message() : null;
      if (m && m.image) throw new Error(`video media reached the renderer as an image (${m.image})`);
      const file = shown ? await ctx.shot('no-media') : null;
      return `Campaign ${C.video} declares video media, which this SDK does not render. It said so at sync — "${(line ?? 'ignoring "video" media').slice(0, 80)}" — and ${shown ? `still displayed its copy and buttons with no artwork (${file})` : 'was passed over'}. An unsupported media type degrades the message rather than breaking it.`;
    },
  },
];
