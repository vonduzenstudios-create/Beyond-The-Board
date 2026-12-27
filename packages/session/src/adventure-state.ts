import type { Condition, StateVariable } from '@btb/content';
import type { GameEvent } from '@btb/protocol';
import { attitudeRank } from '@btb/rules';
import type { PendingEvent } from './handlers/types';
import { regionIdsOf } from './knowledge';
import { applyEvent } from './reducers';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * The adventure's declared state, conditions, objectives and endings (ADR 0024 §2). Everything
 * here is generic: an adventure declares the variables and conditions, and the engine only reads
 * them. Pure: reads state and content only.
 */

export function stateVariable(world: SessionWorld, id: string): StateVariable | undefined {
  return world.adventure.state.find((variable) => variable.id === id);
}

/** A declared value now: the recorded one, or the initial value if none was recorded. */
export function stateValue(
  world: SessionWorld,
  state: SessionState,
  id: string,
): string | undefined {
  return state.adventureState[id]?.value ?? stateVariable(world, id)?.initial;
}

export function stateRev(state: SessionState, id: string): number {
  return state.adventureState[id]?.rev ?? 0;
}

/** Whether `holder` (a creature, or `party` for any party character) matches creature `id`. */
function isSubject(state: SessionState, holder: string, id: string | null | undefined): boolean {
  if (id === null || id === undefined) return false;
  return holder === 'party'
    ? state.creatures[id]?.faction === 'party' && !state.creatures[id]?.familiarOf
    : holder === id;
}

function subjects(state: SessionState, who: string): string[] {
  return who === 'party'
    ? Object.values(state.creatures)
        .filter((creature) => creature.faction === 'party' && !creature.familiarOf)
        .map((creature) => creature.entityId)
    : state.creatures[who]
      ? [who]
      : [];
}

/** Whether a condition holds now. Unknown ids never hold (content validation rejects them). */
export function conditionHolds(
  world: SessionWorld,
  state: SessionState,
  condition: Condition,
): boolean {
  if ('all' in condition) return condition.all.every((part) => conditionHolds(world, state, part));
  if ('any' in condition) return condition.any.some((part) => conditionHolds(world, state, part));
  if ('not' in condition) return !conditionHolds(world, state, condition.not);
  if ('state-is' in condition) {
    const [id, value] = condition['state-is'];
    return stateValue(world, state, id) === value;
  }
  if ('object-state' in condition) {
    const [id, value] = condition['object-state'];
    return state.objects[id]?.state === value;
  }
  if ('holds-item' in condition) {
    const { holder, item } = condition['holds-item'];
    if (item.kind === 'object') {
      return isSubject(state, holder, state.objects[item.objectId]?.carriedBy);
    }
    const keyHolders =
      state.keys?.[item.objectId] ??
      world.adventure.objects.find((object) => object.id === item.objectId)?.keyHolders ??
      [];
    return keyHolders.some((id) => isSubject(state, holder, id));
  }
  if ('knows-secret' in condition) {
    const secretId = condition['knows-secret'];
    // Knowledge records belong to the party and its characters (audit F8).
    return Object.values(state.knowledge).some((record) =>
      record.discoveredSecrets.includes(secretId),
    );
  }
  if ('attitude-at-least' in condition) {
    const [npcId, attitude] = condition['attitude-at-least'];
    const current = state.creatures[npcId]?.attitude;
    return current !== undefined && attitudeRank(current) >= attitudeRank(attitude);
  }
  if ('present-in-region' in condition) {
    const { who, locationId, regionId } = condition['present-in-region'];
    return subjects(state, who).some((id) => {
      const creature = state.creatures[id]!;
      return creature.locationId === locationId && regionIdsOf(world, creature).includes(regionId);
    });
  }
  if ('offer-is' in condition) {
    const [id, phase] = condition['offer-is'];
    return (
      state.offers?.some((o) => o.offerId === id && !o.characterId && o.status === phase) ?? false
    );
  }
  return state.objectivesCompleted.includes(condition['objective-done']);
}

