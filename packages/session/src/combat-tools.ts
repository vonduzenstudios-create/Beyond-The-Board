import { characterBuild, characterDefenses, creatureStatistics } from '@btb/content';
import type { CombatDice, CombatEffect } from '@btb/protocol';
import {
  abilityModifier,
  armorCheckEdges,
  grappleCostsExtra,
  armorTestEdges,
  checkAdvantageEdges,
  checkBonusModifiers,
  SKILL_ABILITIES,
  abilityCheckModifiers,
  attackRequest,
  savingThrowModifiers,
  type CoverBonus,
  coverLabel,
  SLOW_MASTERY_FEET,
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
import type { Prepared } from './combat-magic';
import type { PendingEvent } from './handlers/types';
import type { SessionState, CreatureRecord } from './state';
import { profileOf, exhaustionPenalty, isConscious } from './vitality';
import { equippedTemplate } from './gear';
import { requireTemplate, type SessionWorld } from './world';

/** Equal castings don't combine. Earlier wards can become active again
 * if the most recent one ends first (SRD 5.2.1 p. 106). */
export function energyWard(state: SessionState, targetId: string) {
  return state.encounter?.effects?.findLast(
    (e) => e.targetId === targetId && e.kind === 'protection-from-energy',
  );
}

export function effectOn(state: SessionState, id: string, kind: CombatEffect['kind']) {
  return state.encounter?.effects?.find((e) => e.kind === kind && e.targetId === id);
}

/** SRD 5.2.1 pp. 65–66. Class list overlap does not make a spell
 * from Magic Initiate a Sorcerer spell. Always check the paid source. */
export function innateSorcery(state: SessionState, actorId: string, source?: string) {
  return source === 'sorcerer' && !!effectOn(state, actorId, 'innate-sorcery');
}
/** Derive both the preview and the actual spell DC from the casting source. */
export function spellSaveDc(state: SessionState, actorId: string, prepared: Prepared) {
  return (
    prepared.numbers.saveDc.total + (innateSorcery(state, actorId, prepared.option.source) ? 1 : 0)
  );
}

/** SRD 5.2.1 p.138. Guidance applies to every check using the selected skill.
 * Duplicate castings never add more than one die. The d4 is separate from advantage. */
export function guidedCheck(
  state: SessionState,
  actorId: string,
  skill: Skill | undefined,
  request: DiceRequest,
  ability?: Ability,
): DiceRequest {
  request = {
    ...request,
    modifiers: [...request.modifiers, ...exhaustionPenalty(state.creatures[actorId])],
  };
  const poisoned = effectOn(state, actorId, 'poisoned');
  const strength = ability === 'strength' && effectOn(state, actorId, 'rage');
  if (poisoned || strength) {
    const edges: RollEdge[] = [...(request.edges ?? [])];
    if (strength) edges.push({ effect: 'advantage', label: 'Rage', provenance: 'srd-5.2.1' });
    if (poisoned)
      edges.push({ effect: 'disadvantage', label: 'Poisoned', provenance: 'srd-5.2.1' });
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

/** Immediate combat checks use the same feature and equipment contributions
 * as other ability checks. Guidance, Poisoned and Exhaustion apply once. */
export function combatSkillCheck(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  skill: Skill,
  purpose?: 'escape-grapple',
  primalKnowledge = false,
): DiceRequest {
  const template = equippedTemplate(world, actor);
  const build = characterBuild(template, world.content);
  const contributions = build?.contributions ?? [];
  const check = {
    skill,
    ability: primalKnowledge ? ('strength' as const) : SKILL_ABILITIES[skill],
  };
  const modifiers = [
    ...abilityCheckModifiers(statsOf(world, actor), check),
    ...checkBonusModifiers(contributions, check),
  ];
  const edges = [
    ...checkAdvantageEdges(contributions, check),
    ...armorCheckEdges(characterDefenses(template, world.content)?.penalties ?? [], check),
  ];
  // SRD pp. 85–86. Only checks to end the condition, never the initial save.
  if (
    purpose === 'escape-grapple' &&
    (skill === 'athletics' || skill === 'acrobatics') &&
    effectOn(state, actor.entityId, 'grapple') &&
    build?.combatFeatures.has('powerful-build-escape')
  )
    edges.push({ effect: 'advantage', label: 'Powerful Build', provenance: 'srd-5.2.1' });
  return guidedCheck(
    state,
    actor.entityId,
    skill,
    {
      ...attackRequest(modifiers, edges),
      purpose: 'ability-check',
    },
    check.ability,
  );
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
  // SRD 5.2.1 pp. 106 and 162. Count each spell once even if two
  // casters maintain separate instances of Shield of Faith.
  return (
    profileOf(world, actor)!.armorClass +
    (effectOn(state, actor.entityId, 'shield') ? 5 : 0) +
    (effectOn(state, actor.entityId, 'shield-of-faith') ? 2 : 0)
  );
}
export function unarmed(world: SessionWorld, actor: CreatureRecord): CombatAttack {
  const stats = statsOf(world, actor),
    strength = abilityModifier(stats.abilities?.strength ?? 10);
  return {
    id: 'unarmed-strike',
    name: 'Unarmed Strike',
    attackAbility: 'strength',
    type: 'melee',
    provenance: 'srd-5.2.1',
    reachFeet: 5,
    edges: armorTestEdges(
      characterDefenses(equippedTemplate(world, actor), world.content)?.penalties ?? [],
      'strength',
    ),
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
/** Keep the faces and total as rolled, before applying an outcome. */
export function diceOf(
  request: DiceRequest,
  rawDice: readonly RawDie[],
  method: CombatDice['method'],
  initiatedBy: CombatDice['initiatedBy'],
): CombatDice & { readonly natural: number } {
  const resolved = resolveRoll(request, rawDice);
  return {
    method,
    initiatedBy,
    rawDice: rawDice.map((die) => ({ ...die })),
    kept: resolved.terms.flatMap((term) => [...term.kept]),
    ...(request.bane ? { bane: true as const } : {}),
    ...(request.savageAttacker ? { savageSetSize: request.terms[0]!.count } : {}),
    ...(request.greatWeaponFighting ? { greatWeaponFighting: true as const } : {}),
    modifierTotal: resolved.modifierTotal,
    total: resolved.total,
    natural: resolved.terms[0]?.kept[0] ?? 0,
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
export function attackOrSaveModifiers(state: SessionState, id: string, request: DiceRequest) {
  request.modifiers = [...request.modifiers, ...exhaustionPenalty(state.creatures[id])];
  if (effectOn(state, id, 'bless')) request.terms.push({ count: 1, sides: 4 });
  // Roll each distinct spell once. Bane is always the last face.
  if (effectOn(state, id, 'bane')) {
    request.terms.push({ count: 1, sides: 4 });
    request.bane = true;
  }
  return request;
}
/** SRD 5.2.1 pp. 48–49, 63. Tactical Shift, Remarkable Athlete and Withdraw
 * use current Speed, independent of movement already spent. */
export function halfSpeedFeet(world: SessionWorld, state: SessionState, actor: CreatureRecord) {
  return Math.floor(combatSpeed(world, state, actor) / 2);
}

export function combatSpeed(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  effects = state.encounter?.effects,
) {
  if (
    state.encounter?.turn?.creatureId === creature.entityId &&
    state.encounter.turn.aimed &&
    effects === state.encounter.effects
  )
    return 0;
  if (
    effects?.some(
      (e) =>
        (e.kind === 'grapple' || e.kind === 'paralyzed' || e.kind === 'restrained') &&
        e.targetId === creature.entityId,
    )
  )
    return 0;
  // SRD 5.2.1 p. 145. Overlapping Longstrider effects grant one
  // increase. An effect fixing Speed at zero still takes priority.
  const swift = effects?.some((e) => e.kind === 'longstrider' && e.targetId === creature.entityId);
  const frost = effects?.some((e) => e.kind === 'ray-of-frost' && e.targetId === creature.entityId);
  const slow = effects?.some((e) => e.kind === 'slow' && e.targetId === creature.entityId);
  return Math.max(
    0,
    profileOf(world, creature)!.speedFeet +
      (swift ? 10 : 0) -
      (frost ? 10 : 0) -
      (slow ? SLOW_MASTERY_FEET : 0),
  );
}

/** SRD 5.2.1 pp. 29, 92, 181, 191. Resolve automatic failures before
 * drawing any dice. A reason for Advantage and a penalty can cancel. */
export function savingThrowRequest(
  world: SessionWorld,
  state: SessionState,
  target: CreatureRecord,
  ability: Ability,
  cover: CoverBonus = 0,
  source?: string,
): DiceRequest | string {
  const edges: RollEdge[] = [];
  // SRD 5.2.1 p. 84. Only saves to avoid or end Poisoned qualify.
  if (
    source === 'cunning-poison' &&
    characterBuild(equippedTemplate(world, target), world.content)?.combatFeatures.has(
      'dwarven-resilience',
    )
  )
    edges.push({ effect: 'advantage', label: 'Dwarven Resilience', provenance: 'srd-5.2.1' });
  if (source === 'cunning-poison' && effectOn(state, target.entityId, 'protection-from-poison'))
    edges.push({ effect: 'advantage', label: 'Protection from Poison', provenance: 'srd-5.2.1' });
  if (
    source === 'shatter' &&
    ability === 'constitution' &&
    requireTemplate(world, target.templateId).creatureType === 'construct'
  )
    edges.push({
      effect: 'disadvantage',
      label: 'Shatter against a Construct',
      provenance: 'srd-5.2.1',
    });
  if (ability === 'strength' || ability === 'dexterity') {
    if (effectOn(state, target.entityId, 'paralyzed')) return 'automatic failure (Paralyzed)';
    if (!isConscious(world, target)) return 'automatic failure (Unconscious)';
    const template = equippedTemplate(world, target);
    const penalties = characterDefenses(template, world.content)?.penalties ?? [];
    edges.push(...armorTestEdges(penalties, ability));
    if (ability === 'strength' && effectOn(state, target.entityId, 'rage'))
      edges.push({ effect: 'advantage', label: 'Rage', provenance: 'srd-5.2.1' });
    if (ability === 'dexterity') {
      // SRD 5.2.1 p. 187. Keep normal edge cancellation and cover.
      if (effectOn(state, target.entityId, 'restrained'))
        edges.push({ effect: 'disadvantage', label: 'Restrained', provenance: 'srd-5.2.1' });
      if (characterBuild(template, world.content)?.combatFeatures.has('danger-sense'))
        edges.push({ effect: 'advantage', label: 'Danger Sense', provenance: 'srd-5.2.1' });
      if (effectOn(state, target.entityId, 'dodge') && combatSpeed(world, state, target) > 0)
        edges.push({ effect: 'advantage', label: 'Dodge', provenance: 'srd-5.2.1' });
    }
  }
  // Both Gnome lineages have this regardless of their spellcasting choice (p. 85).
  if (
    (ability === 'intelligence' || ability === 'wisdom' || ability === 'charisma') &&
    characterBuild(equippedTemplate(world, target), world.content)?.combatFeatures.has(
      'gnomish-cunning',
    )
  )
    edges.push({ effect: 'advantage', label: 'Gnomish Cunning', provenance: 'srd-5.2.1' });
  const parts = [...savingThrowModifiers(statsOf(world, target), ability)];
  if (cover && ability === 'dexterity')
    parts.push({ value: cover, label: coverLabel(cover), provenance: 'srd-5.2.1' });
  return attackOrSaveModifiers(state, target.entityId, {
    ...attackRequest(parts, edges),
    purpose: 'saving-throw',
  });
}

/** Preserve the system roll in the action that uses it. Neither saves
 * nor immediate skill checks have a separate player roll prompt. */
export function combatActionDice(
  state: SessionState,
  request: DiceRequest,
  events: PendingEvent[],
): CombatDice {
  const { natural: _natural, ...dice } = diceOf(
    request,
    virtualDice(state, request, events),
    'virtual',
    'system',
  );
  return dice;
}

export function save(
  world: SessionWorld,
  state: SessionState,
  target: CreatureRecord,
  ability: Ability,
  dc: number,
  events: PendingEvent[],
  cover: CoverBonus = 0,
  source?: string,
) {
  const request = savingThrowRequest(world, state, target, ability, cover, source);
  if (typeof request === 'string') return { total: request, success: false };
  const dice = combatActionDice(state, request, events);
  // The action's audience protects rolls outside party sight. Do not
  // expose extra detail on a foe with the Hidden condition.
  return {
    total: dice.total,
    success: dice.total >= dc,
    record:
      target.faction !== 'party' && effectOn(state, target.entityId, 'hidden')
        ? undefined
        : { roll: { kind: 'save' as const, dice } },
  };
}

export function hasNimbleness(world: SessionWorld, actor: CreatureRecord) {
  return !!characterBuild(
    requireTemplate(world, actor.templateId),
    world.content,
  )?.combatFeatures.has('halfling-nimbleness');
}

/** SRD 5.2.1 pp. 87, 182. Dragging and crawling are separate
 * costs. Terrain is added by the pathfinder for each step. */
export function movementCostFactor(world: SessionWorld, state: SessionState, id: string) {
  const base = effectOn(state, id, 'prone') ? 2 : 1;
  const hold = state.encounter?.effects?.find((e) => e.kind === 'grapple' && e.creatureId === id);
  const actor = state.creatures[id];
  const dragged = hold && state.creatures[hold.targetId];
  if (!actor || !dragged) return base;
  const template = requireTemplate(world, actor.templateId);
  const fast = !!characterBuild(template, world.content)?.combatFeatures.has('fast-wrestler');
  const extra = grappleCostsExtra(
    template.size,
    requireTemplate(world, dragged.templateId).size,
    fast,
  );
  return base + (extra ? 1 : 0);
}
