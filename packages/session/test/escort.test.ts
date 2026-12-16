import { loadContent, type ContentBundle } from '@btb/content';
import { escortRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  createSaveFile,
  regionIdsOf,
  restoreSession,
  type SaveFile,
  type SubmitResult,
} from '../src';
import { applyEvent } from '../src/reducers';
import { fixtureSession } from './helpers';
import { Table } from './table';

/**
 * ADR 0024 §2 R6 on the fixture cave (`escortAdventureData`): a willing NPC goes with a party
 * character and the session walks it after them, room to room, over ways the party knows and can
 * use, into free space. Escort is an engine category, the same under every GM, and never
 * overrides the world. Neutral content only.
 */
function content(overrides: Record<string, unknown> = {}): ContentBundle {
  const result = loadContent(escortRawContent(overrides));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const escort = (npcId: string, leaderId = 'hero-1'): ConsequenceInput => ({
  category: 'escort',
  npcId,
  leaderId,
});
const friendly = (npcId: string): ConsequenceInput => ({
  category: 'npc-attitude',
  npcId,
  attitude: 'friendly',
});

/** The GM answers with no roll, with these consequences. */
function say(
  t: Table,
  adjudicationId: number,
  consequences: ConsequenceInput[],
  extra: { interactionId?: string } = {},
) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'other', ...extra },
  });
}

/** One whole turn: declare, rule with no roll, narrate. Returns the ruling's result. */
function turn(
  t: Table,
  targets: string[],
  consequences: ConsequenceInput[],
  extra: { interactionId?: string } = {},
  actorId = 'hero-1',
): SubmitResult {
  const player = actorId === 'hero-1' ? 'host' : 'guest';
  const a = t.declare(player, actorId, 'talk', targets, 'Come with me.')!;
  const result = say(t, a, consequences, extra);
  if (result.outcome === 'rejected') {
    // A rejected answer leaves the adjudication open; end it so the next turn can start.
    t.ok(say(t, a, []));
  }
  t.narrateAndComplete(a);
  return result;
}

function walk(t: Table, col: number, row: number, characterId = 'hero-1') {
  return t.player(characterId === 'hero-1' ? 'host' : 'guest', {
    type: 'MoveCharacter',
    payload: { characterId, destination: { col, row } },
  });
}

/** Every event a command committed, in order. */
const eventsOf = (result: SubmitResult) =>
  result.batches.flatMap((batch) => batch.events.map((recorded) => recorded.event));

/** A save as JSON would bring it back. */
const roundTrip = (save: SaveFile): SaveFile => JSON.parse(JSON.stringify(save)) as SaveFile;

const regionsOf = (t: Table, id: string) => regionIdsOf(t.session.world, t.state.creatures[id]!);
const rejectionOf = (result: SubmitResult) =>
  result.outcome === 'rejected' ? result.rejection.message : '';

/** A table where the guard is friendly and goes with hero-1, both in the hall. */
function guardFollowing(gm = 'alpha'): Table {
  const t = new Table({ content: content(), gm });
  t.ok(turn(t, ['guard'], [friendly('guard'), escort('guard')]));
  expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');
  return t;
}

/** hero-1 walks from the hall through the arch into the den (two moves, one per room). */
function intoTheDen(t: Table) {
  t.ok(walk(t, 5, 2));
  return t.ok(walk(t, 6, 1));
}

