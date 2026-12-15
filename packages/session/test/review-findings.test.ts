import { describe, expect, it } from 'vitest';
import { dueTimers, GM_ISSUER, projectEventFor, SYSTEM_ISSUER, type RecordedEvent } from '../src';
import { Table } from './table';

/**
 * Regression tests for the independent review of the session side (PR 5): GM answers to
 * participation are checked like every other answer, a clarification starts a new attempt,
 * narration survives a skip, stale notices hide what the party cannot see, timers cannot jam.
 */

/** An adjudication with a requested participant who has answered; returns the asking attempt. */
function participating(table: Table) {
  const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
  const ref = table.start(a1, 'adjudication');
  table.ok(
    table.gm({
      type: 'RequestParticipation',
      payload: { ref, characterIds: ['hero-2'], prompt: 'Does anyone chime in?' },
    }),
  );
  table.ok(
    table.player('guest', {
      type: 'Participate',
      payload: { adjudicationId: a1, characterId: 'hero-2', text: 'I nod along.' },
    }),
  );
  return { a1, ref };
}

describe('ResolveParticipation is checked like every GM answer', () => {
  it('rules on a participant once', () => {
    const table = new Table();
    const { ref } = participating(table);
    table.ok(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
    );
    table.rejected(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'indifferent' }],
        },
      }),
      'no-change',
    );
    expect(table.state.creatures['guard']!.attitude).toBe('friendly');
  });

  it('keeps to the committed bounds once a check is committed', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1, { permitted: [], outcomes: { success: [], failure: [] } }));
    const record = table.record(a1);
    const ref = { adjudicationId: a1, stage: record.stage, attempt: record.attempt };
    table.ok(
      table.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Anyone?' },
      }),
    );
    table.ok(
      table.player('guest', {
        type: 'Participate',
        payload: { adjudicationId: a1, characterId: 'hero-2', text: 'I flatter the guard.' },
      }),
    );
    table.rejected(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
      'out-of-bounds',
    );
    expect(table.state.creatures['guard']!.attitude).toBe('indifferent');
  });

  it('refuses a ruling after the window closes or for another attempt', () => {
    const late = new Table();
    const first = participating(late);
    late.advance(late.state.timing.participationMs + 1);
    late.rejected(
      late.gm({
        type: 'ResolveParticipation',
        payload: {
          ref: first.ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
      'window-closed',
    );

    const superseded = new Table();
    const second = participating(superseded);
    superseded.start(second.a1, 'adjudication');
    superseded.rejected(
      superseded.gm({
        type: 'ResolveParticipation',
        payload: {
          ref: second.ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
      'not-now',
    );
  });

  it('rules only on requested participants, not on assistance', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(
      table.player('guest', {
        type: 'Assist',
        payload: { adjudicationId: a1, characterId: 'hero-2', kind: 'assist', text: 'I help.' },
      }),
    );
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({
        type: 'RequestParticipation',
        payload: { ref, characterIds: ['hero-2'], prompt: 'Anything else?' },
      }),
    );
    table.rejected(
      table.gm({
        type: 'ResolveParticipation',
        payload: {
          ref,
          characterId: 'hero-2',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        },
      }),
      'not-now',
    );
  });
});

describe('a clarification answer starts a new attempt', () => {
  it('refuses a check from the attempt that asked', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    const ref = table.start(a1, 'adjudication');
    table.ok(
      table.gm({
        type: 'RequestClarification',
        payload: { ref, question: 'What exactly do you do?' },
      }),
    );
    table.ok(
      table.player('host', {
        type: 'AnswerClarification',
        payload: { adjudicationId: a1, text: 'I sing to the guard.' },
      }),
    );
    table.rejected(
      table.gm({
        type: 'CommitCheck',
        payload: {
          ref,
          check: {
            ability: 'charisma',
            skill: 'performance',
            dc: 12,
            successText: 'He hums along.',
            failureText: 'He winces.',
            permitted: [],
            outcomes: { success: [], failure: [] },
          },
        },
      }),
      'not-now',
    );
    // A fresh attempt that has read the answer is accepted.
    table.ok(table.commit(a1));
    expect(table.record(a1).status).toBe('awaiting-roll');
  });
});

describe('narration survives the end of presentation', () => {
  it('commits the text after the host skipped mid-stream (S15 variant)', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    table.ok(table.roll('host', a1));
    table.ok(
      table.interpret(a1, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]),
    );
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    expect(table.state.attention).toBeNull();
    table.ok(
      table.gm({
        type: 'DeliverNarration',
        payload: { adjudicationId: a1, text: 'The guard grins and steps aside.' },
      }),
    );
    expect(table.session.projectFor('guest').chronicle).toEqual([
      {
        adjudicationId: a1,
        text: 'The guard grins and steps aside.',
        private: false,
        seq: expect.any(Number) as number,
      },
    ]);
    table.rejected(
      table.gm({ type: 'DeliverNarration', payload: { adjudicationId: a1, text: 'Again.' } }),
      'no-change',
    );
  });

  it('still refuses narration before the outcome is settled', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.rejected(
      table.gm({ type: 'DeliverNarration', payload: { adjudicationId: a1, text: 'Too soon.' } }),
      'not-now',
    );
  });
});

describe('stale notices name only what the party can see', () => {
  it('drops hidden creatures from changedSinceBasis', () => {
    const table = new Table();
    const ended: RecordedEvent = {
      event: {
        seq: 50,
        type: 'AdjudicationEnded',
        payload: {
          adjudicationId: 1,
          actorId: 'hero-1',
          status: 'stale',
          reason: 'stale',
          notice: 'Things changed while the GM was thinking.',
          changedSinceBasis: ['goblin', 'guard'],
          presentationDeadlineAt: 2_000_000,
        },
      },
      audience: { kind: 'party' },
      issuer: GM_ISSUER,
    };
    const projected = projectEventFor(table.session.world, table.state, ended, 'host');
    expect(projected).toMatchObject({ payload: { changedSinceBasis: ['guard'] } });
  });
});

describe('a refused timer can still fire later', () => {
  it('does not record system rejections, so the deterministic id stays usable', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    const early = table.session.submit(
      SYSTEM_ISSUER,
      {
        id: `sys:autoroll:${a1}`,
        type: 'AutoRoll',
        payload: { adjudicationId: a1, reason: 'timeout' },
      },
      table.now,
    );
    expect(early).toMatchObject({ outcome: 'rejected', rejection: { code: 'not-now' } });
    table.now = table.record(a1).rollDeadlineAt!;
    const [timer] = dueTimers(table.state, table.now);
    expect(timer?.id).toBe(`sys:autoroll:${a1}`);
    table.ok(table.system(timer!));
    expect(table.record(a1).status).toBe('rolled');
  });
});
