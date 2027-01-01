import { describe, expect, it } from 'vitest';
import {
  loadContent,
  mergeRawContent,
  modulePart,
  partyCharacterIds,
  type RawContent,
} from '../src';
import {
  adventureData,
  creatureData,
  handoutRawContent,
  handoutSource,
  knowledgeAdventureData,
  knowledgeRawContent,
  moduleFiles,
  rawContent,
  roomsAdventureData,
  roomsRawContent,
} from './fixtures';

/**
 * ADR 0024 §6 and R7: the module layout, handouts and the private content root, on neutral
 * fixtures.
 */
function problems(raw: RawContent): string[] {
  const result = loadContent(raw);
  return result.ok ? [] : result.problems.map((problem) => `${problem.path}: ${problem.message}`);
}

function bundle(raw: RawContent) {
  const result = loadContent(raw);
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

describe('the module layout (R7)', () => {
  it('places files by folder and part', () => {
    expect(modulePart('content/adventures/x/adventure.json')).toEqual({
      folder: 'content/adventures/x',
      part: { kind: 'adventure' },
    });
    expect(modulePart('[private]/adventures/x/locations/inn.json')?.part).toEqual({
      kind: 'location',
      name: 'inn',
    });
    expect(modulePart('adventures/x/handouts/note.md')?.part).toEqual({
      kind: 'handout',
      name: 'note',
    });
    expect(modulePart('adventures/x/notes.json')).toBeUndefined();
    expect(modulePart('adventures/x/deeper/adventure.json')).toBeUndefined();
  });

  it('assembles split files into the same adventure as one file', () => {
    for (const [data, raw] of [
      [knowledgeAdventureData(), knowledgeRawContent()],
      [roomsAdventureData(), roomsRawContent()],
    ] as const) {
      const single = bundle(raw);
      const split = bundle({ ...raw, adventures: moduleFiles(data) });
      const id = String(data['id']);
      expect(split.adventures.get(id)).toEqual(single.adventures.get(id));
    }
  });

  it('keeps each key in one file', () => {
    const files = moduleFiles(knowledgeAdventureData());
    const main = files[0]!;
    const doubled = [
      { ...main, data: { ...(main.data as object), placements: [] } },
      ...files.slice(1),
    ];
    expect(problems({ ...knowledgeRawContent(), adventures: doubled })).toContain(
      'adventures/test/adventure.json: "placements" is in cast.json; keep each key in one file',
    );
  });

  it('reports a part file’s problems against that file', () => {
    const files = moduleFiles(knowledgeAdventureData()).map((file) =>
      file.path.endsWith('cast.json') ? { ...file, data: { placements: [], extra: 1 } } : file,
    );
    expect(problems({ ...knowledgeRawContent(), adventures: files }).join('\n')).toMatch(
      /^adventures\/test\/cast\.json: \(root\): Unrecognized key/m,
    );
  });

  it('names a location file after its location, and keeps its rooms in it', () => {
    const files = moduleFiles(roomsAdventureData());
    const location = files.find((file) => file.path.includes('/locations/'))!;
    const data = location.data as Record<string, unknown> & { rooms: Record<string, unknown>[] };
    const renamed = files.map((file) =>
      file === location ? { ...file, path: 'adventures/test/locations/elsewhere.json' } : file,
    );
    expect(problems({ ...roomsRawContent(), adventures: renamed }).join('\n')).toContain(
      `must be in locations/${String(data['id'])}.json`,
    );
    const moved = files.map((file) =>
      file === location
        ? {
            ...file,
            data: { ...data, rooms: [{ ...data.rooms[0], locationId: 'other' }, ...data.rooms] },
          }
        : file,
    );
    expect(problems({ ...roomsRawContent(), adventures: moved }).join('\n')).toContain(
      'a room in this file is in location',
    );
  });

  it('lists party characters, so pickers can leave out an adventure nobody can play', () => {
    const adventure = bundle(rawContent()).adventures.get('test-dungeon')!;
    expect(partyCharacterIds(adventure)).toEqual(['hero-1', 'hero-2']);
    expect(partyCharacterIds({ ...adventure, placements: [] })).toEqual([]);
  });

  it('needs an adventure.json in every folder', () => {
    const files = moduleFiles(knowledgeAdventureData()).slice(1);
    expect(problems({ ...knowledgeRawContent(), adventures: files })).toContain(
      'adventures/test: an adventure folder needs an adventure.json',
    );
  });
});

describe('handouts (R7)', () => {
  it('loads handouts with their adventure', () => {
    const handouts = bundle(handoutRawContent()).handouts?.get('test-dungeon');
    expect(handouts?.map((handout) => handout.id).sort()).toEqual(['debt-note', 'vault-map']);
    expect(handouts?.find((handout) => handout.id === 'vault-map')).toEqual({
      id: 'vault-map',
      title: 'A map of the vault',
      revealedBy: 'vault-door',
      text: 'A rough sketch of the den.\n\nCANARY-HANDOUT-MAP: the vault lies under the den floor.',
    });
  });

  it('reads quoted values, comments and Windows line breaks', () => {
    const raw = handoutRawContent();
    const source =
      '---\r\n# the council notice\r\nid: vault-map\r\ntitle: "A map: of the vault"\r\nrevealedBy: \'vault-door\'\r\n---\r\nText.\r\n';
    const adventures = raw.adventures.map((file) =>
      file.path.endsWith('vault-map.md') ? { ...file, data: source } : file,
    );
    const handout = bundle({ ...raw, adventures })
      .handouts?.get('test-dungeon')
      ?.find((entry) => entry.id === 'vault-map');
    expect(handout).toMatchObject({ title: 'A map: of the vault', text: 'Text.' });
  });

  it('rejects a handout without front matter, with an unknown field or secret, or misnamed', () => {
    const cases: [string, string][] = [
      ['A map with no front matter.', 'a handout starts with front matter ("---")'],
      ['---\nid: vault-map\ntitle: Map\n', 'the front matter has no closing "---"'],
      [
        handoutSource({ id: 'vault-map', title: 'Map', revealedBy: 'nothing' }, 'Text.'),
        'handout "vault-map" is revealed by unknown secret "nothing"',
      ],
      [
        handoutSource({ id: 'other', title: 'Map', revealedBy: 'vault-door' }, 'Text.'),
        'handout "other" must be in handouts/other.md',
      ],
      [
        handoutSource(
          { id: 'vault-map', title: 'Map', revealedBy: 'vault-door', image: 'map.png' },
          'Text.',
        ),
        'Unrecognized key: "image"',
      ],
      [handoutSource({ id: 'vault-map', title: 'Map', revealedBy: 'vault-door' }, ''), 'text'],
    ];
    for (const [source, message] of cases) {
      const raw = handoutRawContent();
      const adventures = raw.adventures.map((file) =>
        file.path.endsWith('vault-map.md') ? { ...file, data: source } : file,
      );
      expect(problems({ ...raw, adventures }).join('\n')).toContain(message);
    }
  });

  it('needs schema version 2', () => {
    expect(problems(handoutRawContent({ schemaVersion: 1 }))).toContain(
      'adventures/test-dungeon: handouts need schemaVersion 2',
    );
  });
});

describe('the private content root (ADR 0024 §6)', () => {
  const asPrivate = (raw: RawContent): RawContent => ({
    gameMasters: [],
    comparisonScenarios: [],
    creatures: raw.creatures.map((file) => ({ ...file, origin: 'private' as const })),
    adventures: raw.adventures.map((file) => ({ ...file, origin: 'private' as const })),
  });
  const publicOnly = (): RawContent => ({ ...rawContent(), adventures: [] });

  it('merges a private root and marks its adventures', () => {
    const privateRoot = asPrivate({
      ...rawContent(),
      creatures: [],
      adventures: moduleFiles(knowledgeAdventureData({ id: 'secret-dungeon' }), 'adventures/x'),
    });
    const merged = mergeRawContent(
      {
        ...knowledgeRawContent(),
        adventures: [{ path: 'adventures/test/adventure.json', data: adventureData() }],
      },
      privateRoot,
    );
    const loaded = bundle(merged);
    expect([...loaded.adventures.keys()].sort()).toEqual(['secret-dungeon', 'test-dungeon']);
    expect([...(loaded.privateAdventures ?? [])]).toEqual(['secret-dungeon']);
  });

  it('holds adventures and creatures only', () => {
    const raw = publicOnly();
    const privateRoot: RawContent = {
      ...asPrivate({ ...raw, creatures: [], adventures: [] }),
      gameMasters: [{ ...raw.gameMasters[0]!, origin: 'private' }],
    };
    expect(problems(mergeRawContent(raw, privateRoot)).join('\n')).toContain(
      'the private content root holds adventures and creatures only, not game-masters',
    );
  });

  it('keeps a public adventure off private creatures, and party templates public', () => {
    const raw = publicOnly();
    const privateCreature = {
      path: 'creatures/hidden.json',
      data: creatureData('hidden', { kind: 'npc' }),
      origin: 'private' as const,
    };
    const placeHidden = (faction: string, entityId: string) =>
      adventureData({
        placements: [
          ...(adventureData()['placements'] as Record<string, unknown>[]).filter(
            (placement) => placement['entityId'] !== entityId,
          ),
          { entityId, templateId: 'hidden', locationId: 'cave', cell: [1, 2], faction },
        ],
      });
    const publicUse = mergeRawContent(
      {
        ...raw,
        adventures: [
          { path: 'adventures/test/adventure.json', data: placeHidden('neutral', 'extra') },
        ],
      },
      { gameMasters: [], comparisonScenarios: [], creatures: [privateCreature], adventures: [] },
    );
    expect(problems(publicUse).join('\n')).toContain(
      'public adventure places "extra" from private creature "hidden"',
    );
    const privateNpc = mergeRawContent(raw, {
      gameMasters: [],
      comparisonScenarios: [],
      creatures: [privateCreature],
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: placeHidden('neutral', 'extra'),
          origin: 'private',
        },
      ],
    });
    expect(problems(privateNpc)).toEqual([]);
    const privateHero = mergeRawContent(raw, {
      gameMasters: [],
      comparisonScenarios: [],
      creatures: [privateCreature],
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: placeHidden('party', 'hero-2'),
          origin: 'private',
        },
      ],
    });
    expect(problems(privateHero).join('\n')).toContain(
      'party character "hero-2" uses private creature "hidden"',
    );
  });

  it('rejects an id used in both roots', () => {
    const raw = { ...rawContent() };
    const privateRoot = asPrivate({ ...raw, creatures: [], adventures: raw.adventures });
    expect(problems(mergeRawContent(raw, privateRoot)).join('\n')).toContain(
      'duplicate id "test-dungeon"',
    );
  });
});

