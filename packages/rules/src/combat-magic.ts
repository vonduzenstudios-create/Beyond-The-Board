import type { DamageDice, DamageType } from './weapons';

/** SRD 5.2.1, individual spell entries. Area damage uses one roll
 * and separate saves. Other multi-target spells have their own rules. */
export function areaSaveAbility(id: string | undefined): 'dexterity' | 'constitution' | undefined {
  switch (id) {
    case 'thunderwave':
    case 'shatter':
      return 'constitution';
    case 'burning-hands':
    case 'lightning-bolt':
    case 'fireball':
      return 'dexterity';
    default:
      return;
  }
}

/** SRD 5.2.1, individual spell entries. These spells call for an
 * initial save. Sanctuary can trigger later when a creature attacks. */
export function initialSpellSaveAbility(id: string) {
  switch (id) {
    case 'bane':
      return 'charisma' as const;
    case 'command':
    case 'hold-person':
      return 'wisdom' as const;
    case 'inflict-wounds':
    case 'blindness-deafness':
      return 'constitution' as const;
    case 'sacred-flame':
      return 'dexterity' as const;
    default:
      return areaSaveAbility(id);
  }
}

/** SRD 5.2.1, Command and Resistance. Preserve the Spellbook's option order. */
export const COMMAND_WORDS = ['halt', 'grovel', 'flee', 'approach', 'drop'] as const;
export const RESISTANCE_TYPES = [
  'piercing',
  'bludgeoning',
  'slashing',
  'acid',
  'cold',
  'fire',
  'lightning',
  'necrotic',
  'poison',
  'radiant',
  'thunder',
] as const satisfies readonly DamageType[];

/** SRD 5.2.1 p. 157. One chosen type for Protection from Energy. */
export const ENERGY_TYPES = [
  'acid',
  'cold',
  'fire',
  'lightning',
  'thunder',
] as const satisfies readonly DamageType[];

/** SRD 5.2.1, Spells, individual entries. */
export interface SpellRule {
  readonly mode:
    'attack' | 'automatic' | 'dexterity' | 'constitution' | 'healing' | 'effect' | 'area';
  /** A successful single-target save still deals half damage. */
  readonly halfOnSave?: true;
  readonly kind?:
    | 'party'
    | 'teleport'
    | 'cube'
    | 'cone'
    | 'line'
    | 'sphere'
    | 'shield'
    | 'condition'
    | 'command'
    | 'weapon'
    | 'resistance'
    | 'ruling'
    | 'lengthy';
  readonly limit?: number;
  readonly concentration?: boolean;
  readonly rangeFeet: number;
  readonly dice: DamageDice;
  readonly type?: DamageType;
  readonly bonus?: boolean;
  readonly rays?: number;
  readonly extra?: number;
  readonly summary: string;
}

/** SRD 5.2.1 p. 107. Aid uses the strongest bonus on a target. */
export function aidBonus(level: number) {
  return 5 * (level - 1);
}

/** Explicit groups use the chosen slot. A single target automatically
 * receives every dart or ray. Areas use their own affected-creature list. */
export function spellGroupProblem(rule: SpellRule, ids: readonly string[]) {
  const split = rule.rays ?? rule.extra;
  if (split) {
    if (ids.length !== 1 && ids.length !== split)
      return (
        'Name one target for all hits or assign all ' + split + (rule.rays ? ' rays.' : ' darts.')
      );
    return;
  }
  const max = rule.limit ?? 1;
  if (!ids.length || ids.length > max)
    return 'This slot allows up to ' + max + (max === 1 ? ' target.' : ' targets.');
  if (new Set(ids).size !== ids.length) return 'Choose each target only once for this spell.';
  return undefined;
}

