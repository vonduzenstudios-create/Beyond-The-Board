import { describe, expect, it } from 'vitest';
import { attackOutcome, shieldCanPrevent } from '../src/combat';

describe('Improved Critical', () => {
  const champion = { spell: false, improvedCritical: true };
  it('scores a critical on a kept 19 before AC or modifiers, including an otherwise blockable hit', () => {
    const natural = attackOutcome(19, 16, 23, champion);
    expect(natural).toEqual({ hit: true, critical: true, natural: 19 });
    expect(attackOutcome(18, 19, 17, champion)).toMatchObject({ hit: true, critical: false });
    const hit = attackOutcome(19, 22, 20, champion);
    expect(shieldCanPrevent(hit, 22, 20)).toBe(false);
    expect(shieldCanPrevent(attackOutcome(19, 22, 20), 22, 20)).toBe(true);
  });
  it('preserves the ordinary threshold for spell attacks and unqualified attackers', () => {
    for (const source of [
      undefined,
      { ...champion, spell: true },
      { ...champion, improvedCritical: false },
    ]) {
      expect(attackOutcome(19, 21, 22, source)).toMatchObject({ hit: false, critical: false });
      expect(attackOutcome(19, 21, 21, source)).toMatchObject({ hit: true, critical: false });
      expect(attackOutcome(20, 19, 25, source)).toMatchObject({ hit: true, critical: true });
      expect(attackOutcome(1, 22, 19, source)).toMatchObject({ hit: false, critical: false });
    }
  });
});
