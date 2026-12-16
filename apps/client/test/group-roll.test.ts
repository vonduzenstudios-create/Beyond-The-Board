import { describe, expect, it } from 'vitest';
import { groupOutcome, targetsFor } from '../src/dev/dice-lab/group-roll';

describe('reading a group roll in the dice lab', () => {
  it('keeps the higher d20 with Advantage and the lower with Disadvantage', () => {
    expect(groupOutcome('advantage', [17, 4])).toMatchObject({
      result: 17,
      counted: [0],
      tie: false,
    });
    expect(groupOutcome('advantage', [3, 19])).toMatchObject({ result: 19, counted: [1] });
    expect(groupOutcome('disadvantage', [17, 4])).toMatchObject({ result: 4, counted: [1] });
    expect(groupOutcome('disadvantage', [2, 20])).toMatchObject({ result: 2, counted: [0] });
  });

  it('counts either die on a tie', () => {
    for (const mode of ['advantage', 'disadvantage'] as const) {
      for (let v = 1; v <= 20; v++) {
        const o = groupOutcome(mode, [v, v]);
        expect(o).toMatchObject({ result: v, counted: [0, 1], tie: true });
        expect(o.summary).toMatch(/tie/);
      }
    }
  });

  it('agrees with plain max and min for every pair', () => {
    for (let a = 1; a <= 20; a++)
      for (let b = 1; b <= 20; b++) {
        expect(groupOutcome('advantage', [a, b]).result).toBe(Math.max(a, b));
        expect(groupOutcome('disadvantage', [a, b]).result).toBe(Math.min(a, b));
      }
  });

  it('reads the percentile pair, 00 and 0 as 100', () => {
    for (let r = 1; r <= 100; r++) {
      expect(groupOutcome('percentile', targetsFor('percentile', [r])).result).toBe(r);
    }
    expect(targetsFor('percentile', [100])).toEqual([0, 0]);
    expect(groupOutcome('percentile', [0, 0]).summary).toBe('00 and 0: 100');
    expect(groupOutcome('percentile', [40, 7]).summary).toBe('40 and 7: 47');
  });

  it('passes single and pair targets through', () => {
    expect(targetsFor('single', [5])).toEqual([5]);
    expect(targetsFor('advantage', [5, 9])).toEqual([5, 9]);
  });
});
