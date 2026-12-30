import { loadContent, type ContentBundle } from '@btb/content';
import { narrowRawContent } from '@btb/content/testing';
import { footprintCells, type ConsequenceInput } from '@btb/rules';
import { footprintAt, occupancyFor, occupantOf } from '@btb/spatial';
import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  createSaveFile,
  creatureFootprint,
  regionIdsOf,
  restoreSession,
  type SaveFile,
  type SubmitResult,
} from '../src';
import { Table } from './table';

/**
 * Moving around an escort (Engine PR A, after the R8 readiness review), on the neutral narrow
 * cave (`narrowAdventureData`) with both doors open: a one-square passage, (6,2) to (7,2), between
 * the arch and the den. An NPC going with a party character is the party's ally for movement
 * (SRD 5.2.1 p. 14, "Moving around Other Creatures"; provenance `implementation` for who counts as
 * an ally): either may pass the other, neither may stop on the other. An NPC nobody leads, or whose
 * escort has ended, still blocks the way. The client's preview builds the same occupants from the
 * player view (`occupantOf`), so it agrees with the session.
 */
function content(): ContentBundle {
  const raw = narrowRawContent();
  const adventure = raw.adventures[0]!.data as Record<string, unknown>;
  adventure['objects'] = (adventure['objects'] as Record<string, unknown>[]).map((object) => ({
    ...object,
    state: 'open',
  }));
  const result = loadContent(raw);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const escort: ConsequenceInput = { category: 'escort', npcId: 'guard', leaderId: 'hero-1' };
const befriend: ConsequenceInput = {
  category: 'npc-attitude',
  npcId: 'guard',
  attitude: 'friendly',
};

/** One whole turn with the guard: declare, rule with no roll, narrate. */
function turn(t: Table, consequences: ConsequenceInput[]): SubmitResult {
  const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'A word, guard.')!;
  const ref = t.start(a, 'adjudication');
  const result = t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'other' },
  });
  t.narrateAndComplete(a);
  return result;
}

function walk(t: Table, col: number, row: number) {
  return t.player('host', {
    type: 'MoveCharacter',
    payload: { characterId: 'hero-1', destination: { col, row } },
  });
}

const cellOf = (t: Table, id: string) =>
  creatureFootprint(t.session.world, t.state.creatures[id]!)[0];
const regionOf = (t: Table, id: string) => regionIdsOf(t.session.world, t.state.creatures[id]!)[0];
const rejection = (result: SubmitResult) =>
  result.outcome === 'rejected' ? result.rejection.code : result.outcome;

/** The guard goes with hero-1. hero-1 walks into the passage; the guard follows past it. */
function inThePassage(): Table {
  const t = new Table({ content: content() });
  t.ok(turn(t, [befriend, escort]));
  expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');
  // The arch is a single square: with hero-1 in it the guard waits in the hall.
  t.ok(walk(t, 5, 2));
  t.ok(walk(t, 6, 2));
  return t;
}

/** What the session and the client preview each say hero-1 may not pass or stop on. */
function blockedFor(t: Table) {
  const hero = t.state.creatures['hero-1']!;
  const server = occupancyFor(
    occupantOf(hero, []),
    Object.values(t.state.creatures).map((c) =>
      occupantOf(c, creatureFootprint(t.session.world, c)),
    ),
  );
  const view = t.session.projectFor('host');
  const mover = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const client = occupancyFor(
    occupantOf(mover, []),
    view.creatures.map((c) => occupantOf(c, footprintAt(c.position, footprintCells(c.size)))),
  );
  const sorted = (set: Set<string>) => [...set].sort();
  return {
    server: { impassable: sorted(server.impassable), noStopping: sorted(server.noStopping) },
    client: { impassable: sorted(client.impassable), noStopping: sorted(client.noStopping) },
  };
}

