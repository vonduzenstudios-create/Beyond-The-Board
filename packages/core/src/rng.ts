import { z } from 'zod';

/**
 * Seeded pseudo-random number generator (xoshiro128**, seeded through splitmix32).
 *
 * The authoritative session owns one of these. Its state is plain data so it can be saved,
 * restored and replayed. It must never be sent to clients: anyone holding it can predict rolls.
 */
export const RngStateSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
]);
export type RngState = z.infer<typeof RngStateSchema>;

/** Anything that can supply uniformly distributed unsigned 32-bit integers. Inject in tests. */
export interface RandomSource {
  nextUint32(): number;
}

export interface SeededRng extends RandomSource {
  /** Snapshot of the internal state; restoring it reproduces the same sequence. */
  getState(): RngState;
}

export function rngStateFromSeed(seed: number): RngState {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x9e3779b9) >>> 0;
    let z1 = s;
    z1 = Math.imul(z1 ^ (z1 >>> 16), 0x85ebca6b) >>> 0;
    z1 = Math.imul(z1 ^ (z1 >>> 13), 0xc2b2ae35) >>> 0;
    return (z1 ^ (z1 >>> 16)) >>> 0;
  };
  const state: RngState = [next(), next(), next(), next()];
  // xoshiro must not start from the all-zero state.
  if (state.every((v) => v === 0)) state[0] = 1;
  return state;
}

export function createSeededRng(initial: RngState): SeededRng {
  let [a, b, c, d] = initial;
  const rotl = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;
  return {
    nextUint32(): number {
      const result = Math.imul(rotl(Math.imul(b, 5) >>> 0, 7), 9) >>> 0;
      const t = (b << 9) >>> 0;
      c = (c ^ a) >>> 0;
      d = (d ^ b) >>> 0;
      b = (b ^ c) >>> 0;
      a = (a ^ d) >>> 0;
      c = (c ^ t) >>> 0;
      d = rotl(d, 11);
      return result;
    },
    getState(): RngState {
      return [a, b, c, d];
    },
  };
}

/**
 * Uniform integer in [min, max] (inclusive) without modulo bias, by rejection sampling.
 * Used for dice: randomInt(source, 1, 20) is a d20.
 */
export function randomInt(source: RandomSource, min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new RangeError(`randomInt needs integers with min <= max, got ${min}..${max}`);
  }
  const range = max - min + 1;
  if (range > 0x1_0000_0000) throw new RangeError('randomInt range exceeds 2^32');
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % range);
  for (;;) {
    const value = source.nextUint32();
    if (value < limit) return min + (value % range);
  }
}

/** A RandomSource that replays fixed values. For tests that need exact rolls. */
export function scriptedRandomSource(values: readonly number[]): RandomSource {
  let index = 0;
  return {
    nextUint32(): number {
      const value = values[index];
      if (value === undefined) throw new Error('scriptedRandomSource ran out of values');
      index += 1;
      return value >>> 0;
    },
  };
}
