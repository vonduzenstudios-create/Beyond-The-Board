import { loadContent, type ContentBundle } from '@btb/content';
import {
  adventureData,
  doorsRawContent,
  rawContent,
  type DoorsFixture,
} from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  createSaveFile,
  creatureFootprint,
  restoreSession,
  type SubmitResult,
} from '../src';
import { Table } from './table';

/**
 * Walking up to a door before opening it (task #86), on the neutral doors hall
 * (`doorsAdventureData`). The engine's reach for `interact` is access as the map is now (ADR 0023),
 * not a straight ten feet: a door across the room is reached by walking to it, with the same grid
 * movement as a click on the board, in the same batch as the change and before it. A door the
 * actor cannot walk to from its own side is not handled at all.
 */
function content(options: DoorsFixture): ContentBundle {
  const result = loadContent(doorsRawContent(options));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const open = (objectId: string): ConsequenceInput => ({
  category: 'environment',
  objectId,
  state: 'open',
});

/** One turn: declare, the GM rules with no roll, narrate. */
function rule(
  t: Table,
  targetIds: string[],
  consequences: ConsequenceInput[],
  actorId = 'hero-1',
): SubmitResult {
  const a = t.declare(
    actorId === 'hero-1' ? 'host' : 'guest',
    actorId,
    'interact',
    targetIds,
    'I open the door.',
  )!;
  const ref = t.start(a, 'adjudication');
  const result = t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'operate' },
  });
  if (result.outcome === 'accepted') t.narrateAndComplete(a);
  return result;
}

const cell = (t: Table, id = 'hero-1') =>
  creatureFootprint(t.session.world, t.state.creatures[id]!)[0]!;
const nextTo = (t: Table, col: number, row: number) => {
  const at = cell(t);
  return Math.max(Math.abs(at.col - col), Math.abs(at.row - row)) <= 1;
};

describe('reach for handling a door (task #86)', () => {
  it('accepts a door across the room that the actor can walk to, which ten feet refused', () => {
    // hero-1 at (10,1); the oak door at (2,4)-(2,5) is forty feet away.
    const t = new Table({ content: content({}) });
    const result = t.ok(rule(t, ['door-a'], [open('door-a')]));
    const types = t.eventTypes(result);
    expect(types.indexOf('CreatureMoved')).toBeGreaterThanOrEqual(0);
    expect(types.indexOf('CreatureMoved')).toBeLessThan(types.indexOf('ObjectStateChanged'));
    expect(t.state.objects['door-a']!.state).toBe('open');
    expect(nextTo(t, 2, 4)).toBe(true);
    expect(checkInvariants(t.session.world, t.state, t.session.getCommandLedger())).toEqual([]);

    // The walk is part of the record: it is restored with the save.
    const back = restoreSession(
      JSON.parse(JSON.stringify(createSaveFile(t.session))) as unknown,
      t.session.world.content,
    );
    if (!back.ok) throw new Error(back.problems.join('\n'));
    expect(back.session.getState().creatures['hero-1']!.position).toEqual(
      t.state.creatures['hero-1']!.position,
    );
  });

  it('refuses a door beyond a wall in the same room, however near in a straight line', () => {
    // A wall splits the hall; hero-1 stands in its western half, the iron door is in the eastern.
    const t = new Table({
      content: content({ split: true, doors: { b: 'closed' }, hero: [5, 4] }),
    });
    const declared = t.player('host', {
      type: 'DeclareIntent',
      payload: {
        actorId: 'hero-1',
        intentType: 'interact',
        targetIds: ['door-b'],
        text: 'I open it.',
      },
    });
    expect(declared).toMatchObject({
      outcome: 'rejected',
      rejection: { code: 'precondition-failed' },
    });
    if (declared.outcome === 'rejected') expect(declared.rejection.message).toMatch(/no clear way/);
  });

  it('never opens a door it cannot walk to, whoever rules it, and never moves for it', () => {
    const t = new Table({
      content: content({ split: true, doors: { b: 'closed' }, hero: [3, 1] }),
    });
    const start = cell(t);
    const a = t.declare('host', 'hero-1', 'improvise', [], 'I open the door.')!;
    const ref = t.start(a, 'adjudication');
    const result = t.gm({
      type: 'ResolveWithoutRoll',
      payload: { ref, consequences: [open('door-b')], purpose: 'operate' },
    });
    expect(result.outcome).toBe('rejected');
    if (result.outcome === 'rejected') expect(result.rejection.message).toMatch(/no clear way/);
    expect(t.state.objects['door-b']!.state).toBe('closed');
    expect(cell(t)).toEqual(start);
  });

  it('does not walk when the door has changed: already open, nothing happens', () => {
    const t = new Table({ content: content({ doors: { b: 'closed' } }) });
    // hero-2 (11,3) opens it first.
    t.ok(rule(t, ['door-b'], [open('door-b')], 'hero-2'));
    const start = cell(t);
    const a = t.declare('host', 'hero-1', 'interact', ['door-b'], 'I open the door.')!;
    const ref = t.start(a, 'adjudication');
    const result = t.gm({
      type: 'ResolveWithoutRoll',
      payload: { ref, consequences: [open('door-b')], purpose: 'operate' },
    });
    expect(t.eventTypes(result)).not.toContain('CreatureMoved');
    expect(cell(t)).toEqual(start);
  });

  it('does not walk to a locked door the actor cannot open', () => {
    const t = new Table({ content: content({ doors: { b: 'locked' } }) });
    const start = cell(t);
    const result = rule(t, ['door-b'], [open('door-b')]);
    expect(result.outcome).toBe('rejected');
    expect(t.state.objects['door-b']!.state).toBe('locked');
    expect(cell(t)).toEqual(start);
  });
});

