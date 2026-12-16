import { z } from 'zod';
import { ABILITY_NAMES, abilityModifier, type Ability, type Skill } from './abilities';
import { boundedLabel, type RollEdge, type RollModifier } from './dice';
import type { Provenance } from './provenance';
import { abilityScore, totalOf, type CreatureStatistics } from './statistics';

/**
 * Armour, Shields and Armor Class (C2a, ADR 0029). Page numbers are the SRD 5.2.1 PDF's: "Playing
 * the Game", Armor Class (p. 7); "Equipment", Armor and Armor Training (p. 92); "Rules Glossary",
 * Armor Training (p. 177); "Multiclassing", Armor Class (p. 25).
 */

/** Armour categories (p. 92). The category decides how much Dexterity counts. */
export const ArmorCategorySchema = z.enum(['light', 'medium', 'heavy']);
export type ArmorCategory = z.infer<typeof ArmorCategorySchema>;

/**
 * An armour's mechanical columns from the Armor table (p. 92). The Dexterity rule is not written
 * here: it follows from the category (Light: full modifier; Medium: at most +2; Heavy: none).
 */
export const ArmorSpecSchema = z.object({
  category: ArmorCategorySchema,
  baseArmorClass: z.number().int().min(10).max(30),
  /** The Strength column: below it, the wearer's speed drops by 10 feet. */
  strengthRequirement: z.number().int().min(1).max(30).optional(),
  /** The Stealth column: Disadvantage on Dexterity (Stealth) checks. */
  stealthDisadvantage: z.boolean().default(false),
});
export type ArmorSpec = z.infer<typeof ArmorSpecSchema>;

/** A Shield's columns (p. 92): +2 AC. */
export const ShieldSpecSchema = z.object({
  armorClassBonus: z.number().int().min(1).max(10),
});
export type ShieldSpec = z.infer<typeof ShieldSpecSchema>;

/** Armour and Shield training (p. 92, p. 177): distinct, one flag each. */
export interface ArmorTraining {
  readonly light: boolean;
  readonly medium: boolean;
  readonly heavy: boolean;
  readonly shield: boolean;
}

export const NO_ARMOR_TRAINING: ArmorTraining = {
  light: false,
  medium: false,
  heavy: false,
  shield: false,
};

/**
 * What a creature wears: at most one suit of armour and one Shield ("One at a Time", p. 92). Each
 * carries its definition's provenance, so values authored on the item (its Armor Class, Shield
 * bonus, Stealth column) are attributed to the item, not to the SRD.
 */
