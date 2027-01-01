import { characterBuild } from '@btb/content';
import type { CombatEffect } from '@btb/protocol';
import type { CombatAttack, DamageDefenses } from '@btb/rules';
import type { CreatureRecord, EncounterRecord, SessionState } from './state';
import { gearOf } from './gear';
import { requireTemplate, type SessionWorld } from './world';

/** SRD 5.2.1 pp. 28–29. One turn is not a round. Check the
 * current actor as well as the round to exclude reactions on other turns.
 * The round of entry stays fixed. Value records the last extension. */
export function activeRage(state: SessionState, id: string) {
  return state.encounter?.effects?.find((e) => e.kind === 'rage' && e.targetId === id);
}

/** SRD p. 29. The player can keep the ordinary ability for each check. */
export function canUsePrimalKnowledge(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
) {
  return (
    !!activeRage(state, actor.entityId) &&
    !!characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'primal-knowledge',
    )
  );
}

export function renewedRage(encounter: EncounterRecord, id: string): CombatEffect | undefined {
  const effect = encounter.effects?.find((e) => e.kind === 'rage' && e.targetId === id);
  if (
    !effect ||
    encounter.turn?.creatureId !== id ||
    encounter.round <= (effect.value ?? effect.round) ||
    encounter.round >= effect.round + 99
  )
    return;
  return { ...effect, value: encounter.round };
}

export function rageAction(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  left: number | undefined,
) {
  const fight = state.encounter,
    id = actor.entityId;
  if (
    left === undefined ||
    !fight?.turn ||
    fight.turn.creatureId !== id ||
    fight.turn.bonusUsed ||
    fight.roll ||
    state.attention
  )
    return;
  if (
    gearOf(world, actor).some((stack) => {
      const item = world.content.items.get(stack.item);
      return stack.equipped && item?.kind === 'armor' && item.armor.category === 'heavy';
    })
  )
    return;
  if (activeRage(state, id)) {
    if (renewedRage(fight, id)) return { action: 'extend-rage' as const, left };
  } else if (left > 0) return { action: 'rage' as const, left };
  return undefined;
}

/** The supported Barbarian levels (1–5) grant +2. Keep this separate from
 * the ability modifier, which a Light extra attack can lose. */
export function rageDamage(state: SessionState, id: string, attack: CombatAttack): number {
  return attack.attackAbility === 'strength' && activeRage(state, id) ? 2 : 0;
}

export function rageDefenses(
  state: SessionState,
  id: string,
  base: DamageDefenses | undefined,
): DamageDefenses | undefined {
  if (!activeRage(state, id)) return base;
  return {
    ...base,
    resistances: [...(base?.resistances ?? []), 'bludgeoning', 'piercing', 'slashing'],
  };
}