/**
 * Why a GM ruling may not set this state at all, if it may not: the id must be declared, the
 * adventure must let a GM ruling set it (`setBy: gm`), and the value must be declared. Rejected
 * whole, before any roll, like other engine limits.
 */
export function stateRulingProblem(
  world: SessionWorld,
  id: string,
  values: readonly string[],
): string | undefined {
  const variable = stateVariable(world, id);
  if (!variable) return `The adventure declares no state "${id}".`;
  if (variable.setBy !== 'gm') {
    return `"${id}" changes only through the adventure's own interactions, not a ruling.`;
  }
  const reserved = values.find((value) => variable.authoredValues?.includes(value));
  if (reserved !== undefined) {
    return `"${id}" value "${reserved}" requires an authored interaction. Cite the matching interactionId to apply its consequences together.`;
  }
  const undeclared = values.find((value) => !variable.values.includes(value));
  return undeclared === undefined
    ? undefined
    : `"${id}" has no value "${undeclared}" (declared: ${variable.values.join(', ')}).`;
}

/** Why the state cannot move to `value` from where it is now: unchanged or against `transitions`. */
export function stateChangeProblem(
  world: SessionWorld,
  state: SessionState,
  id: string,
  value: string,
): { kind: 'no-change' | 'impossible'; reason: string } | undefined {
  const variable = stateVariable(world, id);
  if (!variable || !variable.values.includes(value)) {
    return { kind: 'impossible', reason: `"${id}" cannot be "${value}".` };
  }
  const current = stateValue(world, state, id)!;
  if (current === value) return { kind: 'no-change', reason: `"${id}" is already "${value}".` };
  const allowed =
    variable.transitions === undefined ||
    variable.transitions.some(([from, to]) => from === current && to === value);
  return allowed
    ? undefined
    : {
        kind: 'impossible',
        reason: `"${id}" cannot go from "${current}" to "${value}".`,
      };
}

/** The event that sets a declared value; `gm` values are server-only (ADR 0024). */
export function stateChangedEvent(
  world: SessionWorld,
  state: SessionState,
  id: string,
  value: string,
): PendingEvent {
  const party = stateVariable(world, id)?.visibility === 'party';
  return {
    type: 'AdventureStateChanged',
    payload: { id, from: stateValue(world, state, id)!, to: value },
    audience: party ? { kind: 'party' } : { kind: 'server' },
  };
}

/**
 * Objectives and the ending that became true in this state and are not yet recorded, in
 * authored order. Each objective is recorded once and never undone (ADR 0023 §7, ADR 0024); an
 * objective that waits on another completes in the same batch. Only the first ending to hold is
 * ever recorded. GM-only objectives are server-only events.
 */
export function progressEvents(world: SessionWorld, state: SessionState): PendingEvent[] {
  const events: PendingEvent[] = [];
  let scratch = state;
  const record = (pending: PendingEvent) => {
    events.push(pending);
    scratch = applyEvent(scratch, {
      seq: scratch.lastSeq + 1,
      type: pending.type,
      payload: pending.payload,
    } as GameEvent);
  };
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const objective of world.objectives) {
      if (scratch.objectivesCompleted.includes(objective.id)) continue;
      if (!conditionHolds(world, scratch, objective.completeWhen)) continue;
      record({
        type: 'ObjectiveCompleted',
        payload: { objectiveId: objective.id, text: objective.text },
        audience: objective.visibility === 'party' ? { kind: 'party' } : { kind: 'server' },
      });
      progressed = true;
    }
  }
  if (scratch.endingId === null) {
    const ending = world.adventure.endings.find((candidate) =>
      conditionHolds(world, scratch, candidate.when),
    );
    if (ending) {
      record({
        type: 'EndingReached',
        payload: { endingId: ending.id, text: ending.text },
        audience: { kind: 'party' },
      });
    }
  }
  return events;
}
