import { scriptedRandomSource } from '@btb/core';
import { describe, expect, it } from 'vitest';
import {
  abilityModifier,
  consequenceWithinBound,
  describeDice,
  diceSlots,
  manualDiceProblem,
  resolveRoll,
  rollVirtualDice,
  type DiceRequest,
} from '../src';

const persuasionWithAdvantage: DiceRequest = {
  purpose: 'ability-check',
  terms: [{ count: 2, sides: 20, keep: { which: 'highest', count: 1 } }],
  modifiers: [
    { value: 3, label: 'Charisma', provenance: 'srd-5.2.1' },
    { value: 2, label: 'Proficiency (Persuasion)', provenance: 'srd-5.2.1' },
  ],
};

describe('resolveRoll (ADR 0019)', () => {
  it('keeps the higher die with advantage and adds every modifier: 8 and 17 with +5 is 22', () => {
    const result = resolveRoll(persuasionWithAdvantage, [
      { sides: 20, value: 8 },
      { sides: 20, value: 17 },
    ]);
    expect(result).toEqual({
      terms: [{ sides: 20, rolled: [8, 17], kept: [17] }],
      modifierTotal: 5,
      total: 22,
    });
  });

  it('keeps the lower die with disadvantage', () => {
    const request: DiceRequest = {
      ...persuasionWithAdvantage,
      terms: [{ count: 2, sides: 20, keep: { which: 'lowest', count: 1 } }],
    };
    expect(
      resolveRoll(request, [
        { sides: 20, value: 8 },
        { sides: 20, value: 17 },
      ]).total,
    ).toBe(13);
  });

  it('resolves mixed terms and percentile dice', () => {
    const request: DiceRequest = {
      purpose: 'ability-check',
      terms: [
        { count: 1, sides: 20 },
        { count: 1, sides: 4 },
        { count: 1, sides: 100 },
      ],
      modifiers: [{ value: -1, label: 'Situational', provenance: 'gm-ruling' }],
    };
    expect(diceSlots(request)).toEqual([20, 4, 100]);
    expect(describeDice(request)).toBe('1d20 + 1d4 + 1d100');
    expect(
      resolveRoll(request, [
        { sides: 20, value: 10 },
        { sides: 4, value: 3 },
        { sides: 100, value: 100 },
      ]).total,
    ).toBe(112);
  });

  it('gives identical results for identical dice whatever their source', () => {
    const virtual = rollVirtualDice(persuasionWithAdvantage, scriptedRandomSource([7, 16]));
    expect(virtual).toEqual([
      { sides: 20, value: 8 },
      { sides: 20, value: 17 },
    ]);
    expect(resolveRoll(persuasionWithAdvantage, virtual)).toEqual(
      resolveRoll(persuasionWithAdvantage, [
        { sides: 20, value: 8 },
        { sides: 20, value: 17 },
      ]),
    );
  });

  it('has no automatic success or failure on a natural 20 or 1', () => {
    const plain: DiceRequest = {
      purpose: 'ability-check',
      terms: [{ count: 1, sides: 20 }],
      modifiers: [],
    };
    expect(resolveRoll(plain, [{ sides: 20, value: 20 }]).total).toBe(20);
    expect(resolveRoll(plain, [{ sides: 20, value: 1 }]).total).toBe(1);
  });
});

describe('manual dice validation', () => {
  it('accepts exactly the requested dice in range and explains anything else', () => {
    expect(
      manualDiceProblem(persuasionWithAdvantage, [
        { sides: 20, value: 1 },
        { sides: 20, value: 20 },
      ]),
    ).toBeUndefined();
    expect(manualDiceProblem(persuasionWithAdvantage, [{ sides: 20, value: 8 }])).toMatch(
      /exactly 2 dice/,
    );
    expect(
      manualDiceProblem(persuasionWithAdvantage, [
        { sides: 20, value: 8 },
        { sides: 6, value: 3 },
      ]),
    ).toMatch(/d20/);
    expect(
      manualDiceProblem(persuasionWithAdvantage, [
        { sides: 20, value: 0 },
        { sides: 20, value: 3 },
      ]),
    ).toMatch(/1 to 20/);
    expect(
      manualDiceProblem(persuasionWithAdvantage, [
        { sides: 20, value: 2.5 },
        { sides: 20, value: 3 },
      ]),
    ).toMatch(/whole/);
    expect(() =>
      resolveRoll(persuasionWithAdvantage, [
        { sides: 20, value: 21 },
        { sides: 20, value: 3 },
      ]),
    ).toThrow();
  });
});

describe('abilities and bounds', () => {
  it('computes SRD ability modifiers', () => {
    expect([1, 8, 9, 10, 11, 15, 16, 20, 30].map(abilityModifier)).toEqual([
      -5, -1, -1, 0, 0, 2, 3, 5, 10,
    ]);
  });

  it('checks consequences against committed bounds', () => {
    const bound = { category: 'npc-attitude' as const, npcId: 'guard', maxSteps: 1 };
    expect(
      consequenceWithinBound(
        { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
        bound,
        'indifferent',
      ),
    ).toBe(true);
    expect(
      consequenceWithinBound(
        { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
        bound,
        'hostile',
      ),
    ).toBe(false);
    expect(
      consequenceWithinBound(
        { category: 'environment', objectId: 'gate', state: 'open' },
        { category: 'environment', objectId: 'gate', states: ['broken'] },
      ),
    ).toBe(false);
  });
});
