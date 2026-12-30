import { WorldPackManifestSchema } from '@btb/content';
import { METERS_PER_CELL as cell } from '@btb/core';
import { fitStandingPoint, mapFixtures, separate, WALK_RADIUS } from '@btb/rendering';
import {
  createGameSession,
  createInitialState,
  createSaveFile,
  createWorld,
  playerIssuer,
  restoreSession,
} from '@btb/session';
import {
  anchorCellAt,
  canStep,
  findPath,
  gridMapFromView,
  isFloor,
  positionForAnchor,
  regionIndexAt,
} from '@btb/spatial';
import { describe, expect, it } from 'vitest';
import pack from '../../../content-private/worlds/copper-hen/pack/world.json';
import { loadBundledContent } from '../src/app/content';
import { Walker } from '../src/walk/walker';

const content = loadBundledContent();
const world = createWorld(content, 'ratcatcher');
const grid = world.locations.get('copper-hen-below')!.map;
const below = WorldPackManifestSchema.parse(pack).scenes.find((s) => s.id === 'below')!;
const fixtures = mapFixtures(below, new Set(below.regions));
const at = (col: number, row: number) => ({ col, row });
function play() {
  const state = createInitialState(world, {
    sessionId: 'town',
    seed: 1,
    players: [{ playerId: 'p', displayName: 'P', isHost: true, characterIds: ['hero'] }],
  });
  state.objects['front-door']!.state = 'open';
  state.knowledge.party!.revealedRegions['copper-hen'] = ['common-room', 'street', 'rear-yard'];
  const session = createGameSession(world, state);
  session.submit(
    playerIssuer('p'),
    { id: 'gm', type: 'SelectGameMaster', payload: { gameMasterId: 'aldric' } },
    0,
  );
  return session;
}

