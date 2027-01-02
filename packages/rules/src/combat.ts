import { edgeOf, type DiceRequest, type RollEdge, type RollModifier } from './dice';
import type { Provenance } from './provenance';
import type { DamageDice, DamageType } from './weapons';

/**
 * Minimal combat (ADR 0035): Initiative, the Attack action, damage and Hit Points, as pure
 * functions the session calls. Page numbers are SRD 5.2.1.
 *
 * - Initiative is a Dexterity check (p. 13); its request is a d20 plus the creature's Initiative
 *   modifier parts.
 * - An attack roll hits if it equals or exceeds the target's Armor Class; a natural 20 always hits
 *   and is a Critical Hit, a natural 1 always misses ("Rolling 20 or 1", p. 7).
 * - Damage is the attack's dice plus its modifier, never below 0; a Critical Hit rolls the
 *   attack's damage dice twice (pp. 16).
 * - A monster dies at 0 Hit Points; a character falls Unconscious (p. 17). Death Saving Throws are
 *   not implemented yet: a character at 0 Hit Points is out of the fight until healed.
 */
export const COMBAT_PROVENANCE: Provenance = 'srd-5.2.1';

/** SRD 5.2.1, Hide. The check follows the session's sight validation. */
export const HIDE_DC = 15;

/** SRD 5.2.1 p. 15. Use the strongest intervening cover. */
export const HALF_COVER_BONUS = 2;
export const THREE_QUARTERS_COVER_BONUS = 5;
export type CoverBonus = 0 | typeof HALF_COVER_BONUS | typeof THREE_QUARTERS_COVER_BONUS;
export function coverLabel(value: Exclude<CoverBonus, 0>) {
  return value === THREE_QUARTERS_COVER_BONUS ? 'Three-Quarters Cover' : 'Half Cover';
}

/** SRD 5.2.1 p. 90. All Slow mastery hits share one Speed penalty. */
export const SLOW_MASTERY_FEET = 10;

/**
 * How ties in Initiative are broken: the SRD leaves it to the GM and the players (p. 13). This
 * engine orders tied combatants by higher Dexterity score, then party before foes, then by id, so
 * the order is the same on every replay.
 */
export const INITIATIVE_TIE_PROVENANCE: Provenance = 'implementation';

/**
 * Stat-block damage is the stated average ("Use average damage for speed"), never rolled. The SRD
 * lets the GM choose either for monsters; this engine always takes the average.
 */
export const AVERAGE_DAMAGE_PROVENANCE: Provenance = 'srd-5.2.1';

/** The d20 term of a D20 Test with this edge: 2d20 keep one for Advantage or Disadvantage. */
function d20Term(edges: readonly RollEdge[]): DiceRequest['terms'][number] {
  const edge = edgeOf(edges);
  return edge === 'none'
    ? { count: 1, sides: 20 }
    : {
        count: 2,
        sides: 20,
        keep: { which: edge === 'advantage' ? 'highest' : 'lowest', count: 1 },
      };
}

export function initiativeRequest(
  modifiers: readonly RollModifier[],
  edges: readonly RollEdge[] = [],
): DiceRequest {
  return {
    purpose: 'initiative',
    terms: [d20Term(edges)],
    modifiers: [...modifiers],
    ...(edges.length > 0 ? { edges: [...edges] } : {}),
  };
}

export function attackRequest(
  modifiers: readonly RollModifier[],
  edges: readonly RollEdge[] = [],
): DiceRequest {
  return {
    purpose: 'attack',
    terms: [d20Term(edges)],
    modifiers: [...modifiers],
    ...(edges.length > 0 ? { edges: [...edges] } : {}),
  };
}

/** A damage roll: the dice (twice as many on a Critical Hit) plus the modifier. */
export function damageRequest(
  dice: DamageDice,
  modifiers: readonly RollModifier[],
  critical: boolean,
): DiceRequest {
  return {
    purpose: 'damage',
    terms: [{ count: dice.count * (critical ? 2 : 1), sides: dice.die }],
    modifiers: [...modifiers],
  };
}

export interface AttackOutcome {
  readonly hit: boolean;
  readonly critical: boolean;
  /** The d20 kept, for "natural 20" and "natural 1". */
  readonly natural: number;
}

/** SRD 5.2.1 pp. 7, 49 and 179. Improved Critical applies to weapons and
 * Unarmed Strikes only. Test the kept die before modifiers and Armor Class. */
export function attackOutcome(
  natural: number,
  total: number,
  armorClass: number,
  source?: { improvedCritical: boolean; spell: boolean },
): AttackOutcome {
  if (natural === 20 || (natural === 19 && source?.improvedCritical && !source.spell))
    return { hit: true, critical: true, natural };
  if (natural === 1) return { hit: false, critical: false, natural };
  return { hit: total >= armorClass, critical: false, natural };
}

