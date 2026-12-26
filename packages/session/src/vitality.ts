import { abilityModifier } from '@btb/rules';
import { combatProfile, type CombatProfile } from '@btb/content';
import type { CreatureRecord } from './state';
import { requireTemplate, type SessionWorld } from './world';

/**
 * Whether a creature is up (ADR 0035): its combat numbers and the Hit Points it has lost (the
 * C5b record). One policy for the fight, admission to rulings, help and their resolution.
 */

import { familiarProfile } from './familiar-forms';
export function profileOf(
  world: SessionWorld,
  creature: CreatureRecord,
): CombatProfile | undefined {
  const profile = creature.familiarOf
    ? familiarProfile(creature.templateId)
    : combatProfile(requireTemplate(world, creature.templateId), world.content);
  if (!profile || (!creature.aid && !creature.mageArmor)) return profile;
  return {
    ...profile,
    hitPointMaximum: profile.hitPointMaximum + (creature.aid ?? 0),
    armorClass: creature.mageArmor
      ? Math.max(profile.armorClass, 13 + abilityModifier(profile.dexterity))
      : profile.armorClass,
  };
}

/** Hit Points lost and the maximum, for a creature with combat numbers. */
export function hitPointsOf(
  world: SessionWorld,
  creature: CreatureRecord,
): { readonly lost: number; readonly maximum: number } | undefined {
  const profile = profileOf(world, creature);
  if (!profile) return undefined;
  return { lost: creature.expended?.hitPointsLost ?? 0, maximum: profile.hitPointMaximum };
}

/** At 0 Hit Points: a monster is dead, anyone else Unconscious (SRD 5.2.1 p. 17). */
export function isDown(world: SessionWorld, creature: CreatureRecord): boolean {
  const hp = hitPointsOf(world, creature);
  return hp !== undefined && hp.lost >= hp.maximum;
}

/** Able to act at all: not knocked out and not at 0 Hit Points. */
export function isConscious(world: SessionWorld, creature: CreatureRecord): boolean {
  return !creature.effects.includes('knocked-out') && !isDown(world, creature);
}
