import { Ray } from 'three';
import type { BoardView, BoardPick } from '@btb/rendering';
import { BoardInteraction } from '../src/interaction/board-interaction';
import { createUiState, createPlayModel, ownTemplateId } from '@btb/ui';
import { loadContent } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import {
  createGameSession,
  createWorld,
  createInitialState,
  playerIssuer,
  createSaveFile,
  restoreSession,
} from '@btb/session';
import {
  decodeClientMessage,
  encodeMessage,
  PROTOCOL_VERSION,
  type PlayerView,
  type PlayerProjection,
} from '@btb/protocol';
import { GameClient } from '../src/net/game-client';
import { vi, expect, it } from 'vitest';

function table(split = true) {
  const base = rawContent();
  const data = adventureData();
  const rows = (name: string) => data[name] as Record<string, unknown>[];
  const result = loadContent({
    ...base,
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: {
          ...data,
          locations: [
            ...rows('locations'),
            {
              id: 'roof',
              name: 'Roof',
              map: {
                layout: ['#####', '#RRR#', '#RRR#', '#####'],
                regions: { R: { id: 'ridge', name: 'Ridge' } },
              },
            },
          ],
          placements: [
            ...rows('placements').map((p) =>
              p.entityId === 'hero-2' && split ? { ...p, locationId: 'roof', cell: [1, 1] } : p,
            ),
            {
              entityId: 'other',
              templateId: 'hero',
              faction: 'party',
              locationId: 'cave',
              cell: [3, 1],
            },
          ],
          objects: [
            ...rows('objects'),
            {
              id: 'flag',
              name: 'Flag',
              description: 'Cloth.',
              locationId: 'roof',
              state: 'locked',
              place: { kind: 'feature', cell: [3, 2] },
            },
          ],
        },
      },
    ],
  });
  if (!result.ok) throw Error(result.problems.map((p) => p.message).join(', '));
  const world = createWorld(result.bundle, 'test-dungeon');
  const session = createGameSession(
    world,
    createInitialState(world, {
      sessionId: 'game',
      seed: 1,
      players: [
        { playerId: 'one', displayName: 'One', isHost: true, characterIds: ['hero-1', 'hero-2'] },
        { playerId: 'two', displayName: 'Two', characterIds: ['other'] },
      ],
    }),
    [],
  );
  const ui = createUiState();
  let receive!: (msg: string) => void;
  const send = vi.fn<(msg: string) => void>();
  const client = new GameClient(
    {
      send,
      close: () => {},
      onMessage: (fn) => {
        receive = fn;
      },
    },
    ui,
  );
  const welcome = (view: PlayerView = session.projectFor('one')) =>
    encodeMessage({ type: 'welcome', view, protocolVersion: PROTOCOL_VERSION, hostTime: 1 });
  return { ui, client, receive, send, session, welcome, bundle: result.bundle };
}

it('sends one copy per controlled location and never a different player’s board or undiscovered content', () => {
  const { welcome, session, bundle } = table();
  const wire = (JSON.parse(welcome()) as { view: PlayerProjection }).view;
  expect(wire).not.toHaveProperty('location');
  expect(wire).not.toHaveProperty('creatures');
  expect(wire.locations.map((b) => b.location.id)).toEqual(['cave', 'roof']);
  expect(wire.locations[1]!.objects.map((o: { id: string }) => o.id)).toEqual(['flag']);
  expect(welcome()).not.toMatch(/vault|lurker|"id":"chest"|guard-debt|DC 12/);
  expect(welcome(session.projectFor('two'))).not.toMatch(
    /roof|ridge|flag|vault|"id":"chest"|lurker/i,
  );
  const save = JSON.parse(JSON.stringify(createSaveFile(session))) as ReturnType<
    typeof createSaveFile
  >;
  expect(save.state).not.toHaveProperty('locations');
  const restored = restoreSession(save, bundle);
  expect(restored.ok && welcome(restored.session.projectFor('one'))).toEqual(welcome());
});

