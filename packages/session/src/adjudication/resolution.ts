import type { RollInput } from '@btb/protocol';
import {
  abilityModifier,
  ABILITY_NAMES,
  manualDiceProblem,
  resolveRoll,
  rollVirtualDice,
  skillName,
  toolName,
  type CheckSpec,
  type Consequence,
  type DiceRequest,
  type RollModifier,
} from '@btb/rules';
import { createSeededRng } from '@btb/core';
import type { PendingEvent } from '../handlers/types';
import type { AdjudicationRecord, CreatureRecord, SessionState } from '../state';
import { requireTemplate, type SessionWorld } from '../world';
import {
  changedSinceBasis,
  effectiveSettings,
  endEvent,
  enginePreconditions,
  failingPrecondition,
  type NOTICES,
} from './common';
import { applyConsequences, applyPending, notAppliedEvents } from './consequences';

/**
 * Ends an adjudication by applying consequences, unless the adjudication's own preconditions no
 * longer hold: then it ends `stale` and nothing applies (ADR 0016 section 5). Consequences are
 * applied one by one; those that no longer fit are recorded as not applied.
 */
export function resolveWith(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  consequences: readonly Consequence[],
  reason: Extract<
    keyof typeof NOTICES,
    'resolved' | 'no-roll' | 'committed-outcome' | 'default-outcome' | 'declined'
  >,
  at: number,
  /** The authored interaction these are the outcomes of, and its result (ADR 0024, R3). */
  interaction?: { readonly id: string; readonly result: 'success' | 'failure' },
): PendingEvent[] {
  const changed = changedSinceBasis(state, record.basis);
  const actor = state.creatures[record.actorId];
  const engine = actor
    ? enginePreconditions(world, actor, record.intentType, record.targetIds, state)
    : undefined;
  const failed =
    !engine || !engine.ok
      ? true
      : failingPrecondition(world, state, [...engine.value, ...record.preconditions]) !== undefined;
  if (failed) {
    return [
      ...notAppliedEvents(
        record.id,
        consequences.map((consequence) => ({ consequence, reason: 'stale' })),
      ),
      endEvent(state, record, 'stale', 'stale', at, changed),
    ];
  }
  const outcome = applyConsequences(world, state, record.actorId, consequences, {
    targetIds: record.targetIds,
    how: record.roll || interaction ? 'roll' : 'no-roll',
    ...(interaction ? { authored: true } : {}),
    ...(record.check ? { purpose: record.check.purpose } : {}),
  });
  const resolved: PendingEvent[] = interaction
    ? [
        {
          type: 'InteractionResolved',
          payload: {
            adjudicationId: record.id,
            interactionId: interaction.id,
            result: interaction.result,
          },
          audience: { kind: 'server' },
        },
      ]
    : [];
  const after = applyPending(outcome.state, resolved);
  return [
    ...outcome.events,
    ...resolved,
    ...notAppliedEvents(record.id, outcome.notApplied),
    endEvent(after, record, 'resolved', reason, at, changed),
  ];
}

/** The authored interaction a rolled check is, with the roll's result. */
function rolledInteraction(record: AdjudicationRecord, success: boolean) {
  return record.interactionId !== null
    ? { id: record.interactionId, result: success ? ('success' as const) : ('failure' as const) }
    : undefined;
}

/** Ability, proficiency and situational modifiers for a check (SRD 5.2.1). */
export function checkModifiers(
  world: SessionWorld,
  actor: CreatureRecord,
  check: CheckSpec,
): RollModifier[] {
  const template = requireTemplate(world, actor.templateId);
  const score = template.abilities?.[check.ability] ?? 10;
  const modifiers: RollModifier[] = [
    { value: abilityModifier(score), label: ABILITY_NAMES[check.ability], provenance: 'srd-5.2.1' },
  ];
  // The proficiency bonus is added once, for the tool or the skill (SRD 5.2.1, "Tools").
  if (check.tool && template.toolProficiencies.includes(check.tool)) {
    modifiers.push({
      value: template.proficiencyBonus,
      label: `Proficiency (${toolName(check.tool)})`,
      provenance: 'srd-5.2.1',
    });
  } else if (check.skill && template.skillProficiencies.includes(check.skill)) {
    modifiers.push({
      value: template.proficiencyBonus,
      label: `Proficiency (${skillName(check.skill)})`,
      provenance: 'srd-5.2.1',
    });
  }
  if (check.situational) {
    modifiers.push({ ...check.situational, provenance: 'gm-ruling' });
  }
  return modifiers;
}

/**
 * Advantage for the check: the GM's committed state, the actor's inspired or hindered effect, and
 * the Help action (SRD 5.2.1: an assisting character proficient in the check's skill gives
 * advantage). Advantage and disadvantage together cancel out (SRD 5.2.1).
 */
