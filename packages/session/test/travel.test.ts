import { it, expect } from 'vitest';
import { loadContent } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import {
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ServerMessage,
} from '@btb/protocol';
import {
  createGameSession,
  createSessionHost,
  createSaveFile,
  playerIssuer,
  restoreSession,
  checkInvariants,
} from '../src';
import { fixtureSession, move, selectGm } from './helpers';

function raw(
  options: {
    closed?: boolean;
    occupied?: boolean;
    badTarget?: boolean;
    hidden?: boolean;
    tight?: boolean;
  } = {},
) {
  const data = adventureData({ schemaVersion: 2 });
  const list = (key: string) => data[key] as Record<string, unknown>[];
  const route = {
    from: 'hall',
    via: options.hidden ? 'vault' : 'arch',
    label: 'Climb',
    doorId: 'gate',
    landing: [1, 1],
    toLocationId: options.badTarget ? 'missing' : 'roof',
  };
  const roof = {
    id: 'roof',
    name: 'High roof',
    map: {
      layout: options.tight
        ? ['######', '#RBBB#', '######']
        : ['######', '#RRRB#', '#RRR##', '######'],
      regions: { R: { id: 'ridge', name: 'Ridge' }, B: { id: 'back', name: 'Return stairs' } },
      edges: [
        {
          kind: 'doorway',
          between: options.tight
            ? [
                [1, 1],
                [2, 1],
              ]
            : [
                [3, 1],
                [4, 1],
              ],
        },
      ],
    },
    stairs: [
      {
        from: 'ridge',
        via: 'back',
        label: 'Return',
        doorId: 'gate',
        landing: [1, 1],
        toLocationId: 'cave',
      },
    ],
  };
  return {
    ...rawContent(),
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: {
          ...data,
          locations: [{ ...list('locations')[0], stairs: [route] }, roof],
          rooms: [
            { locationId: 'roof', regionId: 'ridge', description: 'A solitary weathervane.' },
          ],
          placements: [
            ...list('placements'),
            ...(options.occupied
              ? [
                  {
                    entityId: 'sentinel',
                    templateId: 'hero',
                    locationId: 'roof',
                    cell: [1, 1],
                    faction: 'neutral',
                  },
                ]
              : []),
          ],
          objects: list('objects').map((o) =>
            o.id === 'gate' && options.closed ? { ...o, state: 'closed' } : o,
          ),
        },
      },
    ],
  };
}
function game(options: Parameters<typeof raw>[0] = {}, escort = false, solo = false) {
  const result = loadContent(raw(options));
  if (!result.ok) throw Error(result.problems.map((p) => p.message).join('; '));
  const base = fixtureSession(1, {
    content: result.bundle,
    ...(solo
      ? {
          players: [
            {
              playerId: 'host',
              isHost: true,
              displayName: 'Solo',
              characterIds: ['hero-1', 'hero-2'],
            },
          ],
        }
      : {}),
  });
  const state = base.getState();
  if (escort)
    state.creatures.guard = {
      ...state.creatures.guard!,
      attitude: 'friendly',
      escortedBy: 'hero-1',
    };
  return createGameSession(base.world, state, [], undefined, { assertInvariants: true });
}
const host = playerIssuer('host');
let counter = 0;
const travel = (locationId = 'cave', via = 'arch'): Command => ({
  id: 'travel-' + ++counter,
  type: 'Travel',
  payload: { characterId: 'hero-1', locationId, via },
});

