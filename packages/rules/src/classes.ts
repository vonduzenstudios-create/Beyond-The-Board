import { z } from 'zod';
import { abilityModifier, type Ability } from './abilities';
import type { ArmorTraining } from './armor';
import type { RollModifier } from './dice';
import type { WeaponProficiency } from './weapons';
import { proficiencyBonusForLevel, totalOf } from './statistics';

/**
 * The SRD 5.2.1 classes' core traits that character statistics need (C1b, ADR 0028): the Hit
 * Point Die, the saving throw proficiencies, (C2a) armour training and (C3c) weapon proficiencies ("Classes", each class's Core
 * Traits table, pp. 28 to 77). Class features, subclasses and the rest of the Core Traits arrive with C3.
 */
export const CLASS_IDS = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
] as const;
export const ClassIdSchema = z.enum(CLASS_IDS);
export type ClassId = z.infer<typeof ClassIdSchema>;

export interface ClassCore {
  readonly name: string;
  readonly hitPointDie: 6 | 8 | 10 | 12;
  readonly savingThrows: readonly [Ability, Ability];
  readonly armorTraining: ArmorTraining;
  readonly weaponProficiencies: readonly WeaponProficiency[];
}

const SIMPLE: WeaponProficiency = { category: 'simple' };
const MARTIAL: WeaponProficiency = { category: 'martial' };

const training = (...kinds: (keyof ArmorTraining)[]): ArmorTraining => ({
  light: kinds.includes('light'),
  medium: kinds.includes('medium'),
  heavy: kinds.includes('heavy'),
  shield: kinds.includes('shield'),
});

export const CLASS_CORE: Readonly<Record<ClassId, ClassCore>> = {
  barbarian: {
    name: 'Barbarian',
    hitPointDie: 12,
    savingThrows: ['strength', 'constitution'],
    armorTraining: training('light', 'medium', 'shield'),
    weaponProficiencies: [SIMPLE, MARTIAL],
  },
  bard: {
    name: 'Bard',
    hitPointDie: 8,
    savingThrows: ['dexterity', 'charisma'],
    armorTraining: training('light'),
    weaponProficiencies: [SIMPLE],
  },
  cleric: {
    name: 'Cleric',
    hitPointDie: 8,
    savingThrows: ['wisdom', 'charisma'],
    armorTraining: training('light', 'medium', 'shield'),
    weaponProficiencies: [SIMPLE],
  },
  druid: {
    name: 'Druid',
    hitPointDie: 8,
    savingThrows: ['intelligence', 'wisdom'],
    armorTraining: training('light', 'shield'),
    weaponProficiencies: [SIMPLE],
  },
  fighter: {
    name: 'Fighter',
    hitPointDie: 10,
    savingThrows: ['strength', 'constitution'],
    armorTraining: training('light', 'medium', 'heavy', 'shield'),
    weaponProficiencies: [SIMPLE, MARTIAL],
  },
  monk: {
    name: 'Monk',
    hitPointDie: 8,
    savingThrows: ['strength', 'dexterity'],
    armorTraining: training(),
    weaponProficiencies: [SIMPLE, { category: 'martial', withAnyOf: ['light'] }],
  },
  paladin: {
    name: 'Paladin',
    hitPointDie: 10,
    savingThrows: ['wisdom', 'charisma'],
    armorTraining: training('light', 'medium', 'heavy', 'shield'),
    weaponProficiencies: [SIMPLE, MARTIAL],
  },
  ranger: {
    name: 'Ranger',
    hitPointDie: 10,
    savingThrows: ['strength', 'dexterity'],
    armorTraining: training('light', 'medium', 'shield'),
    weaponProficiencies: [SIMPLE, MARTIAL],
  },
  rogue: {
    name: 'Rogue',
    hitPointDie: 8,
    savingThrows: ['dexterity', 'intelligence'],
    armorTraining: training('light'),
    weaponProficiencies: [SIMPLE, { category: 'martial', withAnyOf: ['finesse', 'light'] }],
  },
  sorcerer: {
    name: 'Sorcerer',
    hitPointDie: 6,
    savingThrows: ['constitution', 'charisma'],
    armorTraining: training(),
    weaponProficiencies: [SIMPLE],
  },
  warlock: {
    name: 'Warlock',
    hitPointDie: 8,
    savingThrows: ['wisdom', 'charisma'],
    armorTraining: training('light'),
    weaponProficiencies: [SIMPLE],
  },
  wizard: {
    name: 'Wizard',
    hitPointDie: 6,
    savingThrows: ['intelligence', 'wisdom'],
    armorTraining: training(),
    weaponProficiencies: [SIMPLE],
  },
};

export const MAX_CHARACTER_LEVEL = 20;

/**
 * Levels in classes, in the order they were taken: the first is the initial class. Only one class
 * is supported for now (C1b); the list keeps multiclassing a later addition, not a migration.
 */
export interface ClassLevel {
  readonly class: ClassId;
  readonly level: number;
}

/** Total character level: the sum of the class levels ("Multiclassing", p. 25). */
export function characterLevel(classes: readonly ClassLevel[]): number {
  return classes.reduce((sum, entry) => sum + entry.level, 0);
}

