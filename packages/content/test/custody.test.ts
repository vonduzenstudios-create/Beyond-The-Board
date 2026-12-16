import { describe, expect, it } from 'vitest';
import { loadContent } from '../src';
import { custodyAdventureData } from './fixtures';
import { interactionRawContent } from './fixtures';

/** Lore found on an object and NPC departure in content (R8 engine fixes). */
function problems(overrides: Record<string, unknown>): string[] {
  const raw = interactionRawContent();
  const result = loadContent({
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: custodyAdventureData(overrides) }],
  });
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

const base = custodyAdventureData();
const secrets = base['secrets'] as Record<string, unknown>[];
const placements = base['placements'] as Record<string, unknown>[];

function withSecret(change: Record<string, unknown>) {
  return {
    secrets: secrets.map((secret) =>
      secret['id'] === 'page-entry' ? { ...secret, ...change } : secret,
    ),
  };
}

describe('lore found on an object (R8 engine fixes)', () => {
  it('loads the fixture', () => {
    expect(problems({})).toEqual([]);
  });

  it('names a feature in its own location, only for lore, instead of regions', () => {
    expect(problems(withSecret({ foundOn: 'nothing' }))).toContain(
      'secret "page-entry" is found on unknown object "nothing"',
    );
    expect(problems(withSecret({ foundOn: 'gate' }))).toContain(
      'secret "page-entry" must be found on a feature in its own location',
    );
    expect(problems(withSecret({ kind: 'hidden-object' }))).toContain(
      'only lore is found on an object ("page-entry")',
    );
    expect(problems(withSecret({ discoverableFrom: ['hall'] }))).toContain(
      'secret "page-entry" is found on an object, so it has no discoverableFrom regions',
    );
  });
});

describe('NPC departure (R8 engine fixes)', () => {
  it('is for NPCs, with a valid condition, at schemaVersion 2', () => {
    const departing = (entityId: string, departsWhen: unknown) => ({
      placements: placements.map((placement) =>
        placement['entityId'] === entityId ? { ...placement, departsWhen } : placement,
      ),
    });
    expect(problems(departing('hero-1', { 'state-is': ['guard-post', 'dismissed'] }))).toContain(
      'departure of "hero-1": only an NPC can depart',
    );
    expect(
      problems(departing('guard', { 'state-is': ['guard-post', 'asleep'] })).join('\n'),
    ).toMatch(/departure of "guard" departsWhen/);
    expect(problems({ schemaVersion: 1 })).toContain('departures need schemaVersion 2');
  });
});
