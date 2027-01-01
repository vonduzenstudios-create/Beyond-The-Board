import { offerRequest } from '../offers';
import { characterDefenses, creatureStatistics, templateBuild } from '@btb/content';
import { TERMS } from '@btb/core';
import type { RollInput } from '@btb/protocol';
import {
  abilityCheckModifiers,
  armorCheckEdges,
  checkAdvantageEdges,
  checkBonusModifiers,
  edgeOf,
  helpLabel,
  manualDiceProblem,
  resolveRoll,
  rollVirtualDice,
  skillProficiency,
  toolAndSkillAdvantage,
  type CheckSpec,
  type Contribution,
  type CreatureStatistics,
  type Consequence,
  type DiceRequest,
  type RollEdge,
  type RollModifier,
} from '@btb/rules';
import { createSeededRng, randomInt } from '@btb/core';
import { resourceLimitsOf, expendedOf, limitOf } from '../resources';
import { effectOn } from '../combat-tools';
import { isConscious } from '../vitality';
import type { PendingEvent } from '../handlers/types';
import type { AdjudicationRecord, CreatureRecord, SessionState } from '../state';
import { requireTemplate, type SessionWorld } from '../world';
import { equippedTemplate } from '../gear';
import {
  changedSinceBasis,
  effectiveSettings,
  endEvent,
  enginePreconditions,
  failingPrecondition,
  expiredCombatChoice,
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
  const pricing =
    world.adventure.offers?.length && interaction?.id.startsWith('terms-')
      ? (offerRequest(world, state, record) ?? { quotes: [] })
      : undefined;
  if (
    failed ||
    expiredCombatChoice(state, record) ||
    (pricing && pricing.interaction?.id !== interaction?.id)
  ) {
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
    ...(interaction
      ? { authored: true, result: interaction.result }
      : record.roll
        ? { result: record.roll.success ? ('success' as const) : ('failure' as const) }
        : {}),
    ...(record.check ? { purpose: record.check.purpose } : {}),
  });
  const resolved: PendingEvent[] = interaction
    ? [
        {
          type: 'InteractionResolved',
          payload: {
            adjudicationId: record.id,
            interactionId: interaction.id,
            ...(pricing?.after ? { offer: pricing.after(interaction.result) } : {}),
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

/** The statistics a creature's template gives, for the shared derivations (ADR 0028). */
function statisticsOf(world: SessionWorld, templateId: string): CreatureStatistics {
  return creatureStatistics(requireTemplate(world, templateId), world.content);
}

/**
 * What a character's species, background, feats and class features contribute, from the same
 * build the statistics come from (ADR 0031); none for a template without origins.
 */
function contributionsOf(world: SessionWorld, templateId: string): readonly Contribution[] {
  return templateBuild(requireTemplate(world, templateId), world.content)?.contributions ?? [];
}

/**
 * Ability, proficiency, feature and situational modifiers for a check (SRD 5.2.1). Feature
 * bonuses to a kind of check, such as the Thaumaturge's, come from the build (C3h).
 */
export function checkModifiers(
  world: SessionWorld,
  actor: CreatureRecord,
  check: CheckSpec,
): RollModifier[] {
  const modifiers = [
    ...abilityCheckModifiers(statisticsOf(world, actor.templateId), check),
    ...checkBonusModifiers(contributionsOf(world, actor.templateId), check),
  ];
  if (check.situational) {
    modifiers.push({ ...check.situational, provenance: 'gm-ruling' });
  }
  return modifiers;
}

/**
 * Every source of Advantage and Disadvantage on the check, each with its label and provenance: the
 * GM's committed state, the actor's inspired or hindered effect (used up by the check), features
 * that give Advantage on that kind of check (C3h; persistent), tool and skill proficiency together
 * (SRD 5.2.1, "Tools", p. 9), the Help action (an assisting character proficient in the check's
 * skill), and armour penalties derived from the actor's equipment (C2c,
 * ADR 0029; persistent, never used up). Whether the roll has Advantage, Disadvantage or neither is
 * `edgeOf(edges)`: sources never stack and the two sides cancel (SRD 5.2.1, p. 8).
 */
export function checkAdvantage(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  check: CheckSpec,
): { edges: RollEdge[]; consumed: ('inspired' | 'hindered')[] } {
  const actor = state.creatures[record.actorId]!;
  const edges: RollEdge[] = [];
  const consumed: ('inspired' | 'hindered')[] = [];
  if (check.advantage !== 'none') {
    edges.push({
      effect: check.advantage,
      label: `${TERMS.gameMaster} ruling`,
      provenance: 'gm-ruling',
    });
  }
  if (actor.effects.includes('inspired')) {
    edges.push({ effect: 'advantage', label: 'Inspired', provenance: 'gm-ruling' });
    consumed.push('inspired');
  }
  if (actor.effects.includes('hindered')) {
    edges.push({ effect: 'disadvantage', label: 'Hindered', provenance: 'gm-ruling' });
    consumed.push('hindered');
  }
  // Features that give Advantage on a kind of check, such as Remarkable Athlete (C3h).
  edges.push(...checkAdvantageEdges(contributionsOf(world, actor.templateId), check));
  if (toolAndSkillAdvantage(statisticsOf(world, actor.templateId), check)) {
    edges.push({
      effect: 'advantage',
      label: 'Tool and skill proficiency',
      provenance: 'srd-5.2.1',
    });
  }
  // Every proficient helper counts, as one source: Help gives Advantage once (SRD 5.2.1 p. 8).
  const helpers: string[] = [];
  for (const participant of record.participants) {
    if (participant.kind !== 'assist' || !check.skill) continue;
    const helper = state.creatures[participant.characterId];
    // Someone at 0 Hit Points (or knocked out) by the time of the roll helps no one (ADR 0035).
    if (
      helper !== undefined &&
      isConscious(world, helper) &&
      !effectOn(state, helper.entityId, 'paralyzed') &&
      skillProficiency(statisticsOf(world, helper.templateId), check.skill) !== 'none'
    ) {
      helpers.push(requireTemplate(world, helper.templateId).name);
    }
  }
  if (helpers.length > 0) {
    edges.push({ effect: 'advantage', label: helpLabel(helpers), provenance: 'srd-5.2.1' });
  }
  // Armour penalties come from the shared derivation (rules + content), never recomputed here.
  const defenses = characterDefenses(equippedTemplate(world, actor), world.content);
  if (defenses) edges.push(...armorCheckEdges(defenses.penalties, check));
  return { edges, consumed };
}

export function diceRequestFor(
  modifiers: readonly RollModifier[],
  edges: readonly RollEdge[],
): DiceRequest {
  const edge = edgeOf(edges);
  const keep =
    edge === 'none'
      ? undefined
      : { which: edge === 'advantage' ? ('highest' as const) : ('lowest' as const), count: 1 };
  return {
    purpose: 'ability-check',
    terms: [keep ? { count: 2, sides: 20, keep } : { count: 1, sides: 20 }],
    modifiers: [...modifiers],
    ...(edges.length > 0 ? { edges: [...edges] } : {}),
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

/** SRD 5.2.1 p. 48. Avoid signalling failure on information gathering
 * checks where even the result label stays hidden (ADR 0023). */
export function canUseTacticalMind(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
) {
  const actor = state.creatures[record.actorId],
    check = record.check;
  if (
    !actor ||
    record.status !== 'awaiting-roll' ||
    !check ||
    check.purpose === 'search' ||
    check.purpose === 'question' ||
    !templateBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'tactical-mind',
    )
  )
    return false;
  const limits = resourceLimitsOf(world, actor);
  const wind = { kind: 'uses', resourceId: 'second-wind' } as const;
  return !!limits && expendedOf(actor.expended, wind) < (limitOf(limits, wind) ?? 0);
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
  tacticalMind?: 'virtual' | number,
): PendingEvent[] | RollProblem {
  if (
    tacticalMind !== undefined &&
    (initiatedBy !== 'player' ||
      !canUseTacticalMind(world, state, record) ||
      (input.method === 'virtual') !== (tacticalMind === 'virtual'))
  )
    return {
      problem:
        'Tactical Mind requires an eligible check, a Second Wind use and a matching die method.',
    };
  const request = record.request!;
  const check = record.check!;
  const events: PendingEvent[] = [];
  const rng = createSeededRng(state.rng);
  let rawDice;
  if (input.method === 'manual') {
    const problem = manualDiceProblem(request, input.dice);
    if (problem) return { problem };
    rawDice = input.dice.map((die) => ({ ...die }));
  } else {
    rawDice = rollVirtualDice(request, rng);
  }
  const resolved = resolveRoll(request, rawDice);
  // Roll the d10 only after a failure. Keep it separate from d20 selection
  // so it cannot be discarded or replace a d20 on an Advantage roll.
  const die =
    tacticalMind !== undefined && resolved.total < check.dc
      ? tacticalMind === 'virtual'
        ? randomInt(rng, 1, 10)
        : tacticalMind
      : 0;
  const total = resolved.total + die;
  if (input.method === 'virtual') {
    events.push({
      type: 'RngAdvanced',
      payload: { state: rng.getState() },
      audience: { kind: 'server' },
    });
  }
  const success = total >= check.dc;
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
      ...(die ? { tacticalMindDie: die } : {}),
      modifierTotal: resolved.modifierTotal + die,
      total,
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
