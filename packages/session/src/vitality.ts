import { abilityModifier } from '@btb/rules';
import { combatProfile, type CombatProfile } from '@btb/content';
import type { CreatureRecord } from './state';
import { equippedTemplate } from './gear';
import type { SessionWorld } from './world';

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
    : combatProfile(equippedTemplate(world, creature), world.content);
  if (!profile || (!creature.aid && !creature.mageArmor && !creature.exhaustion)) return profile;
  return {
    ...profile,
    speedFeet: Math.max(0, profile.speedFeet - 5 * (creature.exhaustion ?? 0)),
    initiative: [...profile.initiative, ...exhaustionPenalty(creature)],
    hitPointMaximum: profile.hitPointMaximum + (creature.aid ?? 0),
    armorClass: creature.mageArmor
      ? Math.max(profile.armorClass, 13 + abilityModifier(profile.dexterity))
      : profile.armorClass,
  };
}

/** SRD 5.2.1 p. 181, all D20 Tests including Initiative. */
export function exhaustionPenalty(creature: CreatureRecord | undefined) {
  return creature?.exhaustion
    ? [
        {
          value: -2 * creature.exhaustion,
          label: 'Exhaustion ' + creature.exhaustion,
          provenance: 'srd-5.2.1' as const,
        },
      ]
    : [];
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
  if (creature.exhaustion === 6) return true;
  const hp = hitPointsOf(world, creature);
  return hp !== undefined && hp.lost >= hp.maximum;
}

/** Able to act at all: not knocked out and not at 0 Hit Points. */
export function isConscious(world: SessionWorld, creature: CreatureRecord): boolean {
  return !creature.effects.includes('knocked-out') && !isDown(world, creature);
}
