import { COIN_DENOMINATIONS, exactCoins, formatCost } from '@btb/rules';
import { ContentIdSchema, followUpBody } from '@btb/core';
import { z } from 'zod';

const kind = z.enum(['goods', 'service', 'reward']);
const phase = z.enum(['firm', 'improved', 'accepted', 'settled']);
const description = {
  label: z.string().min(1).max(60),
  terms: z.string().min(1).max(240),
  kind,
  unit: z.enum(COIN_DENOMINATIONS),
  amountCp: z.number().int().min(0).max(2_000_000_000),
};

/** Server journal entry. Never send author configuration, keys or check limits to the client. */
export const OfferRecordSchema = z.strictObject({
  ...description,
  offerId: ContentIdSchema,
  npcId: ContentIdSchema,
  characterId: ContentIdSchema.optional(),
  status: phase,
});
export type OfferRecord = z.infer<typeof OfferRecordSchema>;

/** Public terms for the current customer, only while the speaker is accessible. */
export const OfferViewSchema = z.strictObject({
  ...description,
  npcId: ContentIdSchema,
  actorId: ContentIdSchema,
  scope: z.enum(['party', 'character']),
  status: z.union([phase, z.literal('open')]),
  canHaggle: z.boolean(),
  canSettle: z.boolean(),
});
export type OfferView = z.infer<typeof OfferViewSchema>;
export type OfferAction = 'accept' | 'haggle' | 'settle';
export function offerPrice(quote: Pick<OfferView, 'amountCp' | 'unit'>) {
  const n = exactCoins(quote.amountCp, quote.unit);
  return n === undefined ? formatCost(quote.amountCp) : n + ' ' + quote.unit.toUpperCase();
}

/** Buttons and explicit chat declarations have the same meaning. A question mark,
 * counteroffer or extra clause never matches a transaction. */
export function offerActionText(quote: OfferView, action: OfferAction) {
  return action === 'haggle'
    ? 'I haggle over ' + quote.label + '.'
    : 'I ' + action + ' ' + quote.label + ' at ' + offerPrice(quote) + '.';
}
export function matchOfferAction(
  quote: OfferView,
  text: string,
  name: string,
): OfferAction | undefined {
  const normalize = (line: string) => followUpBody(line, name).replace(/\.$/, '');
  const body = normalize(text);
  return (['haggle', 'accept', 'settle'] as const).find(
    (action) =>
      body === normalize(offerActionText(quote, action)) ||
      (action !== 'haggle' && body === normalize('I ' + action + ' ' + quote.label)),
  );
}
/** Share the listener cue between chat routing and the session. Mentioning an item
 * while doing something else ("I raise my shield") is not a price enquiry. */
export function discussesOffer(quote: OfferView, text: string, name: string) {
  const body = followUpBody(text, name);
  const named = body.includes(followUpBody(quote.label, name));
  if (
    named &&
    /\b(?:accept|decline|refuse|offer|buy|sell|charge|rates?|afford|worth|less|more|instead|deal|terms|each|total|pay(?:ment|ing)?|paid|earn|owe|owed|settle|haggle)\b|\d/i.test(
      body,
    )
  )
    return true;
  // An unrelated payment, bribe or gift can have its own authored interaction.
  // Currency alone never selects a listing.
  if (
    /\b(?:your prices?|the price|how much (?:do you (?:charge|pay)|will you pay|does .+ cost|is|for)|what (?:can|will|would|do) you (?:offer|pay|charge)|(?:your|that|the) offer|counteroffer|haggl\w*|discount)\b/.test(
      body,
    )
  )
    return true;
  const enquiry =
    body.endsWith('?') ||
    /^(?:how|what|which|would|could|can|do|did|is|are|tell me|remind me)\b/.test(body);
  return (
    enquiry &&
    (/\b(?:prices?|costs?|how much|pay(?! attention)(?:ments?|ing)?|paid|earn|owe|owed|fees?|rewards?|wages?|bonus|bargain|settle)\b/.test(
      body,
    ) ||
      /^(?:how about|what about|would you (?:take|accept)|could we do)\b.*(?:\d|coins?|gold|silver|copper|electrum|platinum)\b/.test(
        body,
      ))
  );
}
