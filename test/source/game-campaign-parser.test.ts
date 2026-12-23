import { parseSyncResponse } from '../../src/source/parser';
import { campaignKeyOf } from '../../src/models/campaign';
import { gameKey, messageKey, parseCampaignKey } from '../../src/models/campaign-key';

const sync = (entries: string) => `{"cooldownSeconds":30,"messages":[${entries}]}`;

/** A game entry shaped exactly as the contract's worked example, meaningless fields included. */
const wheelEntry = `{
  "campaignType": 2, "campaignId": 0, "variationId": 0, "dispatchId": null,
  "name": "Spin the Wheel", "priority": 0, "messageType": 2,
  "trigger": { "type": "session_start", "repeatable": true },
  "content": null, "locale": null, "localeCode": null,
  "expiresAt": null, "isTest": false,
  "gameCampaignId": 9645, "gameCampaignType": "wheel"
}`;

const parse = (entry: string) => parseSyncResponse(sync(entry)).campaigns;

describe('game campaigns', () => {
  it('parses an entry that carries no content of its own', () => {
    const campaigns = parse(wheelEntry);

    expect(campaigns).toHaveLength(1);
    const widget = campaigns[0]!.message.widget!;
    expect(widget.gameCampaignId).toBe(9645);
    expect(widget.gameCampaignType).toBe('wheel');
  });

  it('is identified by its game id, never by campaignId 0', () => {
    expect(campaignKeyOf(parse(wheelEntry)[0]!)).toBe(gameKey(9645));
  });

  it('opens on a website whatever its messageType, since the widget draws it', () => {
    expect(parseSyncResponse(sync(wheelEntry.replace('"messageType": 2', '"messageType": 3')), 'web').campaigns).toHaveLength(1);
  });

  it('skips an unknown campaignType rather than coercing it', () => {
    expect(parse(wheelEntry.replace('"campaignType": 2', '"campaignType": 7'))).toHaveLength(0);
  });

  it('skips an unrecognised gameCampaignType', () => {
    expect(parse(wheelEntry.replace('"gameCampaignType": "wheel"', '"gameCampaignType": "roulette"'))).toHaveLength(0);
  });

  it('skips a game entry with no gameCampaignId', () => {
    expect(parse(wheelEntry.replace('"gameCampaignId": 9645,', ''))).toHaveLength(0);
  });

  it('still drops a message with null content', () => {
    // The exemption is keyed off campaignType, not off the fields being absent, so a malformed
    // message keeps failing for the right reason.
    const entry = wheelEntry
      .replace('"campaignType": 2', '"campaignType": 1')
      .replace('"campaignId": 0', '"campaignId": 2215');
    expect(parse(entry)).toHaveLength(0);
  });

  it('skips a screen-triggered entry, which is a mobile concept', () => {
    const entry = wheelEntry.replace(
      '"trigger": { "type": "session_start", "repeatable": true }',
      '"trigger": { "type": "screen", "name": "cart", "repeatable": true }',
    );
    expect(parse(entry)).toHaveLength(0);
  });

  it('reads an ordinary message alongside the new fork', () => {
    const message = `{
      "campaignType": 1, "campaignId": 2215, "variationId": 206, "dispatchId": "d-1",
      "name": "Welcome", "priority": 100, "messageType": 2,
      "trigger": { "type": "session_start", "repeatable": false },
      "content": { "colors": { "background": "#FFFFFF" } },
      "locale": { "header": "Welcome back!" }, "localeCode": "en"
    }`;
    const campaigns = parse(message);

    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]!.message.widget).toBeNull();
    expect(campaigns[0]!.message.header).toBe('Welcome back!');
    expect(campaignKeyOf(campaigns[0]!)).toBe(messageKey(2215));
  });

  it('reads an entry with no campaignType as a message', () => {
    // Older payloads, and anything sent before the field is universal. Defaulting to the kind that
    // has always existed is safe; defaulting to a game would try to open a campaign that is absent.
    const legacy = `{
      "campaignId": 2215, "messageType": 2,
      "trigger": { "type": "session_start", "repeatable": false },
      "content": {}, "locale": { "header": "Hello" }, "localeCode": "en"
    }`;
    const campaigns = parse(legacy);
    expect(campaigns).toHaveLength(1);
    expect(campaigns[0]!.message.widget).toBeNull();
  });

  it('reads the delay in seconds, capped', () => {
    expect(parse(wheelEntry.replace('"isTest": false', '"isTest": false, "delay": 3'))[0]!.message.widget!.delayMs).toBe(3000);
    expect(parse(wheelEntry.replace('"isTest": false', '"isTest": false, "delay": 9999'))[0]!.message.widget!.delayMs).toBe(60_000);
    expect(parse(wheelEntry)[0]!.message.widget!.delayMs).toBeNull();
  });
});

describe('campaign identity', () => {
  it('does not collide a game and a message that share a number', () => {
    expect(gameKey(2215)).not.toBe(messageKey(2215));
  });

  it('reads a bare number from an older history as a message campaign', () => {
    // Every history written before games existed looks like this. Without it, an update loses the
    // display history and every once-ever campaign shows again.
    expect(parseCampaignKey('2215')).toBe(messageKey(2215));
  });

  it('reads both storage forms, and rejects anything else', () => {
    expect(parseCampaignKey('game:9645')).toBe(gameKey(9645));
    expect(parseCampaignKey('message:1')).toBe(messageKey(1));
    expect(parseCampaignKey('challenge:1')).toBeNull();
    expect(parseCampaignKey('game:abc')).toBeNull();
    expect(parseCampaignKey('')).toBeNull();
  });
});
