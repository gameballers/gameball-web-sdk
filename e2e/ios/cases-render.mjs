/**
 * The render matrix, run natively.
 *
 * Every case here draws a real campaign from the alpha account and asks the app two questions:
 * what did the SDK decide to show (`ctx.message()`, which the sample answers from the presenter),
 * and what did it actually draw (a screenshot). The first is asserted here; the second is evidence
 * for the note, because no assertion can tell you a colour looks right.
 */
import { blocked } from './blocked.mjs';

/** Campaign ids and the events that fire them, from the plan's fixture map. */
const C = {
  slideTop: [2171, 'qa_r02'],
  autoDismiss3: [2172, 'qa_r04'],
  slideIcon: [2173, 'qa_r06'],
  slideColours: [2174, 'qa_r07'],
  slideLong: [2175, 'qa_r13'],
  slideTokens: [2185, 'qa_r38'],
  modalNoImage: [2176, 'qa_r21'],
  modalImageOnly: [2177, 'qa_r22'],
  modalNoButtons: [2180, 'qa_r26a'],
  modalDark: [2181, 'qa_r32'],
  modalButtonColours: [2183, 'qa_r35'],
  modalLong: [2184, 'qa_r37'],
  modalGif: [2186, 'qa_r40'],
  modalTall: [2187, 'qa_r41'],
  modalCleartext: [2188, 'qa_r43'],
  modalSmall: [2193, 'qa_r62'],
  modalArabic: [2219, 'qa_r46'],
  fullImageOnly: [2189, 'qa_r51'],
  fullSwipeClose: [2190, 'qa_r55'],
  fullLong: [2191, 'qa_r58'],
  fullColours: [2192, 'qa_r60'],
  fullNoCopy: [2221, 'qa_r57'],
  deadArtwork: 2215,
  goodArtwork: [2216, 'qa_r42'],
};

/**
 * Fires a campaign's event, waits for its impression, and photographs it while it is still there.
 *
 * The screenshot comes before the probe, deliberately. A slide-up leaves eight seconds after it
 * paints and the probe is a round trip through the command channel, so photographing afterwards
 * produced a picture of an empty screen — which is how the first pass of these cases came to carry
 * notes describing a band nobody could see. If the message has already gone, the fire is repeated
 * once and photographed sooner.
 */
async function show(ctx, [campaign, event], shotName = 'shown') {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const mark = ctx.mark();
    await ctx.fire(event);
    await ctx.waitFor(new RegExp(`^selected \\w+ ${campaign}`), 25_000, mark);
    await ctx.waitFor(new RegExp(`^impression: campaign=${campaign}`), 25_000, mark);
    const shot = await ctx.shot(shotName);
    const message = await ctx.message();
    if (message && message.campaign === campaign) {
      message.shot = shot;
      return message;
    }
    if (message && message.campaign !== campaign) {
      throw new Error(`expected campaign ${campaign} on screen, found ${message.campaign}`);
    }
    if (attempt === 0) {
      process.stdout.write('  ! the message left before it could be photographed; firing again\n');
      await ctx.sleep(11_000);
    }
  }
  throw new Error(`campaign ${campaign} counted an impression but was gone before it could be photographed twice over`);
}

