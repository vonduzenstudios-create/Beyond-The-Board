import { z } from 'zod';
import { abilityModifier, type Ability } from './abilities';
import type { Contribution } from './contributions';
import { DamageTypeSchema, type DamageType } from './damage-types';
import type { RollEdge, RollModifier } from './dice';
import type { Provenance } from './provenance';
import { abilityScore, totalOf, type CreatureStatistics } from './statistics';

/**
 * Weapons (C3c, ADR 0031). Page numbers are the SRD 5.2.1 PDF's: "Equipment", Weapons, Weapon
 * Proficiency, Properties and Mastery Properties (pp. 89 to 90), the Weapons table (p. 91);
 * "Playing the Game", Attack Rolls (p. 7) and Damage Rolls (p. 16). Attack and damage numbers are
 * derived and shown only: there are no attacks in play yet.
 */

export { DamageTypeSchema, type DamageType };

export const WeaponCategorySchema = z.enum(['simple', 'martial']);
export type WeaponCategory = z.infer<typeof WeaponCategorySchema>;

/** Mastery properties (p. 90): usable only with a feature such as Weapon Mastery. */
export const WeaponMasterySchema = z.enum([
  'cleave',
  'graze',
  'nick',
  'push',
  'sap',
  'slow',
  'topple',
  'vex',
]);
export type WeaponMastery = z.infer<typeof WeaponMasterySchema>;

/** Ammunition types (Ammunition table, p. 96). */
export const AmmunitionTypeSchema = z.enum([
  'arrow',
  'bolt',
  'firearm-bullet',
  'sling-bullet',
  'needle',
]);
export type AmmunitionType = z.infer<typeof AmmunitionTypeSchema>;

/** Damage dice such as 1d8. */
export const DamageDiceSchema = z.strictObject({
  count: z.number().int().min(1).max(10),
  die: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]),
});
export type DamageDice = z.infer<typeof DamageDiceSchema>;

/** A weapon's damage: dice, or a fixed amount (the Blowgun's 1, p. 91). */
export const WeaponDamageSchema = z.union([
  z.strictObject({ dice: DamageDiceSchema, type: DamageTypeSchema }),
  z.strictObject({ flat: z.number().int().min(1).max(20), type: DamageTypeSchema }),
]);
export type WeaponDamage = z.infer<typeof WeaponDamageSchema>;

/** Normal and long range in feet ("Range", p. 90). */
export const WeaponRangeSchema = z
  .strictObject({
    normal: z.number().int().positive().multipleOf(5),
    long: z.number().int().positive().multipleOf(5),
  })
  .refine((range) => range.long >= range.normal, { message: 'long range is at least normal' });
export type WeaponRange = z.infer<typeof WeaponRangeSchema>;

/**
 * The Properties column (pp. 89 to 90) as fields. Lance's "Two-Handed (unless mounted)" is
 * `twoHanded: "unless-mounted"`.
 */
export const WeaponPropertiesSchema = z.strictObject({
  ammunition: z.strictObject({ range: WeaponRangeSchema, type: AmmunitionTypeSchema }).optional(),
  finesse: z.boolean().default(false),
  heavy: z.boolean().default(false),
  light: z.boolean().default(false),
  loading: z.boolean().default(false),
  reach: z.boolean().default(false),
  thrown: z.strictObject({ range: WeaponRangeSchema }).optional(),
  twoHanded: z.union([z.boolean(), z.literal('unless-mounted')]).default(false),
  /** Two-handed damage dice ("Versatile", p. 90). */
  versatile: DamageDiceSchema.optional(),
});
export type WeaponProperties = z.infer<typeof WeaponPropertiesSchema>;

/** A weapon's columns from the Weapons table (p. 91). */
export const WeaponSpecSchema = z
  .strictObject({
    category: WeaponCategorySchema,
    /** Melee or Ranged (p. 89). */
    type: z.enum(['melee', 'ranged']),
    damage: WeaponDamageSchema,
    properties: WeaponPropertiesSchema.prefault({}),
    mastery: WeaponMasterySchema,
  })
  .superRefine((spec, context) => {
    if (spec.properties.ammunition && spec.type !== 'ranged') {
      context.addIssue({
        code: 'custom',
        message: 'only a Ranged weapon has the Ammunition property',
        path: ['properties', 'ammunition'],
      });
    }
    if (spec.properties.versatile && spec.properties.twoHanded !== false) {
      context.addIssue({
        code: 'custom',
        message: 'a Versatile weapon is not Two-Handed',
        path: ['properties', 'versatile'],
      });
    }
  });
export type WeaponSpec = z.infer<typeof WeaponSpecSchema>;

/** The weapon properties a proficiency can be limited to (Monk, Rogue, pp. 49, 61). */
export type QualifyingProperty = 'finesse' | 'light';

/**
 * A weapon proficiency: a category, optionally only for weapons with one of some properties
 * ("Martial weapons that have the Finesse or Light property", p. 61), or one weapon by id.
 */
export type WeaponProficiency =
  | {
      readonly category: WeaponCategory;
      readonly withAnyOf?: readonly QualifyingProperty[] | undefined;
    }
  | { readonly weapon: string };

