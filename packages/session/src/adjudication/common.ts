import { adventureAt } from '../world';
import type { Basis, Rejection, StageRef } from '@btb/protocol';
import { TERMINAL_STATUSES, type AdjudicationStatus } from '@btb/protocol';
import {
  DEFAULT_CAMPAIGN_SETTINGS,
  resolveCampaignSettings,
  SOCIAL_INTENTS,
  type CampaignSettings,
  type IntentType,
  type Precondition,
} from '@btb/rules';
import type { PendingEvent } from '../handlers/types';
import { stateRev, stateValue } from '../adventure-state';
import { objectCellsNow } from '../access';
import { approachPlan } from '../approach';
import { isConscious } from '../vitality';
import {
  creatureFootprint,
  distanceFeet,
  isCreatureVisibleToParty,
  closedContainerOf,
  departedCarrierOf,
  isObjectVisibleToParty,
  objectConcealed,
  regionIdsOf,
} from '../knowledge';
import {
  presenceKey,
  type AdjudicationRecord,
  type CreatureRecord,
  type SessionState,
} from '../state';
import { findGameMaster, type SessionWorld } from '../world';
import { attitudeRank } from '@btb/rules';

export type Checked<T> = { ok: true; value: T } | { ok: false; rejection: Rejection };

const fail = (code: Rejection['code'], message: string): { ok: false; rejection: Rejection } => ({
  ok: false,
  rejection: { code, message },
});

export function effectiveSettings(world: SessionWorld, state: SessionState): CampaignSettings {
  const gm = findGameMaster(world, state.gameMasterId);
  return resolveCampaignSettings(
    gm?.defaultCampaignSettings ?? DEFAULT_CAMPAIGN_SETTINGS,
    state.campaignOverrides,
  );
}

/** The record an adjudication command names, or why it cannot act on it (ADR 0016 section 13). */
export function findRecord(
  state: SessionState,
  adjudicationId: number,
): Checked<AdjudicationRecord> {
  const record = state.adjudications[String(adjudicationId)];
  if (!record) {
    return adjudicationId <= state.adjudicationWatermark
      ? fail('not-now', 'That adjudication is already over.')
      : fail('unknown-target', 'No such adjudication.');
  }
  return { ok: true, value: record };
}

/** A host can stop a fight even while its adjudication holds attention. */
export function expiredCombatChoice(state: SessionState, record: AdjudicationRecord) {
  if (!record.combatChoice) return false;
  const fight = state.encounter,
    binding = record.combatBinding;
  return (
    !binding ||
    fight?.encounterId !== binding.encounterId ||
    fight.turn?.turnId !== binding.turnId ||
    fight.turn.creatureId !== record.actorId
  );
}

export function isTerminal(record: AdjudicationRecord): boolean {
  return TERMINAL_STATUSES.has(record.status);
}

/**
 * The commit-time check's first step: a GM answer applies only to the current stage and attempt
 * of a live adjudication, after that attempt started. Anything else is late or stray.
 */
export function checkStageRef(
  state: SessionState,
  ref: StageRef,
  statuses: readonly AdjudicationStatus[],
): Checked<AdjudicationRecord> {
  const found = findRecord(state, ref.adjudicationId);
  if (!found.ok) return found;
  const record = found.value;
  if (isTerminal(record)) return fail('not-now', 'That adjudication is already over.');
  if (record.stage !== ref.stage || record.attempt !== ref.attempt || record.basis === null) {
    return fail('not-now', 'That answer is for another stage or attempt.');
  }
  if (!statuses.includes(record.status)) {
    return fail('not-now', `The adjudication is ${record.status}.`);
  }
  return { ok: true, value: record };
}

/** Basis entries whose revision has changed since the attempt read them. */
export function changedSinceBasis(state: SessionState, basis: Basis | null): string[] {
  if (!basis) return [];
  const changed: string[] = [];
  for (const [id, rev] of Object.entries(basis.entities)) {
    const current = state.creatures[id]?.rev ?? state.objects[id]?.rev;
    if (current !== rev) changed.push(id);
  }
  for (const [key, rev] of Object.entries(basis.presence)) {
    if ((state.presence[key] ?? 0) !== rev) changed.push(key);
  }
  for (const [id, rev] of Object.entries(basis.state ?? {})) {
    if (stateRev(state, id) !== rev) changed.push(stateBasisKey(id));
  }
  return changed.sort();
}

/** How a changed declared state value is named among changed basis keys (ADR 0024). */
export function stateBasisKey(id: string): string {
  return `state:${id}`;
}

