import { describe, expect, it } from 'vitest';
import { adventureObjectives, loadContent, type Adventure } from '../src';
import { adventureData, rawContent } from './fixtures';

/** Version 2 fields (ADR 0024): declared state, conditions, objectives and endings. */
const bell = {
  id: 'bell',
  label: 'Bell',
  values: ['silent', 'rung'],
  initial: 'silent',
  visibility: 'party',
  setBy: 'gm',
};

function load(overrides: Record<string, unknown>) {
  const raw = rawContent();
  return loadContent({
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: adventureData(overrides) }],
  });
}

function problems(overrides: Record<string, unknown>): string[] {
  const result = load(overrides);
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

describe('adventure schema version 2', () => {
  it('accepts declared state, objectives and endings in a version 2 file', () => {
    expect(
      problems({
        schemaVersion: 2,
        objective: undefined,
        state: [bell],
        objectives: [
          { id: 'ring', text: 'Ring it.', completeWhen: { 'state-is': ['bell', 'rung'] } },
          {
            id: 'learn',
            text: 'Learn the debt.',
            optional: true,
            visibility: 'gm',
            completeWhen: {
              any: [{ 'knows-secret': 'guard-debt' }, { not: { 'objective-done': 'ring' } }],
            },
          },
        ],
        endings: [{ id: 'done', when: { 'objective-done': 'ring' }, text: 'It rings.' }],
      }),
    ).toEqual([]);
  });

  it('keeps version 1 files as they were', () => {
    expect(problems({ state: [bell] })).toEqual([
      'state, objectives, endings, interactions, NPC knowledge, the primer and room lines, notes or finds need schemaVersion 2',
    ]);
  });

  it('rejects malformed declarations', () => {
    for (const invalid of [
      { authoredValues: ['missing'] },
      { authoredValues: ['rung', 'rung'] },
      { authoredValues: ['rung'], setBy: 'authored' },
    ]) {
      expect(problems({ schemaVersion: 2, state: [{ ...bell, ...invalid }] }).join()).toMatch(
        /authoredValues/,
      );
    }
    expect(problems({ schemaVersion: 2, state: [{ ...bell, initial: 'gone' }] }).join()).toMatch(
      /starts at undeclared value "gone"/,
    );
    expect(
      problems({
        schemaVersion: 2,
        state: [{ ...bell, transitions: [['silent', 'cracked']] }],
      }).join(),
    ).toMatch(/invalid transition silent -> cracked/);
    expect(
      problems({
        schemaVersion: 2,
        objectives: [{ id: 'x', text: 'X.', completeWhen: { 'state-is': ['bell', 'rung'] } }],
      }),
    ).toContain('use either "objective" or "objectives", not both');
  });

  it('rejects conditions that name anything the adventure does not declare', () => {
    const found = problems({
      schemaVersion: 2,
      objective: undefined,
      state: [bell],
      objectives: [
        {
          id: 'x',
          text: 'X.',
          completeWhen: {
            all: [
              { 'state-is': ['bell', 'cracked'] },
              { 'state-is': ['weather', 'rain'] },
              { 'object-state': ['nothing', 'open'] },
              { 'holds-item': { holder: 'party', item: { kind: 'object', objectId: 'chest' } } },
              { 'knows-secret': 'unknown' },
              { 'attitude-at-least': ['goblin', 'friendly'] },
              { 'present-in-region': { who: 'hero-1', locationId: 'cave', regionId: 'attic' } },
              { 'objective-done': 'x' },
            ],
          },
        },
      ],
      endings: [{ id: 'e', when: { 'objective-done': 'missing' }, text: 'End.' }],
    });
    expect(found).toEqual([
      'objective "x": state "bell" has no value "cracked"',
      'objective "x": unknown state "weather"',
      'objective "x": unknown object "nothing"',
      'objective "x": "chest" is not portable, so nobody can hold it',
      'objective "x": unknown secret "unknown"',
      'objective "x": "goblin" is not an NPC',
      'objective "x": unknown region "cave/attic"',
      'objective "x": an objective cannot wait on itself',
      'ending "e": unknown objective "missing"',
    ]);
  });

  it('accepts only closed condition shapes', () => {
    const result = load({
      schemaVersion: 2,
      objective: undefined,
      objectives: [
        { id: 'x', text: 'X.', completeWhen: { 'state-is': ['bell', 'rung'], extra: 1 } },
      ],
    });
    expect(result.ok).toBe(false);
  });

  it('writes the single objective shorthand out as an equivalent condition', () => {
    const result = load({
      objective: {
        text: 'Carry off the idol.',
        completeWhen: { objectId: 'chest', states: ['open', 'broken'], carriedByParty: false },
      },
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const adventure = result.bundle.adventures.get('test-dungeon') as Adventure;
    expect(adventureObjectives(adventure)).toEqual([
      {
        id: 'objective',
        text: 'Carry off the idol.',
        visibility: 'party',
        optional: false,
        completeWhen: {
          any: [{ 'object-state': ['chest', 'open'] }, { 'object-state': ['chest', 'broken'] }],
        },
      },
    ]);
  });
});
