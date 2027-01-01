import { METERS_PER_CELL } from '@btb/core';
import type { TabletopScene } from '@btb/rendering';
import { createGameSession, createInitialState, createWorld, playerIssuer } from '@btb/session';
import {
  anchorCellAt,
  combatStepCost,
  findPath,
  gridMapFromView,
  positionForAnchor,
  withEdgeChanges,
} from '@btb/spatial';
import { createUiState } from '@btb/ui';
import { Group, PerspectiveCamera, Ray, Scene } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBundledContent } from '../src/app/content';
import { BoardInteraction } from '../src/interaction/board-interaction';
import type { GameClient } from '../src/net/game-client';
import { stairApproach, stairDestination, blockedStairApproach } from '../src/walk/stair-step';
import { difficultGroundHint, WalkMode } from '../src/walk/walk-mode';

const world = createWorld(loadBundledContent(), 'ratcatcher');
const tile = (row: number) => ({ col: 10, row });
function setup(
  row: number,
  hatch: 'open' | 'closed' | 'locked' | 'broken' = 'open',
  blocked = false,
) {
  const state = createInitialState(world, {
    sessionId: 'treads',
    seed: 1,
    players: [{ playerId: 'p1', displayName: 'P', isHost: true, characterIds: ['hero'] }],
  });
  state.creatures.hero!.position = positionForAnchor(tile(row), 1);
  state.objects['cellar-hatch']!.state = hatch;
  if (blocked) {
    state.creatures.mabel!.position = positionForAnchor(tile(18), 1);
    state.creatures.mabel!.locationId = 'copper-hen-below';
  }
  state.knowledge.party!.revealedRegions['copper-hen'] = ['common-room', 'cellar-stairs'];
  if (row < 23) {
    state.creatures.hero!.locationId = 'copper-hen-below';
    state.knowledge.party!.revealedRegions['copper-hen-below'] = ['cask-cellar', 'cellar-ascent'];
  }
  const session = createGameSession(world, state);
  const issuer = playerIssuer('p1');
  session.submit(
    issuer,
    { id: 'gm', type: 'SelectGameMaster', payload: { gameMasterId: 'aldric' } },
    0,
  );
  const ui = createUiState();
  const view = session.projectFor('p1');
  ui.view.value = view;
  const actor = view.creatures.find((c) => c.entityId === 'hero')!;
  const grid = gridMapFromView(view.location.map);
  return { ui, view, actor, grid, session, issuer };
}

