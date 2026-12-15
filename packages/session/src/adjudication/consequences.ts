import type { GameEvent, Holder } from '@btb/protocol';
import {
  attitudeRank,
  maxAttitudeSteps,
  type CampaignSettings,
  type Consequence,
  type IntentType,
} from '@btb/rules';
import type { PendingEvent } from '../handlers/types';
import { concealedDoorOf, newlyVisibleFromParty, regionIdsOf } from '../knowledge';
import { applyEvent } from '../reducers';
import { holderKey, knowledgeOf, type SessionState } from '../state';
import { findGameMaster, type SessionWorld } from '../world';

export interface NotApplied {
  readonly consequence: Consequence;
  readonly reason: string;
}

export interface ConsequenceOutcome {
  readonly events: PendingEvent[];
  readonly notApplied: NotApplied[];
  /** State with the applied events, for anything the same batch does next. */
  readonly state: SessionState;
}

/**
 * Whether the engine allows this consequence at all, before bounds committed with a check: the
 * category must be one the selected GM may use, and attitude changes are limited by rules
 * leniency (provenance `campaign`). A ruling breaking these is rejected whole.
 */
export function engineLimitProblem(
  world: SessionWorld,
  state: SessionState,
  settings: CampaignSettings,
  consequence: Consequence,
): string | undefined {
  const gm = findGameMaster(world, state.gameMasterId);
  if (!gm?.allowedRulingCategories.includes(consequence.category)) {
    return `This GM may not use ${consequence.category} rulings.`;
  }
  if (consequence.category === 'environment') {
    const object = world.adventure.objects.find((o) => o.id === consequence.objectId);
    if (object?.fixed)
      return `The ${object.name.toLowerCase()} is fixed scenery: rulings never change it.`;
  }
  if (consequence.category === 'npc-attitude') {
    const current = state.creatures[consequence.npcId]?.attitude;
    if (
      current !== undefined &&
      Math.abs(attitudeRank(consequence.attitude) - attitudeRank(current)) >
        maxAttitudeSteps(settings.rulesLeniency)
    ) {
      return 'That attitude change is larger than the campaign allows in one ruling.';
    }
  }
  return undefined;
}

/**
 * Limits that follow from what the player is doing (provenance `implementation`): a search finds
 * things and never changes an object's state, so looking around cannot break scenery.
 */
export function intentLimitProblem(
  intentType: IntentType,
  item: { readonly category: string },
): string | undefined {
  if (intentType === 'search' && item.category === 'environment') {
    return 'A search finds things; it never changes an object. Use a discovery or a fact instead.';
  }
  return undefined;
}

/** Why a consequence cannot apply to the world as it is now, if it cannot. */
export function applicabilityProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
  targetIds: readonly string[] = [],
): string | undefined {
  const actor = state.creatures[actorId];
  if (!actor) return 'The actor is gone.';
  const here = (id: string): boolean => state.creatures[id]?.locationId === actor.locationId;
  switch (consequence.category) {
    case 'npc-attitude': {
      const npc = state.creatures[consequence.npcId];
      if (!npc || npc.attitude === undefined) return 'Not an NPC.';
      if (!here(npc.entityId)) return 'The NPC is not here.';
      if (npc.attitude === consequence.attitude) return 'No change.';
      return undefined;
    }
    case 'discovery': {
      const secret = world.adventure.secrets.find(
        (candidate) => candidate.id === consequence.secretId,
      );
      if (!secret) return 'Unknown secret.';
      if (secret.locationId !== actor.locationId) return 'The secret is elsewhere.';
      const holder = discoveryHolder(secret.kind, consequence.knownBy, actorId);
      if (knowledgeOf(state, holderKey(holder)).discoveredSecrets.includes(secret.id)) {
        return 'Already known.';
      }
      const actorRegions = new Set(regionIdsOf(world, actor));
      const searchable = secret.discoverableFrom.some((id) => actorRegions.has(id));
      // An NPC can tell what they know, but only one the action is aimed at.
      const toldBy = world.adventure.placements.some(
        (placement) =>
          placement.npc?.knows.includes(secret.id) &&
          targetIds.includes(placement.entityId) &&
          here(placement.entityId) &&
          !state.creatures[placement.entityId]!.effects.includes('knocked-out'),
      );
      return searchable || toldBy ? undefined : 'Nothing here could reveal that.';
    }
    case 'environment': {
      const object = world.adventure.objects.find(
        (candidate) => candidate.id === consequence.objectId,
      );
      const record = state.objects[consequence.objectId];
      if (!object || !record) return 'Unknown object.';
      if (object.locationId !== actor.locationId) return 'The object is elsewhere.';
      if (record.state === consequence.state) return 'No change.';
      return undefined;
    }
    case 'temporary-effect': {
      const target = state.creatures[consequence.targetId];
      if (!target || !here(target.entityId)) return 'The target is not here.';
      if (target.effects.includes(consequence.effect) === consequence.apply) return 'No change.';
      return undefined;
    }
    case 'rename-entity':
      return here(consequence.entityId) ? undefined : 'The creature is not here.';
    default: {
      const unknown = consequence.subjectIds.find(
        (id) => !state.creatures[id] && !state.objects[id],
      );
      return unknown ? `Unknown subject ${unknown}.` : undefined;
    }
  }
}

