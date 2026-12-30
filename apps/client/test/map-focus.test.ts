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