/** The current revisions of everything an attempt about this adjudication must read. */
export function requiredBasisKeys(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): { entities: string[]; presence: string[] } {
  const entities = new Set([record.actorId, ...record.targetIds]);
  for (const participant of record.participants) entities.add(participant.characterId);
  const actor = state.creatures[record.actorId];
  const presence = actor
    ? regionIdsOf(world, actor).map((regionId) => presenceKey(actor.locationId, regionId))
    : [];
  return { entities: [...entities], presence };
}

/** The first precondition that does not hold, if any. Pure: reads state and content only. */
export function failingPrecondition(
  world: SessionWorld,
  state: SessionState,
  preconditions: readonly Precondition[],
): Precondition | undefined {
  return preconditions.find((precondition) => !holds(world, state, precondition));
}

/** Where a creature or an object is now: a carried object is where its carrier is (R8 fixes). */
function cellsOf(world: SessionWorld, state: SessionState, id: string) {
  const creature = state.creatures[id];
  if (creature)
    return { locationId: creature.locationId, cells: creatureFootprint(world, creature) };
  const object = world.adventure.objects.find((candidate) => candidate.id === id);
  if (object) return objectCellsNow(world, state, object);
  return undefined;
}

export function holds(
  world: SessionWorld,
  state: SessionState,
  precondition: Precondition,
): boolean {
  switch (precondition.kind) {
    case 'present':
      return state.creatures[precondition.entityId]?.locationId === precondition.locationId;
    case 'conscious': {
      // Knocked out, or at 0 Hit Points (ADR 0035): one policy for every ruling.
      const creature = state.creatures[precondition.entityId];
      return creature !== undefined && isConscious(world, creature);
    }
    case 'not-effect': {
      const creature = state.creatures[precondition.entityId];
      return creature !== undefined && !creature.effects.includes(precondition.effect);
    }
    case 'within-range': {
      const a = cellsOf(world, state, precondition.a);
      const b = cellsOf(world, state, precondition.b);
      if (!a || !b || a.locationId !== b.locationId) return false;
      return distanceFeet(a.cells, b.cells) <= precondition.feet;
    }
    case 'attitude-at-least': {
      const attitude = state.creatures[precondition.npcId]?.attitude;
      return (
        attitude !== undefined && attitudeRank(attitude) >= attitudeRank(precondition.attitude)
      );
    }
    case 'object-state': {
      const object = state.objects[precondition.objectId];
      return object !== undefined && precondition.states.includes(object.state);
    }
    case 'state-is': {
      const value = stateValue(world, state, precondition.id);
      return value !== undefined && precondition.values.includes(value);
    }
  }
}

/** Earshot for talking (`implementation`, ADR 0016). Reach for handling is `access.ts`. */
export const SOCIAL_RANGE_FEET = 60;
export const ASSIST_RANGE_FEET = 30;

/**
 * The engine's preconditions for an intent: the actor is here and conscious, and each target is
 * in the same location (creatures conscious and within earshot for social intents; objects within
 * reach, or a walk away in the actor's room, for `interact`). Checked when declared and again at every GM answer.
 */
export function enginePreconditions(
  world: SessionWorld,
  actor: CreatureRecord,
  intentType: IntentType,
  targetIds: readonly string[],
  state: SessionState,
): Checked<Precondition[]> {
  const preconditions: Precondition[] = [
    { kind: 'present', entityId: actor.entityId, locationId: actor.locationId },
    { kind: 'conscious', entityId: actor.entityId },
  ];
  for (const targetId of targetIds) {
    if (targetId === actor.entityId)
      return fail('unknown-target', 'Choose someone or something else.');
    const creature = state.creatures[targetId];
    const object = adventureAt(world, actor.locationId).objects.find(
      (candidate) => candidate.id === targetId,
    );
    // Only an object the party can see can be picked (task #86): anything else is refused exactly
    // as an id that does not exist, so a hidden thing's id is never confirmed. (Creatures keep
    // their own rules: a voice may be called to someone heard but not seen.)
    if (object && !targetVisible(world, state, targetId, actor.locationId)) {
      return fail('unknown-target', `Nothing called "${targetId}" is here.`);
    }
    if (creature) {
      preconditions.push({ kind: 'present', entityId: targetId, locationId: actor.locationId });
      if (SOCIAL_INTENTS.has(intentType)) {
        preconditions.push({ kind: 'conscious', entityId: targetId });
        preconditions.push({
          kind: 'within-range',
          a: actor.entityId,
          b: targetId,
          feet: SOCIAL_RANGE_FEET,
        });
      }
    } else if (object) {
      if (objectCellsNow(world, state, object).locationId !== actor.locationId) {
        return fail('unknown-target', 'That is not here.');
      }
      if (intentType === 'interact') {
        // Within reach, or a walk away inside the actor's room (task #86): the session walks the
        // actor up to it when the action handles it. Not a straight line through walls: access as
        // the map is now (ADR 0023), the same answer the consequence check gives.
        // A door worked by a control is handled at the control when the door itself is out of
        // reach: which one the action uses is the GM's ruling, checked again on its answer.
        const approach = approachPlan(world, state, actor.entityId, object);
        const control =
          !approach.ok && object.mechanism?.at !== undefined
            ? approachPlan(world, state, actor.entityId, object, true)
            : undefined;
        if (!approach.ok && !control?.ok) return fail('precondition-failed', approach.problem);
      }
    } else {
      return fail('unknown-target', `Nothing called "${targetId}" is here.`);
    }
  }
  return { ok: true, value: preconditions };
}