/** The automatic Shield option spends a reaction only if the AC bonus
 * can prevent a hit. Natural criticals cannot be stopped this way. */
export function shieldCanPrevent(
  outcome: AttackOutcome,
  total: number,
  armorClass: number,
): boolean {
  return outcome.hit && !outcome.critical && total < armorClass + 5;
}

/** Damage dealt by a rolled total: never negative (p. 16). */
export function damageDealt(total: number): number {
  return Math.max(0, total);
}

/** SRD 5.2.1 p. 17. These apply to damage, independently of condition immunities. */
export interface DamageDefenses {
  readonly resistances?: readonly DamageType[] | undefined;
  readonly immunities?: readonly DamageType[] | undefined;
  readonly vulnerabilities?: readonly DamageType[] | undefined;
}

/** Apply any flat reduction to modified damage first. A defense of each
 * kind applies once per damage type even when two sources grant it. */
export function damageAfterDefenses(
  total: number,
  type: DamageType,
  defenses?: DamageDefenses,
  reduction = 0,
): number {
  if (defenses?.immunities?.includes(type)) return 0;
  let amount = damageDealt(total - Math.max(0, reduction));
  if (defenses?.resistances?.includes(type)) amount = Math.floor(amount / 2);
  if (defenses?.vulnerabilities?.includes(type)) amount *= 2;
  return amount;
}

/** SRD 5.2.1 p. 18. Apply after damage defenses. Taking damage still
 * matters for concentration even when the loss of real HP is zero. */
export function absorbDamage(damage: number, temporary = 0) {
  const absorbed = Math.min(damageDealt(damage), Math.max(0, temporary));
  return {
    absorbed,
    temporary: Math.max(0, temporary - absorbed),
    loss: damageDealt(damage - absorbed),
  };
}

/** Bloodied: half its Hit Points or fewer (p. 16). Display only; it has no effect by itself. */
export function isBloodied(hitPointsLost: number, maximum: number): boolean {
  return maximum - hitPointsLost <= Math.floor(maximum / 2);
}

/** A creature's attack as combat reads it, from a weapon (C3c) or a stat block. */
export interface CombatAttack {
  readonly nick?: boolean;
  /** The ability used by a weapon or Unarmed Strike, excluding spell attacks. */
  readonly attackAbility?: 'strength' | 'dexterity';
  /** Keep legacy pending rolls resolvable, but prevent new attacks. */
  readonly blockedByShield?: true;
  /** SRD 5.2.1 p. 88. Retain the ability modifier for the Light attack. */
  readonly twoWeaponFighting?: boolean;
  /** A Melee weapon that requires two hands, before checking training. */
  readonly requiresTwoHands?: boolean;
  readonly vex?: boolean;
  /** SRD 5.2.1 p. 90. A hit hinders the target's next attack even at zero damage. */
  readonly sap?: boolean;
  readonly slow?: boolean;
  /** SRD p. 90. Proficiency and ability used for the attack, before other bonuses. */
  readonly toppleDc?: number;
  readonly push?: true;
  readonly cleave?: true;
  /** SRD 5.2.1 p. 90. The selected attack ability, without weapon or roll bonuses. */
  readonly grazeDamage?: number;
  /** SRD 5.2.1 p. 90. Versatile damage, if equipped gear allows it. */
  readonly versatileDice?: DamageDice;
  readonly finesse?: boolean;
  readonly light?: boolean;
  readonly id: string;
  readonly name: string;
  readonly type: 'melee' | 'ranged';
  readonly provenance: Provenance;
  readonly attackBonus: { readonly total: number; readonly parts: readonly RollModifier[] };
  /** Rolled damage (weapons) or a fixed average (stat blocks). */
  readonly damage:
    | {
        readonly kind: 'dice';
        readonly dice: DamageDice;
        readonly modifier: readonly RollModifier[];
        readonly type: DamageType;
      }
    | { readonly kind: 'average'; readonly amount: number; readonly type: DamageType };
  /** Melee: 5 ft, or 10 with Reach (p. 15). */
  readonly reachFeet?: number | undefined;
  /** Ranged: normal and long range in feet (p. 15). */
  readonly range?: { readonly normal: number; readonly long: number } | undefined;
  /** Disadvantage or Advantage that always applies, such as a Heavy weapon below 13. */
  readonly edges: readonly RollEdge[];
  /**
   * A stat block's pack rule: Advantage when a conscious ally of the attacker is within 5 feet of
   * the target (the Ratcatcher's giant rats).
   */
  readonly allyAdjacentAdvantage?: boolean | undefined;
}