afterEach(() => vi.unstubAllGlobals());
describe('Walking on the visible hatch and stairs', () => {
  it('charges for difficult ground only in cellar combat and leaves the landing clear', () => {
    expect(setup(24).view.location.map.difficultTerrain).toBeUndefined();
    const { view, grid } = setup(18);
    const north = { col: 8, row: 17 };
    const south = { col: 8, row: 18 };
    expect(view.location.map.difficultTerrain).toEqual([
      [8, 17],
      [8, 18],
    ]);
    for (const [from, to] of [
      [north, south],
      [south, north],
    ] as const) {
      expect(findPath(grid, from, to)?.costFeet).toBe(5);
      expect(findPath(grid, from, to, { combatCostFactor: 1 })?.costFeet).toBe(10);
    }
    expect(combatStepCost(grid, tile(18))).toBe(5);
    expect(difficultGroundHint(grid, north, 1, 1)).toContain(
      'Difficult ground south · 10 ft to enter',
    );
    expect(difficultGroundHint(grid, south, 1, 2)).toContain(
      'Difficult ground north · 15 ft to enter',
    );
    expect(difficultGroundHint(withEdgeChanges(grid, [], ['8,17:s']), north, 1, 1)).toBe('');
    expect(difficultGroundHint(setup(24).grid, north, 1, 1)).toBe('');
  });

  it('only names an adjacent usable stair from a visible approach', () => {
    for (const start of [18, 24]) {
      for (const gate of ['closed', 'locked'] as const) {
        const { view, grid, actor } = setup(start, gate);
        expect(stairApproach(view, grid, actor)).toBeUndefined();
      }
      const { view, grid, actor } = setup(start, 'broken');
      expect(
        stairApproach({ ...view, location: { ...view.location, stairs: [] } }, grid, actor),
      ).toBeUndefined();
      expect(
        stairApproach(
          { ...view, attention: { phase: 'adjudicating', adjudicationId: 3, characterId: 'hero' } },
          grid,
          actor,
        ),
      ).toBeUndefined();
      expect(
        stairApproach(
          {
            ...view,
            encounter: {
              encounterId: 'fight',
              round: 1,
              name: 'Fight',
              combatants: [],
              attacks: [],
              turn: null,
              roll: null,
            },
          },
          grid,
          actor,
        ),
      ).toBeUndefined();
      const step = tile(start === 18 ? 19 : 23);
      const approach = stairApproach(view, grid, actor);
      expect(approach?.tile).toEqual(step);
      expect(view.location.stairs!.map((s) => s.label)).toContain(approach?.label);
      const closed = withEdgeChanges(grid, [], [start === 18 ? '10,18:s' : '10,23:s']);
      expect(stairApproach(view, closed, actor)).toBeUndefined();
      const blocker = { ...actor, entityId: 'blocker', position: positionForAnchor(step, 1) };
      expect(stairApproach({ ...view, creatures: [actor, blocker] }, grid, actor)).toBeUndefined();
    }
  });
  it('lets a character retreat after the hatch opens while already on a tread', () => {
    const closed = setup(19, 'closed');
    expect(stairDestination(closed.view, closed.grid, closed.actor, tile(20))).toEqual(tile(20));
    const { view, grid, actor } = setup(20, 'open');
    expect(stairDestination(view, grid, actor, tile(19))).toEqual(tile(19));
    expect(stairDestination(view, grid, actor, tile(20))).toEqual(tile(20));
    expect(stairDestination(view, grid, actor, tile(21))).toEqual(tile(21));
  });

  it('lets the session refuse an unseen occupied landing without moving or discovering it', () => {
    const { session, issuer, view, actor, grid } = setup(24, 'open', true);
    const destination = stairDestination(view, grid, actor, tile(23));
    expect(destination).toEqual(tile(22));
    const result = session.submit(
      issuer,
      {
        type: 'MoveCharacter',
        id: 'blocked',
        payload: { characterId: actor.entityId, immediateOnly: true, destination },
      },
      1,
    );
    expect(result.outcome).toBe('rejected');
    expect(anchorCellAt(session.getState().creatures.hero!.position, 1)).toEqual(tile(24));
    const map = session.projectFor('p1').location.map;
    expect(map.rows[18]?.[10 - (map.minCol ?? 0)]).toBe('#');
  });

  it.each(['closed', 'locked'] as const)('leaves a %s hatch shut from either side', (hatch) => {
    for (const [start, end] of [
      [24, 23],
      [18, 19],
      [19, 20],
    ] as const) {
      const { view, grid, actor } = setup(start, hatch);
      expect(stairDestination(view, grid, actor, tile(end))).toEqual(tile(end));
    }
  });
  it('never extends a move through a wall, an occupied tread or an undiscovered exit', () => {
    const { view, grid, actor } = setup(18);
    expect(stairDestination(view, withEdgeChanges(grid, [], ['10,19:s']), actor, tile(19))).toEqual(
      tile(19),
    );
    expect(
      stairDestination(
        { ...view, location: { ...view.location, stairs: [] } },
        grid,
        actor,
        tile(19),
      ),
    ).toEqual(tile(19));
    const blocker = { ...actor, entityId: 'blocker', position: positionForAnchor(tile(20), 1) };
    expect(
      stairDestination({ ...view, creatures: [actor, blocker] }, grid, actor, tile(19)),
    ).toEqual(tile(19));
    expect(stairDestination(view, grid, actor, { col: 9, row: 19 })).toEqual({ col: 9, row: 19 });
  });
  function fighting(start: number, gate: 'open' | 'broken' | 'closed' = 'open') {
    const context = setup(start, gate);
    context.ui.view.value = {
      ...context.view,
      encounter: {
        encounterId: 'fight',
        name: 'fight',
        round: 1,
        combatants: [],
        attacks: [],
        roll: null,
        turn: {
          turnId: 10,
          creatureId: 'hero',
          actionUsed: false,
          yours: true,
          movementLeftFeet: 30,
        },
      },
    };
    return { ...context, view: context.ui.view.value };
  }
  it.each([18, 24])(
    'explains the map restriction before a click or drop at row %i (#526)',
    (start) => {
      const { ui, view, grid, actor } = fighting(start, 'broken');
      const cell = tile(start === 18 ? 19 : 23);
      expect(blockedStairApproach(view, grid, actor)?.tile).toEqual(cell);
      expect(
        blockedStairApproach(
          {
            ...view,
            location: {
              ...view.location,
              stairs: view.location.stairs!.map(({ from, via, label }) => ({ from, via, label })),
            },
          },
          grid,
          actor,
        ),
      ).toBeUndefined();
      const closed = fighting(start, 'closed');
      expect(blockedStairApproach(closed.view, closed.grid, closed.actor)).toBeUndefined();
      vi.stubGlobal('window', new EventTarget());
      const submit = vi.fn(),
        setPathPreview = vi.fn(),
        setHover = vi.fn();
      let miniature = true;
      const board = {
        pick: () => (miniature ? { kind: 'creature', entityId: 'hero' } : { kind: 'cell', cell }),
        setObjectHover: vi.fn(),
        setSelected: vi.fn(),
        setHover,
        setPathPreview,
      };
      const interaction = new BoardInteraction(
        board as unknown as TabletopScene['board'],
        ui,
        { submit } as unknown as GameClient,
        vi.fn(),
      );
      const ray = new Ray();
      interaction.select(ray);
      expect(ui.selectedCreatureId.value).toBe('hero');
      miniature = false;
      interaction.hover(ray, 'mouse');
      const text = 'Finish combat before changing maps.';
      expect(ui.tooltip.value?.text).toBe(text);
      expect(setPathPreview).toHaveBeenLastCalledWith(null, false);
      expect(setHover).toHaveBeenLastCalledWith(cell, false);
      interaction.select(ray);
      expect(ui.notices.value.at(-1)?.text).toBe(text);
      miniature = true;
      expect(interaction.beginDrag(ray)).toBe(true);
      miniature = false;
      interaction.drop(ray);
      expect(ui.notices.value.filter((n) => n.text === text)).toHaveLength(2);
      expect(submit).not.toHaveBeenCalled();
    },
  );
  it('holds at an open combat stair without repeated rejected moves and can sidestep (#526)', () => {
    const { ui } = fighting(18);
    const events = new EventTarget();
    let hint!: HTMLDivElement;
    vi.stubGlobal('window', events);
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      createElement: () => ({ style: {} }),
      body: {
        append: (node: HTMLDivElement) => {
          hint = node;
        },
      },
    });
    const sent = vi.fn<GameClient['submitStep']>(() => () => {});
    const scene = {
      camera: new PerspectiveCamera(),
      scene: new Scene(),
      board: {
        mapFrame: new Group(),
        setCreatureHidden: vi.fn(),
        creatureFramePosition: () => undefined,
      },
      worldPresentation: {
        manifest: { eyeHeight: 1.6 },
        sync: vi.fn(),
        setWalking: vi.fn(),
        activeSceneId: 'below',
      },
    };
    const walk = new WalkMode({
      ui,
      client: { submitStep: sent } as unknown as GameClient,
      scene: scene as unknown as TabletopScene,
      canvas: events as unknown as HTMLCanvasElement,
      cameraReady: () => true,
      cancelPress: vi.fn(),
      onModeChange: vi.fn(),
      useDoor: vi.fn(),
    });
    const key = (name: string, type = 'keydown') =>
      events.dispatchEvent(Object.assign(new Event(type), { key: name }));
    walk.enter();
    walk.update(0.05);
    expect(hint.textContent).toContain('Finish combat before changing maps.');
    expect(hint.textContent).not.toContain('G · Take stairs');
    key('s');
    for (let i = 0; i < 40; i++) walk.update(0.05);
    expect(sent).not.toHaveBeenCalled();
    expect(hint.textContent).toContain('30 ft left');
    key('s', 'keyup');
    key('a');
    for (let i = 0; i < 30 && !sent.mock.calls.length; i++) walk.update(0.05);
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      type: 'MoveCharacter',
      payload: { turnId: 10, destination: { col: 9, row: 18 } },
    });
    walk.exit();
  });
  it('keeps the floor preview and click on the same route, even with a broken hatch', () => {
    const { ui } = setup(24, 'broken');
    vi.stubGlobal('window', new EventTarget());
    const submit = vi.fn(),
      setPathPreview = vi.fn();
    const board = {
      pick: () => ({ kind: 'cell', cell: tile(23) }),
      setObjectHover: vi.fn(),
      setHover: vi.fn(),
      setPathPreview,
    };
    const interaction = new BoardInteraction(
      board as unknown as TabletopScene['board'],
      ui,
      { submit } as unknown as GameClient,
      vi.fn(),
    );
    interaction.hover(new Ray(), 'mouse');
    expect(setPathPreview).toHaveBeenCalledWith([tile(23), tile(22)], true);
    interaction.select(new Ray());
    expect(submit).toHaveBeenCalledWith({
      type: 'MoveCharacter',
      payload: { characterId: 'hero', destination: tile(22), faceTravel: true },
    });
  });
  it.each([
    [24, 'w', 22, 18],
    [18, 's', 21, 23],
    [19, 's', 21, 23],
    [24, 'g', 22, 18],
    [18, 'g', 21, 23],
    [19, 'g', 21, 23],
    [18, 'face', 21, 23],
    [19, 'face', 21, 23],
    [18, 'g-away', 17, 17],
    [19, 'g-away', 18, 18],
  ] as const)(
    'walks from row %i with %s and stops at the intended landing without bouncing',
    (start, route, entry, landing) => {
      const away = route === 'g-away';
      const key = away || route === 'face' ? 'g' : route;
      const { ui, session, issuer } = setup(start);
      ui.snapTurn.value = true;
      const events = new EventTarget();
      let hint!: HTMLDivElement;
      vi.stubGlobal('window', events);
      vi.stubGlobal('document', {
        addEventListener: vi.fn(),
        createElement: () => ({ style: {} }),
        body: {
          append: (node: HTMLDivElement) => {
            hint = node;
          },
        },
      });
      const camera = new PerspectiveCamera();
      const standing = () => anchorCellAt(session.getState().creatures.hero!.position, 1);
      const scene = {
        camera,
        scene: new Scene(),
        board: {
          mapFrame: new Group(),
          setCreatureHidden: vi.fn(),
          creatureFramePosition: () => undefined,
        },
        worldPresentation: {
          manifest: { eyeHeight: 1.6 },
          sync: vi.fn(),
          setWalking: vi.fn(),
          get activeSceneId() {
            return standing().row >= 23 ? 'surface' : 'below';
          },
        },
      };
      const sent = vi.fn<GameClient['submitStep']>((command) => {
        const result = session.submit(issuer, { ...command, id: 'walk' }, 1);
        expect(result.outcome).toBe('accepted');
        ui.view.value = session.projectFor('p1');
        return () => {};
      });
      const walk = new WalkMode({
        ui,
        client: { submitStep: sent } as unknown as GameClient,
        scene: scene as unknown as TabletopScene,
        canvas: events as unknown as HTMLCanvasElement,
        cameraReady: () => true,
        cancelPress: vi.fn(),
        onModeChange: vi.fn(),
        useDoor: vi.fn(),
      });
      walk.enter();
      walk.update(0.05);
      expect(hint.textContent).toContain(
        'Stairs · step ' + (start === 24 ? 'north' : 'south') + ' · ',
      );
      expect(sent).not.toHaveBeenCalled();
      const hold = (repeat: boolean) =>
        events.dispatchEvent(Object.assign(new Event('keydown'), { key, repeat }));
      if (key === 'g') {
        const turn = () => {
          events.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
          walk.update(0.05);
        };
        if (start < 23) {
          expect(hint.textContent).not.toContain('G · Take stairs');
          expect(hint.textContent).toContain('G · Step north');
          if (route === 'face') {
            const face = (repeat = false) =>
              events.dispatchEvent(Object.assign(new Event('keydown'), { key: 'h', repeat }));
            expect(hint.textContent).toContain('H · Face stairs');
            face(true);
            walk.update(0.05);
            expect(hint.textContent).toContain('Facing north');
            ui.view.value = { ...ui.view.value! };
            face();
            walk.update(0.05);
            expect(hint.textContent).toContain('Facing north');
            face();
            hold(false); // the old G prompt pointed north
            walk.update(0.05);
            expect(sent).not.toHaveBeenCalled();
            expect(standing()).toEqual(tile(start));
            expect(hint.textContent).toContain('Facing south');
            expect(hint.textContent).not.toContain('H · Face stairs');
          } else if (!away) for (let i = 0; i < 4; i++) turn();
        }
        expect(hint.textContent).toContain(away ? 'G · Step north' : 'G · Take stairs');
        hold(true);
        const first = ui.view.value!;
        ui.view.value = { ...first };
        hold(false);
        expect(sent).not.toHaveBeenCalled();
        walk.update(0.05);
      }
      hold(false);
      for (let i = 0; i < 10; i++) walk.update(0.05);
      expect(sent.mock.calls[0]?.[0].payload).toMatchObject({
        destination: tile(entry),
        immediateOnly: true,
      });
      expect(standing()).toEqual(tile(landing));
      expect(session.getState().creatures.hero!.locationId).toBe(
        landing >= 23 ? 'copper-hen' : 'copper-hen-below',
      );
      hold(true);
      for (let i = 0; i < 60; i++) walk.update(0.05);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(camera.position.z).toBeCloseTo((landing + 0.5) * METERS_PER_CELL);
      walk.exit();
    },
  );
});