/** Whether any of the proficiencies covers this weapon (p. 89). */
export function weaponProficient(
  proficiencies: readonly WeaponProficiency[],
  weapon: { readonly id: string; readonly spec: WeaponSpec },
): boolean {
  return proficiencies.some((proficiency) => {
    if ('weapon' in proficiency) return proficiency.weapon === weapon.id;
    if (proficiency.category !== weapon.spec.category) return false;
    const qualifying = proficiency.withAnyOf;
    return !qualifying || qualifying.some((property) => weapon.spec.properties[property]);
  });
}

/** A weapon as an attack reads it: the definition's id, name and provenance with its columns. */
export interface WeaponRef {
  readonly id: string;
  readonly name: string;
  readonly provenance: Provenance;
  readonly spec: WeaponSpec;
}

export interface WeaponAttack {
  /** The equipped shield occupies the second hand needed to attack or load. */
  readonly blockedByShield?: true;
  readonly weapon: WeaponRef;
  /** The ability used for the attack and damage rolls: the higher one for Finesse. */
  readonly ability: Ability;
  readonly proficient: boolean;
  readonly attackBonus: { readonly total: number; readonly parts: readonly RollModifier[] };
  readonly damage: {
    readonly dice?: DamageDice | undefined;
    readonly flat?: number | undefined;
    /** Two-handed dice of a Versatile weapon. */
    readonly versatileDice?: DamageDice | undefined;
    readonly type: DamageType;
    /** Added to the dice; empty for fixed damage, which takes no ability modifier (p. 16). */
    readonly modifier: { readonly total: number; readonly parts: readonly RollModifier[] };
  };
  /** Reach in feet for a melee attack: 5, or 10 with Reach (p. 90). */
  readonly reachFeet?: number | undefined;
  /** Normal and long range for a ranged or thrown attack. */
  readonly range?: WeaponRange | undefined;
  /** Disadvantage that always applies, such as a Heavy weapon below 13 (p. 89). */
  readonly edges: readonly RollEdge[];
  readonly mastery: WeaponMastery;
}

/**
 * Attack bonus and damage modifier with a weapon (pp. 7, 16, 89): Strength for a Melee weapon
 * (also when thrown), Dexterity for a Ranged one; the Proficiency Bonus only with proficiency.
 * Finesse lets the player choose Strength or Dexterity (p. 89); until a player can choose, the
 * higher is shown, Strength on a tie (an `implementation` default, like the highest Armor Class). The weapon's columns carry its item's provenance, the
 * universal rules the SRD's.
 */
export function weaponAttack(
  stats: CreatureStatistics,
  weapon: WeaponRef,
  proficient: boolean,
  /** Bonuses to attack rolls, such as Archery's +2 with Ranged weapons (C3d). */
  contributions: readonly Contribution[] = [],
  wearingShield = false,
): WeaponAttack {
  const spec = weapon.spec;
  const strength = abilityModifier(abilityScore(stats, 'strength'));
  const dexterity = abilityModifier(abilityScore(stats, 'dexterity'));
  const base: Ability = spec.type === 'melee' ? 'strength' : 'dexterity';
  const ability: Ability = spec.properties.finesse
    ? dexterity > strength
      ? 'dexterity'
      : 'strength'
    : base;
  const modifier = ability === 'strength' ? strength : dexterity;
  const abilityPart: RollModifier = {
    value: modifier,
    label: `${ability === 'strength' ? 'Strength' : 'Dexterity'} modifier${spec.properties.finesse ? ' (Finesse)' : ''}`,
    provenance: 'srd-5.2.1',
  };
  const attackParts: RollModifier[] = [abilityPart];
  if (proficient) {
    attackParts.push({
      value: stats.proficiencyBonus,
      label: 'Proficiency Bonus (weapon proficiency)',
      provenance: 'srd-5.2.1',
    });
  }
  for (const c of contributions) {
    if (c.target === 'weapon-attack' && c.weaponType === spec.type) {
      attackParts.push({ value: c.value, label: c.label, provenance: c.provenance });
    }
  }
  const damageParts: RollModifier[] = 'flat' in spec.damage ? [] : [abilityPart];
  const edges: RollEdge[] = [];
  if (spec.properties.heavy) {
    const needed: Ability = spec.type === 'melee' ? 'strength' : 'dexterity';
    if (abilityScore(stats, needed) < 13) {
      edges.push({
        effect: 'disadvantage',
        label: `Heavy weapon: ${needed === 'strength' ? 'Strength' : 'Dexterity'} below 13`,
        provenance: 'srd-5.2.1',
      });
    }
  }
  const range = spec.properties.ammunition?.range ?? spec.properties.thrown?.range;
  return {
    weapon,
    // SRD 5.2.1 pp. 89–92. No mounted combat or preloaded ammunition.
    ...(wearingShield && (spec.properties.twoHanded || spec.properties.ammunition)
      ? { blockedByShield: true as const }
      : {}),
    ability,
    proficient,
    attackBonus: { total: totalOf(attackParts), parts: attackParts },
    damage: {
      dice: 'dice' in spec.damage ? spec.damage.dice : undefined,
      flat: 'flat' in spec.damage ? spec.damage.flat : undefined,
      versatileDice: wearingShield ? undefined : spec.properties.versatile,
      type: spec.damage.type,
      modifier: { total: totalOf(damageParts), parts: damageParts },
    },
    reachFeet: spec.type === 'melee' ? (spec.properties.reach ? 10 : 5) : undefined,
    range,
    edges,
    mastery: spec.mastery,
  };
}