describe('a corridor with an open way in and a shut door on (task #86)', () => {
  it('names nothing beyond the shut door to anyone until it opens, then to everyone', () => {
    const t = new Table({
      content: content({ doors: { a: 'open', b: 'closed' }, hero: [2, 3] }),
    });
    for (const player of ['host', 'guest']) {
      expect(JSON.stringify(t.session.projectFor(player))).not.toMatch(/Wine cellar/);
    }
    t.ok(rule(t, ['door-b'], [open('door-b')]));
    for (const player of ['host', 'guest']) {
      const view = t.session.projectFor(player);
      expect(view.location.map.regions.map((region) => region.name)).toContain('Wine cellar');
      // The door keeps its id and name: a stable reference before and after.
      expect(view.objects.find((object) => object.id === 'door-b')?.name).toBe('Iron door');
    }
  });
});

describe('a door picked on the board with an answer (task #86)', () => {
  function asking(t: Table): number {
    const a = t.declare('host', 'hero-1', 'interact', [], 'I open the door.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(t.gm({ type: 'RequestClarification', payload: { ref, question: 'Which door?' } }));
    return a;
  }

  it('is recorded with the answer, and checked like a declared target', () => {
    const t = new Table({ content: content({ sameNames: true }) });
    const a = asking(t);
    t.ok(
      t.player('host', {
        type: 'AnswerClarification',
        payload: { adjudicationId: a, text: 'This one.', targetIds: ['door-a'] },
      }),
    );
    expect(t.record(a).clarification?.answerTargetIds).toEqual(['door-a']);
  });

  it('refuses a pick the actor could not handle', () => {
    const t = new Table({
      content: content({ split: true, doors: { b: 'closed' }, hero: [3, 1] }),
    });
    const a = asking(t);
    t.rejected(
      t.player('host', {
        type: 'AnswerClarification',
        payload: { adjudicationId: a, text: 'That one.', targetIds: ['door-b'] },
      }),
      'precondition-failed',
    );
  });
});

describe('only what the party can see can be picked (second review of PR 94)', () => {
  function asking(t: Table): number {
    const a = t.declare('host', 'hero-1', 'improvise', [], 'I open the door.')!;
    const ref = t.start(a, 'adjudication');
    t.ok(t.gm({ type: 'RequestClarification', payload: { ref, question: 'Which door?' } }));
    return a;
  }
  const pickWith = (t: Table, a: number, id: string) =>
    t.player('host', {
      type: 'AnswerClarification',
      payload: { adjudicationId: a, text: 'This one.', targetIds: [id] },
    });
  const declare = (t: Table, id: string) =>
    t.player('host', {
      type: 'DeclareIntent',
      payload: { actorId: 'hero-1', intentType: 'interact', targetIds: [id], text: 'This.' },
    });
  const message = (result: SubmitResult) =>
    result.outcome === 'rejected' ? result.rejection.message : '';

  it('refuses a concealed or unseen object exactly as an unknown id, in answers and actions', () => {
    const t = new Table({ content: content({ hidden: true }) });
    // As a declared target (checked before any adjudication holds the table).
    const unknownDeclared = declare(t, 'no-such-thing');
    for (const id of ['niche', 'crate']) {
      const declared = declare(t, id);
      t.rejected(declared, 'unknown-target');
      expect(message(declared).replace(id, 'X')).toBe(
        message(unknownDeclared).replace('no-such-thing', 'X'),
      );
    }
    // And as a pick with an answer.
    const a = asking(t);
    const unknown = pickWith(t, a, 'no-such-thing');
    for (const id of ['niche', 'crate']) {
      const answered = pickWith(t, a, id);
      t.rejected(answered, 'unknown-target');
      expect(message(answered).replace(id, 'X')).toBe(
        message(unknown).replace('no-such-thing', 'X'),
      );
      // Only the id the player sent comes back, as for any unknown id.
      expect(message(answered).replace(id, 'X')).not.toMatch(/Wine cellar|niche|panel|crate/i);
    }
    // Nothing reached anyone's log about them.
    for (const player of ['host', 'guest']) {
      const seen = JSON.stringify(t.session.projectFor(player));
      expect(seen).not.toMatch(/niche|crate|Wine cellar/i);
    }
  });

  it('accepts the same pick once it is legitimately seen', () => {
    const t = new Table({ content: content({ hidden: true }) });
    // The party finds the panel: the niche is now in view.
    const find = t.declare('host', 'hero-1', 'search', [], 'I search the walls.')!;
    const ref = t.start(find, 'adjudication');
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref,
          purpose: 'search',
          consequences: [{ category: 'discovery', secretId: 'loose-panel', knownBy: 'party' }],
        },
      }),
    );
    t.narrateAndComplete(find);
    const a = asking(t);
    t.ok(pickWith(t, a, 'niche'));
    for (const player of ['host', 'guest']) {
      expect(t.session.projectFor(player).objects.map((object) => object.id)).toContain('niche');
    }
  });

  it('names no unseen room when an object out of reach is refused', () => {
    const t = new Table({ content: content({ hidden: true, doors: { b: 'open' }, hero: [1, 1] }) });
    const declared = declare(t, 'crate');
    // Whether it is visible yet or not, the refusal never names a room the party has not seen.
    expect(declared.outcome).toBe('rejected');
    const known = t.session.projectFor('host').location.map.regions.map((region) => region.name);
    if (!known.includes('Wine cellar')) expect(message(declared)).not.toMatch(/Wine cellar/);
  });
});

