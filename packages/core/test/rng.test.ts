import { describe, expect, it } from 'vitest';
import { createSeededRng, randomInt, rngStateFromSeed, scriptedRandomSource } from '../src';

describe('seeded RNG', () => {
  it('reproduces the same sequence from the same seed', () => {
    const a = createSeededRng(rngStateFromSeed(1234));
    const b = createSeededRng(rngStateFromSeed(1234));
    const seqA = Array.from({ length: 50 }, () => a.nextUint32());
    const seqB = Array.from({ length: 50 }, () => b.nextUint32());
    expect(seqA).toEqual(seqB);
  });

  it('differs between seeds', () => {
    const a = createSeededRng(rngStateFromSeed(1));
    const b = createSeededRng(rngStateFromSeed(2));
    expect(a.nextUint32()).not.toBe(b.nextUint32());
  });

  it('resumes exactly from a saved state', () => {
    const rng = createSeededRng(rngStateFromSeed(99));
    for (let i = 0; i < 10; i += 1) rng.nextUint32();
    const resumed = createSeededRng(rng.getState());
    expect(Array.from({ length: 20 }, () => resumed.nextUint32())).toEqual(
      Array.from({ length: 20 }, () => rng.nextUint32()),
    );
  });

  it('produces unsigned 32-bit integers', () => {
    const rng = createSeededRng(rngStateFromSeed(7));
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.nextUint32();
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(2 ** 32);
    }
  });
});

describe('randomInt', () => {
  it('stays within bounds and hits every face of a d20', () => {
    const rng = createSeededRng(rngStateFromSeed(2026));
    const seen = new Map<number, number>();
    for (let i = 0; i < 20_000; i += 1) {
      const roll = randomInt(rng, 1, 20);
      seen.set(roll, (seen.get(roll) ?? 0) + 1);
    }
    expect([...seen.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    // Each face should land near 1,000 times; a generous bound catches gross bias only.
    for (const count of seen.values()) expect(count).toBeGreaterThan(850);
  });

  it('rejects values that would bias the result', () => {
    // 2^32 - 1 is above the largest multiple of 6 below 2^32, so it must be skipped.
    const source = scriptedRandomSource([0xffffffff, 5]);
    expect(randomInt(source, 1, 6)).toBe(6);
  });

  it('rejects invalid ranges', () => {
    const rng = createSeededRng(rngStateFromSeed(1));
    expect(() => randomInt(rng, 5, 4)).toThrow(RangeError);
    expect(() => randomInt(rng, 1.5, 4)).toThrow(RangeError);
  });
});
