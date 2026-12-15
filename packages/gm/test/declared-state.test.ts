import { loadContent } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import type { Command, CommandInput } from '@btb/protocol';
import { CommandSchema } from '@btb/protocol';
import {
  createGameSession,
  createInitialState,
  createWorld,
  GM_ISSUER,
  playerIssuer,
  type GameSession,
} from '@btb/session';
import { describe, expect, it } from 'vitest';
import { adjudicationContext } from '../src/context';
import { narrationContext, outcomeEvents } from '../src/narration';

/**
 * ADR 0024 R2 in the GM's contexts, on the neutral fixture cave: the adjudication context carries
 * every declaration with the values now and reads them into the basis; narration sees only what
 * the party may know.
 */
function session(): GameSession {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: adventureData({
          schemaVersion: 2,
          objective: undefined,
          state: [
            {
              id: 'bell',
              label: 'Bell',
              values: ['silent', 'rung'],
              initial: 'silent',
              visibility: 'party',
              setBy: 'gm',
            },
            {
              id: 'guard-deal',
              label: 'Deal',
              values: ['none', 'agreed'],
              initial: 'none',
              visibility: 'gm',
              setBy: 'gm',
            },
          ],
          objectives: [
            { id: 'ring', text: 'Ring the bell.', completeWhen: { 'state-is': ['bell', 'rung'] } },
          ],
          endings: [{ id: 'rang', when: { 'objective-done': 'ring' }, text: 'The bell rang.' }],
        }),
      },
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed: 1,
    players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
  });
  return createGameSession(world, state, [], undefined, { assertInvariants: true });
}

let ids = 0;
function submit(s: GameSession, gm: boolean, command: Omit<CommandInput, 'id'>): void {
  const parsed: Command = CommandSchema.parse({ ...command, id: `c-${(ids += 1)}` });
  const result = s.submit(gm ? GM_ISSUER : playerIssuer('host'), parsed, 1_000_000);
  if (result.outcome === 'rejected') throw new Error(result.rejection.message);
}

/** Declares an action and resolves it with no roll, using the basis the GM context reads. */
function rule(s: GameSession, consequences: unknown[]): number {
  submit(s, false, {
    type: 'DeclareIntent',
    payload: { actorId: 'hero-1', intentType: 'persuade', targetIds: ['guard'], text: 'Well?' },
  });
  const record = Object.values(s.getState().adjudications).at(-1)!;
  const { basis } = adjudicationContext(s.world, s.getState(), record, 1, 'A');
  submit(s, true, {
    type: 'StartAdjudicationAttempt',
    payload: { adjudicationId: record.id, stage: 'adjudication', attempt: 1, basis },
  });
  submit(s, true, {
    type: 'ResolveWithoutRoll',
    payload: {
      ref: { adjudicationId: record.id, stage: 'adjudication', attempt: 1 },
      consequences,
      purpose: 'converse',
    },
  } as Omit<CommandInput, 'id'>);
  return record.id;
}

describe('declared state in GM contexts (ADR 0024)', () => {
  it('gives the adjudication declarations, values now and a basis that covers them', () => {
    const s = session();
    submit(s, false, { type: 'SelectGameMaster', payload: { gameMasterId: 'alpha' } });
    const a = rule(s, [{ category: 'set-state', id: 'bell', value: 'rung' }]);
    expect(s.getState().adventureState['bell']).toEqual({ value: 'rung', rev: 1 });
    const record = s.getState().adjudications[String(a)]!;
    const { context, basis } = adjudicationContext(s.world, s.getState(), record, 1, 'A');
    expect(context.adventure.state.map((variable) => [variable.id, variable.setBy])).toEqual([
      ['bell', 'gm'],
      ['guard-deal', 'gm'],
    ]);
    expect(context.adventure.progress).toEqual({
      objectivesCompleted: ['ring'],
      state: { bell: 'rung', 'guard-deal': 'none' },
      endingId: 'rang',
    });
    expect(basis.state).toEqual({ bell: 1, 'guard-deal': 0 });
  });

  it('narrates party state, completed objectives and the ending, never GM-only state', () => {
    const s = session();
    submit(s, false, { type: 'SelectGameMaster', payload: { gameMasterId: 'alpha' } });
    const secret = rule(s, [{ category: 'set-state', id: 'guard-deal', value: 'agreed' }]);
    const quiet = narrationContext(
      s.world,
      s.getState(),
      s.getState().adjudications[String(secret)]!,
      outcomeEvents(s.getEventLog(), secret),
    );
    expect(quiet.outcomes).toEqual([]);
    expect(JSON.stringify(quiet)).not.toMatch(/guard-deal|agreed/);
    submit(s, true, {
      type: 'DeliverNarration',
      payload: { adjudicationId: secret, text: 'The guard shrugs.' },
    });
    submit(s, true, {
      type: 'CompletePresentation',
      payload: { adjudicationId: secret },
    });

    const rung = rule(s, [{ category: 'set-state', id: 'bell', value: 'rung' }]);
    const told = narrationContext(
      s.world,
      s.getState(),
      s.getState().adjudications[String(rung)]!,
      outcomeEvents(s.getEventLog(), rung),
    );
    expect(told.outcomes).toEqual([{ kind: 'state', label: 'Bell', value: 'rung' }]);
    expect(told.objectivesCompleted).toEqual(['Ring the bell.']);
    expect(told.adventureEnding).toBe('The bell rang.');
  });
});