it.each([true, false])(
  'keeps focus local and acts as the focused character across updates and reconnect (split %s)',
  (split) => {
    const { client, ui, session, send, welcome, receive } = table(split);
    receive(welcome({ ...session.projectFor('one'), gameMasterId: 'alpha' }));
    expect(ui.view.value?.locations).toHaveLength(split ? 2 : 1);
    const changed = vi.fn();
    client.onUpdate(changed);
    client.focusCharacter('other');
    client.focusCharacter('unknown');
    expect(changed).not.toHaveBeenCalled();
    ui.selectedCreatureId.value = 'hero-1';
    client.focusCharacter('hero-2');
    expect(send).not.toHaveBeenCalled();
    expect(ui.selectedCreatureId.value).toBeNull();
    expect(ui.view.value?.you.characterIds[0]).toBe('hero-2');
    expect(ownTemplateId(ui.view.value)?.entityId).toBe('hero-2');
    expect(ui.view.value?.location.id).toBe(split ? 'roof' : 'cave');
    expect(ui.view.value?.objects.some((o) => o.id === 'flag')).toBe(split);
    expect(session.projectFor('one').you.characterIds[0]).toBe('hero-1');
    const play = createPlayModel({ ui, hostNow: () => 0, submit: (cmd) => client.submit(cmd) });
    play.draft.value = 'Inspect the flag';
    play.toggleTarget('flag');
    play.clearFocus();
    expect(play.draft.value).toBe('');
    expect(play.targetIds.value).toEqual([]);
    play.draft.value = 'look around';
    play.declare();
    expect(decodeClientMessage(send.mock.calls[0]![0]).data).toMatchObject({
      command: {
        type: 'LookAround',
        payload: { characterId: 'hero-2' },
      },
    });
    send.mockClear();
    client.submit({
      type: 'MoveCharacter',
      payload: {
        characterId: ui.view.value!.you.characterIds[0]!,
        destination: { col: 2, row: 2 },
      },
    });
    const decoded = decodeClientMessage(send.mock.calls[0]![0]);
    if (!decoded.success || decoded.data.type !== 'command') throw Error('Missing move');
    expect(session.submit(playerIssuer('one'), decoded.data.command, 2).outcome).toBe('accepted');
    const view = session.projectFor('one');
    receive(encodeMessage({ type: 'update', view, events: [], hostTime: 3 }));
    expect(ui.view.value?.you.characterIds[0]).toBe('hero-2');
    receive(welcome());
    expect(ui.view.value?.you.characterIds[0]).toBe('hero-2');
    client.focusCharacter('hero-1');
    expect(ui.view.value?.location.id).toBe('cave');
    expect(ui.view.value?.objects.some((o) => o.id === 'flag')).toBe(false);
    expect(ui.view.value?.seq).toBe(view.seq);
  },
);

it('recognizes a stale welcome before attempting to use its old single-map payload', () => {
  const { ui, receive } = table();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    receive(
      JSON.stringify({
        type: 'welcome',
        protocolVersion: PROTOCOL_VERSION - 1,
        view: { location: {} },
      }),
    );
    expect(ui.connection.value).toBe('error');
    expect(ui.notices.value.at(-1)?.text).toMatch(/different versions/);
    expect(ui.view.value).toBeUndefined();
  } finally {
    log.mockRestore();
  }
});

