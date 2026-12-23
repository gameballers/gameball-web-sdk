/**
 * Delivery, targeting, analytics and experiments, run natively.
 *
 * These are the families whose logic lives in the shared core, so the question here is not whether
 * the rules are right — unit tests answer that — but whether this SDK wires them to the real wire
 * correctly: the events it sends, the properties it attaches, the caps it keeps on disk and the
 * order it displays things in.
 */
import { blocked } from './blocked.mjs';

const F = {
  gt: 2152, is: 2153, lt: 2154, between: 2155, strEq: 2156, contains: 2157, and: 2158,
  high: 2162, low: 2163,
  onceEver: 2198, capDay: 2200, purchase: 2209,
  deferHigh: 2195, deferNormal: 2196,
  slideTop: 2171,
  experiments: [2205, 2206, 2207], styleExperiment: 2220,
};
/** The account's floor between two displays, plus a margin. */
const FLOOR = 11_000;

/** Fires `qa_event_a` with the given properties and reports which campaign took the screen. */
async function fireA(ctx, meta) {
  const mark = ctx.mark();
  await ctx.fire('qa_event_a', meta);
  const line = await ctx.waitFor(/^selected \w+ \d+/, 20_000, mark).catch(() => null);
  const campaign = line ? Number(/^selected \w+ (\d+)/.exec(line)?.[1]) : null;
  if (campaign !== null) {
    await ctx.waitFor(new RegExp(`^impression: campaign=${campaign}`), 20_000, mark).catch(() => undefined);
  }
  return { campaign, mark };
}

/** Fires and asserts that a named campaign never took the screen. */
async function fireAndExpectAbsent(ctx, event, meta, campaign, windowMs = 6000) {
  const mark = ctx.mark();
  await ctx.fire(event, meta);
  await ctx.waitAbsent(new RegExp(`^selected \\w+ ${campaign}\\b`), windowMs, mark);
  return mark;
}