describe('Copper Hen exterior', () => {
  it('connects every street tile to the inn, keeps both crossings, and hides the cellar', () => {
    const view = play().projectFor('p').location.map;
    const map = gridMapFromView(view);
    const street = map.regions.findIndex((r) => r.id === 'street');
    const yard = map.regions.findIndex((r) => r.id === 'rear-yard');
    const queue = [at(7, 29)];
    const seen = new Set(['7,29']);
    for (const from of queue) {
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = at(from.col + dc, from.row + dr);
        const key = next.col + ',' + next.row;
        if (
          !seen.has(key) &&
          [street, yard].includes(regionIndexAt(map, next)) &&
          canStep(map, from, next)
        ) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
    expect(queue.filter((c) => regionIndexAt(map, c) === street).length).toBe(
      map.cellRegions.filter((i) => i === street).length,
    );
    for (const tile of [
      '10,18',
      '6,11',
      '22,6',
      '-5,29',
      '-14,40',
      '-14,44',
      '-20,13',
      '18,24',
      '5,44',
      '21,55',
    ])
      expect(seen.has(tile), tile).toBe(true);
    for (const tile of [at(-15, 40), at(-12, 26), at(15, 10), at(-28, 29)])
      expect(isFloor(map, tile)).toBe(false);
    expect(canStep(map, at(19, 4), at(19, 5))).toBe(false);
    expect(canStep(map, at(24, 8), at(24, 9))).toBe(false);
    expect(canStep(map, at(1, 24), at(0, 24))).toBe(true);
    expect(canStep(map, at(12, 24), at(13, 24))).toBe(true);
    expect(findPath(map, at(7, 29), at(10, 18))).not.toBeNull();
  });

  it('walks west of the old edge, saves there and returns via the west crossing', () => {
    let session = play();
    let id = 0;
    const move = (col: number, row: number) => {
      const destination = at(col, row);
      const r = session.submit(
        playerIssuer('p'),
        {
          id: 'walk-' + ++id,
          type: 'MoveCharacter',
          payload: { characterId: 'hero', destination },
        },
        id,
      );
      expect(r.outcome).toBe('accepted');
      expect(anchorCellAt(session.getState().creatures.hero!.position, 1)).toEqual(destination);
    };
    move(7, 29);
    move(10, 18);
    move(-5, 29);
    move(-14, 44);
    const restored = restoreSession(createSaveFile(session), content);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    session = restored.session;
    expect(anchorCellAt(session.getState().creatures.hero!.position, 1)).toEqual(at(-14, 44));
    move(-14, 40);
    move(-20, 13);
    move(1, 24);
    move(7, 28);
  });
});

describe('Below the Copper Hen', () => {
  it('blocks solid stacks on the board, filters fixtures by room and fits every walkable stop', () => {
    const known = mapFixtures(below, new Set(['cask-cellar']));
    expect(known.length).toBeGreaterThan(0);
    expect(known.length).toBeLessThan(fixtures.length);
    expect(mapFixtures(below, new Set(['street']))).toEqual([]);
    for (const col of [7, 8, 12, 13])
      for (const row of [14, 15, 19, 20]) expect(isFloor(grid, at(col, row))).toBe(false);
    for (let row = 2; row <= 20; row++)
      for (let col = 4; col <= 34; col++) {
        if (!isFloor(grid, at(col, row))) continue;
        const point = fitStandingPoint({ x: (col + 0.5) * cell, z: (row + 0.5) * cell }, fixtures);
        expect(
          fixtures.some((f) => separate({ ...point }, f, WALK_RADIUS)),
          col + ',' + row,
        ).toBe(false);
        expect(at(Math.floor(point.x / cell), Math.floor(point.z / cell))).toEqual(at(col, row));
      }
  });

  it.each([15, 60, 120])(
    'stops at the bin but leaves the passage and stair run clear at %i fps',
    (fps) => {
      const walk = (x: number, z: number, forward: number, strafe: number, seconds: number) => {
        const w = new Walker();
        w.placeAt(below.offset[0] + x, below.offset[1] + z);
        for (let n = 0; n < seconds * fps; n++)
          w.step(grid, { forward, strafe, run: false }, 1 / fps, undefined, fixtures);
        return w;
      };
      expect(walk(0, -1.5, 0, 1, 3).x - below.offset[0]).toBeCloseTo(3.5);
      expect(walk(0, 0, 0, -1, 3).x - below.offset[0]).toBeCloseTo(-4.18);
      expect(walk(0, 0, 0, 1, 5).cell).toEqual(at(16, 17));
      expect(walk(0, 1.524, -1, 0, 2.5).cell).toEqual(at(10, 21));
      expect(walk(0, 5.5, 1, 0, 2).cell).toEqual(at(10, 18));
      expect(walk(13.716, 0, 1, 0, 4).cell).toEqual(at(19, 12));
      expect(walk(13.716, 0, 0, 1, 6).cell).toEqual(at(26, 17));
    },
  );

  it('rescues only saves on retired cells, avoiding occupied neighbours', () => {
    const save = createSaveFile(play());
    save.state.creatures.hero!.locationId = 'copper-hen-below';
    save.state.creatures.hero!.position = positionForAnchor(at(8, 15), 1);
    const restored = restoreSession(save, content);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    const hero = restored.session.getState().creatures.hero!;
    expect(anchorCellAt(hero.position, 1)).toEqual(at(8, 16));
    expect(anchorCellAt(save.state.creatures.hero!.position, 1)).toEqual(at(8, 15));
    save.state.creatures.hero!.position = positionForAnchor(at(6, 15), 1);
    expect(restoreSession(save, content).ok).toBe(false);
  });
});

describe('Reopening a game after separating the two floors', () => {
  it.each([true, false])(
    'converts old positions, control, escort and knowledge once, below %s',
    (down) => {
      const save = createSaveFile(play());
      const { state } = save;
      const surface = 'copper-hen',
        lower = 'copper-hen-below';
      delete state.separatedMaps;
      for (const c of Object.values(state.creatures)) c.locationId = surface;
      state.creatures.hero!.position = positionForAnchor(down ? at(10, 18) : at(7, 29), 1);
      state.creatures.hilda!.position = positionForAnchor(down ? at(9, 18) : at(8, 29), 1);
      state.creatures.hilda!.escortedBy = 'hero';
      state.objects['cellar-hatch']!.state = 'open';
      const party = state.knowledge.party!;
      party.revealedRegions[surface]!.push('cellar-stairs', 'cask-cellar');
      party.describedRooms[surface + '/cask-cellar'] = { 'cellar-hatch': 'open' };
      party.describedLines[surface + '/cask-cellar'] = [1];
      state.presence[surface + '/cask-cellar'] = 3;
      const restored = restoreSession(save, content);
      if (!restored.ok) throw Error(restored.problems.join(', '));
      const after = restored.session.getState();
      expect(after.players).toEqual(state.players);
      expect(after.objects).toEqual(state.objects);
      expect(after.creatures.hero).toEqual({
        ...state.creatures.hero,
        locationId: down ? lower : surface,
      });
      expect(after.creatures.hilda).toEqual({
        ...state.creatures.hilda,
        locationId: down ? lower : surface,
      });
      expect(after.knowledge.party!.describedRooms[lower + '/cask-cellar']).toEqual({
        'cellar-hatch': 'open',
      });
      expect(after.knowledge.party!.describedLines[lower + '/cask-cellar']).toEqual([1]);
      expect(after.presence[lower + '/cask-cellar']).toBe(3);
      expect(after.knowledge.party!.revealedRegions[lower]).toContain('cask-cellar');
      expect(after.knowledge.party!.revealedRegions[surface]).not.toContain('cask-cellar');
      if (down)
        expect(restored.session.projectFor('p').location.stairs?.map((s) => s.via)).toContain(
          'cellar-ascent',
        );
      const saved = createSaveFile(restored.session);
      const again = restoreSession(saved, content);
      if (!again.ok) throw Error(again.problems.join(', '));
      expect(again.session.getState()).toEqual(after);
    },
  );
  it('retains a new street stop directly over the old landing and shows only the street', () => {
    const save = createSaveFile(play());
    save.state.creatures.hero!.position = positionForAnchor(at(10, 18), 1);
    const restored = restoreSession(save, content);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    const view = restored.session.projectFor('p');
    expect(view.location.id).toBe('copper-hen');
    expect(view.location.map.regions.map((r) => r.id)).not.toContain('cask-cellar');
    expect(view.objects.map((o) => o.id)).not.toContain('yard-slab');
    expect(view.location.stairs?.some((s) => s.via === 'yard-descent')).toBeFalsy();
  });
});
