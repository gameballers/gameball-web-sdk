import { gameKey, messageKey, type CampaignKey } from './campaign-key';
import type { InAppMessage } from './message';
import type { MessageTrigger } from './trigger';

/** A message plus the conditions under which it displays. Internal. */
export interface Campaign {
  campaignId: number;
  variationId: number | null;
  /** Opaque, echoed verbatim on telemetry. */
  dispatchId: string | null;
  name: string | null;
  trigger: MessageTrigger;
  /** Higher wins. */
  priority: number;
  message: InAppMessage;
  /** Epoch ms; null = no expiry. */
  expiresAt: number | null;
  /** Dashboard test send: displays normally, reports no telemetry. */
  isTest: boolean;
  repeatable: boolean;
  /** When repeatable, minimum gap since this campaign's own last display. */
  minIntervalMs: number | null;
}

/**
 * How this campaign is identified in display history.
 *
 * A game entry's `campaignId` is always 0, so its identity is the id of the game it opens.
 * Challenge ids and message campaign ids are separate sequences that overlap numerically.
 */
export function campaignKeyOf(campaign: Campaign): CampaignKey {
  const widget = campaign.message.widget;
  return widget ? gameKey(widget.gameCampaignId) : messageKey(campaign.campaignId);
}

export function hasExpiredAt(campaign: Campaign, nowMs: number): boolean {
  return campaign.expiresAt !== null && nowMs >= campaign.expiresAt;
}

export function campaignLabel(campaign: Campaign): string {
  // A game's campaignId is always 0, so labelling it by that number would make every log line about
  // every game read "campaign 0". Its key names the game it opens.
  const id = campaign.message.widget ? campaignKeyOf(campaign) : `${campaign.campaignId}`;
  return campaign.name === null ? id : `${id} (${campaign.name})`;
}
