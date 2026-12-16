import { z } from 'zod';
import { abilityModifier, type Ability } from './abilities';
import type { RollModifier } from './dice';
import { proficiencyBonusForLevel, totalOf } from './statistics';

/**
 * The SRD 5.2.1 classes' core traits that character statistics need (C1b, ADR 0028): the Hit
 * Point Die and the saving throw proficiencies ("Classes", each class's Core Traits table,
 * pp. 28 to 77). Class features, subclasses and the rest of the Core Traits arrive with C3.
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
}

export const CLASS_CORE: Readonly<Record<ClassId, ClassCore>> = {
  barbarian: { name: 'Barbarian', hitPointDie: 12, savingThrows: ['strength', 'constitution'] },
  bard: { name: 'Bard', hitPointDie: 8, savingThrows: ['dexterity', 'charisma'] },
  cleric: { name: 'Cleric', hitPointDie: 8, savingThrows: ['wisdom', 'charisma'] },
  druid: { name: 'Druid', hitPointDie: 8, savingThrows: ['intelligence', 'wisdom'] },
  fighter: { name: 'Fighter', hitPointDie: 10, savingThrows: ['strength', 'constitution'] },
  monk: { name: 'Monk', hitPointDie: 8, savingThrows: ['strength', 'dexterity'] },
  paladin: { name: 'Paladin', hitPointDie: 10, savingThrows: ['wisdom', 'charisma'] },
  ranger: { name: 'Ranger', hitPointDie: 10, savingThrows: ['strength', 'dexterity'] },
  rogue: { name: 'Rogue', hitPointDie: 8, savingThrows: ['dexterity', 'intelligence'] },
  sorcerer: { name: 'Sorcerer', hitPointDie: 6, savingThrows: ['constitution', 'charisma'] },
  warlock: { name: 'Warlock', hitPointDie: 8, savingThrows: ['wisdom', 'charisma'] },
  wizard: { name: 'Wizard', hitPointDie: 6, savingThrows: ['intelligence', 'wisdom'] },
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
