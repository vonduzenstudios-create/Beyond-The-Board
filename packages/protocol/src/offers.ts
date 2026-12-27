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
  if (
    /\b(?:prices?|costs?|how much|pay(?! attention)(?:ments?|ing)?|paid|earn|owe|owed|fees?|rewards?|wages?|bonus|discount|haggl\w*|bargain|settle|counteroffer|coins?|gold|silver|copper|electrum|platinum|[gcsep]p|(?:your|that|the) offer|what (?:can|will|would) you offer)\b|\d(?:[gcsep]p)\b/i.test(
      body,
    )
  )
    return true;
  return (
    body.includes(followUpBody(quote.label, name)) &&
    /\b(?:accept|decline|refuse|offer|buy|sell|charge|rates?|afford|worth|less|more|instead|deal|terms|each|total)\b|\d/i.test(
      body,
    )
  );
}
