import { scriptedRandomSource } from '@btb/core';
import { describe, expect, it } from 'vitest';
import {
  abilityModifier,
  areaSaveAbility,
  initialSpellSaveAbility,
  consequenceWithinBound,
  combatSpellRule,
  spellGroupProblem,
  describeDice,
  DiceRequestSchema,
  diceSlots,
  manualDiceProblem,
  resolveRoll,
  rollVirtualDice,
  type DiceRequest,
} from '../src';

it('maps each damaging area to its save ability and excludes Magic Missile (#643)', () => {
  expect(
    [
      'thunderwave',
      'shatter',
      'burning-hands',
      'lightning-bolt',
      'fireball',
      'magic-missile',
      undefined,
    ].map(areaSaveAbility),
  ).toEqual([
    'constitution',
    'constitution',
    'dexterity',
    'dexterity',
    'dexterity',
    undefined,
    undefined,
  ]);
});

it('distinguishes immediate spell saves from attacks, delayed wards and healing (#736)', () => {
  expect(
    [
      'bane',
      'command',
      'hold-person',
      'blindness-deafness',
      'inflict-wounds',
      'sacred-flame',
      'burning-hands',
      'fireball',
      'lightning-bolt',
      'thunderwave',
      'shatter',
      'sanctuary',
      'ray-of-sickness',
      'magic-missile',
      'cure-wounds',
      'spare-the-dying',
    ].map(initialSpellSaveAbility),
  ).toEqual([
    'charisma',
    'wisdom',
    'wisdom',
    'constitution',
    'constitution',
    'dexterity',
    'dexterity',
    'dexterity',
    'dexterity',
    'constitution',
    'constitution',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

const persuasionWithAdvantage: DiceRequest = {
  purpose: 'ability-check',
  terms: [{ count: 2, sides: 20, keep: { which: 'highest', count: 1 } }],
  modifiers: [
    { value: 3, label: 'Charisma', provenance: 'srd-5.2.1' },
    { value: 2, label: 'Proficiency (Persuasion)', provenance: 'srd-5.2.1' },
  ],
};

it.each([
  [1, 15],
  [4, 15],
  [5, 30],
  [10, 30],
  [11, 60],
  [16, 60],
  [17, 120],
] as const)('Spare the Dying at character level %i reaches %i feet (#637)', (level, feet) => {
  expect(combatSpellRule('spare-the-dying', 0, level)).toMatchObject({
    mode: 'effect',
    kind: 'party',
    rangeFeet: feet,
  });
});

describe('resolveRoll (ADR 0019)', () => {
  it('limits Bane to three distinct targets plus one per higher level (#623)', () => {
    const four = ['a', 'b', 'c', 'd'];
    expect(spellGroupProblem(combatSpellRule('bane', 1, 3)!, four)).toContain('up to 3');
    expect(spellGroupProblem(combatSpellRule('bane', 2, 3)!, four)).toBeUndefined();
    expect(spellGroupProblem(combatSpellRule('bane', 3, 5)!, [...four, 'e'])).toBeUndefined();
    expect(spellGroupProblem(combatSpellRule('bane', 2, 3)!, ['a', 'a'])).toContain('only once');
  });
  it('subtracts the Bane die once, retaining physical faces, kept d20 and other bonuses (#623)', () => {
    const request = DiceRequestSchema.parse({
      purpose: 'attack',
      bane: true,
      terms: [
        { count: 2, sides: 20, keep: { which: 'highest', count: 1 } },
        { count: 1, sides: 4 },
        { count: 1, sides: 4 },
      ],
      modifiers: [{ label: 'Ability', value: 2, provenance: 'srd-5.2.1' }],
    });
    expect(diceSlots(request)).toEqual([20, 20, 4, 4]);
    expect(describeDice(request)).toBe('2d20 (keep highest 1) + 1d4 − 1d4 (Bane)');
    const dice = [
      { sides: 20, value: 2 },
      { sides: 20, value: 20 },
      { sides: 4, value: 1 },
      { sides: 4, value: 4 },
    ] as const;
    expect(manualDiceProblem(request, dice.slice(0, -1))).toBeTruthy();
    const result = resolveRoll(request, dice);
    expect(result.terms.map((t) => t.kept)).toEqual([[20], [1], [4]]);
    expect(result).toMatchObject({ modifierTotal: 2, total: 19 });
    expect(DiceRequestSchema.safeParse({ ...request, purpose: 'damage' }).success).toBe(false);
    expect(
      DiceRequestSchema.safeParse({ ...request, terms: [{ count: 1, sides: 20 }] }).success,
    ).toBe(false);
    const save = DiceRequestSchema.parse({
      purpose: 'saving-throw',
      bane: true,
      terms: [
        { count: 1, sides: 20 },
        { count: 1, sides: 4 },
      ],
      modifiers: [],
    });
    expect(
      resolveRoll(save, [
        { sides: 20, value: 1 },
        { sides: 4, value: 4 },
      ]).total,
    ).toBe(-3);
  });
  it('compares adjusted weapon sets before adding other damage dice and preserves every face (#382)', () => {
    const request = DiceRequestSchema.parse({
      purpose: 'damage',
      savageAttacker: true,
      greatWeaponFighting: true,
      terms: [
        { count: 2, sides: 6 },
        { count: 2, sides: 6 },
        { count: 1, sides: 4 },
      ],
      modifiers: [],
    });
    const dice = [6, 1, 4, 4].map((value) => ({ sides: 6 as const, value }));
    const result = resolveRoll(request, [...dice, { sides: 4, value: 2 }]);
    expect(result.terms.flatMap((t) => t.rolled)).toEqual([6, 1, 4, 4, 2]);
    expect(result.terms.flatMap((t) => t.kept)).toEqual([6, 1, 2]);
    expect(result.total).toBe(12);
    expect(describeDice(request)).toContain('count 1s and 2s as 3s');
    const invalid = { ...request, purpose: 'healing', savageAttacker: undefined };
    expect(DiceRequestSchema.safeParse(invalid).success).toBe(false);
  });
  it.each([
    [
      [6, 1, 4, 4],
      [4, 4],
    ],
    [
      [3, 6, 5, 1],
      [3, 6],
    ],
    [
      [2, 6, 4, 4],
      [2, 6],
    ],
  ] as const)(
    'keeps one entire Savage Attacker set from %j and applies separate damage once',
    (faces, chosen) => {
      const request = DiceRequestSchema.parse({
        purpose: 'damage',
        savageAttacker: true,
        terms: [
          { count: 2, sides: 6 },
          { count: 2, sides: 6 },
          { count: 1, sides: 6 },
        ],
        modifiers: [{ label: 'Strength', value: 3, provenance: 'srd-5.2.1' }],
      });
      const dice = [...faces, 2].map((value) => ({ sides: 6 as const, value }));
      const result = resolveRoll(request, dice);
      expect(result.terms.flatMap((t) => t.rolled)).toEqual([...faces, 2]);
      expect(result.terms.flatMap((t) => t.kept)).toEqual([...chosen, 2]);
      expect(result.total).toBe(chosen[0] + chosen[1] + 5);
      expect(describeDice(request)).toBe('2d6 twice (keep the higher set) + 1d6');
      expect(manualDiceProblem(request, dice.slice(1))).toBeTruthy();
      expect(DiceRequestSchema.safeParse({ ...request, purpose: 'attack' }).success).toBe(false);
      expect(
        DiceRequestSchema.safeParse({ ...request, terms: request.terms.slice(1) }).success,
      ).toBe(false);
      expect(
        DiceRequestSchema.safeParse({ ...request, terms: request.terms.slice(0, 1) }).success,
      ).toBe(false);
    },
  );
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