it('crosses on a tile and returns via Travel, with independent coordinates, followers, save and replay', () => {
  const first = game({}, true, true),
    replay = game({}, true, true);
  expect(first.projectFor('host').locations).toHaveLength(1);
  const before = first.getState();
  const result = first.submit(host, move('hero-1', 5, 2), 1);
  expect(result).toMatchObject({ outcome: 'accepted' });
  for (const batch of result.batches) replay.replay(batch);
  expect(replay.getState()).toEqual(first.getState());
  const state = first.getState();
  for (const id of ['hero-1', 'guard']) expect(state.creatures[id]?.locationId).toBe('roof');
  expect(state.creatures['hero-1']?.position).toEqual(before.creatures['hero-1']?.position);
  expect(state.creatures['hero-2']).toEqual(before.creatures['hero-2']);
  expect(state.creatures.guard?.escortedBy).toBe('hero-1');
  expect(first.projectFor('host').locations.map((b) => b.location.id)).toEqual(['roof', 'cave']);
  expect(JSON.stringify(first.projectFor('host'))).toContain('weathervane');
  const restored = restoreSession(
    JSON.parse(JSON.stringify(createSaveFile(first))),
    first.world.content,
  );
  if (!restored.ok) throw Error(restored.problems.join(','));
  const next = restored.session;
  expect(next.submit(host, travel('roof', 'back'), 2)).toMatchObject({ outcome: 'accepted' });
  expect(next.getState().creatures.guard).toMatchObject({
    locationId: 'cave',
    escortedBy: 'hero-1',
  });
  expect(next.getState().creatures['hero-1']).toMatchObject({
    locationId: 'cave',
    position: before.creatures['hero-1']!.position,
  });
  expect(next.getState().objects).toEqual(before.objects);
  expect(next.getState().players).toEqual(before.players);
  expect(next.getState().knowledge.party?.revealedRegions.roof).toContain('ridge');
  expect(next.projectFor('host').locations).toHaveLength(1);
  expect(checkInvariants(next.world, next.getState(), next.getCommandLedger())).toEqual([]);
});

it('updates the player who stays behind without transmitting remote rooms, paths, arrivals or occupants', () => {
  const session = game();
  const server = createSessionHost(session, {
    onInternalError: (e) => {
      throw e;
    },
  });
  const guest: ServerMessage[] = [];
  server.connect('guest', (msg) => {
    const decoded = decodeServerMessage(msg);
    if (!decoded.success) throw Error('invalid message');
    guest.push(decoded.data);
  });
  const actor = server.connect('host', () => {});
  actor.receive(encodeMessage({ type: 'command', command: travel() }));
  expect(session.getState().creatures['hero-1']?.locationId).toBe('roof');
  expect(guest.at(-1)?.type).toBe('update');
  expect(session.projectFor('guest').creatures.some((c) => c.entityId === 'hero-1')).toBe(false);
  expect(JSON.stringify(guest)).not.toMatch(/roof|ridge|weathervane|fromLocationId|vault/i);
  actor.receive(encodeMessage({ type: 'command', command: travel('roof', 'back') }));
  expect(session.projectFor('guest').creatures.some((c) => c.entityId === 'hero-1')).toBe(true);
  expect(JSON.stringify(guest)).not.toMatch(/roof|ridge|weathervane|fromLocationId|vault/i);
});

it.each([{ closed: true }, { occupied: true }, { tight: true }])(
  'refuses a blocked crossing atomically %o',
  (options) => {
    const t = game(options, true);
    const before = t.getState();
    for (const request of [travel(), move('hero-1', 5, 2)]) {
      expect(t.submit(host, request, 1)).toMatchObject({ outcome: 'rejected' });
      expect(t.getState()).toEqual(before);
    }
  },
);

it('hides unobserved exits and rejects wrong sources, missing targets, wrong owners and busy travel', () => {
  expect(loadContent(raw({ badTarget: true })).ok).toBe(false);
  const hidden = game({ hidden: true });
  expect(hidden.projectFor('host').location.stairs).toBeUndefined();
  expect(hidden.submit(host, travel('cave', 'vault'), 1)).toMatchObject({
    outcome: 'rejected',
    rejection: { code: 'not-visible' },
  });
  const t = game();
  expect(t.submit(host, travel('roof', 'back'), 1).outcome).toBe('rejected');
  expect(t.submit(playerIssuer('guest'), travel(), 1)).toMatchObject({
    outcome: 'rejected',
    rejection: { code: 'not-authorized' },
  });
  t.submit(host, selectGm('alpha'), 2);
  expect(
    t.submit(
      host,
      {
        id: 'act',
        type: 'DeclareIntent',
        payload: { actorId: 'hero-1', intentType: 'improvise', text: 'I wait.', targetIds: [] },
      },
      3,
    ).outcome,
  ).toBe('accepted');
  expect(t.submit(host, travel(), 4)).toMatchObject({
    outcome: 'rejected',
    rejection: { code: 'movement-frozen' },
  });
  expect(t.getState().actionQueue).toEqual([]);
});