export interface WornEquipment {
  readonly armor?: {
    readonly id: string;
    readonly name: string;
    readonly provenance: Provenance;
    readonly spec: ArmorSpec;
  };
  readonly shield?: {
    readonly id: string;
    readonly name: string;
    readonly provenance: Provenance;
    readonly spec: ShieldSpec;
  };
}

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
  | { readonly target: 'armor-class-base'; readonly base: ArmorClassBase }
  | {
      readonly target: 'armor-class';
      readonly value: number;
      readonly label: string;
      readonly provenance: Provenance;
    }
  | {
      readonly target: 'speed';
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

/** The base every creature has: 10 + Dexterity modifier, while wearing no armour (p. 7, p. 92). */
export const UNARMORED_BASE: ArmorClassBase = {
  id: 'unarmored',
  label: 'Unarmored',
  provenance: 'srd-5.2.1',
  base: 10,
  abilities: ['dexterity'],
  requires: { noArmor: true },
};

const DEXTERITY_CAP: Record<ArmorCategory, number | undefined> = {
  light: undefined,
  medium: 2,
  heavy: 0,
};

const CATEGORY_NAMES: Record<ArmorCategory, string> = {
  light: 'Light',
  medium: 'Medium',
  heavy: 'Heavy',
};

/**
 * The base Armor Class a suit of armour gives: its column, attributed to the item, plus Dexterity
 * by category, an SRD rule whatever the armour (p. 92).
 */
export function armorBase(armor: NonNullable<WornEquipment['armor']>): ArmorClassBase {
  const cap = DEXTERITY_CAP[armor.spec.category];
  return {
    id: armor.id,
    label: armor.name,
    provenance: armor.provenance,
    abilityProvenance: 'srd-5.2.1',
    base: armor.spec.baseArmorClass,
    abilities: cap === 0 ? [] : ['dexterity'],
    dexterityCap: cap,
  };
}

/**
 * What worn equipment contributes (p. 92). Untrained armour still gives its Armor Class, with
 * Disadvantage on Strength and Dexterity D20 Tests and no spellcasting. An untrained Shield gives
 * no Armor Class. The Strength column slows the wearer by 10 feet; the Stealth column gives
 * Disadvantage on Dexterity (Stealth). Carried, unworn items contribute nothing.
 *
 * Provenance: what the item authors (its Armor Class, Shield bonus, Stealth column) carries the
 * item's provenance; what the SRD rules apply to any armour (training penalties, the 10-foot
 * Speed reduction below the Strength score) stays `srd-5.2.1`.
 */
export function equipmentContributions(
  stats: CreatureStatistics,
  worn: WornEquipment,
  training: ArmorTraining,
): Contribution[] {
  const contributions: Contribution[] = [];
  const armor = worn.armor;
  if (armor) {
    contributions.push({ target: 'armor-class-base', base: armorBase(armor) });
    if (!training[armor.spec.category]) {
      const label = boundedLabel(
        armor.name,
        ` without ${CATEGORY_NAMES[armor.spec.category]} armor training`,
      );
      contributions.push(
        {
          target: 'd20-tests',
          effect: 'disadvantage',
          abilities: ['strength', 'dexterity'],
          label,
          provenance: 'srd-5.2.1',
        },
        { target: 'spellcasting', effect: 'blocked', label, provenance: 'srd-5.2.1' },
      );
    }
    const required = armor.spec.strengthRequirement;
    if (required !== undefined && abilityScore(stats, 'strength') < required) {
      contributions.push({
        target: 'speed',
        value: -10,
        label: `${armor.name} (Strength ${required})`,
        provenance: 'srd-5.2.1',
      });
    }
    if (armor.spec.stealthDisadvantage) {
      contributions.push({
        target: 'ability-check',
        effect: 'disadvantage',
        ability: 'dexterity',
        skill: 'stealth',
        label: boundedLabel(armor.name, ' (Stealth)'),
        provenance: armor.provenance,
      });
    }
  }
  const shield = worn.shield;
  if (shield && training.shield) {
    contributions.push({
      target: 'armor-class',
      value: shield.spec.armorClassBonus,
      label: shield.name,
      provenance: shield.provenance,
    });
  }
  return contributions;
}

/** Whether a base can be used with what is worn. */
export function baseEligible(base: ArmorClassBase, worn: WornEquipment): boolean {
  if (base.requires?.noArmor && worn.armor) return false;
  if (base.requires?.noShield && worn.shield) return false;
  return true;
}

function baseParts(stats: CreatureStatistics, base: ArmorClassBase): RollModifier[] {
  const parts: RollModifier[] = [
    { value: base.base, label: `${base.label} (base ${base.base})`, provenance: base.provenance },
  ];
  for (const ability of base.abilities) {
    const modifier = abilityModifier(abilityScore(stats, ability));
    const cap = ability === 'dexterity' ? base.dexterityCap : undefined;
    const value = cap === undefined ? modifier : Math.min(modifier, cap);
    parts.push({
      value,
      label: cap === undefined ? ABILITY_NAMES[ability] : `${ABILITY_NAMES[ability]} (max +${cap})`,
      provenance: base.abilityProvenance ?? base.provenance,
    });
  }
  return parts;
}

export interface ArmorClassResult {
  readonly total: number;
  readonly parts: readonly RollModifier[];
  /** The base in effect. */
  readonly base: string;
  /** `highest`: chosen automatically (an implementation convenience); `chosen`: as requested. */
  readonly selectedBy: 'highest' | 'chosen';
  /** Every base usable with what is worn, with the total each would give, highest first. */
  readonly eligible: readonly {
    readonly id: string;
    readonly label: string;
    readonly total: number;
  }[];
}

/**
 * Armor Class: one base calculation in effect (p. 7; Multiclassing, p. 25), plus every bonus.
 * Candidate bases are the unarmored base, the worn armour's base and any a contribution offers
 * (Unarmored Defense, Mage Armor, later). Only bases eligible with what is worn count. Without a
 * choice the highest is used, the first listed on a tie: a convenience, labelled `implementation`.
 * `choose` names another eligible base; an ineligible or unknown choice is an error.
 */
export function armorClass(
  stats: CreatureStatistics,
  worn: WornEquipment,
  contributions: readonly Contribution[],
  choose?: string,
): ArmorClassResult {
  const candidates = [
    UNARMORED_BASE,
    ...contributions.flatMap((c) => (c.target === 'armor-class-base' ? [c.base] : [])),
  ].filter((base) => baseEligible(base, worn));
  const bonuses = contributions.flatMap((c): RollModifier[] =>
    c.target === 'armor-class'
      ? [{ value: c.value, label: c.label, provenance: c.provenance }]
      : [],
  );
  const scored = candidates.map((base) => {
    const parts = [...baseParts(stats, base), ...bonuses];
    return { base, parts, total: totalOf(parts) };
  });
  const ranked = [...scored].sort((a, b) => b.total - a.total);
  let chosen = ranked[0]!;
  if (choose !== undefined) {
    const found = scored.find((entry) => entry.base.id === choose);
    if (!found) throw new Error(`"${choose}" is not an eligible Armor Class calculation`);
    chosen = found;
  }
  return {
    total: chosen.total,
    parts: chosen.parts,
    base: chosen.base.id,
    selectedBy: choose === undefined ? 'highest' : 'chosen',
    eligible: ranked.map((entry) => ({
      id: entry.base.id,
      label: entry.base.label,
      total: entry.total,
    })),
  };
}

/** The label of the part that raises a negative Speed to 0. */
export const SPEED_FLOOR_LABEL = 'Speed cannot fall below 0';

/**
 * Speed after contributions (the Strength requirement, p. 92), never below 0. The parts always
 * add up to the total: when reductions would make it negative, a final part labelled
 * `implementation` (the SRD states no floor for Speed) brings it back to 0.
 */
export function derivedSpeed(
  speedFeet: number,
  contributions: readonly Contribution[],
): { readonly total: number; readonly parts: readonly RollModifier[] } {
  const parts: RollModifier[] = [{ value: speedFeet, label: 'Speed', provenance: 'srd-5.2.1' }];
  for (const c of contributions) {
    if (c.target === 'speed')
      parts.push({ value: c.value, label: c.label, provenance: c.provenance });
  }
  const sum = totalOf(parts);
  if (sum < 0) parts.push({ value: -sum, label: SPEED_FLOOR_LABEL, provenance: 'implementation' });
  return { total: totalOf(parts), parts };
}

/** Penalties from contributions: Disadvantage and blocked spellcasting, as derived data. */
export type Penalty = Extract<
  Contribution,
  { target: 'd20-tests' | 'ability-check' | 'spellcasting' }
>;

export interface Defenses {
  readonly armorClass: ArmorClassResult;
  readonly speed: ReturnType<typeof derivedSpeed>;
  readonly penalties: readonly Penalty[];
  /** Worn items that give nothing, and why (a Shield without Shield training). */
  readonly ignored: readonly string[];
  readonly contributions: readonly Contribution[];
}

/**
 * Armor Class, Speed and penalties from what is worn and any other contributions. Derived data
 * only: nothing in play reads the penalties yet (C2c).
 */
export function defenses(
  stats: CreatureStatistics,
  speedFeet: number,
  worn: WornEquipment,
  training: ArmorTraining,
  other: readonly Contribution[] = [],
  choose?: string,
): Defenses {
  const contributions = [...equipmentContributions(stats, worn, training), ...other];
  return {
    armorClass: armorClass(stats, worn, contributions, choose),
    speed: derivedSpeed(speedFeet, contributions),
    penalties: contributions.filter(
      (c): c is Penalty =>
        c.target === 'd20-tests' || c.target === 'ability-check' || c.target === 'spellcasting',
    ),
    ignored:
      worn.shield && !training.shield
        ? [`${worn.shield.name} gives no Armor Class without Shield training`]
        : [],
    contributions,
  };
}

/**
 * The Disadvantage armour penalties put on one ability check (C2c): untrained armour on any check
 * using Strength or Dexterity, whatever the skill or tool (SRD 5.2.1 p. 92, "any D20 Test that
 * involves Strength or Dexterity"); an armour's Stealth column on Dexterity (Stealth) checks only
 * (p. 92). Each penalty counts once, with its own label and provenance. Persistent: nothing here is
 * used up by the roll.
 */
export function armorCheckEdges(
  penalties: readonly Penalty[],
  check: { readonly ability: Ability; readonly skill?: Skill | undefined },
): RollEdge[] {
  const edges: RollEdge[] = [];
  for (const penalty of penalties) {
    const applies =
      penalty.target === 'd20-tests'
        ? penalty.abilities.includes(check.ability)
        : penalty.target === 'ability-check'
          ? penalty.ability === check.ability && penalty.skill === check.skill
          : false;
    if (applies) {
      edges.push({ effect: 'disadvantage', label: penalty.label, provenance: penalty.provenance });
    }
  }
  return edges;
}