export function combatSpellRule(
  id: string,
  level: number,
  characterLevel: number,
): SpellRule | undefined {
  const count = 1 + [5, 11, 17].filter((n) => characterLevel >= n).length;
  const effect = (
    rangeFeet: number,
    summary: string,
    extra: Partial<SpellRule> = {},
  ): SpellRule => ({
    mode: 'effect',
    kind: 'party',
    rangeFeet,
    summary,
    dice: { count: 0, die: 4 },
    ...extra,
  });
  switch (id) {
    // SRD 5.2.1 p. 163. Each cantrip upgrade doubles the range.
    case 'spare-the-dying':
      return effect(
        15 * 2 ** (count - 1),
        'Stabilize a dying ally at 0 HP · no healing or Medicine check',
      );
    case 'light':
      return effect(5, 'Touch an object · 20 ft bright and 20 ft dim light · 1 hour', {
        kind: 'ruling',
      });
    case 'mage-hand':
      return effect(30, 'Manipulate an object up to 10 lb · no attacks or magic items · 1 minute', {
        kind: 'ruling',
      });
    case 'minor-illusion':
      return effect(30, 'Create a sound or an image of an object up to a 5-foot Cube · 1 minute', {
        kind: 'ruling',
      });
    case 'thaumaturgy':
      return effect(30, 'A minor wonder such as a booming voice or flickering flames', {
        kind: 'ruling',
      });
    case 'mending':
    case 'prayer-of-healing':
    case 'find-familiar':
      return effect(
        id === 'mending' ? 5 : id === 'find-familiar' ? 10 : 30,
        id === 'mending' ? '1 minute' : id === 'find-familiar' ? '1 hour or Ritual' : '10 minutes',
        { kind: 'lengthy' },
      );
    case 'guidance':
      return effect(5, 'Choose a skill · +1d4 to each matching check · 1 minute', {
        concentration: true,
      });
    case 'protection-from-poison':
      return effect(
        5,
        'Touch an ally · end Poisoned, resist Poison damage and gain Advantage on saves against Poisoned for up to 1 hour in combat',
      );
    case 'lesser-restoration':
      return effect(5, 'End one condition · Blinded, Deafened, Paralyzed or Poisoned', {
        bonus: true,
      });
    case 'protection-from-evil-and-good':
      return effect(
        5,
        'Consumes Holy Water · Disadvantage on attacks by Aberrations, Celestials, Elementals, Fey, Fiends and Undead · 10 minutes',
        { concentration: true },
      );
    case 'aid':
      return effect(30, 'Up to three · +' + aidBonus(level) + ' current and maximum HP · 8 hours', {
        limit: 3,
      });
    case 'longstrider':
      return effect(
        5,
        'Touch · +10 ft Speed · up to ' +
          level +
          (level === 1 ? ' target' : ' targets') +
          ' · 1 hour in combat',
        { limit: level },
      );
    case 'mirror-image':
      return effect(
        0,
        'Self · 3 duplicates · roll 1d6 per duplicate on a hit · any 3+ diverts it · 1 minute',
      );
    case 'mage-armor':
      return effect(5, 'Unarmored ally · base AC 13 + Dex · 8 hours');
    // SRD 5.2.1 p. 112. Pick a group of visible foes.
    case 'bane':
      return effect(
        30,
        'Up to ' + (level + 2) + ' foes · Charisma save · −1d4 on attacks and saves · 1 minute',
        {
          kind: 'condition',
          limit: level + 2,
          concentration: true,
        },
      );
    case 'bless':
      return effect(30, 'Add 1d4 to attacks and saves · 1 minute', {
        limit: level + 2,
        concentration: true,
      });
    case 'shield':
      return effect(0, 'Automatically spend the lowest slot and Reaction when +5 AC blocks a hit', {
        kind: 'shield',
      });
    case 'shield-of-faith':
      return effect(60, 'One ally gains +2 AC · Concentration up to 10 minutes in combat', {
        bonus: true,
        concentration: true,
      });
    case 'sanctuary':
      return effect(30, 'Attackers must pass a Wisdom save · 1 minute', { bonus: true });
    case 'command':
      return effect(60, 'Wisdom save or obey one word next turn', {
        kind: 'command',
        limit: level,
      });
    case 'protection-from-energy':
      return effect(
        5,
        'Touch a willing ally · Resistance to one energy type · Concentration up to 1 hour in combat',
        { kind: 'resistance', concentration: true },
      );
    case 'resistance':
      return effect(5, 'Reduce one damage type by 1d4 once per turn', {
        kind: 'resistance',
        concentration: true,
      });
    case 'misty-step':
      return effect(30, 'Teleport to a visible empty space', { kind: 'teleport', bonus: true });
    case 'shatter':
      return {
        kind: 'sphere',
        mode: 'area',
        type: 'thunder',
        rangeFeet: 60,
        dice: { count: level + 1, die: 8 },
        summary:
          '10 ft radius · ' +
          (level + 1) +
          'd8 thunder · Con save for half · Constructs have Disadvantage · creatures only',
      };
    case 'fireball':
      return {
        kind: 'sphere',
        mode: 'area',
        type: 'fire',
        rangeFeet: 150,
        dice: { count: level + 5, die: 6 },
        summary: '20 ft radius · ' + (level + 5) + 'd6 fire · Dex save for half',
      };
    case 'lightning-bolt':
      return {
        kind: 'line',
        mode: 'area',
        type: 'lightning',
        rangeFeet: 100,
        dice: { count: level + 5, die: 6 },
        summary: '100 ft line · ' + (level + 5) + 'd6 lightning · Dex save for half',
      };
    case 'burning-hands':
      return {
        kind: 'cone',
        mode: 'area',
        type: 'fire',
        rangeFeet: 15,
        dice: { count: level + 2, die: 6 },
        summary: '15 ft cone · ' + (level + 2) + 'd6 fire · Dex save for half',
      };
    case 'thunderwave':
      return {
        kind: 'cube',
        mode: 'area',
        type: 'thunder',
        rangeFeet: 15,
        dice: { count: level + 1, die: 8 },
        summary:
          '15 ft cube · ' + (level + 1) + 'd8 thunder and push 10 ft · Con save for half, no push',
      };
    case 'spiritual-weapon':
      return {
        kind: 'weapon',
        mode: 'attack',
        bonus: true,
        concentration: true,
        rangeFeet: 60,
        dice: { count: level - 1, die: 8 },
        type: 'force',
        summary:
          'Melee spell attack · ' + (level - 1) + 'd8 + modifier force · repeat on later turns',
      };
    case 'fire-bolt':
      return {
        mode: 'attack',
        rangeFeet: 120,
        dice: { count, die: 10 },
        type: 'fire',
        summary: 'Ranged attack · ' + count + 'd10 fire',
      };
    // SRD 5.2.1, Blindness/Deafness, Hold Person and Ray of Sickness.
    case 'blindness-deafness':
      return effect(120, 'Con save · Blinded or Deafened · save again each turn', {
        kind: 'condition',
        limit: level - 1,
      });
    case 'hold-person':
      return effect(60, 'Humanoid · Wis save · Paralyzed · save again each turn', {
        kind: 'condition',
        limit: level - 1,
        concentration: true,
      });
    case 'ray-of-sickness':
      return {
        mode: 'attack',
        rangeFeet: 60,
        dice: { count: level + 1, die: 8 },
        type: 'poison',
        summary: 'Ranged attack · ' + (level + 1) + 'd8 poison · Poisoned through your next turn',
      };
    case 'shocking-grasp':
      return {
        mode: 'attack',
        rangeFeet: 5,
        dice: { count, die: 8 },
        type: 'lightning',
        summary:
          'Melee spell attack · ' +
          count +
          'd8 lightning · No Opportunity Attacks on a hit until the target’s next turn',
      };
    case 'ray-of-frost':
      return {
        mode: 'attack',
        rangeFeet: 60,
        dice: { count, die: 8 },
        type: 'cold',
        summary: 'Ranged attack · ' + count + 'd8 cold · Speed −10 ft',
      };
    case 'inflict-wounds':
      return {
        mode: 'constitution',
        halfOnSave: true,
        rangeFeet: 5,
        dice: { count: level + 1, die: 10 },
        type: 'necrotic',
        summary: 'Touch · ' + (level + 1) + 'd10 necrotic · Constitution save for half',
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
        summary: level + 2 + ' automatic hits · 1d4 + 1 force each',
      };
    case 'scorching-ray':
      return {
        mode: 'attack',
        rangeFeet: 120,
        dice: { count: 2, die: 6 },
        rays: level + 1,
        type: 'fire',
        summary: level + 1 + ' separate attacks · 2d6 fire each',
      };
    case 'mass-healing-word':
      return {
        mode: 'healing',
        bonus: true,
        rangeFeet: 60,
        limit: 6,
        dice: { count: level - 1, die: 4 },
        summary:
          'Choose up to six visible allies · Share one roll of ' + (level - 1) + 'd4 + modifier HP',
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