describe('an authored effect elsewhere in the room (second review of PR 94)', () => {
  it('keeps the actor at the lever; a direct opening still walks first', () => {
    const t = new Table({ content: content({ lever: true }) });
    const start = cell(t);
    const a = t.declare('host', 'hero-1', 'interact', ['lever'], 'I pull the lever.')!;
    const ref = t.start(a, 'adjudication');
    const pulled = t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: { ref, purpose: 'operate', consequences: [], interactionId: 'pull-lever' },
      }),
    );
    t.narrateAndComplete(a);
    expect(t.state.objects['door-a']!.state).toBe('open');
    expect(t.eventTypes(pulled)).not.toContain('CreatureMoved');
    expect(cell(t)).toEqual(start);

    const direct = t.ok(rule(t, ['door-b'], [open('door-b')]));
    const types = t.eventTypes(direct);
    expect(types.indexOf('CreatureMoved')).toBeGreaterThanOrEqual(0);
    expect(types.indexOf('CreatureMoved')).toBeLessThan(types.indexOf('ObjectStateChanged'));
  });
});

describe('a ring-shaped room around another (review of PR 94)', () => {
  /**
   *   012345678
   * 0 #########
   * 1 #HHHHHHH#
   * 2 #H#####H#
   * 3 #H#####H#   hero-1 (1,4) on the west side of the ring; hero-2 (4,4) in the inner room
   * 4 #HIIIIIH#   open ways (1,4)-(2,4) and (6,4)-(7,4) through the inner room
   * 5 #H#####H#   a chest at (7,4), across the inner room
   * 6 #H#####H#
   * 7 #HHHHHHH#
   * 8 #########
   */
  function ring(): ContentBundle {
    const data = adventureData({
      schemaVersion: 2,
      objective: undefined,
      locations: [
        {
          id: 'cave',
          name: 'Ring',
          map: {
            layout: [
              '#########',
              '#HHHHHHH#',
              '#H#####H#',
              '#H#####H#',
              '#HIIIIIH#',
              '#H#####H#',
              '#H#####H#',
              '#HHHHHHH#',
              '#########',
            ],
            regions: {
              H: { id: 'ring', name: 'Ring hall' },
              I: { id: 'inner', name: 'Inner room' },
            },
            edges: [
              {
                between: [
                  [1, 4],
                  [2, 4],
                ],
                kind: 'doorway',
              },
              {
                between: [
                  [6, 4],
                  [7, 4],
                ],
                kind: 'doorway',
              },
            ],
          },
        },
      ],
      placements: [
        {
          entityId: 'hero-1',
          templateId: 'hero',
          locationId: 'cave',
          cell: [1, 4],
          faction: 'party',
        },
        {
          entityId: 'hero-2',
          templateId: 'hero',
          locationId: 'cave',
          cell: [4, 4],
          faction: 'party',
        },
      ],
      objects: [
        {
          id: 'chest',
          name: 'Chest',
          description: 'A plain chest.',
          locationId: 'cave',
          place: { kind: 'feature', cell: [7, 4] },
          state: 'closed',
        },
      ],
      secrets: [],
      objectives: [],
      endings: [],
    });
    const result = loadContent({
      ...rawContent(),
      adventures: [{ path: 'adventures/test/adventure.json', data }],
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    return result.bundle;
  }

  it('walks the long way round inside the room rather than through the other', () => {
    const t = new Table({ content: ring() });
    const result = t.ok(rule(t, ['chest'], [open('chest')]));
    expect(t.state.objects['chest']!.state).toBe('open');
    const moved = result.batches
      .flatMap((batch) => batch.events)
      .find((recorded) => recorded.event.type === 'CreatureMoved')?.event;
    expect(moved?.type).toBe('CreatureMoved');
    if (moved?.type === 'CreatureMoved') {
      // Never a square of the inner room.
      expect(
        moved.payload.path.some((step) => step.row === 4 && step.col >= 2 && step.col <= 6),
      ).toBe(false);
    }
  });
});

describe('a door worked by a control on the actor’s side (review of PR 94)', () => {
  it('accepts the door as a target when its control is reachable, and opens it from there', () => {
    // A wall splits the hall; hero-1 (3,1) is in the western half with the ring at (4,1); the
    // iron door is in the eastern half, out of reach.
    const t = new Table({
      content: content({ split: true, control: true, doors: { b: 'closed' }, hero: [3, 1] }),
    });
    const start = cell(t);
    const result = t.ok(rule(t, ['door-b'], [open('door-b')]));
    expect(t.state.objects['door-b']!.state).toBe('open');
    // Beside the ring already: nobody walks.
    expect(t.eventTypes(result)).not.toContain('CreatureMoved');
    expect(cell(t)).toEqual(start);
  });

  for (const state of ['locked'] as const) {
    it(`refuses working the door itself (${state}) from the control side`, () => {
      // The ring opens the door; it does not let hero-1 handle the door from beyond the wall.
      const t = new Table({
        content: content({ split: true, control: true, doors: { b: 'closed' }, hero: [3, 1] }),
      });
      const start = cell(t);
      const result = rule(t, ['door-b'], [{ category: 'environment', objectId: 'door-b', state }]);
      expect(result.outcome).toBe('rejected');
      expect(JSON.stringify(result)).toMatch(/cannot reach|no clear way/);
      expect(t.state.objects['door-b']!.state).toBe('closed');
      expect(cell(t)).toEqual(start);
    });
  }

  it('still refuses a door with no reachable control', () => {
    const t = new Table({
      content: content({ split: true, doors: { b: 'closed' }, hero: [3, 1] }),
    });
    t.rejected(
      t.player('host', {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero-1',
          intentType: 'interact',
          targetIds: ['door-b'],
          text: 'I open it.',
        },
      }),
      'precondition-failed',
    );
  });
});
