import { describe, expect, it } from 'vitest';
import {
  carriedWeight,
  carryingCapacity,
  COIN_VALUE_CP,
  CoinsSchema,
  coinsValueCp,
  exactCoins,
  formatCost,
  isExactWeight,
  load,
  type CarriedEntry,
} from '../src';

/**
 * Coins, weight and carrying capacity (C2b). Expected values worked out by hand from SRD 5.2.1:
 * Coin Values (p. 89), "fifty coins weigh a pound" (p. 89), Carrying Capacity table (p. 178).
 */

const entry = (label: string, unitLb: number, quantity = 1): CarriedEntry => ({
  label,
  itemId: label.toLowerCase(),
  quantity,
  unitLb,
  provenance: 'srd-5.2.1',
});

describe('coins (p. 89)', () => {
  it('values each denomination exactly in Copper Pieces', () => {
    expect(COIN_VALUE_CP).toEqual({ cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 });
    expect(coinsValueCp(CoinsSchema.parse({ cp: 3, sp: 2, ep: 1, gp: 4, pp: 1 }))).toBe(
      3 + 20 + 50 + 400 + 1000,
    );
    expect(coinsValueCp(CoinsSchema.parse({}))).toBe(0);
  });

  it('converts only when exact', () => {
    expect(exactCoins(100, 'gp')).toBe(1);
    expect(exactCoins(150, 'ep')).toBe(3);
    expect(exactCoins(150, 'gp')).toBeUndefined();
    expect(exactCoins(150, 'sp')).toBe(15);
    expect(exactCoins(1000, 'pp')).toBe(1);
    expect(exactCoins(999, 'pp')).toBeUndefined();
    expect(exactCoins(-10, 'sp')).toBeUndefined();
    expect(exactCoins(1.5, 'cp')).toBeUndefined();
  });

  it('formats prices as the SRD tables do', () => {
    expect(formatCost(150_000)).toBe('1,500 GP');
    expect(formatCost(40)).toBe('4 SP');
    expect(formatCost(5)).toBe('5 CP');
    expect(formatCost(150)).toBe('15 SP');
    expect(formatCost(0)).toBe('0 GP');
  });

  it('rejects negative and fractional coin counts', () => {
    expect(CoinsSchema.safeParse({ gp: -1 }).success).toBe(false);
    expect(CoinsSchema.safeParse({ sp: 1.5 }).success).toBe(false);
  });

  it('rejects an unknown denomination, alone or beside valid ones', () => {
    expect(CoinsSchema.safeParse({ gold: 100 }).success).toBe(false);
    expect(CoinsSchema.safeParse({ gold: 100, sp: 5 }).success).toBe(false);
    expect(CoinsSchema.safeParse({ GP: 1 }).success).toBe(false);
  });

  it('still defaults omitted denominations to zero', () => {
    expect(CoinsSchema.parse({ gp: 1 })).toEqual({ cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 });
    expect(CoinsSchema.parse({})).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
  });
});

describe('carried weight', () => {
  it('sums quantities and fractional weights exactly', () => {
    const result = carriedWeight([
      entry('Mirror', 0.5, 3),
      entry('Sack', 0.5, 7),
      entry('Rope', 5),
    ]);
    expect(result.totalLb).toBe(10);
    expect(result.lines.map((l) => l.lb)).toEqual([1.5, 3.5, 5]);
  });

  it('does not drift where floating point would', () => {
    // 0.1 + 0.2 !== 0.3 in floating point; in hundredths it is exact.
    const result = carriedWeight([entry('A', 0.1), entry('B', 0.2)]);
    expect(result.totalLb).toBe(0.3);
  });

  it('weighs coins at fifty to the pound, with a line of its own', () => {
    const coins = CoinsSchema.parse({ gp: 30, sp: 20 });
    const result = carriedWeight([], coins);
    expect(result.totalLb).toBe(1);
    expect(result.lines).toEqual([
      { label: 'Coins', quantity: 50, unitLb: 0.02, lb: 1, provenance: 'srd-5.2.1' },
    ]);
    expect(carriedWeight([], CoinsSchema.parse({ cp: 1 })).totalLb).toBe(0.02);
    expect(carriedWeight([], CoinsSchema.parse({})).lines).toEqual([]);
  });

  it('keeps each line’s provenance', () => {
    const result = carriedWeight([{ ...entry('Bone Charm', 0.5), provenance: 'homebrew' }]);
    expect(result.lines[0]?.provenance).toBe('homebrew');
  });

  it('accepts only weights in whole hundredths', () => {
    expect(isExactWeight(0.5)).toBe(true);
    expect(isExactWeight(58.5)).toBe(true);
    expect(isExactWeight(0.02)).toBe(true);
    expect(isExactWeight(0.005)).toBe(false);
    expect(isExactWeight(1 / 3)).toBe(false);
  });
});

describe('carrying capacity (p. 178)', () => {
  it('multiplies Strength by size', () => {
    const table = (['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const).map(
      (size) => {
        const c = carryingCapacity(15, size);
        return [size, c.carryLb, c.dragLiftPushLb];
      },
    );
    expect(table).toEqual([
      ['tiny', 112.5, 225],
      ['small', 225, 450],
      ['medium', 225, 450],
      ['large', 450, 900],
      ['huge', 900, 1800],
      ['gargantuan', 1800, 3600],
    ]);
  });

  it('counts a creature larger when a trait says so, never past Gargantuan', () => {
    const powerfulBuild = { steps: 1, label: 'Powerful Build', provenance: 'srd-5.2.1' } as const;
    const medium = carryingCapacity(15, 'medium', [powerfulBuild]);
    expect([medium.size, medium.carryLb, medium.countedAs]).toEqual([
      'medium',
      450,
      { size: 'large', reasons: [powerfulBuild] },
    ]);
    expect(carryingCapacity(15, 'gargantuan', [powerfulBuild]).carryLb).toBe(1800);
    expect(carryingCapacity(15, 'medium').countedAs).toBeUndefined();
  });

  it('is within capacity at exactly the limit, over it by a hundredth', () => {
    // Strength 1, Medium: 15 lb.
    expect(load([entry('Load', 15)], undefined, 1, 'medium').withinCapacity).toBe(true);
    expect(load([entry('Load', 15.01)], undefined, 1, 'medium').withinCapacity).toBe(false);
    // One coin (0.02 lb) tips 15 lb over.
    expect(
      load([entry('Load', 15)], CoinsSchema.parse({ cp: 1 }), 1, 'medium').withinCapacity,
    ).toBe(false);
    // Tiny, Strength 3: 22.5 lb.
    expect(load([entry('Load', 22.5)], undefined, 3, 'tiny').withinCapacity).toBe(true);
    expect(load([entry('Load', 22.51)], undefined, 3, 'tiny').withinCapacity).toBe(false);
  });
});
