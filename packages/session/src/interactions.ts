import { ACTOR_PLACEHOLDER, type Interaction } from '@btb/content';
import {
  difficultyAdjustedDc,
  type ActionPurpose,
  type CheckSpec,
  type Consequence,
} from '@btb/rules';
import { objectReachProblem } from './access';
import { dealsWith, intentLimitProblem } from './adjudication/consequences';
import { effectiveSettings } from './adjudication/common';
import { conditionHolds } from './adventure-state';
import { hiddenObjectProblem, regionIdsOf } from './knowledge';
import { regionName } from './rooms';
import type { AdjudicationRecord, SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * Authored interactions (ADR 0024 §2, R3): what the author wrote that a character can do with an
 * object, an NPC or a room. The GM cites one by id; the session decides whether it is available to
 * the actor now and applies exactly what is authored. Pure: reads state and content only.
 *
 * Available means: the target is found and within the actor's reach (the room-level access of ADR
 * 0023, so nobody has to walk up to it first), and the authored `requires` condition holds. Nothing
 * here depends on the player's words: recognizing an action from them is an optimization only.
 */

export function findInteraction(world: SessionWorld, id: string): Interaction | undefined {
  return world.adventure.interactions.find((interaction) => interaction.id === id);
}

/** The object or NPC an interaction is attached to, if it is attached to one. */
export function interactionSubject(interaction: Interaction): string | undefined {
  const { on } = interaction;
  if ('object' in on) return on.object;
  if ('npc' in on) return on.npc;
  return undefined;
}

/** Why the actor cannot get at the interaction's object, NPC or room now, if it cannot. */
export function interactionAccessProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  targetIds: readonly string[],
  interaction: Interaction,
): string | undefined {
  const actor = state.creatures[actorId];
  if (!actor) return `${actorId} is not in play.`;
  const { on } = interaction;
  if ('object' in on) {
    const object = world.adventure.objects.find((candidate) => candidate.id === on.object);
    if (!object) return `Unknown object ${on.object}.`;
    const hidden = hiddenObjectProblem(world, state, object);
    if (hidden) return hidden;
    const carrier = state.objects[object.id]?.carriedBy ?? null;
    if (carrier !== null && carrier !== actorId) {
      return `Someone else (${carrier}) carries the ${object.name.toLowerCase()}.`;
    }
    return objectReachProblem(world, state, actorId, object);
  }
  if ('npc' in on) {
    const npc = state.creatures[on.npc];
    if (!npc) return `${on.npc} is not in play.`;
    return dealsWith(world, state, actorId, on.npc, targetIds)?.reason;
  }
  const { locationId, regionId } = on.room;
  if (actor.locationId === locationId && regionIdsOf(world, actor).includes(regionId)) {
    return undefined;
  }
  return `It can be done only in the ${regionName(world, locationId, regionId)}.`;
}

/**
 * Why the interaction is not available to the actor now, if it is not: out of reach, or its
 * authored requirement does not hold. Rejections reach the GM only; players never see them.
 */
export function interactionAvailabilityProblem(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  targetIds: readonly string[],
  interaction: Interaction,
): string | undefined {
  const access = interactionAccessProblem(world, state, actorId, targetIds, interaction);
  if (access) return access;
  if (interaction.requires && !conditionHolds(world, state, interaction.requires)) {
    return `Its authored requirement does not hold now.`;
  }
  return undefined;
}

/** Interactions the actor could take up now, in authored order. */
export function availableInteractions(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  targetIds: readonly string[],
): Interaction[] {
  return world.adventure.interactions.filter(
    (interaction) =>
      interactionAvailabilityProblem(world, state, actorId, targetIds, interaction) === undefined,
  );
}

/** Whether an interaction has succeeded before: it stays accomplished. */
export function interactionSucceeded(state: SessionState, interactionId: string): boolean {
  return state.interactionsSucceeded.includes(interactionId);
}

/**
 * The DC an authored check uses now: the authored DC adjusted only by the campaign difficulty
 * (ADR 0024, owner decision D6). No GM persona changes it.
 */
export function authoredDc(
  world: SessionWorld,
  state: SessionState,
  interaction: Interaction,
): number | undefined {
  if (interaction.resolution === 'no-roll') return undefined;
  return difficultyAdjustedDc(
    interaction.resolution.check.dc,
    effectiveSettings(world, state).difficulty,
  );
}

/** The authored outcomes for a result, with `actor` naming the acting character. */
export function authoredOutcomes(
  interaction: Interaction,
  result: 'success' | 'failure',
  actorId: string,
): Consequence[] {
  const actor = (id: string) => (id === ACTOR_PLACEHOLDER ? actorId : id);
  return interaction[result].map((consequence): Consequence => {
    if (consequence.category === 'custody') return { ...consequence, to: actor(consequence.to) };
    if (consequence.category === 'temporary-effect') {
      return { ...consequence, targetId: actor(consequence.targetId) };
    }
    return consequence;
  });
}

const TEXT_MAX = 280;

function clip(text: string): string {
  return text.length <= TEXT_MAX ? text : `${text.slice(0, TEXT_MAX - 1).trimEnd()}…`;
}