export function checkAdvantage(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
): { advantage: boolean; disadvantage: boolean; consumed: ('inspired' | 'hindered')[] } {
  const actor = state.creatures[record.actorId]!;
  let advantage = check.advantage === 'advantage';
  let disadvantage = check.advantage === 'disadvantage';
  const consumed: ('inspired' | 'hindered')[] = [];
  if (actor.effects.includes('inspired')) {
    advantage = true;
    consumed.push('inspired');
  }
  if (actor.effects.includes('hindered')) {
    disadvantage = true;
    consumed.push('hindered');
  }
  // Proficiency with both the tool and the check's skill gives advantage (SRD 5.2.1, "Tools").
  const template = requireTemplate(world, actor.templateId);
  if (
    check.tool &&
    check.skill &&
    template.toolProficiencies.includes(check.tool) &&
    template.skillProficiencies.includes(check.skill)
  ) {
    advantage = true;
  }
  const helped = record.participants.some((participant) => {
    if (participant.kind !== 'assist' || !check.skill) return false;
    const helper = state.creatures[participant.characterId];
    return (
      helper !== undefined &&
      requireTemplate(world, helper.templateId).skillProficiencies.includes(check.skill)
    );
  });
  if (helped) advantage = true;
  return { advantage, disadvantage, consumed };
}

export function diceRequestFor(
  modifiers: readonly RollModifier[],
  advantage: boolean,
  disadvantage: boolean,
): DiceRequest {
  const both = advantage && disadvantage;
  const keep =
    both || (!advantage && !disadvantage)
      ? undefined
      : { which: advantage ? ('highest' as const) : ('lowest' as const), count: 1 };
  return {
    purpose: 'ability-check',
    terms: [keep ? { count: 2, sides: 20, keep } : { count: 1, sides: 20 }],
    modifiers: [...modifiers],
  };
}

/** Whether the DC may be shown, following the campaign's DC visibility. */
export function shownDc(
  world: SessionWorld,
  state: SessionState,
  check: CheckSpec,
): number | undefined {
  const visibility = effectiveSettings(world, state).dcVisibility;
  if (visibility === 'always-visible') return check.dc;
  if (visibility === 'gm-discretion' && check.revealDc) return check.dc;
  return undefined;
}

export type RollProblem = { problem: string };

/**
 * Rolls a committed check: raw dice from the RNG (virtual) or the validated entry (manual), then
 * the one resolution function (ADR 0019). Manual entry never draws from the RNG. If the check was
 * committed with outcomes per result (path B), the outcome applies in the same batch.
 */
export function rollEvents(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  input: RollInput,
  initiatedBy: 'player' | 'system',
  systemReason: 'timeout' | 'disconnect' | 'cancelled' | undefined,
  at: number,
): PendingEvent[] | RollProblem {
  const request = record.request!;
  const check = record.check!;
  const events: PendingEvent[] = [];
  let rawDice;
  if (input.method === 'manual') {
    const problem = manualDiceProblem(request, input.dice);
    if (problem) return { problem };
    rawDice = input.dice.map((die) => ({ ...die }));
  } else {
    const rng = createSeededRng(state.rng);
    rawDice = rollVirtualDice(request, rng);
    events.push({
      type: 'RngAdvanced',
      payload: { state: rng.getState() },
      audience: { kind: 'server' },
    });
  }
  const resolved = resolveRoll(request, rawDice);
  const success = resolved.total >= check.dc;
  const dc = record.shownDc ?? undefined;
  events.push({
    type: 'CheckRolled',
    payload: {
      adjudicationId: record.id,
      actorId: record.actorId,
      method: input.method,
      initiatedBy,
      ...(systemReason ? { systemReason } : {}),
      rawDice,
      kept: resolved.terms.flatMap((term) => [...term.kept]),
      modifierTotal: resolved.modifierTotal,
      total: resolved.total,
      ...(dc !== undefined ? { dc } : {}),
      success,
      deadlineAt: Math.min(at + state.timing.startMs, record.capAt),
    },
    audience: { kind: 'party' },
  });
  if (check.interpretation === 'committed') {
    const after = applyPending(state, events);
    const rolled = after.adjudications[String(record.id)]!;
    events.push(
      ...resolveWith(
        world,
        after,
        rolled,
        check.outcomes[success ? 'success' : 'failure'],
        'committed-outcome',
        at,
        rolledInteraction(rolled, success),
      ),
    );
  }
  return events;
}

/** After the roll, when interpretation cannot be obtained: the committed default outcome. */
export function defaultOutcomeEvents(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  at: number,
): PendingEvent[] {
  const check = record.check!;
  const success = record.roll!.success;
  return resolveWith(
    world,
    state,
    record,
    check.outcomes[success ? 'success' : 'failure'],
    'default-outcome',
    at,
    rolledInteraction(record, success),
  );
}

/**
 * A system cancellation after the check is committed: roll if needed, then apply the default
 * outcome for the result. The check cannot be escaped (ADR 0016 section 6).
 */
export function forceConclusion(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  reason: 'timeout' | 'disconnect' | 'cancelled',
  at: number,
): PendingEvent[] {
  if (record.status === 'awaiting-roll') {
    const rolled = rollEvents(world, state, record, { method: 'virtual' }, 'system', reason, at);
    if ('problem' in rolled) throw new Error(rolled.problem);
    if (rolled.some((event) => event.type === 'AdjudicationEnded')) return rolled;
    const after = applyPending(state, rolled);
    return [
      ...rolled,
      ...defaultOutcomeEvents(world, after, after.adjudications[String(record.id)]!, at),
    ];
  }
  return defaultOutcomeEvents(world, state, record, at);
}
