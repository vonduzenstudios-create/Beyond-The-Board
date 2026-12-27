import { withoutStalePossessions } from './possession-prose';
import {
  disguiseHolds,
  interactionSucceeded,
  isCreatureVisibleToParty,
  publiclyVisibleTo,
  proseUnmasks,
  regionIdsOf,
  type AdjudicationRecord,
  type SessionWorld,
  type SessionState,
} from '@btb/session';

// Highlight only a successful, publicly narrated exchange with this pair.
// A prior suggestion (including a model's prose) cannot establish a result.
// The history says what happened then, not which hidden state is current.
export function witnessedConversation(
  world: SessionWorld,
  state: SessionState,
  current: AdjudicationRecord,
) {
  const listener = current.targetIds[0];
  if (
    current.intentType !== 'talk' ||
    current.targetIds.length !== 1 ||
    !listener ||
    disguiseHolds(world, state, listener, ['party'])
  )
    return;
  for (let i = state.chronicle.length - 1; i >= 0; i--) {
    const entry = state.chronicle[i]!;
    const speech = entry.conversation;
    if (
      entry.holder.kind !== 'party' ||
      !speech ||
      speech.listenerId !== listener ||
      speech.actorId !== current.actorId ||
      entry.adjudicationId === current.id
    )
      continue;
    const record = state.adjudications[entry.adjudicationId];
    if (!record?.interactionId) continue;
    const action = world.adventure.interactions.find((a) => a.id === record.interactionId);
    // Directions or testimony from this NPC do not supersede a bargain.
    if (!action || !action.success.some((effect) => effect.category === 'set-state')) continue;
    if (
      record.actorId !== current.actorId ||
      record.targetIds.length !== 1 ||
      record.targetIds[0] !== listener ||
      record.text !== speech.said ||
      record.intentType !== 'talk' ||
      record.status !== 'resolved' ||
      record.confidedTo?.length ||
      !interactionSucceeded(state, record.interactionId)
    )
      return;
    if (!('npc' in action.on) || action.on.npc !== listener || action.purpose !== 'converse')
      return;
    const result = action.text.success;
    if (!result) return;
    if (action.resolution === 'no-roll') {
      if (
        record.terminal?.reason !== 'no-roll' ||
        record.check ||
        record.roll ||
        !entry.text.startsWith(result)
      )
        return;
    } else {
      // A checked result can be paraphrased. Require the exact successful
      // committed roll for this record (ADR 0024), not just an interaction
      // that succeeded at some other time. Never replay bluff intentions.
      if (
        action.resolution.check.skill !== 'persuasion' ||
        record.terminal?.reason !== 'committed-outcome' ||
        record.check?.interpretation !== 'committed' ||
        record.check.skill !== 'persuasion' ||
        record.check.purpose !== 'converse' ||
        !record.roll?.success
      )
        return;
    }
    if (
      withoutStalePossessions(world, state, result) !== result ||
      proseUnmasks(world, state, result, ['party']) ||
      proseUnmasks(world, state, speech.said, ['party'])
    )
      return;
    return { said: speech.said, result };
  }
  return undefined;
}

/** The last directly observed physical result, never a player claim or
 * model paraphrase. Keep only the public authored text. A later interaction,
 * a move or a changed effect closes the opportunity for an immediate recap. */
export function lastPublicAction(
  world: SessionWorld,
  state: SessionState,
  current: AdjudicationRecord,
) {
  const actor = state.creatures[current.actorId];
  if (
    !actor ||
    state.encounter ||
    current.targetIds.length > 1 ||
    current.interactionId ||
    current.check ||
    current.clarification
  )
    return;
  const id = current.targetIds[0];
  const witness = id ? state.creatures[id] : undefined;
  const regions = regionIdsOf(world, actor);
  if (
    id &&
    (!witness ||
      current.intentType !== 'talk' ||
      !isCreatureVisibleToParty(world, state, witness) ||
      !regionIdsOf(world, witness).some((r) => regions.includes(r)) ||
      !publiclyVisibleTo(world, state, witness, actor))
  )
    return;
  for (let i = state.chronicle.length - 1; i >= 0; i--) {
    const entry = state.chronicle[i]!;
    if (entry.adjudicationId === current.id) continue;
    const prior = state.adjudications[entry.adjudicationId];
    if (
      !prior ||
      entry.holder.kind !== 'party' ||
      prior.actorId !== current.actorId ||
      prior.confidedTo.length
    )
      return;
    if (!prior.interactionId) {
      if (prior.intentType === 'talk' && prior.status === 'resolved' && !prior.check) continue;
      return;
    }
    if (
      prior.interactionResult !== 'success' ||
      prior.status !== 'resolved' ||
      prior.basis?.entities[actor.entityId] !== actor.rev ||
      (witness &&
        (prior.basis.entities[witness.entityId] !== witness.rev ||
          // Sight now is insufficient if an intervening change, such as a door
          // opening, could have made a previously hidden action visible.
          Object.entries(prior.basis.entities).some(
            ([key, rev]) => (state.creatures[key]?.rev ?? state.objects[key]?.rev) !== rev,
          )))
    )
      return;
    const action = world.adventure.interactions.find((x) => x.id === prior.interactionId);
    if (
      !action ||
      'npc' in action.on ||
      !action.success.length ||
      !action.success.every((effect) => {
        if (effect.category !== 'set-state') return false;
        const earlier = prior.basis?.state?.[effect.id],
          now = state.adventureState[effect.id];
        return earlier !== undefined && now?.value === effect.value && now.rev === earlier + 1;
      })
    )
      return;
    const result = action.text.success;
    if (
      !result ||
      withoutStalePossessions(world, state, result) !== result ||
      proseUnmasks(world, state, result, ['party'])
    )
      return;
    return result;
  }
  return;
}
