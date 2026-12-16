import { z } from 'zod';
import type { Provenance } from './provenance';
import { largerSize, type CreatureSize } from './sizes';

/**
 * Coins, weight and carrying capacity (C2b, ADR 0029). Source: SRD 5.2.1, "Equipment", Coins
 * (p. 89), and "Rules Glossary", Carrying Capacity (p. 178). Pure arithmetic: what a creature
 * carries is authored (starting equipment) or, later, held in session state.
 *
 * Weights are summed exactly in hundredths of a pound, so ½ lb items, coins (1/50 lb) and a Tiny
 * creature's Strength × 7.5 never drift through floating-point sums.
 */

export const COIN_DENOMINATIONS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
export type CoinDenomination = (typeof COIN_DENOMINATIONS)[number];

/** Each coin's worth in Copper Pieces (Coin Values table, p. 89). */
export const COIN_VALUE_CP: Readonly<Record<CoinDenomination, number>> = {
  cp: 1,
  sp: 10,
  ep: 50,
  gp: 100,
  pp: 1000,
};

export const COIN_NAMES: Readonly<Record<CoinDenomination, string>> = {
  cp: 'Copper Piece',
  sp: 'Silver Piece',
  ep: 'Electrum Piece',
  gp: 'Gold Piece',
  pp: 'Platinum Piece',
};

const coinCount = z.number().int().nonnegative().max(1_000_000).default(0);

/**
 * A purse: how many coins of each denomination. Omitted denominations are 0. Strict: an unknown
 * key (`gold`, `GP`) is an error, never silently dropped.
 */
export const CoinsSchema = z.strictObject({
  cp: coinCount,
  sp: coinCount,
  ep: coinCount,
  gp: coinCount,
  pp: coinCount,
});
export type Coins = z.infer<typeof CoinsSchema>;

/** The total worth of a purse in Copper Pieces (exact). */
export function coinsValueCp(coins: Coins): number {
  return COIN_DENOMINATIONS.reduce((sum, d) => sum + coins[d] * COIN_VALUE_CP[d], 0);
}

/** How many coins in a purse. */
export function coinCountOf(coins: Coins): number {
  return COIN_DENOMINATIONS.reduce((sum, d) => sum + coins[d], 0);
}

/**
 * An amount in Copper Pieces expressed in another denomination, only when that is exact: 150 CP
 * is 3 EP but not a whole number of Gold Pieces, so `undefined`.
 */
export function exactCoins(amountCp: number, denomination: CoinDenomination): number | undefined {
  if (!Number.isInteger(amountCp) || amountCp < 0) return undefined;
  const value = COIN_VALUE_CP[denomination];
  return amountCp % value === 0 ? amountCp / value : undefined;
}

/**
 * A price as the SRD's tables write it: in Gold, Silver or Copper Pieces, the largest that is
 * exact (1,500 GP, 4 SP, 5 CP). Display only.
 */
export function formatCost(amountCp: number): string {
  for (const d of ['gp', 'sp', 'cp'] as const) {
    const n = exactCoins(amountCp, d);
    if (n !== undefined) return `${n.toLocaleString('en-US')} ${d.toUpperCase()}`;
  }
  throw new Error(`${amountCp} is not a whole number of Copper Pieces`);
}

/** Fifty coins weigh a pound (p. 89). */
export const COINS_PER_POUND = 50;

/** Hundredths of a pound: the unit weights are summed in. */
const HUNDREDTHS = 100;

/** Whether a weight in pounds is a whole number of hundredths (all SRD weights are). */
export function isExactWeight(lb: number): boolean {
  const h = lb * HUNDREDTHS;
  return Math.abs(h - Math.round(h)) < 1e-9;
}

function toHundredths(lb: number): number {
  return Math.round(lb * HUNDREDTHS);
}

function fromHundredths(h: number): number {
  return h / HUNDREDTHS;
}

/** One line of a carried-weight breakdown. */
export interface WeightLine {
  readonly label: string;
  /** The item definition, when the line is an item (not coins). */
  readonly itemId?: string | undefined;
  readonly quantity: number;
  readonly unitLb: number;
  readonly lb: number;
  readonly provenance: Provenance;
}