describe('moving around an escort (Engine PR A)', () => {
  it('lets the escorted NPC follow past its leader in a one-square way', () => {
    const t = inThePassage();
    expect(cellOf(t, 'hero-1')).toEqual({ col: 6, row: 2 });
    // The guard walked through hero-1's square to the free square beyond it.
    expect(cellOf(t, 'guard')).toEqual({ col: 7, row: 2 });
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });

  it('lets the leader pass the escorted NPC, but never stop on it', () => {
    const t = inThePassage();
    t.rejected(walk(t, 7, 2), 'occupied');
    // On into the den, through the guard's square; the guard follows into the den.
    t.ok(walk(t, 8, 2));
    expect(cellOf(t, 'hero-1')).toEqual({ col: 8, row: 2 });
    expect(regionOf(t, 'guard')).toBe('den');
  });

  it('turns back the way it came, past the escort that followed it in', () => {
    const t = inThePassage();
    t.ok(walk(t, 8, 2));
    // Back into the passage: the guard follows, through hero-1's square, to the square behind it.
    t.ok(walk(t, 7, 2));
    expect(cellOf(t, 'guard')).toEqual({ col: 6, row: 2 });
    // And on back to the hall, past the guard; it follows again.
    t.ok(walk(t, 5, 2));
    t.ok(walk(t, 3, 2));
    expect(regionOf(t, 'guard')).toBe('hall');
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
  });

  it('blocks again once nobody leads the NPC: released, or no longer willing', () => {
    for (const ending of [
      [{ category: 'end-escort', npcId: 'guard' }],
      [{ category: 'npc-attitude', npcId: 'guard', attitude: 'indifferent' }],
    ] as ConsequenceInput[][]) {
      const t = inThePassage();
      t.ok(turn(t, ending));
      expect(t.state.creatures['guard']!.escortedBy).toBeUndefined();
      expect(cellOf(t, 'guard')).toEqual({ col: 7, row: 2 });
      expect(rejection(walk(t, 8, 2))).toBe('unreachable');
    }
  });

  it('keeps an NPC nobody leads in the way, as before', () => {
    const t = new Table({ content: content() });
    // The guard is indifferent and goes with nobody: hero-1 cannot pass or stop on its square.
    expect(t.state.creatures['guard']!.escortedBy).toBeUndefined();
    const guard = cellOf(t, 'guard')!;
    t.rejected(walk(t, guard.col, guard.row), 'occupied');
  });

  it('gives the client preview the same obstacles as the session, escorted or not', () => {
    const t = inThePassage();
    const escorted = blockedFor(t);
    expect(escorted.client).toEqual(escorted.server);
    expect(escorted.server.noStopping).toContain('7,2');
    expect(escorted.server.impassable).not.toContain('7,2');
    t.ok(turn(t, [{ category: 'end-escort', npcId: 'guard' }]));
    const released = blockedFor(t);
    expect(released.client).toEqual(released.server);
    expect(released.server.impassable).toContain('7,2');
  });

  it('survives save and restore: the restored escort still passes', () => {
    const t = inThePassage();
    const back = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))) as SaveFile,
      t.session.world.content,
    );
    if (!back.ok) throw new Error(back.problems.join('\n'));
    const moved = back.session.submit(
      { kind: 'player', playerId: 'host' },
      {
        type: 'MoveCharacter',
        id: 'move-after-restore',
        payload: { characterId: 'hero-1', destination: { col: 8, row: 2 } },
      },
      t.now,
    );
    expect(moved.outcome).toBe('accepted');
  });
});

it('applies the same escort and discovery rules when walking freely into the passage', () => {
  const t = new Table({ content: content() });
  t.ok(turn(t, [befriend, escort]));
  t.ok(walk(t, 5, 2));
  const actor = t.state.creatures['hero-1']!;
  t.ok(
    t.player('host', {
      type: 'StepCharacter',
      payload: {
        characterId: actor.entityId,
        locationId: actor.locationId,
        from: actor.position,
        destination: { ...actor.position, x: actor.position.x + 500 },
      },
    }),
  );
  const reference = inThePassage();
  expect(cellOf(t, 'hero-1')).toEqual(cellOf(reference, 'hero-1'));
  expect(cellOf(t, 'guard')).toEqual(cellOf(reference, 'guard'));
  expect(t.state.creatures['guard']?.escortedBy).toBe('hero-1');
  expect(t.session.projectFor('host').location.map).toEqual(
    reference.session.projectFor('host').location.map,
  );
});
