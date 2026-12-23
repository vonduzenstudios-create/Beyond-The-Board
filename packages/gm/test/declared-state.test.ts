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
import { adjudicationContext, adventureNarrationSafe } from '../src/context';
import { narrationContext, outcomeEvents } from '../src/narration';
import { mockNarration } from '../src/mock/narrate';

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
              values: ['none', 'agreed', 'settled'],
              authoredValues: ['settled'],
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
  it('rejects an entire improvised batch if a value requires an interaction', () => {
    const s = session();
    submit(s, false, { type: 'SelectGameMaster', payload: { gameMasterId: 'alpha' } });
    expect(() =>
      rule(s, [
        { category: 'set-state', id: 'bell', value: 'rung' },
        { category: 'set-state', id: 'guard-deal', value: 'settled' },
      ]),
    ).toThrow(/interactionId/);
    expect(s.getState().adventureState['bell']?.value).toBe('silent');
    expect(s.getState().adventureState['guard-deal']?.value).toBe('none');
    expect(s.getState().endingId).toBeNull();
  });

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
    expect(context.adventure.state[1]?.authoredValues).toEqual(['settled']);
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
    const line = mockNarration(told);
    expect(line).toContain('Ring the bell.');
    expect(line).not.toMatch(/reliquary|shiny box/i);
  });
});

describe('path D eligibility reads what the party has found (ADR 0024)', () => {
  function world(objective: Record<string, unknown>) {
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: adventureData({
            schemaVersion: 2,
            objective: undefined,
            objectives: [objective],
            gmBriefing: undefined,
          }),
        },
      ],
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const built = createWorld(result.bundle, 'test-dungeon');
    const state = createInitialState(built, {
      sessionId: 'session-1',
      seed: 1,
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    return { world: built, state };
  }

  it('an unconcealed object in a room the party has not seen is not yet known', () => {
    // The chest is an ordinary feature in the vault, which nobody has seen at the start.
    const { world: w, state } = world({
      id: 'open-chest',
      text: 'Open the chest.',
      completeWhen: { 'object-state': ['chest', 'open'] },
    });
    expect(state.knowledge['party']?.revealedRegions['cave']).not.toContain('vault');
    expect(adventureNarrationSafe(w, state)).toBe(false);
    const found = {
      ...state,
      knowledge: {
        ...state.knowledge,
        party: {
          ...state.knowledge['party']!,
          revealedRegions: {
            cave: [...state.knowledge['party']!.revealedRegions['cave']!, 'vault'],
          },
        },
      },
    };
    expect(adventureNarrationSafe(w, found)).toBe(true);
  });

  it('the version 1 objective discloses its own object, as it always has', () => {
    // The fixture's shorthand objective is the same chest, unseen: it is the stated quest target.
    const raw = rawContent();
    const result = loadContent({
      ...raw,
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: adventureData({ gmBriefing: undefined }),
        },
      ],
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const w = createWorld(result.bundle, 'test-dungeon');
    const state = createInitialState(w, {
      sessionId: 'session-1',
      seed: 1,
      players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
    });
    expect(state.knowledge['party']?.revealedRegions['cave']).not.toContain('vault');
    expect(adventureNarrationSafe(w, state)).toBe(true);
  });

  it('an object counts as found while a party character holds it', () => {
    const { world: w, state } = world({
      id: 'keep-chest',
      text: 'Keep the chest locked.',
      completeWhen: { 'object-state': ['chest', 'locked'] },
    });
    // Held by a party character, wherever it was authored, the party has it in hand.
    const held = {
      ...state,
      objects: { ...state.objects, chest: { ...state.objects['chest']!, carriedBy: 'hero-1' } },
    };
    expect(adventureNarrationSafe(w, held)).toBe(true);
  });
});
