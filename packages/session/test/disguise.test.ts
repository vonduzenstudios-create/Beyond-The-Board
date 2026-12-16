import { loadContent, type ContentBundle } from '@btb/content';
import { disguiseRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createSaveFile, describeRoom, restoreSession } from '../src';
import { Table } from './table';

/**
 * ADR 0024 R5 on the fixture cave (`disguiseAdventureData`): the "weathered statue" in the den is
 * a hostile stone sentinel. Until a holder knows the secret `figure-alive`, every surface a player
 * can read uses the disguise; the truth arrives only with the secret. Neutral content; canaries
 * mark every true detail.
 */
function content(overrides: Record<string, unknown> = {}): ContentBundle {
  const result = loadContent(disguiseRawContent(overrides));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const TRUTH = /CANARY-WATCHER|Stone Watcher|stone-watcher/;

function seenBy(t: Table, playerId: string): string {
  return JSON.stringify([t.session.projectFor(playerId), t.session.eventsFor(playerId, 0)]);
}

function figureSeenBy(t: Table, playerId: string) {
  return t.session.projectFor(playerId).creatures.find((c) => c.entityId === 'figure');
}

/** The GM answers with no roll, with these consequences. */
function say(t: Table, adjudicationId: number, consequences: ConsequenceInput[]) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'other' },
  });
}

function walk(t: Table, col: number, row: number) {
  return t.player('host', {
    type: 'MoveCharacter',
    payload: { characterId: 'hero-1', destination: { col, row } },
  });
}

/** A table with hero-1 standing in the den, beside the figure. */
function inTheDen(t = new Table({ content: content() })): Table {
  t.ok(walk(t, 5, 2)); // the arch: the den comes into view
  t.ok(walk(t, 8, 1));
  return t;
}

const discover = (knownBy: 'party' | 'actor' = 'party', isPrivate = false): ConsequenceInput => ({
  category: 'discovery',
  secretId: 'figure-alive',
  knownBy,
  private: isPrivate,
});

