import type { Interaction, Offer } from '@btb/content';
import { followUpBody } from '@btb/core';
import { discussesOffer, matchOfferAction, type OfferRecord, type OfferView } from '@btb/protocol';
import { COIN_VALUE_CP } from '@btb/rules';
import { shareRoom } from './access';
import { conditionHolds } from './adventure-state';
import { disguiseHolds, shownNameOf } from './disguise';
import { isCreatureVisibleToParty } from './knowledge';
import type { AdjudicationRecord, SessionState } from './state';
import { isConscious } from './vitality';
import type { SessionWorld } from './world';

function available(world: SessionWorld, state: SessionState, actorId: string, listener?: string) {
  const actor = state.creatures[actorId];
  if (
    !world.adventure.offers?.length ||
    state.encounter ||
    !actor ||
    actor.faction !== 'party' ||
    actor.familiarOf ||
    !isConscious(world, actor)
  )
    return [];
  return world.adventure.offers.flatMap((offer) => {
    const npc = state.creatures[offer.npc];
    if (
      (listener && listener !== offer.npc) ||
      !npc ||
      npc.faction !== 'neutral' ||
      !isConscious(world, npc) ||
      !shareRoom(world, state, actorId, offer.npc) ||
      !isCreatureVisibleToParty(world, state, npc) ||
      disguiseHolds(world, state, offer.npc)
    )
      return [];
    const characterId = offer.scope === 'character' ? actorId : undefined;
    const saved = state.offers?.find(
      (r) => r.offerId === offer.id && r.characterId === characterId,
    );
    const status = saved?.status ?? 'open';
    // Acceptance preserves the agreement even when the original listing closes.
    if (
      status !== 'accepted' &&
      status !== 'settled' &&
      offer.availableWhen &&
      !conditionHolds(world, state, offer.availableWhen)
    )
      return [];
    const view: OfferView = {
      npcId: offer.npc,
      actorId,
      scope: offer.scope,
      status,
      label: saved?.label ?? offer.label,
      terms: saved?.terms ?? offer.terms,
      kind: saved?.kind ?? offer.kind,
      unit: saved?.unit ?? offer.unit,
      amountCp: saved?.amountCp ?? offer.amount * COIN_VALUE_CP[offer.unit],
      canHaggle: status === 'open' && !!offer.haggle,
      canSettle:
        status === 'accepted' &&
        (!offer.settleWhen || conditionHolds(world, state, offer.settleWhen)),
    };
    return [{ offer, view }];
  });
}

export function offersFor(world: SessionWorld, state: SessionState, actorId: string) {
  return available(world, state, actorId).map((row) => row.view);
}

interface OfferRequest {
  quotes: OfferView[];
  interaction?: Interaction;
  after?: (result: 'success' | 'failure') => OfferRecord;
}

/** Homebrew percentage, rounded toward the original amount. Never reprice an agreement. */
function negotiated(offer: Offer, price: number) {
  const change = Math.floor((price * (offer.haggle?.maxPercent ?? 0)) / 100);
  return offer.kind === 'reward' ? price + change : price - change;
}

/** Derive the one permissible transaction from the player's own declaration.
 * Neither a model-supplied interaction ID nor dialogue can name a new amount. */
export function offerRequest(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): OfferRequest | undefined {
  if (
    !world.adventure.offers?.length ||
    record.intentType !== 'talk' ||
    record.targetIds.length !== 1 ||
    state.encounter
  )
    return;
  const npcId = record.targetIds[0]!;
  const rows = available(world, state, record.actorId, npcId);
  if (!rows.length) return;
  const name = shownNameOf(world, state, npcId);
  const body = followUpBody(record.text, name);
  const matching = rows.filter(({ view }) => body.includes(followUpBody(view.label, name)));
  if (!rows.some((row) => discussesOffer(row.view, record.text, name))) return;
  const discussion = { quotes: (matching.length ? matching : rows).map((row) => row.view) };
  if (record.clarification) return discussion;
  const exact = matching.flatMap((row) => {
    const action = matchOfferAction(row.view, record.text, name);
    return action ? [{ ...row, action }] : [];
  });
  if (exact.length !== 1) return discussion;
  const { offer, view, action } = exact[0]!;
  if (
    action === 'haggle'
      ? !view.canHaggle
      : action === 'settle'
        ? !view.canSettle
        : view.status === 'accepted' || view.status === 'settled'
  )
    return discussion;
  const interaction: Interaction = {
    id: 'terms-' + action + '-' + view.amountCp + '-' + offer.id,
    on: { npc: npcId },
    purpose: 'converse',
    words: [],
    label:
      (action === 'haggle' ? 'Negotiate ' : action === 'accept' ? 'Accept ' : 'Settle ') +
      view.label,
    resolution:
      action === 'haggle'
        ? { check: { ability: 'charisma', skill: 'persuasion', dc: offer.haggle!.dc } }
        : 'no-roll',
    success: [],
    failure: [],
    text: {},
    provenance: 'homebrew',
  };
  return {
    quotes: [view],
    interaction,
    after: (result) => {
      const improved = action === 'haggle' && result === 'success';
      return {
        offerId: offer.id,
        npcId,
        ...(offer.scope === 'character' ? { characterId: record.actorId } : {}),
        label: view.label,
        terms: view.terms,
        kind: view.kind,
        unit: view.unit,
        amountCp: improved ? negotiated(offer, view.amountCp) : view.amountCp,
        status:
          action === 'accept'
            ? 'accepted'
            : action === 'settle'
              ? 'settled'
              : improved
                ? 'improved'
                : 'firm',
      };
    },
  };
}