function discoveryHolder(
  kind: 'secret-door' | 'lore',
  knownBy: 'party' | 'actor',
  actorId: string,
): Holder {
  // A door is a physical fact of the shared map: the whole party learns it.
  return kind === 'secret-door' || knownBy === 'party'
    ? { kind: 'party' }
    : { kind: 'character', characterId: actorId };
}

/** The events that apply one consequence to the current state. */
function eventsFor(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
): PendingEvent[] {
  switch (consequence.category) {
    case 'npc-attitude':
      return [
        {
          type: 'NpcAttitudeChanged',
          payload: {
            entityId: consequence.npcId,
            from: state.creatures[consequence.npcId]!.attitude!,
            to: consequence.attitude,
          },
          audience: { kind: 'party' },
        },
      ];
    case 'discovery': {
      const secret = world.adventure.secrets.find(
        (candidate) => candidate.id === consequence.secretId,
      )!;
      const holder = discoveryHolder(secret.kind, consequence.knownBy, actorId);
      return [
        {
          type: 'SecretDiscovered',
          payload: {
            secretId: secret.id,
            name: secret.name,
            clue: secret.clue,
            locationId: secret.locationId,
            holder,
          },
          audience: { kind: 'holders', holders: [holder] },
        },
      ];
    }
    case 'environment': {
      const object = world.adventure.objects.find(
        (candidate) => candidate.id === consequence.objectId,
      )!;
      return [
        {
          type: 'ObjectStateChanged',
          payload: {
            objectId: object.id,
            locationId: object.locationId,
            from: state.objects[object.id]!.state,
            to: consequence.state,
          },
          audience: { kind: 'party' },
        },
      ];
    }
    case 'temporary-effect':
      return [
        {
          type: 'TemporaryEffectChanged',
          payload: {
            entityId: consequence.targetId,
            effect: consequence.effect,
            applied: consequence.apply,
          },
          audience: { kind: 'party' },
        },
      ];
    case 'rename-entity':
      return [
        {
          type: 'EntityRenamed',
          payload: { entityId: consequence.entityId, name: consequence.name },
          audience: { kind: 'party' },
        },
      ];
    default: {
      const holder: Holder =
        consequence.knownBy === 'actor'
          ? { kind: 'character', characterId: actorId }
          : { kind: 'party' };
      return [
        {
          type: 'FactRecorded',
          payload: {
            category: consequence.category,
            subjectIds: [...consequence.subjectIds],
            text: consequence.text,
            holder,
          },
          audience: { kind: 'holders', holders: [holder] },
        },
      ];
    }
  }
}

/** Applies pending events to a scratch copy of state (sequence numbers are provisional). */
export function applyPending(state: SessionState, events: readonly PendingEvent[]): SessionState {
  let next = state;
  for (const pending of events) {
    next = applyEvent(next, {
      seq: next.lastSeq + 1,
      type: pending.type,
      payload: pending.payload,
    } as GameEvent);
  }
  return next;
}

/**
 * Applies consequences one by one against the world as it is now. A consequence that no longer
 * applies is recorded as not applied with its reason (ADR 0016 section 5); the rest apply. Opening
 * a door or a secret door reveals what the party can now see.
 */
export function applyConsequences(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequences: readonly Consequence[],
  targetIds: readonly string[] = [],
): ConsequenceOutcome {
  let scratch = state;
  const events: PendingEvent[] = [];
  const notApplied: NotApplied[] = [];
  for (const consequence of consequences) {
    const problem = applicabilityProblem(world, scratch, actorId, consequence, targetIds);
    if (problem) {
      notApplied.push({ consequence, reason: problem });
      continue;
    }
    const produced = eventsFor(world, scratch, actorId, consequence);
    scratch = applyPending(scratch, produced);
    events.push(...produced);
    if (consequence.category === 'environment' || consequence.category === 'discovery') {
      const revealed = revealedBy(world, scratch, actorId, consequence);
      if (revealed) {
        scratch = applyPending(scratch, [revealed]);
        events.push(revealed);
      }
    }
  }
  return { events, notApplied, state: scratch };
}

function revealedBy(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  consequence: Consequence,
): PendingEvent | undefined {
  const locationId = state.creatures[actorId]!.locationId;
  const ids = new Set(newlyVisibleFromParty(world, state, locationId));
  if (consequence.category === 'discovery') {
    const secret = world.adventure.secrets.find(
      (candidate) => candidate.id === consequence.secretId,
    )!;
    const known = new Set(knowledgeOf(state, 'party').revealedRegions[locationId] ?? []);
    // A secret door with a door object of its own stays shut when found: what lies behind it is
    // revealed when the door opens and the party can see through it (currentMap).
    if (secret.kind === 'secret-door' && !concealedDoorOf(world, secret.id)) {
      for (const id of secret.revealsRegions) if (!known.has(id)) ids.add(id);
    }
  }
  if (ids.size === 0) return undefined;
  return {
    type: 'RegionsRevealed',
    payload: { locationId, regionIds: [...ids].sort(), holder: { kind: 'party' } },
    audience: { kind: 'party' },
  };
}

/** Server-only records of what did not apply, for the record and the narration context. */
export function notAppliedEvents(
  adjudicationId: number,
  notApplied: readonly NotApplied[],
): PendingEvent[] {
  return notApplied.map(({ consequence, reason }) => ({
    type: 'ConsequenceNotApplied',
    payload: { adjudicationId, consequence, reason },
    audience: { kind: 'server' },
  }));
}