/**
 * Proficiency bonus from total character level ("Character Creation", Character Advancement table,
 * p. 23; "Multiclassing", p. 25).
 */
export function characterProficiencyBonus(classes: readonly ClassLevel[]): number {
  return proficiencyBonusForLevel(characterLevel(classes));
}

/** Saving throw proficiencies come from the initial class only ("Multiclassing", p. 25). */
export function classSavingThrows(classes: readonly ClassLevel[]): readonly Ability[] {
  const initial = classes[0];
  return initial ? CLASS_CORE[initial.class].savingThrows : [];
}

/**
 * Weapon proficiencies from the initial class (each class's Core Traits, pp. 28 to 77). What a
 * later class grants when multiclassing is not modelled yet.
 */
export function classWeaponProficiencies(
  classes: readonly ClassLevel[],
): readonly WeaponProficiency[] {
  const initial = classes[0];
  return initial ? CLASS_CORE[initial.class].weaponProficiencies : [];
}

/**
 * Armour and Shield training from the initial class. Training a later class grants when
 * multiclassing is not modelled yet (each class's "As a Multiclass Character" list).
 */
export function classArmorTraining(classes: readonly ClassLevel[]): ArmorTraining {
  const initial = classes[0];
  return initial ? CLASS_CORE[initial.class].armorTraining : training();
}

/**
 * The fixed Hit Points for a level after the first: half the die plus one, before the Constitution
 * modifier ("Character Creation", Fixed Hit Points by Class table, p. 23: 7, 6, 5 or 4).
 */
export function fixedHitPointsPerLevel(hitPointDie: ClassCore['hitPointDie']): number {
  return hitPointDie / 2 + 1;
}

/**
 * Hit Point maximum with fixed Hit Points ("Character Creation", Level 1 Hit Points by Class,
 * p. 22; Gaining a Level, p. 23). Level 1 of the initial class: the die's maximum plus the
 * Constitution modifier. Every later level: the class's fixed value plus the Constitution modifier,
 * at least 1. The Constitution modifier is read from the current score, so a change to it changes
 * every level at once, as the SRD requires.
 */
export function maximumHitPoints(
  classes: readonly ClassLevel[],
  constitution: number,
  /** Further increases, each with its source, such as Dwarven Toughness (C3b). */
  bonuses: readonly RollModifier[] = [],
): { readonly total: number; readonly parts: readonly RollModifier[] } {
  const con = abilityModifier(constitution);
  const parts: RollModifier[] = [];
  let shortfall = 0;
  classes.forEach((entry, index) => {
    const core = CLASS_CORE[entry.class];
    const firstOfAll = index === 0;
    if (firstOfAll) {
      parts.push({
        value: core.hitPointDie,
        label: `${core.name} level 1 (d${core.hitPointDie} maximum)`,
        provenance: 'srd-5.2.1',
      });
    }
    const later = firstOfAll ? entry.level - 1 : entry.level;
    if (later > 0) {
      const fixed = fixedHitPointsPerLevel(core.hitPointDie);
      parts.push({
        value: fixed * later,
        label: `${core.name} ${later} more ${later === 1 ? 'level' : 'levels'} (${fixed} each)`,
        provenance: 'srd-5.2.1',
      });
      // Each later level adds at least 1 Hit Point in all.
      shortfall += Math.max(0, 1 - (fixed + con)) * later;
    }
  });
  const levels = characterLevel(classes);
  if (levels > 0) {
    parts.push({
      value: con * levels,
      label: `Constitution (${con < 0 ? '−' : '+'}${Math.abs(con)} × ${levels})`,
      provenance: 'srd-5.2.1',
    });
  }
  if (shortfall > 0) {
    parts.push({ value: shortfall, label: 'At least 1 per level', provenance: 'implementation' });
  }
  parts.push(...bonuses);
  return { total: totalOf(parts), parts };
}

/**
 * Hit Point Dice: one per level, of each class's die; dice of one type pool together ("Character
 * Creation", p. 22; "Multiclassing", p. 25). Largest die first.
 */
export function hitPointDice(
  classes: readonly ClassLevel[],
): readonly { readonly die: ClassCore['hitPointDie']; readonly count: number }[] {
  const pools = new Map<ClassCore['hitPointDie'], number>();
  for (const entry of classes) {
    const die = CLASS_CORE[entry.class].hitPointDie;
    pools.set(die, (pools.get(die) ?? 0) + entry.level);
  }
  return [...pools.entries()].sort(([a], [b]) => b - a).map(([die, count]) => ({ die, count }));
}

/** SRD 5.2.1 pp. 22, 187. Each Hit Die heals separately, up to full HP. */
export function hitDieHealing(
  roll: number,
  constitutionModifier: number,
  missingHP: number,
): number {
  return Math.min(missingHP, Math.max(1, roll + constitutionModifier));
}

/** SRD 5.2.1 pp. 22, 25, 187. Classes with the same die share a pool. */
export function remainingHitDice(classes: readonly ClassLevel[], spent: readonly number[] = []) {
  return hitPointDice(classes).map(({ die, count }) => ({
    die,
    count,
    left: Math.max(0, count - spent.filter((d) => d === die).length),
  }));
}