/**
 * Whether the party can see this creature or object now: the same rule the player view uses
 * (`projection.ts`), so nothing a player cannot see is selectable. A party member always is.
 */
export function targetVisible(
  world: SessionWorld,
  state: SessionState,
  id: string,
  locationId?: string,
): boolean {
  const creature = state.creatures[id];
  if (creature)
    return creature.faction === 'party' || isCreatureVisibleToParty(world, state, creature);
  const object = (locationId ? adventureAt(world, locationId) : world.adventure).objects.find(
    (candidate) => candidate.id === id,
  );
  if (!object) return false;
  const carrier = state.objects[id]?.carriedBy;
  if (carrier) {
    const holder = state.creatures[carrier];
    return (
      holder !== undefined &&
      (holder.faction === 'party' || isCreatureVisibleToParty(world, state, holder))
    );
  }
  if (isObjectVisibleToParty(world, state, object)) return true;
  // Seeing the lid alone grants no knowledge of its contents.
  const container = closedContainerOf(world, state, object);
  return (
    container !== undefined &&
    state.objects[container.id]?.seenContents?.includes(id) === true &&
    !objectConcealed(world, state, object) &&
    departedCarrierOf(state, object.id) === undefined &&
    isObjectVisibleToParty(world, state, container)
  );
}

/** A message explaining a failed precondition in words the player already knows. */
export function preconditionMessage(
  world: SessionWorld,
  state: SessionState,
  failed: Precondition,
): string {
  const name = (id: string): string =>
    state.creatures[id]?.name ??
    world.content.creatures.get(state.creatures[id]?.templateId ?? '')?.name ??
    world.adventure.objects.find((object) => object.id === id)?.name ??
    'that';
  switch (failed.kind) {
    case 'within-range':
      return `Get closer first: ${name(failed.b)} must be within ${failed.feet} feet.`;
    case 'conscious':
      return `${name(failed.entityId)} cannot respond right now.`;
    case 'present':
      return `${name(failed.entityId)} is not here.`;
    default:
      return 'That is not possible right now.';
  }
}

/** Recipient-safe notices (ADR 0016 section 11): built from no hidden fact at all. */
export const NOTICES = {
  stale: 'Things changed before the GM could answer. The moment passes.',
  'timed-out': 'The GM could not rule in time. The moment passes.',
  cancelled: 'The action was called off.',
  // True whether the GM ruled it out or could not reach a ruling: the narration says which.
  declined: 'The action does not go ahead, and nothing changes.',
  'default-outcome': 'The GM rules on the result as committed.',
  resolved: 'The GM has ruled.',
  'no-roll': 'The GM has ruled.',
  'committed-outcome': 'The result stands as committed.',
} as const;

/** The event that ends an adjudication and moves attention to presentation (ADR 0016 section 7). */
export function endEvent(
  state: SessionState,
  record: AdjudicationRecord,
  status: Extract<AdjudicationStatus, 'resolved' | 'stale' | 'timed-out' | 'cancelled'>,
  reason: keyof typeof NOTICES,
  at: number,
  changed: readonly string[] = [],
): PendingEvent {
  return {
    type: 'AdjudicationEnded',
    payload: {
      adjudicationId: record.id,
      actorId: record.actorId,
      status,
      reason,
      notice: NOTICES[reason],
      // Entity ids only: presence keys and declared state stay server-side.
      changedSinceBasis: changed.filter((id) => !id.includes('/') && !id.includes(':')),
      presentationDeadlineAt: at + state.timing.presentationMs,
    },
    audience: { kind: 'party' },
  };
}