/**
 * The check the session commits for an authored interaction: its ability, skill or tool and
 * difficulty-adjusted DC, its outcomes per result, applied by the engine with the roll (path B).
 * No interpretation follows, so it commits no interpretation bounds. Its success and failure texts
 * are neutral: the authored text for the result that happens reaches narration only then.
 */
export function authoredCheckSpec(
  world: SessionWorld,
  state: SessionState,
  interaction: Interaction,
  actorId: string,
  revealDc: boolean,
): CheckSpec {
  if (interaction.resolution === 'no-roll') throw new Error(`${interaction.id} has no check.`);
  const { ability, skill, tool } = interaction.resolution.check;
  return {
    ability,
    ...(skill ? { skill } : {}),
    ...(tool ? { tool } : {}),
    purpose: interaction.purpose,
    dc: authoredDc(world, state, interaction)!,
    advantage: 'none',
    revealDc,
    successText: clip(`Success: ${interaction.label}.`),
    failureText: clip(`Failure: ${interaction.label}.`),
    permitted: [],
    outcomes: {
      success: authoredOutcomes(interaction, 'success', actorId),
      failure: authoredOutcomes(interaction, 'failure', actorId),
    },
    interpretation: 'committed',
    preconditions: [],
  };
}

/** Stable JSON, so the same consequences in another key order compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

/** Whether a GM's list is empty or exactly the authored one, in any order. */
export function sameOutcomes(proposed: readonly Consequence[], authored: readonly Consequence[]) {
  if (proposed.length === 0) return true;
  const a = proposed.map(canonical).sort();
  const b = authored.map(canonical).sort();
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Why the GM may not apply this interaction for this action now, if it may not (ADR 0024, R3):
 * unknown, answered with the wrong kind of resolution, a question rather than the action, out of
 * reach or unavailable, already accomplished (for a check), or changing what the action's type
 * cannot change.
 */
export function interactionUseProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  interaction: Interaction | undefined,
  interactionId: string,
  resolution: 'no-roll' | 'check',
  purpose: ActionPurpose | undefined,
):
  { kind: 'unknown' | 'purpose' | 'world' | 'repeat' | 'permission'; message: string } | undefined {
  if (!interaction) {
    return { kind: 'unknown', message: `The adventure has no interaction "${interactionId}".` };
  }
  const name = `the interaction ${interaction.id} ("${interaction.label}")`;
  if (purpose === 'question') {
    return {
      kind: 'purpose',
      message: `A question about an action does not perform it: answer the question, and apply ${name} only when the player does it.`,
    };
  }
  if (interaction.resolution === 'no-roll' && resolution === 'check') {
    return {
      kind: 'permission',
      message: `${name} needs no roll: resolve it without a roll, with interactionId ${interaction.id}.`,
    };
  }
  if (interaction.resolution !== 'no-roll' && resolution === 'no-roll') {
    const dc = authoredDc(world, state, interaction);
    return {
      kind: 'permission',
      message: `${name} is decided by its authored check (DC ${dc}): request the check with interactionId ${interaction.id}, or rule on a different approach.`,
    };
  }
  const unavailable = interactionAvailabilityProblem(
    world,
    state,
    record.actorId,
    record.targetIds,
    interaction,
  );
  if (unavailable) {
    return {
      kind: 'world',
      message: `${name} is not available now. ${unavailable} Rule on what the player can actually do.`,
    };
  }
  if (resolution === 'check' && interactionSucceeded(state, interaction.id)) {
    return {
      kind: 'repeat',
      message: `${name} already succeeded and stays accomplished: no new roll. Say so, or resolve the action without a roll.`,
    };
  }
  for (const consequence of [...interaction.success, ...interaction.failure]) {
    const limit = intentLimitProblem(record.intentType, consequence);
    if (limit) return { kind: 'purpose', message: `${name}: ${limit}` };
  }
  return undefined;
}

/**
 * Whether a GM's own check is an authored interaction's check in disguise (ADR 0024, owner
 * decision D6): the same ability and skill (and tool), aimed at the interaction's object or NPC,
 * while the interaction is available and not yet accomplished. Its DC and outcomes are authored, so
 * it must be committed by id. A different approach stays the GM's own ruling.
 */
export function shadowedInteraction(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
): Interaction | undefined {
  const aimed = new Set<string>(record.targetIds);
  for (const bound of check.permitted) {
    if (bound.category === 'environment') aimed.add(bound.objectId);
    if (bound.category === 'npc-attitude') aimed.add(bound.npcId);
  }
  for (const consequence of [...check.outcomes.success, ...check.outcomes.failure]) {
    if (consequence.category === 'environment') aimed.add(consequence.objectId);
    if (consequence.category === 'npc-attitude') aimed.add(consequence.npcId);
  }
  return availableInteractions(world, state, record.actorId, record.targetIds).find(
    (interaction) => {
      if (interaction.resolution === 'no-roll') return false;
      if (interactionSucceeded(state, interaction.id)) return false;
      const subject = interactionSubject(interaction);
      if (subject === undefined || !aimed.has(subject)) return false;
      const authored = interaction.resolution.check;
      return (
        authored.ability === check.ability &&
        (authored.skill ?? null) === (check.skill ?? null) &&
        (authored.tool ?? null) === (check.tool ?? null)
      );
    },
  );
}