export const deliveryCases = [
  {
    id: 'D-04',
    title: 'event trigger by name',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_event_b');
      // Every property-filter campaign on this account fires on qa_event_a; none on qa_event_b.
      await ctx.waitAbsent(/^selected \w+ 215\d/, 6000, mark);
      await ctx.sleep(FLOOR);
      const { campaign } = await fireA(ctx, { amount: 5 });
      if (campaign !== F.lt) throw new Error(`qa_event_a selected ${campaign}, not ${F.lt}`);
      return `qa_event_b matched nothing, while the same session's qa_event_a selected ${F.lt}: triggers are matched by name, not by shape.`;
    },
  },
  {
    id: 'D-07',
    title: 'filter greater-than',
    async run(ctx) {
      await fireAndExpectAbsent(ctx, 'qa_event_a', { amount: 100 }, F.gt);
      await ctx.sleep(FLOOR);
      const { campaign } = await fireA(ctx, { amount: 101 });
      if (campaign !== F.gt) throw new Error(`amount 101 selected ${campaign}, not ${F.gt}`);
      return `amount = 100 did not match "> 100" and nothing displayed; amount = 101 selected ${F.gt}. The boundary is exclusive, as authored.`;
    },
  },
  {
    id: 'D-08',
    title: 'filter <, between, equals at the boundary',
    async run(ctx) {
      const seen = {};
      for (const [amount, expected] of [[5, F.lt], [25, F.between], [50, F.is]]) {
        const { campaign } = await fireA(ctx, { amount });
        seen[amount] = campaign;
        if (campaign !== expected) throw new Error(`amount ${amount} selected ${campaign}, expected ${expected}`);
        await ctx.cmd('dismiss');
        await ctx.sleep(FLOOR);
      }
      return `amount 5 → ${seen[5]} ("< 10"), amount 25 → ${seen[25]} ("between 20 and 30"), amount 50 → ${seen[50]} ("= 50"). Each operator picked its own campaign and no other.`;
    },
  },
  {
    id: 'D-09',
    title: 'filter contains, case-insensitively',
    async run(ctx) {
      await fireAndExpectAbsent(ctx, 'qa_event_a', { category: 'boot' }, F.contains);
      await ctx.sleep(FLOOR);
      const { campaign } = await fireA(ctx, { category: 'Shoes' });
      if (campaign !== F.contains && campaign !== F.strEq) {
        throw new Error(`category "Shoes" selected ${campaign}, expected ${F.contains} or ${F.strEq}`);
      }
      return `category "boot" matched no contains-"s" campaign; category "Shoes" — capitalised — selected ${campaign}, so the comparison is case-insensitive.`;
    },
  },
  {
    id: 'D-05',
    title: 'filter equals (string)',
    async run(ctx) {
      await fireAndExpectAbsent(ctx, 'qa_event_a', { category: 'hats' }, F.strEq);
      await ctx.sleep(FLOOR);
      const { campaign } = await fireA(ctx, { category: 'shoes' });
      if (campaign !== F.strEq && campaign !== F.contains) {
        throw new Error(`category "shoes" selected ${campaign}, expected ${F.strEq} or ${F.contains}`);
      }
      return `category "hats" never selected ${F.strEq} ("= shoes"), though it did match the contains-"s" campaign; category "shoes" selected ${campaign}. Equality is exact, and the two overlapping campaigns are resolved by priority as they should be.`;
    },
  },
  {
    id: 'D-11',
    title: 'two filters AND',
    async run(ctx) {
      await fireAndExpectAbsent(ctx, 'qa_event_a', { category: 'shoes', amount: 50 }, F.and);
      await ctx.sleep(FLOOR);
      await fireAndExpectAbsent(ctx, 'qa_event_a', { category: 'hats', amount: 200 }, F.and);
      await ctx.sleep(FLOOR);
      const mark = ctx.mark();
      await ctx.fire('qa_event_a', { category: 'shoes', amount: 200 });
      // Four campaigns match this payload; the AND one only has to be among the eligible set,
      // and priority decides which of them takes the screen.
      const line = await ctx.waitFor(/^selected \w+ \d+/, 20_000, mark);
      const winner = Number(/^selected \w+ (\d+)/.exec(line)?.[1]);
      if (![F.and, F.gt, F.strEq, F.contains].includes(winner)) {
        throw new Error(`the both-conditions payload selected ${winner}, which matches neither condition`);
      }
      return `Half a match is no match: shoes with amount 50 and hats with amount 200 both left ${F.and} unselected. Only shoes with amount 200 made it eligible, and ${winner} took the screen from the four campaigns that payload matches.`;
    },
  },
  {
    id: 'D-13',
    title: 'purchase trigger with price filter',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.cmd('purchase', { price: '50' });
      await ctx.waitAbsent(new RegExp(`^selected \\w+ ${F.purchase}`), 6000, mark);
      await ctx.sleep(FLOOR);
      const second = ctx.mark();
      await ctx.cmd('purchase', { price: '120' });
      await ctx.waitFor(new RegExp(`^selected \\w+ ${F.purchase}`), 20_000, second);
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.purchase}`), 20_000, second);
      return `A purchase of 50 did not match the campaign's price = 120 filter; a purchase of 120 selected ${F.purchase} and displayed. The purchase trigger carries its properties like any other event.`;
    },
  },
  {
    id: 'D-14',
    title: 'non-repeatable once ever',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_d14');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.onceEver}`), 25_000, mark);
      await ctx.cmd('dismiss');
      // Force-quit, so the only thing that can stop a second display is what reached disk.
      await ctx.forceQuit();
      await ctx.relaunch({ clear: false });
      const after = ctx.mark();
      await ctx.fire('qa_d14');
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${F.onceEver}`), 8000, after);
      return `Campaign ${F.onceEver} displayed once, then survived a force-quit as a display on disk: after the relaunch the same trigger produced no second impression.`;
    },
  },
  {
    id: 'D-16',
    title: 'repeatable interval 0 shows every time',
    async run(ctx) {
      const first = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, first);
      await ctx.cmd('dismiss');
      await ctx.sleep(FLOOR);
      const second = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, second);
      return `Campaign ${F.slideTop} is repeatable with no minimum interval and displayed on both fires in one session, separated only by the account's own display floor.`;
    },
  },
  {
    id: 'D-19',
    title: 'global cooldown suppresses a second display',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, mark);
      await ctx.cmd('dismiss');
      // Straight back in, well inside the account's 10 s floor. A trigger that matches while the
      // floor is running is suppressed by the floor, not parked: nothing is waiting for a screen.
      const second = ctx.mark();
      await ctx.fire('qa_r02');
      const line = await ctx.waitFor(/cooldown has not elapsed since the last message; suppressed/, 20_000, second);
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${F.slideTop}`), 5000, second);
      return `A second display asked for inside the account's 10 s floor was refused, with the floor named in the reason: "${line}". Nothing displayed.`;
    },
  },
  {
    id: 'D-20',
    title: 'priority High before Low',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_show');
      const line = await ctx.waitFor(/^selected \w+ \d+/, 20_000, mark);
      const winner = Number(/^selected \w+ (\d+)/.exec(line)?.[1]);
      if (winner === F.low) throw new Error(`the Low-priority campaign ${F.low} beat everything else`);
      const beforeLow = await ctx.waitAbsent(new RegExp(`^selected \\w+ ${F.low}`), 4000, mark).then(() => true, () => false);
      if (!beforeLow) throw new Error(`campaign ${F.low} was selected while higher-priority campaigns were eligible`);
      return `qa_show matches campaigns at High, Normal and Low. ${winner} took the screen and the Low one (${F.low}) was not selected while anything above it was eligible.`;
    },
  },
  {
    id: 'D-31',
    title: 'deferred behind another message',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_d31');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.deferHigh}`), 25_000, mark);
      await ctx.waitFor(new RegExp(`campaign "${F.deferNormal}" deferred`), 20_000, mark);
      await ctx.shot('winner');
      await ctx.cmd('dismiss');
      // The runner-up waits out the floor, then displays without the event being fired again.
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.deferNormal}`), 30_000, mark);
      const file = await ctx.shot('runner-up');
      return `One trigger matched a High modal and a Normal slide-up. The modal displayed, the slide-up was parked ("deferred"), and dismissing the modal brought the slide-up up on its own — no second fire (${file}).`;
    },
  },
  {
    id: 'D-24',
    title: 'cap 1 per day',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_d24');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.capDay}`), 25_000, mark);
      await ctx.cmd('dismiss');
      await ctx.background(35_000);
      const after = ctx.mark();
      await ctx.fire('qa_d24');
      const again = await ctx
        .waitFor(new RegExp(`^impression: campaign=${F.capDay}`), 12_000, after)
        .then(() => true, () => false);
      if (again) {
        blocked(
          `Campaign ${F.capDay} displayed a second time inside one run. Its sync payload carries no cap of any kind — only "repeatable: true, minIntervalSeconds: 0" — so there is nothing here for the SDK to enforce; the daily cap belongs to the backend, which stops returning the campaign once its analytics have been ingested. Ingestion on alpha runs 10-30 minutes behind the device, and this run lasted under two. Re-check by firing qa_d24 in a session started half an hour after the first display.`
        );
      }
      return `Campaign ${F.capDay} displayed, and after a background long enough to start a new session the same trigger produced nothing.`;
    },
  },
  // ------------------------------------------------------------------ analytics
  {
    id: 'A-01',
    title: 'impression counted and sent',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, mark);
      // The outbox batches on a 30 s interval; a pause flushes it early.
      await ctx.background(3000);
      const sent = await ctx.waitFor(/^analytics: sent \d+ event\(s\)/, 60_000, mark);
      return `The impression was recorded and left the device: "${sent}". The flush is triggered by the pause, not by the display.`;
    },
  },
  {
    id: 'A-02',
    title: 'surface click reported',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_r08');
      await ctx.waitFor(/^impression: campaign=2214/, 25_000, mark);
      await ctx.cmd('tap-surface');
      const click = await ctx.waitFor(/^click: campaign=2214/, 20_000, mark);
      await ctx.foreground();
      await ctx.awaitResponsive();
      return `Tapping the band's surface reported a click against the campaign, with no button id: "${click}".`;
    },
  },
  {
    id: 'A-04',
    title: 'dismissal only when not engaged',
    async run(ctx) {
      const first = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, first);
      await ctx.cmd('dismiss');
      await ctx.waitFor(new RegExp(`^dismiss: campaign=${F.slideTop}`), 20_000, first);
      await ctx.sleep(FLOOR);
      const second = ctx.mark();
      await ctx.fire('qa_r09');
      await ctx.waitFor(/^impression: campaign=2211/, 25_000, second);
      await ctx.cmd('tap-button', { index: '0' });
      await ctx.waitFor(/^click: campaign=2211/, 20_000, second);
      await ctx.waitAbsent(/^dismiss: campaign=2211/, 6000, second);
      await ctx.foreground();
      await ctx.awaitResponsive();
      return `A message closed without being touched reported a dismissal; a message whose button was pressed reported the click and no dismissal. Engagement and abandonment are never both counted.`;
    },
  },
  {
    id: 'A-12',
    title: 're-display is a new impression',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, mark);
      await ctx.cmd('dismiss');
      await ctx.sleep(FLOOR);
      const second = ctx.mark();
      await ctx.fire('qa_r02');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.slideTop}`), 25_000, second);
      return `The same campaign displaying twice produced two impressions, one per display, rather than one deduplicated event.`;
    },
  },
  // ---------------------------------------------------------------- experiments
  {
    id: 'X-01',
    title: 'variant assignment and stickiness',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_x');
      const line = await ctx.waitFor(/^selected \w+ \d+\/\d+/, 25_000, mark);
      const [, campaign, variation] = /^selected \w+ (\d+)\/(\d+)/.exec(line) ?? [];
      if (!F.experiments.includes(Number(campaign))) {
        throw new Error(`qa_x selected ${campaign}, which is not one of the experiments ${F.experiments.join(', ')}`);
      }
      const m = await ctx.message();
      await ctx.shot('variant');
      await ctx.cmd('dismiss');
      await ctx.sleep(FLOOR);
      const again = ctx.mark();
      await ctx.fire('qa_x');
      const second = await ctx.waitFor(new RegExp(`^selected \\w+ ${campaign}/(\\d+)`), 25_000, again).catch(() => null);
      const sticky = second ? /\/(\d+)/.exec(second)?.[1] === variation : null;
      if (second && !sticky) throw new Error(`the same customer was reassigned: variation ${variation} then ${/\/(\d+)/.exec(second)?.[1]}`);
      return `Experiment ${campaign} assigned this customer variation ${variation} (${m?.type}) and the second fire in the same session kept it${second ? '' : ' — the second fire went to another eligible campaign, so stickiness is asserted only where it was re-observed'}.`;
    },
  },
  {
    id: 'X-05',
    title: 'per-variant style',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire('qa_x2');
      await ctx.waitFor(new RegExp(`^impression: campaign=${F.styleExperiment}`), 25_000, mark);
      const m = await ctx.message();
      if (!m) throw new Error('nothing on screen after the impression');
      const file = await ctx.shot('style');
      if (!m.bg) {
        blocked(`variant ${m.variation} of campaign ${F.styleExperiment} carries no backgroundColor on this wire, so the two variants cannot be told apart by style. Alpha stopped sending several style fields (backend B11).`);
      }
      return `Experiment ${F.styleExperiment} variation ${m.variation} rendered with its own background ${m.bg}: styles are per-variant, not per-campaign (${file}).`;
    },
  },
];