it.each([
  ['hostile', 15, false],
  ['party', 10, false],
  ['hostile', 15, true],
  ['party', 15, true],
] as const)(
  'previews the full Halfling route past a larger %s creature, cost %i, rough %s (#488)',
  (faction, cost, rough) => {
    vi.stubGlobal('window', new EventTarget());
    try {
      const { client, ui, session, send } = table(false);
      const view = session.projectFor('one');
      const hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
      const turn = {
        creatureId: hero.entityId,
        turnId: 1,
        movementLeftFeet: cost - 5,
        halflingNimbleness: true,
      };
      ui.view.value = {
        ...view,
        location: {
          ...view.location,
          map: {
            ...view.location.map,
            ...(rough
              ? {
                  difficultTerrain: [
                    [2, 1],
                    [2, 2],
                    [2, 3],
                  ] as [number, number][],
                }
              : {}),
          },
        },
        creatures: [
          { ...hero, size: 'small' },
          ...[1, 2, 3].map((row) => ({
            ...hero,
            entityId: 'guard-' + row,
            controlledBy: null,
            faction,
            size: 'medium' as const,
            position: { ...hero.position, x: 1500, z: row * 600 + 300 },
          })),
        ],
        encounter: { turn, combatants: [] } as unknown as PlayerView['encounter'],
      };
      let pick: BoardPick = { kind: 'creature', entityId: hero.entityId, cell: { col: 1, row: 1 } };
      const board = {
        pick: () => pick,
        setObjectHover: vi.fn(),
        setSelected: vi.fn(),
        setHover: vi.fn(),
        setPathPreview: vi.fn(),
      };
      const interaction = new BoardInteraction(board as unknown as BoardView, ui, client, vi.fn());
      const ray = new Ray();
      expect(interaction.beginDrag(ray)).toBe(true);
      pick = { kind: 'cell', cell: { col: 3, row: 1 } };
      interaction.hover(ray, 'mouse');
      expect(ui.tooltip.value?.text).toContain('2 squares · ' + cost + ' ft to move');
      expect(ui.tooltip.value?.text).toContain('5 ft short');
      if (cost === 15) expect(ui.tooltip.value?.text).toContain('+5 ft difficult ground');
      else expect(ui.tooltip.value?.text).not.toContain('difficult ground');
      expect(ui.tooltip.value?.text).not.toContain('Difficult terrain ·');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
      turn.movementLeftFeet = cost;
      interaction.hover(ray, 'mouse');
      expect(ui.tooltip.value?.text).toContain('0 ft left after moving');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(
        [expect.objectContaining({ col: 2 }), pick.cell],
        true,
      );
      pick = { kind: 'cell', cell: { col: 2, row: 1 } };
      interaction.hover(ray, 'mouse');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
      interaction.drop(ray);
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
it.each([
  ['medium', 'incapacitated', 15],
  ['medium', 'knocked-out', 15],
  ['tiny', 'standing', 10],
] as const)(
  'previews the correct price passing a %s opponent, %s (#379)',
  (size, condition, cost) => {
    vi.stubGlobal('window', new EventTarget());
    try {
      const { client, ui, session, send } = table(false);
      const view = session.projectFor('one');
      const hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
      const turn = {
        creatureId: hero.entityId,
        turnId: 1,
        movementLeftFeet: cost - 5,
        halflingNimbleness: false,
      };
      ui.view.value = {
        ...view,
        creatures: [
          { ...hero, size: 'medium' },
          ...[1, 2, 3].map((row) => ({
            ...hero,
            entityId: 'guard-' + row,
            controlledBy: null,
            faction: 'hostile' as const,
            size,
            effects: condition === 'knocked-out' ? ['knocked-out' as const] : [],
            position: { ...hero.position, x: 1500, z: row * 600 + 300 },
          })),
        ],
        encounter: {
          turn,
          combatants:
            condition === 'knocked-out'
              ? []
              : [1, 2, 3].map((row) => ({
                  creatureId: 'guard-' + row,
                  ...(condition === 'incapacitated' ? { incapacitated: true as const } : {}),
                })),
        } as unknown as PlayerView['encounter'],
      };
      let pick: BoardPick = { kind: 'creature', entityId: hero.entityId, cell: { col: 1, row: 1 } };
      const board = {
        pick: () => pick,
        setObjectHover: vi.fn(),
        setSelected: vi.fn(),
        setHover: vi.fn(),
        setPathPreview: vi.fn(),
      };
      const interaction = new BoardInteraction(board as unknown as BoardView, ui, client, vi.fn());
      const ray = new Ray();
      expect(interaction.beginDrag(ray)).toBe(true);
      pick = { kind: 'cell', cell: { col: 3, row: 1 } };
      interaction.hover(ray, 'mouse');
      expect(ui.tooltip.value?.text).toContain(cost + ' ft to move');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
      turn.movementLeftFeet = cost;
      interaction.hover(ray, 'mouse');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(
        [expect.objectContaining({ col: 2 }), pick.cell],
        true,
      );
      pick = { kind: 'cell', cell: { col: 2, row: 1 } };
      interaction.hover(ray, 'mouse');
      expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
      interaction.drop(ray);
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
it('previews difficult ground, prevents an unaffordable drop and adds crawling only once', () => {
  vi.stubGlobal('window', new EventTarget());
  try {
    const { client, ui, session, send } = table(false);
    const view = session.projectFor('one');
    const turn = {
      creatureId: 'hero-1',
      turnId: 1,
      movementLeftFeet: 10,
      movementCostFactor: 2,
      yours: true,
      departureRisks: [{ col: 1, row: 2 }],
    };
    ui.view.value = {
      ...view,
      location: {
        ...view.location,
        map: { ...view.location.map, difficultTerrain: [[1, 2]], halfCover: [[1, 2]] },
      },
      encounter: { turn, combatants: [] } as unknown as PlayerView['encounter'],
    };
    const hero: BoardPick = { kind: 'creature', entityId: 'hero-1', cell: { col: 1, row: 1 } };
    let pick: BoardPick = hero;
    const board = {
      pick: () => pick,
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setHover: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(board as unknown as BoardView, ui, client, vi.fn());
    const ray = new Ray();
    expect(interaction.beginDrag(ray)).toBe(true);
    pick = { kind: 'cell', cell: { col: 1, row: 2 } };
    interaction.hover(ray, 'mouse');
    expect(ui.tooltip.value?.text).toContain(
      'Difficult terrain · Half Cover across this square · 1 square · 15 ft',
    );
    expect(ui.tooltip.value?.text).not.toContain('Opportunity Attack');
    expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
    interaction.drop(ray);
    expect(send).not.toHaveBeenCalled();
    turn.movementLeftFeet = 15;
    interaction.hover(ray, 'mouse');
    expect(ui.tooltip.value?.text).toContain('First step may provoke an Opportunity Attack');
    turn.departureRisks = [{ col: 2, row: 2 }];
    interaction.hover(ray, 'mouse');
    expect(ui.tooltip.value?.text).not.toContain('Opportunity Attack');
    expect(send).not.toHaveBeenCalled();
    expect(board.setPathPreview).toHaveBeenLastCalledWith([pick.cell], true);
    const current = ui.view.value;
    ui.view.value = {
      ...current,
      seq: current.seq + 1,
      location: {
        ...current.location,
        map: { ...current.location.map, threeQuartersCover: [[1, 2]] },
      },
    };
    interaction.hover(ray, 'mouse');
    expect(ui.tooltip.value?.text).toContain(
      'Difficult terrain · Three-Quarters Cover across this square · 1 square · 15 ft',
    );
    expect(ui.tooltip.value?.text).not.toContain('Half Cover');
    expect(send).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('drags a second character along the previewed path and records the facing on save', () => {
  vi.stubGlobal('window', new EventTarget());
  try {
    const { client, ui, session, send, welcome, receive, bundle } = table(false);
    receive(welcome(session.projectFor('one')));
    const start = ui.view.value!.creatures.find((c) => c.entityId === 'hero-2')!.position;
    let pick: BoardPick = { kind: 'creature', entityId: 'hero-2', cell: { col: 2, row: 1 } };
    const board = {
      pick: () => pick,
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setHover: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(board as unknown as BoardView, ui, client, vi.fn());
    const ray = new Ray();
    expect(interaction.beginDrag(ray)).toBe(true);
    expect(ui.view.value?.you.characterIds[0]).toBe('hero-2');
    pick = { kind: 'cell', cell: { col: 2, row: 2 } };
    interaction.hover(ray, 'mouse');
    expect(board.setPathPreview).toHaveBeenLastCalledWith([pick.cell], true);
    expect(send).not.toHaveBeenCalled();
    interaction.drop(ray);
    expect(send).toHaveBeenCalledOnce();
    const decoded = decodeClientMessage(send.mock.calls[0]![0]);
    if (!decoded.success || decoded.data.type !== 'command') throw Error('no command');
    expect(decoded.data.command).toMatchObject({
      type: 'MoveCharacter',
      payload: { characterId: 'hero-2', destination: pick.cell, faceTravel: true },
    });
    expect(ui.view.value!.creatures.find((c) => c.entityId === 'hero-2')!.position).toEqual(start);
    expect(session.submit(playerIssuer('one'), decoded.data.command, 2).outcome).toBe('accepted');
    const saved = restoreSession(createSaveFile(session), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState().creatures['hero-2']?.position).toMatchObject({
      heading: 180,
      x: 1500,
      z: 1500,
    });
    expect(saved.session.getState().creatures['hero-1']?.position.heading).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('cancels stale or occupied drops and inspects only a projected creature', () => {
  vi.stubGlobal('window', new EventTarget());
  try {
    const { client, ui, send, welcome, receive } = table(false);
    receive(welcome());
    const hero: BoardPick = { kind: 'creature', entityId: 'hero-1', cell: { col: 1, row: 1 } };
    let pick: BoardPick = hero;
    const board = {
      pick: () => pick,
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setHover: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(board as unknown as BoardView, ui, client, vi.fn());
    const ray = new Ray();
    interaction.select(ray);
    expect(ui.inspectedCreatureId.value).toBe('hero-1');
    expect(interaction.beginDrag(ray)).toBe(true);
    pick = { kind: 'cell', cell: { col: 2, row: 1 } };
    interaction.hover(ray, 'mouse');
    expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
    interaction.drop(ray);
    pick = hero;
    expect(interaction.beginDrag(ray)).toBe(true);
    interaction.cancel();
    pick = { kind: 'cell', cell: { col: 1, row: 2 } };
    interaction.drop(ray);
    expect(send).not.toHaveBeenCalled();
    pick = { kind: 'creature', entityId: 'other', cell: { col: 3, row: 1 } };
    expect(interaction.beginDrag(ray)).toBe(false);
    interaction.select(ray);
    expect(ui.inspectedCreatureId.value).toBe('other');
    pick = { kind: 'creature', entityId: 'not-seen', cell: { col: 3, row: 1 } };
    interaction.select(ray);
    interaction.hover(ray, 'mouse');
    expect(ui.inspectedCreatureId.value).toBeNull();
    expect(ui.tooltip.value).toBeNull();
    expect(send).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
