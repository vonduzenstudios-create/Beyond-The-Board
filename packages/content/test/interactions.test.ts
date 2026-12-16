import { describe, expect, it } from 'vitest';
import { loadContent } from '../src';
import { interactionAdventureData, interactionRawContent, rawContent } from './fixtures';

/** Authored interactions, concealed features and containers (ADR 0024, R3). */
function problems(overrides: Record<string, unknown>): string[] {
  const result = loadContent(interactionRawContent(overrides));
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

const base = interactionAdventureData();
const objects = base['objects'] as Record<string, unknown>[];
const interactions = base['interactions'] as Record<string, unknown>[];
const oil = interactions.find((interaction) => interaction['id'] === 'oil-winch')!;

function withObject(id: string, change: Record<string, unknown>) {
  return {
    objects: objects.map((object) => (object['id'] === id ? { ...object, ...change } : object)),
  };
}

describe('authored interactions in content (ADR 0024 R3)', () => {
  it('loads the fixture: objects, NPCs and rooms, checks with tools, hidden containers', () => {
    expect(problems({})).toEqual([]);
  });

  it('needs schemaVersion 2', () => {
    expect(problems({ schemaVersion: 1, state: [], interactions: [oil] })).toContain(
      'state, objectives, endings, interactions, NPC knowledge, the primer and room lines, notes or finds need schemaVersion 2',
    );
  });

  it('checks every reference an interaction makes', () => {
    const broken = [
      { ...oil, id: 'a', on: { object: 'nothing' } },
      { ...oil, id: 'b', on: { npc: 'hero-2' } },
      { ...oil, id: 'c', on: { room: { locationId: 'cave', regionId: 'attic' } } },
      { ...oil, id: 'd', requires: { 'state-is': ['winch', 'oiled'] } },
      { ...oil, id: 'e', success: [{ category: 'set-state', id: 'weather', value: 'rain' }] },
      { ...oil, id: 'f', failure: [{ category: 'set-state', id: 'winch', value: 'broken' }] },
      {
        ...oil,
        id: 'g',
        success: [
          { category: 'custody', item: { kind: 'object', objectId: 'winch' }, to: 'actor' },
        ],
      },
      { ...oil, id: 'oil-winch' },
    ];
    expect(problems({ interactions: [...interactions, ...broken] })).toEqual([
      'interaction id "oil-winch" is used twice',
      'interaction "a": unknown object "nothing"',
      'interaction "b": "hero-2" is not an NPC',
      'interaction "c": unknown room "cave/attic"',
      'interaction "d": state "winch" has no value "oiled"',
      'interaction "e": unknown state "weather"',
      'interaction "f": a no-roll interaction cannot fail, so it has no failure outcomes',
      'interaction "g": "winch" is not portable',
    ]);
  });

  it('rejects unknown tools and stray fields in authored checks', () => {
    const force = interactions.find((interaction) => interaction['id'] === 'force-winch')!;
    expect(
      problems({
        interactions: [
          { ...force, resolution: { check: { ability: 'strength', tool: 'crowbar', dc: 12 } } },
        ],
      }).join('\n'),
    ).toMatch(/interactions\.0\.resolution/);
    expect(
      problems({
        interactions: [
          { ...force, resolution: { check: { ability: 'strength', dc: 12, advantage: true } } },
        ],
      }).join('\n'),
    ).toMatch(/interactions\.0\.resolution/);
  });

  it('conceals features only with hidden-object secrets, and containers hold portable things', () => {
    expect(problems(withObject('winch', { concealedBy: 'vault-door' }))).toContain(
      'feature "winch" is concealed by "vault-door", which is not a hidden-object secret',
    );
    expect(problems(withObject('coin', { inside: 'gate' }))).toContain(
      '"coin" lies inside "gate", which is not a fixed-place feature',
    );
    expect(problems(withObject('coin', { place: { kind: 'feature', cell: [2, 2] } }))).toContain(
      '"coin" must share the cell of its container "loose-stone", which cannot itself lie inside another',
    );
    expect(problems(withObject('coin', { portable: false }))).toContain(
      'only portable, unconcealed objects lie inside a container ("coin"); the container hides them',
    );
    expect(
      problems({
        objects: objects.filter(
          (object) => object['id'] !== 'loose-stone' && object['id'] !== 'coin',
        ),
      }),
    ).toContain('hidden object "stone-cache" conceals nothing');
  });

  it('reserves "actor" for the acting character when interactions use it', () => {
    const raw = rawContent();
    const data = interactionAdventureData({
      interactions: [
        {
          ...oil,
          success: [
            { category: 'custody', item: { kind: 'object', objectId: 'coin' }, to: 'actor' },
          ],
        },
      ],
    });
    const placements = [
      ...(data['placements'] as unknown[]),
      {
        entityId: 'actor',
        templateId: 'hero',
        locationId: 'cave',
        cell: [8, 3],
        faction: 'neutral',
      },
    ];
    const result = loadContent({
      ...raw,
      adventures: [{ path: 'adventures/test/adventure.json', data: { ...data, placements } }],
    });
    expect(result.ok ? [] : result.problems.map((p) => p.message)).toContain(
      '"actor" names the acting character in interactions; no placement may use it',
    );
  });
});
