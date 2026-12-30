import { creatureStatistics } from '@btb/content';
import type { CombatEffect } from '@btb/protocol';
import {
  abilityModifier,
  attackRequest,
  savingThrowModifiers,
  resolveRoll,
  rollVirtualDice,
  type Skill,
  type Ability,
  type CombatAttack,
  type DiceRequest,
  type RawDie,
  type RollEdge,
} from '@btb/rules';
import { createSeededRng } from '@btb/core';
import type { PendingEvent } from './handlers/types';
import type { SessionState, CreatureRecord } from './state';
import { profileOf, exhaustionPenalty } from './vitality';
import { requireTemplate, type SessionWorld } from './world';

export function effectOn(state: SessionState, id: string, kind: CombatEffect['kind']) {
  return state.encounter?.effects?.find((e) => e.kind === kind && e.targetId === id);
}
/** SRD 5.2.1 p.138. Guidance applies to every check using the selected skill.
 * Duplicate castings never add more than one die. The d4 is separate from advantage. */
export function guidedCheck(
  state: SessionState,
  actorId: string,
  skill: Skill | undefined,
  request: DiceRequest,
): DiceRequest {
  request = {
    ...request,
    modifiers: [...request.modifiers, ...exhaustionPenalty(state.creatures[actorId])],
  };
  if (effectOn(state, actorId, 'poisoned')) {
    const edges: RollEdge[] = [
      ...(request.edges ?? []),
      { effect: 'disadvantage', label: 'Poisoned', provenance: 'srd-5.2.1' },
    ];
    const base = attackRequest([], edges);
    request = { ...request, edges, terms: [base.terms[0]!, ...request.terms.slice(1)] };
  }
  if (
    !skill ||
    !state.encounter?.effects?.some(
      (e) => e.kind === 'guidance' && e.targetId === actorId && e.detail === skill,
    )
  )
    return request;
  return { ...request, terms: [...request.terms, { count: 1, sides: 4 }] };
}

export function activity(
  state: SessionState,
  id: string,
  label: string,
  extra: Partial<Extract<PendingEvent, { type: 'CombatActionTaken' }>['payload']> = {},
): PendingEvent {
  return {
    type: 'CombatActionTaken',
    payload: {
      encounterId: state.encounter!.encounterId,
      creatureId: id,
      cost: 'free',
      label,
      ...extra,
    },
    audience: { kind: 'party' },
  };
}
export function statsOf(world: SessionWorld, actor: CreatureRecord) {
  return creatureStatistics(requireTemplate(world, actor.templateId), world.content);
}
export function armorClassOf(world: SessionWorld, state: SessionState, actor: CreatureRecord) {
  return profileOf(world, actor)!.armorClass + (effectOn(state, actor.entityId, 'shield') ? 5 : 0);
}
export function unarmed(world: SessionWorld, actor: CreatureRecord): CombatAttack {
  const stats = statsOf(world, actor),
    strength = abilityModifier(stats.abilities?.strength ?? 10);
  return {
    id: 'unarmed-strike',
    name: 'Unarmed Strike',
    type: 'melee',
    provenance: 'srd-5.2.1',
    reachFeet: 5,
    edges: [],
    attackBonus: {
      total: strength + stats.proficiencyBonus,
      parts: [
        { label: 'Strength', value: strength, provenance: 'srd-5.2.1' },
        { label: 'Proficiency Bonus', value: stats.proficiencyBonus, provenance: 'srd-5.2.1' },
      ],
    },
    damage: { kind: 'average', type: 'bludgeoning', amount: Math.max(0, 1 + strength) },
  };
}
export function virtualDice(
  state: SessionState,
  request: DiceRequest,
  events: PendingEvent[],
): RawDie[] {
  const previous = events.findLast((e) => e.type === 'RngAdvanced');
  const rng = createSeededRng(
    previous?.type === 'RngAdvanced' ? previous.payload.state : state.rng,
  );
  const dice = rollVirtualDice(request, rng);
  events.push({
    type: 'RngAdvanced',
    payload: { state: rng.getState() },
    audience: { kind: 'server' },
  });
  return dice;
}
export function blessRoll(state: SessionState, id: string, request: DiceRequest) {
  request.modifiers = [...request.modifiers, ...exhaustionPenalty(state.creatures[id])];
  if (effectOn(state, id, 'bless')) request.terms.push({ count: 1, sides: 4 });
  return request;
}
export function save(
  world: SessionWorld,
  state: SessionState,
  target: CreatureRecord,
  ability: Ability,
  dc: number,
  events: PendingEvent[],
) {
  if (
    (ability === 'strength' || ability === 'dexterity') &&
    effectOn(state, target.entityId, 'paralyzed')
  )
    return { total: 'automatic failure (Paralyzed)', success: false };
  const edges: RollEdge[] = [];
  if (
    ability === 'dexterity' &&
    effectOn(state, target.entityId, 'dodge') &&
    !effectOn(state, target.entityId, 'grapple')
  )
    edges.push({ effect: 'advantage', label: 'Dodge', provenance: 'srd-5.2.1' });
  const request: DiceRequest = {
    ...attackRequest(savingThrowModifiers(statsOf(world, target), ability), edges),
    purpose: 'saving-throw',
  };
  blessRoll(state, target.entityId, request);
  const total = resolveRoll(request, virtualDice(state, request, events)).total;
  return { total, success: total >= dc };
}

/** SRD 5.2.1. Crawling and dragging a non-Tiny creature each add
 * one foot of cost per foot moved. Project only the resulting cost. */
export function movementCostFactor(world: SessionWorld, state: SessionState, id: string) {
  const hold = state.encounter?.effects?.find((e) => e.kind === 'grapple' && e.creatureId === id);
  const dragged = hold && state.creatures[hold.targetId];
  return (
    1 +
    (effectOn(state, id, 'prone') ? 1 : 0) +
    (dragged && requireTemplate(world, dragged.templateId).size !== 'tiny' ? 1 : 0)
  );
}
