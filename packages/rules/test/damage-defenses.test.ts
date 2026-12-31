import { describe, expect, it } from 'vitest';
import { damageAfterDefenses } from '../src/combat';

describe('typed damage (SRD 5.2.1 p. 17)', () => {
  it('subtracts a rolled reduction before Resistance, rounding down, then Vulnerability', () => {
    const both = { resistances: ['fire', 'fire'], vulnerabilities: ['fire', 'fire'] } as const;
    expect(damageAfterDefenses(10, 'fire', both, 3)).toBe(6);
    expect(damageAfterDefenses(10, 'fire', { resistances: ['fire'] }, 3)).toBe(3);
    expect(damageAfterDefenses(2, 'fire', both, 4)).toBe(0);
    expect(damageAfterDefenses(1, 'fire', both)).toBe(0);
  });
  it('lets Immunity override every other source, and only for matching damage', () => {
    const immune = { immunities: ['cold'], vulnerabilities: ['cold', 'acid'] } as const;
    expect(damageAfterDefenses(14, 'cold', immune)).toBe(0);
    expect(damageAfterDefenses(14, 'acid', immune)).toBe(28);
    expect(damageAfterDefenses(14, 'poison', immune)).toBe(14);
    expect(damageAfterDefenses(-1, 'poison')).toBe(0);
  });
});