describe('disguised creatures (ADR 0024 R5)', () => {
  it('shows every player only the disguise, and nothing that tells what it is', () => {
    const t = inTheDen();
    for (const playerId of ['host', 'guest']) {
      const seen = figureSeenBy(t, playerId);
      expect(seen).toEqual({
        entityId: 'figure',
        name: 'Weathered statue',
        faction: 'neutral',
        size: 'medium',
        position: seen?.position,
        controlledBy: null,
        description: 'A weathered statue of a kneeling knight, moss in its joints.',
        effects: [],
      });
      expect(seenBy(t, playerId)).not.toMatch(TRUTH);
    }
  });

  it('describes the room with the disguise', () => {
    const t = inTheDen();
    const text = describeRoom(t.session.world, t.state, 'cave', 'den', 'requested')?.text ?? '';
    expect(text).toContain('Weathered statue');
    expect(text).not.toMatch(TRUTH);
    // The description the table heard on entering is in the transcript, also disguised.
    expect(JSON.stringify(t.session.projectFor('guest').transcript)).toContain('Weathered statue');
  });

  it('lifts the disguise for everyone once the party finds the secret', () => {
    const t = inTheDen();
    const a = t.declare('host', 'hero-1', 'search', ['figure'], 'I study the statue closely.')!;
    t.ok(say(t, a, [discover()]));
    t.narrateAndComplete(a);
    for (const playerId of ['host', 'guest']) {
      expect(figureSeenBy(t, playerId)).toMatchObject({
        templateId: 'stone-watcher',
        name: 'Stone Watcher',
        faction: 'hostile',
        attitude: 'hostile',
        speedFeet: 30,
        description: 'CANARY-WATCHER-LOOKS: grey stone that breathes, eyes like wet flint.',
      });
    }
    expect(describeRoom(t.session.world, t.state, 'cave', 'den', 'requested')?.text).toContain(
      'Stone Watcher',
    );
  });

  it('lifts it only for the player whose character alone saw through it', () => {
    const t = inTheDen();
    const a = t.declare('host', 'hero-1', 'insight', ['figure'], 'Something about that statue...')!;
    t.ok(say(t, a, [discover('actor', true)]));
    t.narrateAndComplete(a);
    expect(figureSeenBy(t, 'host')?.name).toBe('Stone Watcher');
    expect(figureSeenBy(t, 'guest')?.name).toBe('Weathered statue');
    expect(seenBy(t, 'guest')).not.toMatch(TRUTH);
    // What the whole table reads still uses the disguise.
    expect(describeRoom(t.session.world, t.state, 'cave', 'den', 'requested')?.text).toContain(
      'Weathered statue',
    );
  });

  it('keeps its attitude and refuses a new name while the disguise holds', () => {
    const t = inTheDen();
    const a = t.declare('host', 'hero-1', 'talk', ['figure'], 'Nice statue. Hello, statue.')!;
    const result = t.ok(
      say(t, a, [{ category: 'npc-attitude', npcId: 'figure', attitude: 'indifferent' }]),
    );
    expect(t.eventTypes(result)).toContain('NpcAttitudeChanged');
    t.narrateAndComplete(a);
    for (const playerId of ['host', 'guest']) {
      expect(figureSeenBy(t, playerId)?.attitude).toBeUndefined();
      expect(t.session.eventsFor(playerId, 0).map((event) => event.type)).not.toContain(
        'NpcAttitudeChanged',
      );
    }

    const b = t.declare('host', 'hero-1', 'talk', ['figure'], 'I shall call you Sir Mossy.')!;
    const renamed = say(t, b, [{ category: 'rename-entity', entityId: 'figure', name: 'Watcher' }]);
    expect(renamed.outcome).toBe('rejected');
    if (renamed.outcome === 'rejected') {
      expect(renamed.rejection.message).toContain('Weathered statue');
      expect(renamed.rejection.message).not.toMatch(TRUTH);
    }
    expect(t.state.creatures['figure']?.name).toBeUndefined();
  });

  it('blocks the board the same way whether or not the party has seen through it', () => {
    // The figure stands in the one-cell arch between the den, where hero-1 starts here, and the
    // hall. Only allies can be passed (SRD 5.2.1), so it blocks the way either way, and the
    // refusal reads the same: the board never tells a fooled party what it is.
    const placements = (
      disguiseRawContent().adventures[0]!.data as { placements: Record<string, unknown>[] }
    ).placements.map((placement) =>
      placement['entityId'] === 'figure'
        ? { ...placement, cell: [5, 2] }
        : placement['entityId'] === 'hero-1'
          ? { ...placement, cell: [7, 1] }
          : placement,
    );
    const fooled = new Table({ content: content({ placements }) });
    const wise = new Table({ content: content({ placements }) });
    const a = wise.declare('host', 'hero-1', 'search', ['figure'], 'I study the statue.')!;
    wise.ok(say(wise, a, [discover()]));
    wise.narrateAndComplete(a);
    const refusal = { outcome: 'rejected', rejection: { code: 'unreachable' } };
    expect(walk(fooled, 3, 2)).toMatchObject(refusal);
    expect(walk(wise, 3, 2)).toMatchObject(refusal);
  });

  it('stays disguised, or revealed, across save and restore', () => {
    const t = inTheDen();
    const fresh = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content());
    if (!fresh.ok) throw new Error(fresh.problems.join('\n'));
    expect(
      fresh.session.projectFor('guest').creatures.find((c) => c.entityId === 'figure')?.name,
    ).toBe('Weathered statue');

    const a = t.declare('host', 'hero-1', 'search', ['figure'], 'I study the statue.')!;
    t.ok(say(t, a, [discover()]));
    t.narrateAndComplete(a);
    const after = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content());
    if (!after.ok) throw new Error(after.problems.join('\n'));
    expect(
      after.session.projectFor('guest').creatures.find((c) => c.entityId === 'figure')?.name,
    ).toBe('Stone Watcher');
  });

  describe('GM facts that name the truth (third review of PR 36)', () => {
    const fact = (
      text: string,
      knownBy: 'party' | 'actor' = 'party',
      isPrivate = false,
    ): ConsequenceInput => ({
      category: 'narrative-event',
      subjectIds: ['figure'],
      text,
      knownBy,
      private: isPrivate,
    });
    const NAMED = 'The Stone Watcher waits.';

    function refused(t: Table, consequences: ConsequenceInput[]) {
      const a = t.declare('host', 'hero-1', 'improvise', ['figure'], 'I watch the statue.')!;
      const result = say(t, a, consequences);
      expect(result.outcome).toBe('rejected');
      if (result.outcome === 'rejected') expect(result.rejection.message).not.toMatch(TRUTH);
      // The GM answers again, with nothing to record, and the turn ends.
      t.ok(say(t, a, []));
      t.narrateAndComplete(a);
      return result;
    }

    it('refuses the whole ruling while the disguise holds, with no partial effect', () => {
      const t = inTheDen();
      refused(t, [
        { category: 'npc-attitude', npcId: 'figure', attitude: 'indifferent' },
        fact(NAMED),
      ]);
      expect(t.state.creatures['figure']?.attitude).toBe('hostile');
      expect(t.state.knowledge['party']?.facts ?? []).toEqual([]);
      for (const playerId of ['host', 'guest']) expect(seenBy(t, playerId)).not.toMatch(TRUTH);
      // An actor-only fact is still heard by the table, and a private one needs its reader to know.
      refused(t, [fact(NAMED, 'actor')]);
      refused(t, [fact(NAMED, 'actor', true)]);
    });

    it('keeps neutral facts', () => {
      const t = inTheDen();
      const a = t.declare('host', 'hero-1', 'improvise', ['figure'], 'I watch the statue.')!;
      t.ok(say(t, a, [fact('Moss grows thick in the joints of the statue.')]));
      expect(t.state.knowledge['party']?.facts).toHaveLength(1);
    });

    it('lets a private fact name it for the character who saw through it, and nobody else', () => {
      const t = inTheDen();
      const a = t.declare('host', 'hero-1', 'search', ['figure'], 'Quietly, I study it.')!;
      t.ok(say(t, a, [discover('actor', true)]));
      t.narrateAndComplete(a);
      // Heard by the table: still refused.
      refused(t, [fact(NAMED, 'actor')]);
      refused(t, [fact(NAMED)]);
      // Kept and narrated for hero-1 alone: allowed.
      const b = t.declare('host', 'hero-1', 'improvise', ['figure'], 'I watch it closely.')!;
      t.ok(say(t, b, [fact(NAMED, 'actor', true)]));
      t.narrateAndComplete(b);
      expect(JSON.stringify(t.session.projectFor('host').journal)).toContain('Stone Watcher');
      expect(seenBy(t, 'guest')).not.toMatch(TRUTH);
    });

    it('records it once the party has seen through the disguise', () => {
      const t = inTheDen();
      const a = t.declare('host', 'hero-1', 'search', ['figure'], 'I study the statue.')!;
      t.ok(say(t, a, [discover()]));
      t.narrateAndComplete(a);
      const b = t.declare('host', 'hero-1', 'improvise', ['figure'], 'I watch it.')!;
      t.ok(say(t, b, [fact(NAMED)]));
      t.narrateAndComplete(b);
      expect(JSON.stringify(t.session.projectFor('guest').journal)).toContain(NAMED);
    });
  });
});