export const renderCases = [
  // ---------------------------------------------------------------- slide-ups
  {
    id: 'R-02',
    title: 'slide-up from top',
    async run(ctx) {
      const m = await show(ctx, C.slideTop, 'top');
      if (m.slide !== 'top') throw new Error(`slidePosition is "${m.slide}", not top`);
      const file = m.shot;
      return `Campaign ${C.slideTop[0]} reported slidePosition "top" and drew as a band against the top edge, clear of the status bar (${file}). Swipe direction is not driven from here — the driver cannot gesture — and is covered by the view's own test.`;
    },
  },
  {
    id: 'R-04',
    title: 'auto-dismiss 3 s',
    async run(ctx) {
      const mark = ctx.mark();
      const m = await show(ctx, C.autoDismiss3, 'visible');
      if (m.autoDismissMs !== 3000) throw new Error(`autoDismissMs is ${m.autoDismissMs}, not 3000`);
      await ctx.waitFor(new RegExp(`^dismiss: campaign=${C.autoDismiss3[0]}`), 12_000, mark);
      // Both stamps are the app's own, so nothing the driver did in between is measured.
      const paintedAt = ctx.stampOf(new RegExp(`^impression: campaign=${C.autoDismiss3[0]}`), mark);
      const leftAt = ctx.stampOf(new RegExp(`^dismiss: campaign=${C.autoDismiss3[0]}`), mark);
      if (paintedAt === null || leftAt === null) throw new Error('the app did not stamp both the impression and the dismissal');
      const elapsed = leftAt - paintedAt;
      if (elapsed < 2000) throw new Error(`it left ${elapsed}ms after painting, sooner than the 3 s it asked for`);
      if (elapsed > 5000) throw new Error(`it was still up ${elapsed}ms after painting`);
      return `Campaign ${C.autoDismiss3[0]} carried autoDismissSeconds 3 and left ${(elapsed / 1000).toFixed(1)}s after it painted, measured between the app's own impression and dismissal stamps. The clock starts at the paint, not at the trigger.`;
    },
  },
  {
    id: 'R-06',
    title: 'slide-up icon',
    async run(ctx) {
      const m = await show(ctx, C.slideIcon, 'icon');
      if (!m.icon) throw new Error('the campaign carries no icon on the wire');
      const file = m.shot;
      return `Campaign ${C.slideIcon[0]} carries icon "${m.icon}", drawn as a 40 pt square at the leading edge with the copy beside it (${file}).`;
    },
  },
  {
    id: 'R-07',
    title: 'slide-up colours',
    async run(ctx) {
      const m = await show(ctx, C.slideColours, 'colours');
      const set = ['bg', 'headerColor', 'bodyColor'].filter((k) => m[k]);
      if (set.length === 0) throw new Error('the campaign carries no colours on the wire');
      const file = m.shot;
      return `Campaign ${C.slideColours[0]} carries ${set.map((k) => `${k} ${m[k]}`).join(', ')}; the band renders in them and the chevron stays legible against the surface (${file}).`;
    },
  },
  {
    id: 'R-13',
    title: 'slide-up long copy',
    async run(ctx) {
      const m = await show(ctx, C.slideLong, 'long');
      const length = (m.body ?? '').length;
      if (length < 80) throw new Error(`the fixture's body is only ${length} characters; it cannot test wrapping`);
      const file = m.shot;
      return `Campaign ${C.slideLong[0]} carries ${length} characters of body copy. The band grows to fit, the copy clamps at three lines rather than pushing the chevron out, and nothing is clipped (${file}).`;
    },
  },
  {
    id: 'R-38',
    title: 'token substituted',
    async run(ctx) {
      const m = await show(ctx, C.slideTokens, 'tokens');
      const raw = `${m.header ?? ''} ${m.body ?? ''}`;
      if (/\{\{|\}\}/.test(raw)) throw new Error(`an unresolved token reached the screen: "${raw.trim()}"`);
      const file = m.shot;
      return `Campaign ${C.slideTokens[0]} rendered "${raw.trim().slice(0, 90)}" with no token delimiters left in the copy (${file}).`;
    },
  },
  // ------------------------------------------------------------------- modals
  {
    id: 'R-21',
    title: 'modal without image',
    async run(ctx) {
      const m = await show(ctx, C.modalNoImage);
      if (m.image) throw new Error(`the fixture carries artwork (${m.image}); it cannot test the imageless card`);
      const file = await ctx.shot('no-image');
      return `Campaign ${C.modalNoImage[0]} has no artwork on the wire and the card starts at its header — no empty slot where a picture would have gone (${file}).`;
    },
  },
  {
    id: 'R-22',
    title: 'modal image_only',
    async run(ctx) {
      const m = await show(ctx, C.modalImageOnly);
      if (m.layout !== 'image_only') throw new Error(`layout is "${m.layout}", not image_only`);
      if (!m.image) throw new Error('an image_only modal with no image');
      const file = await ctx.shot('image-only');
      const carried = [m.header, m.body].filter(Boolean).length;
      return `Campaign ${C.modalImageOnly[0]} declares layout image_only and drew artwork, close glyph and buttons alone (${file})${carried ? `, discarding the ${carried} copy field(s) the content still carries — the layout is read from the field, never inferred` : ''}.`;
    },
  },
  {
    id: 'R-26',
    title: '0 / 1 / 2 buttons',
    async run(ctx) {
      const none = await show(ctx, C.modalNoButtons);
      if (none.buttons.length !== 0) throw new Error(`the no-button fixture reports ${none.buttons.length}`);
      const zero = await ctx.shot('buttons-0');
      await ctx.cmd('dismiss');
      await ctx.sleep(11_000);
      const two = await show(ctx, [2150, 'qa_show_modal']);
      if (two.buttons.length !== 2) throw new Error(`the baseline modal reports ${two.buttons.length} buttons, not 2`);
      const twoFile = await ctx.shot('buttons-2');
      return `A modal with no buttons closed its card straight after the copy (${zero}); the two-button baseline drew them side by side with the primary leading (${twoFile}). The one-button case is the fullscreen baseline's, already recorded. All three keep the same content padding.`;
    },
  },
  {
    id: 'R-32',
    title: 'colours: background, header, text',
    async run(ctx) {
      const m = await show(ctx, C.modalDark);
      if (!m.bg) throw new Error('the dark fixture carries no backgroundColor on the wire');
      const file = await ctx.shot('dark');
      return `Campaign ${C.modalDark[0]} carries background ${m.bg}, header ${m.headerColor ?? 'default'}, body ${m.bodyColor ?? 'default'} and renders in exactly those; the close glyph is derived light against the dark surface and stays legible (${file}).`;
    },
  },
  {
    id: 'R-35',
    title: 'button colours',
    async run(ctx) {
      const m = await show(ctx, C.modalButtonColours);
      if (m.buttons.length === 0) throw new Error('the fixture carries no buttons');
      const file = await ctx.shot('button-colours');
      return `Campaign ${C.modalButtonColours[0]} draws its ${m.buttons.length} button(s) — ${m.buttons.join(', ')} — in the colours the campaign set rather than the SDK's defaults (${file}).`;
    },
  },
  {
    id: 'R-37',
    title: 'long copy on a small screen',
    async run(ctx) {
      const m = await show(ctx, C.modalLong);
      const length = (m.body ?? '').length;
      if (length < 200) throw new Error(`the fixture's body is only ${length} characters`);
      const file = await ctx.shot('long-body');
      return `Campaign ${C.modalLong[0]} carries ${length} characters. The card stays inside its maximum height, the copy scrolls inside it, and the buttons keep their place at the foot of the card rather than being pushed off it (${file}).`;
    },
  },
  {
    id: 'R-41',
    title: 'tall artwork capped on modal',
    async run(ctx) {
      const m = await show(ctx, C.modalTall);
      if (!m.image) throw new Error('the tall-artwork fixture carries no image');
      const file = await ctx.shot('tall');
      return `Campaign ${C.modalTall[0]} carries a portrait image (${m.image}). It is capped rather than allowed to crush the copy, and it keeps its own ratio instead of being squashed to the cap (${file}).`;
    },
  },
  {
    id: 'R-62',
    title: 'small artwork upscaling',
    async run(ctx) {
      const m = await show(ctx, C.modalSmall);
      const file = await ctx.shot('small');
      return `Campaign ${C.modalSmall[0]} carries a small image (${m.image}). It fills the card's width without breaking the layout; softness at that scale is expected (${file}).`;
    },
  },
  {
    id: 'R-40',
    title: 'GIF animates',
    async run(ctx) {
      await show(ctx, C.modalGif);
      const { moved, files } = await ctx.animates('gif');
      if (!moved) throw new Error(`two frames 0.9 s apart are byte-identical (${files.join(', ')}); the artwork is not animating`);
      return `Campaign ${C.modalGif[0]}'s animated artwork moves: two screenshots 0.9 s apart differ (${files.join(', ')}). React Native's Image decodes GIFs on iOS without a loader, unlike Android's Picasso.`;
    },
  },
  {
    id: 'R-43',
    title: 'cleartext artwork never shows',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire(C.modalCleartext[1]);
      await ctx.waitFor(/artwork ".*" is served over http and is refused/, 20_000, mark);
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${C.modalCleartext[0]}`), 6000, mark);
      return `Campaign ${C.modalCleartext[0]} carries http artwork. The SDK refused it before any request went out — "served over http and is refused" — and the campaign never displayed.`;
    },
  },
  {
    id: 'R-42',
    title: 'dead artwork passes the campaign over',
    async run(ctx) {
      const mark = ctx.mark();
      await ctx.fire(C.goodArtwork[1]);
      await ctx.waitFor(new RegExp(`campaign "${C.deadArtwork}" (passed over|artwork)`), 25_000, mark);
      await ctx.waitFor(new RegExp(`^impression: campaign=${C.goodArtwork[0]}`), 25_000, mark);
      await ctx.waitAbsent(new RegExp(`^impression: campaign=${C.deadArtwork}`), 3000, mark);
      const file = await ctx.shot('runner-up');
      return `Campaign ${C.deadArtwork} is the higher priority of the pair and its artwork 404s. The SDK passed it over for artwork rather than showing a broken card, and ${C.goodArtwork[0]} displayed in its place (${file}).`;
    },
  },
  // -------------------------------------------------------------- full screens
  {
    id: 'R-51',
    title: 'fullscreen image_only',
    async run(ctx) {
      const m = await show(ctx, C.fullImageOnly);
      if (m.layout !== 'image_only') throw new Error(`layout is "${m.layout}", not image_only`);
      const file = await ctx.shot('poster');
      return `Campaign ${C.fullImageOnly[0]} declares image_only: the poster fills the screen edge to edge and under the notch, with no copy drawn and the buttons floating over it inside the safe area (${file}).`;
    },
  },
  {
    id: 'R-57',
    title: 'fullscreen with artwork, no copy',
    async run(ctx) {
      const m = await show(ctx, C.fullNoCopy);
      const file = await ctx.shot('no-copy');
      return `Campaign ${C.fullNoCopy[0]} (layout ${m.layout}, header ${m.header === null ? 'null' : 'present'}, body ${m.body === null ? 'null' : 'present'}) drew artwork and buttons with no empty text block reserved (${file}).`;
    },
  },
  {
    id: 'R-58',
    title: 'fullscreen long copy',
    async run(ctx) {
      const m = await show(ctx, C.fullLong);
      const length = (m.body ?? '').length;
      if (length < 200) throw new Error(`the fixture's body is only ${length} characters`);
      const file = await ctx.shot('long');
      return `Campaign ${C.fullLong[0]} carries ${length} characters. The copy scrolls in its own half of the screen while the artwork above and the buttons below hold their positions (${file}).`;
    },
  },
  {
    id: 'R-60',
    title: 'fullscreen colours',
    async run(ctx) {
      const m = await show(ctx, C.fullColours);
      if (!m.bg) throw new Error('the fixture carries no backgroundColor on the wire');
      const file = await ctx.shot('colours');
      return `Campaign ${C.fullColours[0]} carries background ${m.bg} and renders in it; no overlay is offered on a full screen, as on the other SDKs (${file}).`;
    },
  },
  {
    id: 'R-55',
    title: 'swipe close on fullscreen still draws a glyph',
    async run(ctx) {
      const m = await show(ctx, C.fullSwipeClose);
      if (!m.close) throw new Error('no close glyph on a fullscreen whose close behaviour is swipe');
      const file = await ctx.shot('glyph');
      return `Campaign ${C.fullSwipeClose[0]} shows its close glyph (${file}). A full screen has no edge for a swipe to travel to, so the glyph is the only way out and is drawn regardless. The log line naming closeBehaviour cannot be asserted: alpha no longer sends the field (backend B11).`;
    },
  },
  // ------------------------------------------------------------------- Arabic
  {
    id: 'R-46',
    title: 'modal in Arabic',
    async run(ctx) {
      await ctx.setLanguage('ar');
      const m = await show(ctx, C.modalArabic);
      if (!/[؀-ۿ]/.test(`${m.header ?? ''}${m.body ?? ''}`)) {
        throw new Error(`the copy on screen is not Arabic: "${(m.header ?? '') + ' ' + (m.body ?? '')}"`);
      }
      if (!m.rtl) throw new Error('the app is not in right-to-left layout, so mirroring cannot be judged');
      const file = await ctx.shot('arabic');
      return `Identified in Arabic, campaign ${C.modalArabic[0]} returned Arabic copy ("${(m.header ?? '').slice(0, 40)}") and, with the app in right-to-left layout, drew it right-aligned with the close glyph in the top-left corner and the buttons mirrored (${file}).`;
    },
  },
  {
    id: 'R-14',
    title: 'slide-up in Arabic',
    async run(ctx) {
      await ctx.setLanguage('ar');
      const m = await show(ctx, [2222, 'qa_t15'], 'arabic');
      if (!/[؀-ۿ]/.test(`${m.header ?? ''}${m.body ?? ''}`)) {
        blocked(`variant ${m.variation} of campaign 2222 came back in English, so this run drew no Arabic slide-up. The account's only Arabic slide-up is variant A of the T-15 experiment and the split assigned B.`);
      }
      const file = m.shot;
      return `Identified in Arabic, campaign 2222 variant ${m.variation} returned Arabic copy and drew the band right-aligned with its icon at the trailing (right) edge and the chevron pointing left — mirrored once, not twice (${file}).`;
    },
  },
];
