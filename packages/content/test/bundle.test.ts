import { describe, expect, it } from 'vitest';
import { loadContent } from '../src';
import { adventureData, creatureData, gmProfileData, rawContent } from './fixtures';

const messages = (result: ReturnType<typeof loadContent>): string[] =>
  result.ok ? [] : result.problems.map((problem) => `${problem.path}: ${problem.message}`);

describe('loadContent', () => {
  it('accepts valid content and indexes it by id', () => {
    const result = loadContent(rawContent());
    expect(messages(result)).toEqual([]);
    if (!result.ok) return;
    expect([...result.bundle.gameMasters.keys()]).toEqual(['alpha', 'beta']);
    expect(result.bundle.adventures.get('test-dungeon')?.locations).toHaveLength(1);
  });

  it('reports schema errors with the file and field', () => {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      gameMasters: [
        ...raw.gameMasters,
        { path: 'gm/bad.json', data: gmProfileData('bad', { traits: { rulesStrictness: 150 } }) },
      ],
    });
    expect(messages(result).some((m) => m.startsWith('gm/bad.json: traits'))).toBe(true);
  });

  it('requires exactly one default GM', () => {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      gameMasters: [
        ...raw.gameMasters,
        { path: 'gm/gamma.json', data: gmProfileData('gamma', { isDefault: true }) },
      ],
    });
    expect(messages(result).some((m) => m.includes('exactly one GM must be the default'))).toBe(
      true,
    );
  });

  it('checks cross-references between files', () => {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      gameMasters: [
        {
          path: 'gm/alpha.json',
          data: gmProfileData('alpha', {
            isDefault: true,
            exampleRulings: [{ scenarioId: 'missing', ruling: 'x' }],
          }),
        },
      ],
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: adventureData({
            placements: [
              {
                entityId: 'a',
                templateId: 'nobody',
                locationId: 'cave',
                cell: [1, 1],
                faction: 'party',
              },
              {
                entityId: 'b',
                templateId: 'hero',
                locationId: 'cave',
                cell: [0, 0],
                faction: 'party',
              },
              {
                entityId: 'c',
                templateId: 'hero',
                locationId: 'cave',
                cell: [2, 2],
                faction: 'party',
              },
              {
                entityId: 'd',
                templateId: 'hero',
                locationId: 'cave',
                cell: [2, 2],
                faction: 'party',
              },
            ],
          }),
        },
      ],
    });
    const found = messages(result).join('\n');
    expect(found).toContain('unknown comparison scenario "missing"');
    expect(found).toContain('unknown template "nobody"');
    expect(found).toContain('non-floor cell 0,0');
    expect(found).toContain('"c" and "d" overlap');
  });

  it('rejects duplicate ids', () => {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      creatures: [
        ...raw.creatures,
        { path: 'creatures/hero-copy.json', data: creatureData('hero') },
      ],
    });
    expect(messages(result).some((m) => m.includes('duplicate id "hero"'))).toBe(true);
  });
});
