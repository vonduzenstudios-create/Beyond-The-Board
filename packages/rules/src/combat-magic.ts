import type { DamageDice, DamageType } from './weapons';

/** SRD 5.2.1, Spells (individual entries). Creature targets only.
 * All darts or rays use the same chosen target for now. */
export interface SpellRule {
  readonly mode: 'attack' | 'automatic' | 'dexterity' | 'healing';
  readonly rangeFeet: number;
  readonly dice: DamageDice;
  readonly type?: DamageType;
  readonly bonus?: boolean;
  readonly rays?: number;
  readonly extra?: number;
  readonly summary: string;
}

export function combatSpellRule(
  id: string,
  level: number,
  characterLevel: number,
): SpellRule | undefined {
  const count = 1 + [5, 11, 17].filter((n) => characterLevel >= n).length;
  switch (id) {
    case 'fire-bolt':
      return {
        mode: 'attack',
        rangeFeet: 120,
        dice: { count, die: 10 },
        type: 'fire',
        summary: 'Ranged attack · ' + count + 'd10 fire',
      };
    case 'ray-of-frost':
      return {
        mode: 'attack',
        rangeFeet: 60,
        dice: { count, die: 8 },
        type: 'cold',
        summary: 'Ranged attack · ' + count + 'd8 cold · Speed −10 ft',
      };
    case 'sacred-flame':
      return {
        mode: 'dexterity',
        rangeFeet: 60,
        dice: { count, die: 8 },
        type: 'radiant',
        summary: 'Dex save or ' + count + 'd8 radiant',
      };
    case 'guiding-bolt':
      return {
        mode: 'attack',
        rangeFeet: 120,
        dice: { count: level + 3, die: 6 },
        type: 'radiant',
        summary: 'Ranged attack · ' + (level + 3) + 'd6 radiant · next attack has Advantage',
      };
    case 'magic-missile':
      return {
        mode: 'automatic',
        rangeFeet: 120,
        dice: { count: level + 2, die: 4 },
        extra: level + 2,
        type: 'force',
        summary: level + 2 + ' automatic hits on one target · 1d4 + 1 force each',
      };
    case 'scorching-ray':
      return {
        mode: 'attack',
        rangeFeet: 120,
        dice: { count: 2, die: 6 },
        rays: level + 1,
        type: 'fire',
        summary: level + 1 + ' attacks at one target · 2d6 fire each',
      };
    case 'healing-word':
      return {
        mode: 'healing',
        bonus: true,
        rangeFeet: 60,
        dice: { count: 2 * level, die: 4 },
        summary: 'Restore ' + 2 * level + 'd4 + modifier HP',
      };
    case 'cure-wounds':
      return {
        mode: 'healing',
        rangeFeet: 5,
        dice: { count: 2 * level, die: 8 },
        summary: 'Touch · Restore ' + 2 * level + 'd8 + modifier HP',
      };
    default:
      return undefined;
  }
}
