import type { Ability, Skill } from './abilities';
import type { Provenance } from './provenance';
import type { DamageType } from './damage-types';

/**
 * Contributions (ADR 0028 §8, ADR 0029 §7, ADR 0031): the one input through which anything other
 * than authored base data changes a derived statistic. Equipment produces them (C2), feats and
 * other character options produce them from C3a, and the data-driven effects of ADR 0010 will
 * produce them later. Only the targets a current source needs exist; this is not an effects engine.
 */

/**
 * A way to calculate base Armor Class. Only one is in effect at a time (p. 7, p. 25). Its value is
 * `base` plus the listed ability modifiers, Dexterity limited to `dexterityCap` when given.
 * Requirements say when it can be used at all.
 */
export interface ArmorClassBase {
  readonly id: string;
  readonly label: string;
  readonly provenance: Provenance;
  readonly base: number;
  readonly abilities: readonly Ability[];
  /**
   * Who says the abilities (and the Dexterity cap) apply, when that differs from who set `base`:
   * armour's base comes from its item, the Dexterity rule by category from the SRD (p. 92).
   * Defaults to `provenance`.
   */
  readonly abilityProvenance?: Provenance | undefined;
  /** The most Dexterity can add; `0` means it adds nothing. Penalties always count in full. */
  readonly dexterityCap?: number | undefined;
  /** Usable only while wearing no armour, or no armour and no Shield. */
  readonly requires?: { readonly noArmor?: boolean; readonly noShield?: boolean } | undefined;
}

/**
 * Something that changes a derived statistic: the minimal contribution of ADR 0028 §8, which
 * equipment produces now and class features, spells, conditions and magic items will produce later
 * (ADR 0010). Only the targets a current source needs exist.
 */
export type Contribution =
  | {
      readonly target: 'damage-resistance';
      readonly damageType: DamageType;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | { readonly target: 'armor-class-base'; readonly base: ArmorClassBase }
  | {
      /** A bonus to Initiative rolls, such as the Alert feat's Proficiency Bonus (C3a). */
      readonly target: 'initiative';
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** Extra Hit Point maximum, such as Dwarven Toughness's 1 per character level (C3b). */
      readonly target: 'hit-point-maximum';
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** Count as this many sizes larger for carrying capacity, such as Powerful Build (C3b). */
      readonly target: 'carrying-size';
      readonly steps: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      readonly target: 'armor-class';
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
      /** Only while wearing armour, such as the Defense feat (C3d). */
      readonly requires?: { readonly armor: true } | undefined;
    }
  | {
      /** Advantage on a kind of roll, such as Remarkable Athlete's Initiative (C3d). */
      readonly target: 'advantage';
      readonly on:
        | { readonly roll: 'initiative' }
        | { readonly roll: 'ability-check'; readonly ability: Ability; readonly skill: Skill };
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** A bonus to one kind of ability check, such as the Thaumaturge's Arcana (C3e). */
      readonly target: 'check-bonus';
      readonly ability: Ability;
      readonly skill: Skill;
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** A Climb Speed equal to the Speed, such as Second-Story Work (C3d). */
      readonly target: 'climb-speed';
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** A bonus to attack rolls with Ranged weapons, such as the Archery feat (C3d). */
      readonly target: 'weapon-attack';
      readonly weaponType: 'ranged';
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      readonly target: 'speed';
      readonly requires?: { readonly noHeavyArmor: true };
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** Disadvantage on D20 Tests using these abilities (ability checks, saves and attacks). */
      readonly target: 'd20-tests';
      readonly effect: 'disadvantage';
      readonly abilities: readonly Ability[];
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      /** Disadvantage on one kind of ability check, such as Dexterity (Stealth). */
      readonly target: 'ability-check';
      readonly effect: 'disadvantage';
      readonly ability: Ability;
      readonly skill: Skill;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      readonly target: 'spellcasting';
      readonly effect: 'blocked';
      readonly label: string;
      readonly provenance: Provenance;
    };
