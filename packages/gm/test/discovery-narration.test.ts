import { loadContent } from '@btb/content';
import { handoutTellRawContent } from '@btb/content/testing';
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
import { mockNarration } from '../src/mock/narrate';
import { deterministicSummary, narrationContext, outcomeEvents } from '../src/narration';

/**
 * Task #87: a discovery is said once. When an NPC's answer, or a handout the secret reveals,
 * already says all of the clue, the discovery is named without repeating it; a clue the answer
 * does not cover is still said. A handout is pointed to, never recited. Neutral fixture (the guard
 * there is drawn from the plain `hero` template, so narration calls him that).
 */
function session(): GameSession {
  const result = loadContent(handoutTellRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-dungeon');
  const state = createInitialState(world, {
    sessionId: 'session-1',
    seed: 1,
    players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] }],
  });
  const s = createGameSession(world, state, [], undefined, { assertInvariants: true });
  submit(s, false, { type: 'SelectGameMaster', payload: { gameMasterId: 'alpha' } });
  return s;
}

let ids = 0;
function submit(s: GameSession, gm: boolean, command: Omit<CommandInput, 'id'>): void {
  const parsed: Command = CommandSchema.parse({ ...command, id: `c-${(ids += 1)}` });
  const result = s.submit(gm ? GM_ISSUER : playerIssuer('host'), parsed, 1_000_000);
  if (result.outcome === 'rejected') throw new Error(result.rejection.message);
}

/** Rules a conversation with no roll and returns its narration context. */
function rule(s: GameSession, consequences: unknown[], looking = false) {
  submit(s, false, {
    type: 'DeclareIntent',
    payload: looking
      ? { actorId: 'hero-1', intentType: 'search', targetIds: [], text: 'I look around.' }
      : { actorId: 'hero-1', intentType: 'talk', targetIds: ['guard'], text: 'Well?' },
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
      purpose: looking ? 'other' : 'converse',
    },
  } as Omit<CommandInput, 'id'>);
  const context = narrationContext(
    s.world,
    s.getState(),
    s.getState().adjudications[String(record.id)]!,
    outcomeEvents(s.getEventLog(), record.id),
  );
  submit(s, true, {
    type: 'DeliverNarration',
    payload: { adjudicationId: record.id, text: 'The guard shrugs.' },
  });
  submit(s, true, { type: 'CompletePresentation', payload: { adjudicationId: record.id } });
  return context;
}

const occurrences = (text: string, part: string) => text.split(part).length - 1;
const tell = (topic: string) => ({ category: 'tell', npcId: 'guard', topic, knownBy: 'party' });

describe('a discovery said once (task #87)', () => {
  it('an answer that already says the clue: the answer once, then the name and handout', () => {
    const s = session();
    const context = rule(s, [tell('debt')]);
    expect(context.outcomes).toEqual([
      { kind: 'told', name: 'hero', text: 'The guard owes the goblin money.', private: false },
      { kind: 'discovery', name: 'Guard debt', handouts: ['An IOU'], private: false },
    ]);
    for (const text of [deterministicSummary(context), mockNarration(context)]) {
      expect(occurrences(text, 'The guard owes the goblin money.')).toBe(1);
      expect(text).toContain('New handout: “An IOU”.');
      // The handout's own text is never recited (its canary).
      expect(text).not.toContain('CANARY-HANDOUT');
    }
  });

  it('an answer that says less than the clue: the clue is still said, once', () => {
    const s = session();
    const context = rule(s, [tell('shed')]);
    const summary = deterministicSummary(context);
    expect(summary).toBe(
      'hero: "Try the shed." Discovered: Where the key is. The key is in the shed, under the loose board.',
    );
    const spoken = mockNarration(context);
    expect(occurrences(spoken, 'Try the shed.')).toBe(1);
    expect(occurrences(spoken, 'The key is in the shed, under the loose board.')).toBe(1);
  });

  it('a handout that already says the clue: named and pointed to, never recited', () => {
    const s = session();
    const context = rule(
      s,
      [{ category: 'discovery', secretId: 'ledger', knownBy: 'party' }],
      true,
    );
    expect(deterministicSummary(context)).toBe(
      'Discovered: The ledger. New handout: “A ledger page”.',
    );
    expect(mockNarration(context)).not.toContain('CANARY-HANDOUT-LEDGER');
  });

  it('a clue neither the answer nor the handout says is kept beside the pointer', () => {
    const s = session();
    const found = rule(s, [{ category: 'discovery', secretId: 'guard-debt', knownBy: 'party' }]);
    expect(deterministicSummary(found)).toBe(
      'Discovered: Guard debt. The guard owes the goblin money. New handout: “An IOU”.',
    );
    const plain = rule(s, [{ category: 'discovery', secretId: 'old-debt', knownBy: 'party' }]);
    expect(deterministicSummary(plain)).toBe(
      'Discovered: Guard debt. The guard owed the goblin before, too.',
    );
    const told = rule(session(), [tell('old debt')]);
    expect(deterministicSummary(told)).toBe(
      'hero: "Last winter I owed him more." Discovered: Guard debt. The guard owed the goblin before, too.',
    );
  });

  it('private and shared alike: the same rule, the audience unchanged (ADR 0027)', () => {
    const shared = rule(session(), [tell('shed')]);
    expect(shared.audience).toEqual({ kind: 'party' });
    const s = session();
    const secret = rule(s, [{ ...tell('shed'), knownBy: 'actor', private: true }]);
    expect(secret.audience).toEqual({ kind: 'character', characterId: 'hero-1' });
    expect(secret.outcomes).toEqual([
      {
        kind: 'told',
        name: 'hero',
        text: 'Try the shed.',
        knownBy: 'hero',
        private: true,
      },
      {
        kind: 'discovery',
        name: 'Where the key is',
        clue: 'The key is in the shed, under the loose board.',
        knownBy: 'hero',
        private: true,
      },
    ]);
    const quiet = rule(s, [{ ...tell('debt'), knownBy: 'actor', private: true }]);
    expect(quiet.outcomes.find((outcome) => outcome.kind === 'discovery')).toEqual({
      kind: 'discovery',
      name: 'Guard debt',
      handouts: ['An IOU'],
      knownBy: 'hero',
      private: true,
    });
  });

  it('personal, then the party: the second telling is said once too', () => {
    const s = session();
    rule(s, [{ category: 'discovery', secretId: 'guard-debt', knownBy: 'actor' }]);
    const context = rule(s, [tell('debt')]);
    const summary = deterministicSummary(context);
    expect(occurrences(summary, 'Guard debt')).toBe(1);
    expect(occurrences(summary, 'The guard owes the goblin money.')).toBe(1);
  });
});