describe('escort (ADR 0024 R6)', () => {
  it('refuses an unwilling NPC whole: nothing in the ruling applies', () => {
    const t = new Table({ content: content() });
    const before = t.state;
    const result = turn(
      t,
      ['guard'],
      [
        { category: 'narrative-event', subjectIds: ['guard'], text: 'The guard shrugs.' },
        escort('guard'),
      ],
    );
    expect(result.outcome).toBe('rejected');
    expect(rejectionOf(result)).toMatch(/Not possible now: escort guard with hero-1\./);
    expect(rejectionOf(result)).toMatch(/not willing to go with .* \(indifferent\)/);
    expect(t.state.creatures['guard']!.escortedBy).toBeUndefined();
    expect(t.state.knowledge['party']!.facts).toEqual(before.knowledge['party']!.facts);
  });

  it('starts an escort once the NPC is friendly, in the same ruling, and shows it to everyone', () => {
    const t = guardFollowing();
    for (const playerId of ['host', 'guest']) {
      const view = t.session.projectFor(playerId);
      expect(view.creatures.find((c) => c.entityId === 'guard')?.escortedBy).toBe('hero-1');
      expect(view.transcript.map((entry) => entry.item)).toContainEqual({
        kind: 'escort',
        npcId: 'guard',
        leaderId: 'hero-1',
        change: 'started',
      });
      expect(t.session.eventsFor(playerId, 0).map((event) => event.type)).toContain(
        'EscortStarted',
      );
    }
    // Asking again changes nothing.
    const again = turn(t, ['guard'], [escort('guard')]);
    expect(t.eventTypes(again)).not.toContain('EscortStarted');
  });

  it('walks the NPC after its leader into each new room, into free space, never otherwise', () => {
    const t = guardFollowing();
    // Within the hall: the leader does not change room, so the guard stays put.
    const start = t.state.creatures['guard']!.position;
    t.ok(walk(t, 3, 1));
    expect(t.state.creatures['guard']!.position).toEqual(start);

    const result = intoTheDen(t);
    expect(regionsOf(t, 'hero-1')).toEqual(['den']);
    expect(regionsOf(t, 'guard')).toEqual(['den']);
    const moved = eventsOf(result).filter(
      (event) => event.type === 'CreatureMoved' && event.payload.entityId === 'guard',
    );
    expect(moved).toHaveLength(1);
    // A walk, not a jump: every step is to a neighbouring cell, through the arch.
    const walked = moved[0]!.type === 'CreatureMoved' ? moved[0].payload : undefined;
    const cells = [{ col: 4, row: 3 }, ...(walked?.path ?? [])];
    for (let i = 1; i < cells.length; i += 1) {
      const step = Math.max(
        Math.abs(cells[i]!.col - cells[i - 1]!.col),
        Math.abs(cells[i]!.row - cells[i - 1]!.row),
      );
      expect(step).toBe(1);
    }
    expect(cells).toContainEqual({ col: 5, row: 2 });
    // Two creatures never share a cell (invariants run after every command in these tests).
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);
    expect(t.state.creatures['guard']!.position).not.toEqual(t.state.creatures['hero-1']!.position);
  });

  it('leaves the NPC behind, and says so, when there is no free space by the leader', () => {
    const t = guardFollowing();
    // The arch is one cell, and hero-1 fills it.
    const result = t.ok(walk(t, 5, 2));
    expect(t.eventTypes(result)).toContain('EscortLeftBehind');
    expect(regionsOf(t, 'guard')).toEqual(['hall']);
    expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');
    expect(t.session.projectFor('guest').transcript.at(-1)?.item).toEqual({
      kind: 'escort',
      npcId: 'guard',
      leaderId: 'hero-1',
      change: 'left-behind',
    });
    // The next room has space, and the guard heard where the leader went: he catches up.
    t.ok(walk(t, 6, 1));
    expect(regionsOf(t, 'guard')).toEqual(['den']);
  });

  it('does not follow through a shut way, and does not start across one', () => {
    const t = guardFollowing();
    intoTheDen(t);
    t.ok(walk(t, 5, 2)); // back into the arch: no room there for the guard
    expect(regionsOf(t, 'guard')).toEqual(['den']);
    // hero-1 shuts the gate behind them, then walks on into the hall.
    t.ok(turn(t, ['gate'], [{ category: 'environment', objectId: 'gate', state: 'closed' }]));
    const result = t.ok(walk(t, 3, 2));
    expect(t.eventTypes(result)).toContain('EscortLeftBehind');
    expect(regionsOf(t, 'guard')).toEqual(['den']);

    // A friendly NPC on the far side of a shut gate cannot set out either.
    const u = new Table({ content: content() });
    u.ok(walk(u, 5, 2));
    u.ok(walk(u, 6, 2));
    u.ok(turn(u, ['captive'], [], { interactionId: 'cut-bonds' }));
    u.ok(walk(u, 5, 2));
    u.ok(turn(u, ['gate'], [{ category: 'environment', objectId: 'gate', state: 'closed' }]));
    const refused = turn(u, ['captive'], [escort('captive')]);
    expect(refused.outcome).toBe('rejected');
    expect(rejectionOf(refused)).toMatch(/no way to .* the way is shut, unknown or impassable/);
  });

  it('refuses a restrained NPC until an authored interaction frees them', () => {
    const t = new Table({ content: content() });
    t.ok(walk(t, 5, 2));
    t.ok(walk(t, 7, 3));
    const tied = turn(t, ['captive'], [escort('captive')]);
    expect(tied.outcome).toBe('rejected');
    expect(rejectionOf(tied)).toMatch(/cannot go: something still holds them/);
    t.ok(turn(t, ['captive'], [], { interactionId: 'cut-bonds' }));
    t.ok(turn(t, ['captive'], [escort('captive')]));
    expect(t.state.creatures['captive']!.escortedBy).toBe('hero-1');
  });

  it('joins a temporary solo ally through an authored interaction, led by the actor', () => {
    const t = new Table({ content: content() });
    t.ok(walk(t, 5, 2));
    t.ok(walk(t, 8, 1));
    // Not willing yet: the adventure says the scout goes only once hired, whatever the GM wants.
    const early = turn(t, ['scout'], [escort('scout')]);
    expect(rejectionOf(early)).toMatch(/not willing/);
    const hired = t.ok(turn(t, ['scout'], [], { interactionId: 'hire-scout' }));
    expect(t.eventTypes(hired)).toEqual(
      expect.arrayContaining(['InteractionResolved', 'AdventureStateChanged', 'EscortStarted']),
    );
    expect(t.state.creatures['scout']!.escortedBy).toBe('hero-1');
    // GM-only state stays off the client; the escort itself is party knowledge.
    const guest = JSON.stringify(t.session.projectFor('guest'));
    expect(guest).not.toContain('scout-hired');
    expect(
      t.session.projectFor('guest').creatures.find((c) => c.entityId === 'scout'),
    ).toMatchObject({ escortedBy: 'hero-1' });
    // hero-2 hiring would have led it instead: `actor` is whoever acts.
    t.ok(walk(t, 5, 2));
    t.ok(walk(t, 3, 2));
    expect(regionsOf(t, 'scout')).toEqual(['hall']);
  });

  it('ends an escort that can no longer go on: unwilling, knocked out, or the adventure over', () => {
    const t = guardFollowing();
    const cooled = t.ok(
      turn(t, ['guard'], [{ category: 'npc-attitude', npcId: 'guard', attitude: 'indifferent' }]),
    );
    expect(eventsOf(cooled)).toContainEqual(
      expect.objectContaining({
        type: 'EscortEnded',
        payload: { npcId: 'guard', leaderId: 'hero-1', reason: 'unwilling' },
      }),
    );
    expect(t.state.creatures['guard']!.escortedBy).toBeUndefined();

    const u = guardFollowing();
    u.ok(
      turn(
        u,
        ['guard'],
        [{ category: 'temporary-effect', targetId: 'guard', effect: 'knocked-out' }],
      ),
    );
    expect(u.state.creatures['guard']!.escortedBy).toBeUndefined();
    expect(u.session.projectFor('host').transcript.at(-1)?.item).toMatchObject({
      change: 'ended',
      reason: 'unconscious',
    });
    // A knocked-out NPC cannot be addressed; the ruling names it as someone in the room.
    const down = turn(u, [], [escort('guard')]);
    expect(rejectionOf(down)).toMatch(/knocked out/);
  });

  it('brings a freed captive home: the objective, the ending, and the escort ends with it', () => {
    const t = new Table({ content: content() });
    t.ok(walk(t, 5, 2));
    t.ok(walk(t, 7, 3));
    t.ok(turn(t, ['captive'], [], { interactionId: 'cut-bonds' }));
    t.ok(turn(t, ['captive'], [escort('captive')]));
    t.ok(walk(t, 6, 2));
    t.ok(walk(t, 5, 2)); // the arch: the captive waits in the den
    expect(regionsOf(t, 'captive')).toEqual(['den']);
    const home = t.ok(walk(t, 3, 2));
    expect(regionsOf(t, 'captive')).toEqual(['hall']);
    const types = t.eventTypes(home);
    expect(types).toEqual(
      expect.arrayContaining(['ObjectiveCompleted', 'EndingReached', 'EscortEnded']),
    );
    expect(types.indexOf('EndingReached')).toBeLessThan(types.indexOf('EscortEnded'));
    expect(t.state.creatures['captive']!.escortedBy).toBeUndefined();
    const after = turn(t, ['captive'], [escort('captive')]);
    expect(rejectionOf(after)).toMatch(/reached its ending/);
  });

  it('releases an NPC on end-escort; it then stays where it is', () => {
    const t = guardFollowing();
    const released = t.ok(turn(t, ['guard'], [{ category: 'end-escort', npcId: 'guard' }]));
    expect(eventsOf(released)).toContainEqual(
      expect.objectContaining({
        type: 'EscortEnded',
        payload: { npcId: 'guard', leaderId: 'hero-1', reason: 'released' },
      }),
    );
    intoTheDen(t);
    expect(regionsOf(t, 'guard')).toEqual(['hall']);
    const again = turn(t, ['guard'], [{ category: 'end-escort', npcId: 'guard' }]);
    expect(t.eventTypes(again)).not.toContain('EscortEnded');
  });

  it('refuses a leader who is not a party character, and an escort of a party character', () => {
    const t = new Table({ content: content() });
    const npcLeader = turn(t, ['guard'], [friendly('guard'), escort('guard', 'scout')]);
    expect(rejectionOf(npcLeader)).toMatch(/scout is not a party character/);
    const party = turn(t, ['hero-2'], [escort('hero-2')]);
    expect(rejectionOf(party)).toMatch(/hero-2 is not an NPC/);
  });

  it('may be led by another party character in the room', () => {
    const t = new Table({ content: content() });
    t.ok(turn(t, ['guard'], [friendly('guard'), escort('guard', 'hero-2')]));
    expect(t.state.creatures['guard']!.escortedBy).toBe('hero-2');
    // hero-1 walking away does not move the guard; hero-2 does.
    intoTheDen(t);
    expect(regionsOf(t, 'guard')).toEqual(['hall']);
  });

  it('is an engine category: a GM whose profile lists none of it may still use it', () => {
    // The fixture's "beta" GM may use only npc-attitude rulings.
    const t = guardFollowing('beta');
    t.ok(turn(t, ['guard'], [{ category: 'end-escort', npcId: 'guard' }]));
    expect(t.state.creatures['guard']!.escortedBy).toBeUndefined();
  });

  it('commits escort as a bound of a check, and applies it on success only if willing', () => {
    const t = new Table({ content: content() });
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Come with me, please.')!;
    t.ok(
      t.commit(a, {
        purpose: 'other',
        permitted: [
          { category: 'npc-attitude', npcId: 'guard', maxSteps: 1 },
          { category: 'escort', npcId: 'guard', leaderIds: ['hero-1'] },
        ],
        outcomes: { success: [friendly('guard'), escort('guard')], failure: [] },
        interpretation: 'committed',
      }),
    );
    t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 20 }] }));
    expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');

    // A question never sets anyone going.
    const u = new Table({ content: content() });
    const b = u.declare('host', 'hero-1', 'talk', ['guard'], 'Would you come with me?')!;
    const asked = u.commit(b, {
      purpose: 'question',
      permitted: [{ category: 'escort', npcId: 'guard', leaderIds: ['hero-1'] }],
      outcomes: { success: [], failure: [] },
    });
    expect(asked.outcome).toBe('rejected');
  });

  it('survives save and restore, and replays to the same state', () => {
    const t = guardFollowing();
    const json = roundTrip(createSaveFile(t.session));
    const restored = restoreSession(json, content());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState().creatures['guard']!.escortedBy).toBe('hero-1');
    expect(
      restored.session.projectFor('guest').creatures.find((c) => c.entityId === 'guard')
        ?.escortedBy,
    ).toBe('hero-1');

    // The log replays to the same escorts and positions.
    intoTheDen(t);
    let replayed = fixtureSession(1, { content: content() }).getState();
    for (const recorded of t.session.getEventLog()) {
      replayed = applyEvent(replayed, recorded.event);
    }
    expect(replayed.creatures).toEqual(t.state.creatures);
  });

  it('loads saves from before escort with no one escorted, and rejects a broken escort', () => {
    const t = new Table({ content: content() });
    const save = roundTrip(createSaveFile(t.session));
    for (const creature of Object.values(save.state.creatures)) delete creature.escortedBy;
    const legacy = restoreSession(save, content());
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(
        Object.values(legacy.session.getState().creatures).every((c) => c.escortedBy === undefined),
      ).toBe(true);
    }
    const broken = roundTrip(createSaveFile(t.session));
    broken.state.creatures['guard']!.escortedBy = 'scout';
    const result = restoreSession(broken, content());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join('\n')).toMatch(/not a party character/);
  });
});
