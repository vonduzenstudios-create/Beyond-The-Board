import { readPercentile, splitPercentile } from '@btb/dice';
import { type DiceRequest, resolveRoll } from '@btb/rules';

/**
 * What the lab rolls (D3 part B): one die, two d20s with Advantage or Disadvantage, or the
 * percentile pair. Every die's result is decided before the throw, as the session will decide it;
 * reading the dice that landed uses the rules package's one resolution function, so the lab keeps
 * the same die the game would (SRD 5.2.1: Advantage keeps the higher d20, Disadvantage the lower).
 */
export type RollMode = 'single' | 'advantage' | 'disadvantage' | 'percentile';

export const ROLL_MODES: readonly { mode: RollMode; name: string }[] = [
  { mode: 'single', name: 'One die' },
  { mode: 'advantage', name: 'Two d20s: Advantage' },
  { mode: 'disadvantage', name: 'Two d20s: Disadvantage' },
  { mode: 'percentile', name: 'Percentile pair (tens and units)' },
];

export interface GroupOutcome {
  /** The roll's result: the kept d20, the percentile value, or the one die. */
  readonly result: number;
  /** Indices of the dice that count. Both d20s on a tie (either one counts). */
  readonly counted: readonly number[];
  readonly tie: boolean;
  /** For the panel: "17 and 4: keeps 17", "40 and 7: 47", "00 and 0: 100". */
  readonly summary: string;
}

const twoD20 = (which: 'highest' | 'lowest'): DiceRequest => ({
  purpose: 'ability-check',
  terms: [{ count: 2, sides: 20, keep: { which, count: 1 } }],
  modifiers: [],
});

/** Reads the dice as they landed. `values` are in die order (for percentile: tens, then units). */
export function groupOutcome(mode: RollMode, values: readonly number[]): GroupOutcome {
  switch (mode) {
    case 'single':
      return { result: values[0]!, counted: [0], tie: false, summary: String(values[0]) };
    case 'advantage':
    case 'disadvantage': {
      const [a, b] = values as [number, number];
      const resolved = resolveRoll(
        twoD20(mode === 'advantage' ? 'highest' : 'lowest'),
        [a, b].map((value) => ({ sides: 20 as const, value })),
      );
      const kept = resolved.terms[0]!.kept[0]!;
      const tie = a === b;
      return {
        result: kept,
        counted: tie ? [0, 1] : [a === kept ? 0 : 1],
        tie,
        summary: tie
          ? `${a} and ${b}: a tie, either counts (${kept})`
          : `${a} and ${b}: keeps ${kept} (${mode === 'advantage' ? 'higher' : 'lower'})`,
      };
    }
    case 'percentile': {
      const [tens, units] = values as [number, number];
      const result = readPercentile(tens, units);
      return {
        result,
        counted: [0, 1],
        tie: false,
        summary: `${String(tens).padStart(2, '0')} and ${units}: ${result}`,
      };
    }
  }
}

/**
 * The die results for a roll's outcome, decided before the throw. For percentile, `chosen[0]` is
 * the result 1 to 100; for two d20s, each die's value.
 */
export function targetsFor(mode: RollMode, chosen: readonly number[]): number[] {
  if (mode === 'percentile') {
    const { tens, units } = splitPercentile(chosen[0]!);
    return [tens, units];
  }
  return mode === 'single' ? [chosen[0]!] : [chosen[0]!, chosen[1]!];
}

/**
 * The pair of d20 results for roll `i` of a check: the kept result is `i mod 20 + 1`, the other
 * die anywhere from 1 up to it (Advantage) or from it up to 20 (Disadvantage), so a tie comes up
 * too; every twenty rolls the kept die swaps sides.
 */
export function keptPair(mode: 'advantage' | 'disadvantage', i: number): [number, number] {
  const kept = (i % 20) + 1;
  const spread = mode === 'advantage' ? kept : 21 - kept;
  const offset = (i * 7 + Math.floor(i / 20)) % spread;
  const other = mode === 'advantage' ? 1 + offset : kept + offset;
  return Math.floor(i / 20) % 2 === 0 ? [kept, other] : [other, kept];
}