/** What one carries, before weighing. */
export interface CarriedEntry {
  readonly label: string;
  readonly itemId?: string | undefined;
  readonly quantity: number;
  readonly unitLb: number;
  readonly provenance: Provenance;
}

export interface CarriedWeight {
  readonly totalLb: number;
  readonly lines: readonly WeightLine[];
}

/** Total weight with a line for each entry, and a line for coins when there are any. */
export function carriedWeight(entries: readonly CarriedEntry[], coins?: Coins): CarriedWeight {
  const lines: WeightLine[] = [];
  let total = 0;
  for (const entry of entries) {
    const h = toHundredths(entry.unitLb) * entry.quantity;
    total += h;
    lines.push({ ...entry, lb: fromHundredths(h) });
  }
  const count = coins ? coinCountOf(coins) : 0;
  if (count > 0) {
    const h = (count * HUNDREDTHS) / COINS_PER_POUND;
    total += h;
    lines.push({
      label: 'Coins',
      quantity: count,
      unitLb: 1 / COINS_PER_POUND,
      lb: fromHundredths(h),
      provenance: 'srd-5.2.1',
    });
  }
  return { totalLb: fromHundredths(total), lines };
}

/** Strength multipliers by size (Carrying Capacity table, p. 178); drag, lift or push is double. */
const CARRY_MULTIPLIER: Readonly<Record<CreatureSize, number>> = {
  tiny: 7.5,
  small: 15,
  medium: 15,
  large: 30,
  huge: 60,
  gargantuan: 120,
};

export interface CarryingCapacity {
  readonly strength: number;
  readonly size: CreatureSize;
  /** Pounds per point of Strength for carrying. */
  readonly multiplier: number;
  /** The most one can carry. */
  readonly carryLb: number;
  /** The most one can drag, lift or push (Speed at most 5 feet while over `carryLb`). */
  readonly dragLiftPushLb: number;
  readonly provenance: Provenance;
  /**
   * The size the capacity is counted at when a trait says to count as larger (Powerful Build,
   * C3b), with what says so. Absent when the creature's own size counts.
   */
  readonly countedAs?: {
    readonly size: CreatureSize;
    readonly reasons: readonly CarryingSizeAdjustment[];
  };
}

/** A reason to count as larger for carrying capacity, such as Powerful Build. */
export interface CarryingSizeAdjustment {
  readonly steps: number;
  readonly label: string;
  readonly provenance: Provenance;
}

/**
 * Carrying capacity from the Strength score and size (p. 178). Adjustments count the creature as
 * larger; they add up, and the reasons are kept in `countedAs`.
 */
export function carryingCapacity(
  strength: number,
  size: CreatureSize,
  adjustments: readonly CarryingSizeAdjustment[] = [],
): CarryingCapacity {
  const steps = adjustments.reduce((sum, adjustment) => sum + adjustment.steps, 0);
  const counted = largerSize(size, steps);
  const multiplier = CARRY_MULTIPLIER[counted];
  const carry = toHundredths(multiplier) * strength;
  return {
    strength,
    size,
    multiplier,
    carryLb: fromHundredths(carry),
    dragLiftPushLb: fromHundredths(carry * 2),
    provenance: 'srd-5.2.1',
    ...(steps > 0 ? { countedAs: { size: counted, reasons: [...adjustments] } } : {}),
  };
}

export interface Load {
  readonly carried: CarriedWeight;
  readonly capacity: CarryingCapacity;
  /** True when the carried weight is at most the capacity (equal is within). */
  readonly withinCapacity: boolean;
}

/** Carried weight against carrying capacity. No penalties: the SRD defines none. */
export function load(
  entries: readonly CarriedEntry[],
  coins: Coins | undefined,
  strength: number,
  size: CreatureSize,
  adjustments: readonly CarryingSizeAdjustment[] = [],
): Load {
  const carried = carriedWeight(entries, coins);
  const capacity = carryingCapacity(strength, size, adjustments);
  return {
    carried,
    capacity,
    withinCapacity: toHundredths(carried.totalLb) <= toHundredths(capacity.carryLb),
  };
}
