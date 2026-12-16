import { z } from 'zod';
import { ABILITY_NAMES, AbilitySchema, type Ability, type AbilityScores } from './abilities';
import type { RollModifier } from './dice';
import type { Provenance } from './provenance';

/**
 * Base ability scores and the increases applied to them (C3a, ADR 0031). Page numbers are the SRD
 * 5.2.1 PDF's: "Character Creation", Step 3, Generate Your Scores and Adjust Ability Scores
 * (p. 21); "Character Origins", Parts of a Background, Ability Scores (p. 83); "Feats" (p. 87).
 */

/** How the base scores were generated (p. 21). `unspecified` skips the check. */
export const AbilityMethodSchema = z.enum(['standard-array', 'point-buy', 'random', 'unspecified']);
export type AbilityMethod = z.infer<typeof AbilityMethodSchema>;

/** The Standard Array (p. 21). */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

/** Ability Score Point Costs (p. 21): 27 points, scores 8 to 15. */
export const POINT_BUY_COSTS: Readonly<Record<number, number>> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};
export const POINT_BUY_BUDGET = 27;

/**
 * Problems with base scores for the method that generated them: the Standard Array assigned once
 * each; Point Cost scores of 8 to 15 costing at most 27 points; Random Generation (4d6, highest
 * three) scores of 3 to 18.
 */
export function abilityMethodProblems(method: AbilityMethod, scores: AbilityScores): string[] {
  const values = AbilitySchema.options.map((ability) => scores[ability]);
  switch (method) {
    case 'standard-array': {
      const sorted = [...values].sort((a, b) => b - a);
      return sorted.every((value, index) => value === STANDARD_ARRAY[index])
        ? []
        : [`base scores ${values.join(', ')} are not the Standard Array 15, 14, 13, 12, 10, 8`];
    }
    case 'point-buy': {
      const problems: string[] = [];
      let cost = 0;
      for (const ability of AbilitySchema.options) {
        const price = POINT_BUY_COSTS[scores[ability]];
        if (price === undefined) {
          problems.push(`a point-buy ${ability} is 8 to 15, not ${scores[ability]}`);
        } else {
          cost += price;
        }
      }
      if (problems.length === 0 && cost > POINT_BUY_BUDGET) {
        problems.push(`base scores cost ${cost} points, more than ${POINT_BUY_BUDGET}`);
      }
      return problems;
    }
    case 'random':
      return AbilitySchema.options
        .filter((ability) => scores[ability] < 3 || scores[ability] > 18)
        .map((ability) => `a rolled ${ability} is 3 to 18, not ${scores[ability]}`);
    case 'unspecified':
      return [];
  }
}

/**
 * One increase to ability scores from one source, in the order sources apply (character level,
 * then origin before class). `maximum` is the score the source cannot exceed: 20 for backgrounds
 * and most feats (pp. 83, 87), 30 for Epic Boons (p. 88).
 */
export interface AbilityIncrease {
  readonly label: string;
  readonly provenance: Provenance;
  readonly increases: Partial<Record<Ability, number>>;
  readonly maximum: number;
}

export interface AbilityScoresResult {
  /** Final scores: base plus every increase. */
  readonly scores: AbilityScores;
  /** Each score with its parts: the base, then each increase. The parts add up to the score. */
  readonly parts: Readonly<Record<Ability, readonly RollModifier[]>>;
  /** Increases that would pass their source's maximum. Applied anyway; content is rejected. */
  readonly problems: readonly string[];
}

/**
 * Applies increases in order to the base scores. An increase may not raise a score above its
 * source's maximum ("None of these increases can raise a score above 20", p. 83): such an increase
 * is reported, never silently clipped. The base part carries the provenance of whoever authored
 * the scores (the character); each increase carries its source's.
 */
export function applyAbilityIncreases(
  base: AbilityScores,
  increases: readonly AbilityIncrease[],
  baseProvenance: Provenance,
): AbilityScoresResult {
  const scores = { ...base };
  const parts = Object.fromEntries(
    AbilitySchema.options.map((ability) => [
      ability,
      [{ value: base[ability], label: 'Base score', provenance: baseProvenance }] as RollModifier[],
    ]),
  ) as Record<Ability, RollModifier[]>;
  const problems: string[] = [];
  for (const increase of increases) {
    for (const ability of AbilitySchema.options) {
      const amount = increase.increases[ability];
      if (amount === undefined || amount === 0) continue;
      const next = scores[ability] + amount;
      if (next > increase.maximum) {
        problems.push(
          `${increase.label} would raise ${ABILITY_NAMES[ability]} to ${next}, above ${increase.maximum}`,
        );
      }
      scores[ability] = next;
      parts[ability].push({
        value: amount,
        label: increase.label,
        provenance: increase.provenance,
      });
    }
  }
  return { scores, parts, problems };
}
