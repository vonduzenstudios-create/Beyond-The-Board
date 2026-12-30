import { it, expect } from 'vitest';
import {
  CommandSchema,
  decodeServerMessage,
  encodeMessage,
  type Command,
  type ServerMessage,
} from '@btb/protocol';
import { createSaveFile, createSessionHost, playerIssuer, restoreSession } from '../src';
import { fixtureContent, fixtureSession, move } from './helpers';
import { Table, contentWithGate } from './table';

let next = 0;
function request(
  session: ReturnType<typeof fixtureSession>,
  x: number,
  z: number,
  id = 'hero-1',
): Command {
  const actor = session.getState().creatures[id]!;
  return {
    id: 'step-' + ++next,
    type: 'StepCharacter',
    payload: {
      characterId: id,
      locationId: actor.locationId,
      from: { ...actor.position },
      destination: { x, y: actor.position.y, z },
    },
  };
}
const host = playerIssuer('host');

it('retains a subcell stop through view, replay, duplicate delivery and a saved game', () => {
  const game = fixtureSession(),
    replay = fixtureSession();
  const command = request(game, 1040, 1020);
  const moveAgain = request(game, 1080, 1050);
  const result = game.submit(host, command, 0);
  expect(result.outcome).toBe('accepted');
  expect(result.batches[0]?.events[0]?.event).toMatchObject({
    type: 'CreatureMoved',
    payload: { from: { x: 900, z: 900 }, to: { x: 1040, z: 1020 }, path: [] },
  });
  expect(game.projectFor('host').creatures.find((c) => c.entityId === 'hero-1')?.position).toEqual({
    x: 1040,
    y: 0,
    z: 1020,
  });
  for (const batch of result.batches) replay.replay(batch);
  expect(replay.getState()).toEqual(game.getState());
  const restored = restoreSession(createSaveFile(game), fixtureContent());
  if (!restored.ok) throw Error(restored.problems.join(','));
  expect(restored.session.getState()).toEqual(game.getState());
  expect(restored.session.submit(host, command, 2).outcome).toBe('duplicate');
  expect(restored.session.submit(host, moveAgain, 3).outcome).toBe('rejected');
});

it('rejects malformed, stale, occupied, elevated, hidden and overly long steps', () => {
  const game = fixtureSession();
  const source = game.getState().creatures['hero-1']!.position;
  const step = request(game, 1060, 960);
  if (step.type !== 'StepCharacter') throw Error('wrong command');
  expect(
    CommandSchema.safeParse({
      ...step,
      payload: { ...step.payload, destination: { x: 1.1, y: 0, z: 900 } },
    }).success,
  ).toBe(false);
  const initial = game.getState().lastSeq;
  const bad = [
    request(game, 1500, 900),
    request(game, 3000, 900),
    request(game, 510, 900),
    request(game, 900, 900),
    request(game, 930, 900, 'hero-2'),
    { ...step, payload: { ...step.payload, locationId: 'elsewhere' } },
    {
      ...step,
      id: 'up',
      payload: { ...step.payload, destination: { ...step.payload.destination, y: 40 } },
    },
  ];
  for (const cmd of bad) expect(game.submit(host, cmd, 0).outcome).toBe('rejected');
  expect(game.getState().lastSeq).toBe(initial);
  expect(game.getState().creatures['hero-1']!.position).toEqual(source);
  expect(game.submit(host, move('hero-1', 4, 2), 1).outcome).toBe('accepted');
  // Just beyond a visible arch is still unseen until the actor enters the arch.
  expect(game.submit(host, request(game, 3600, 1500), 2).outcome).toBe('rejected');
  const first = game.submit(host, request(game, 3120, 1500), 3);
  expect(first.outcome).toBe('accepted');
  expect(first.batches[0]!.events.map((e) => e.event.type)).toContain('RegionsRevealed');
  expect(game.submit(host, request(game, 3680, 1510), 4).outcome).toBe('accepted');
});

it('stops at a closed door and refuses every movement form for both controllers while busy', () => {
  const t = new Table({ content: contentWithGate('closed') });
  t.ok(t.player('host', move('hero-1', 5, 2)));
  expect(t.session.submit(host, request(t.session, 3750, 1500), t.now).outcome).toBe('rejected');
  t.declare('host', 'hero-1', 'improvise', []);
  for (const [player, id] of [
    ['host', 'hero-1'],
    ['guest', 'hero-2'],
  ] as const) {
    const issued = playerIssuer(player);
    const commands: Command[] = [
      request(t.session, 3300, 1510, id),
      move(id, 3, 2),
      { id: 'region-' + id, type: 'EnterRegion', payload: { characterId: id, regionId: 'hall' } },
    ];
    for (const command of commands)
      expect(t.session.submit(issued, command, t.now)).toMatchObject({
        outcome: 'rejected',
        rejection: { code: 'movement-frozen' },
      });
  }
  expect(t.state.actionQueue).toEqual([]);
});

it('limits walk requests before journaling across sockets without blocking other players or sync', () => {
  let time = 2000;
  const game = fixtureSession();
  const server = createSessionHost(game, {
    now: () => time,
    onInternalError: (e) => {
      throw e;
    },
  });
  const replies: ServerMessage[] = [];
  const receive = (raw: string) => {
    const r = decodeServerMessage(raw);
    if (r.success) replies.push(r.data);
  };
  const first = server.connect('host', receive);
  const send = () => encodeMessage({ type: 'command', command: request(game, 1500, 900) });
  const original = send();
  first.receive(original);
  for (let i = 1; i < 10; i++) first.receive(send());
  expect(game.getCommandLedger().players['host']).toHaveLength(10);
  first.close();
  const again = server.connect('host', receive);
  again.receive(original);
  expect(replies.at(-1)).toMatchObject({
    type: 'command-result',
    replayed: true,
    rejection: { code: 'occupied' },
  });
  again.receive(send());
  expect(replies.at(-1)).toMatchObject({
    type: 'command-result',
    outcome: 'rejected',
    rejection: { code: 'step-rate' },
  });
  expect(game.getCommandLedger().players['host']).toHaveLength(10);
  again.receive(encodeMessage({ type: 'sync' }));
  expect(replies.at(-1)?.type).toBe('welcome');
  server
    .connect('guest', receive)
    .receive(encodeMessage({ type: 'command', command: request(game, 1530, 900, 'hero-2') }));
  expect(game.getState().creatures['hero-2']?.position.x).toBe(1530);
  time += 1000;
  again.receive(encodeMessage({ type: 'command', command: request(game, 920, 900) }));
  expect(game.getState().creatures['hero-1']?.position.x).toBe(920);
});