describe('geometry-only floor plans', () => {
  function split(col = 8) {
    const files = moduleFiles(
      adventureData({
        placements: [
          {
            entityId: 'hero-1',
            templateId: 'hero',
            locationId: 'cave',
            cell: [1, 1],
            faction: 'party',
          },
          {
            entityId: 'goblin',
            templateId: 'brute',
            locationId: 'cave',
            cell: [8, 2],
            faction: 'hostile',
          },
        ],
      }),
    );
    files.push({
      path: 'adventures/test/locations/cave.floors.json',
      data: {
        source: 'cave',
        id: 'lower',
        name: 'Lower',
        surfaceKeys: 'A',
        surface: { regions: {}, patches: [{ col, row: 2, rows: ['A'] }] },
        lower: {
          regions: {},
          patches: [],
          difficultTerrain: [[8, 2]],
          halfCover: [[8, 2]],
          threeQuartersCover: [[8, 2]],
        },
      },
    });
    return { ...rawContent(), adventures: files };
  }
  it('keeps occupants and objects on their original floor without changing author input', () => {
    const raw = split();
    const before = JSON.stringify(raw);
    const game = bundle(raw).adventures.get('test-dungeon')!;
    expect(game.locations.map((l) => l.map.layout[2]![8])).toEqual(['A', 'C']);
    expect(game.locations.map((l) => l.map.difficultTerrain)).toEqual([undefined, [[8, 2]]]);
    expect(game.locations.map((l) => l.map.halfCover)).toEqual([undefined, [[8, 2]]]);
    expect(game.locations.map((l) => l.map.threeQuartersCover)).toEqual([undefined, [[8, 2]]]);
    expect(game.placements.map((p) => p.locationId)).toEqual(['cave', 'lower']);
    expect(game.objects.map((o) => o.locationId)).toEqual(['lower', 'lower']);
    expect(game.secrets.map((s) => s.locationId)).toEqual(['lower', 'cave']);
    expect(JSON.stringify(raw)).toBe(before);
  });
  it.each([1, 15])('rejects a patch over an existing floor or outside the map at %i', (col) => {
    expect(problems(split(col)).join(' ')).toContain('unused space');
  });
});
