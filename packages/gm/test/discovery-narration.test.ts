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
 * Task #87: a discovery is said once. When an NPC's answer reveals the secret, the answer is the
 * news and the discovery is named without its clue again; a secret with a handout points to the
 * handout instead of reciting it. A discovery with no NPC answer keeps its clue. Neutral fixture
 * (the guard there is drawn from the plain `hero` template, so narration calls him that).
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
function rule(s: GameSession, consequences: unknown[]) {
  submit(s, false, {
    type: 'DeclareIntent',
    payload: { actorId: 'hero-1', intentType: 'talk', targetIds: ['guard'], text: 'Well?' },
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
  it('after an NPC’s answer: the answer, then the discovery’s name and handout, no clue again', () => {
    const s = session();
    const context = rule(s, [tell('debt')]);
    expect(context.outcomes).toEqual([
      { kind: 'told', name: 'hero', text: 'I owe the goblin three silver.', private: false },
      { kind: 'discovery', name: 'Guard debt', handouts: ['An IOU'], private: false },
    ]);
    for (const text of [deterministicSummary(context), mockNarration(context)]) {
      expect(occurrences(text, 'I owe the goblin three silver.')).toBe(1);
      expect(text).not.toContain('The guard owes the goblin money.');
      expect(text).toContain('New handout: “An IOU”.');
      // The handout's own text is never recited (its canary).
      expect(text).not.toContain('CANARY-HANDOUT');
    }
  });

  it('personal, then the party: the second telling is said once too', () => {
    const s = session();
    rule(s, [{ category: 'discovery', secretId: 'guard-debt', knownBy: 'actor' }]);
    const context = rule(s, [tell('debt')]);
    const discoveries = context.outcomes.filter((outcome) => outcome.kind === 'discovery');
    expect(discoveries).toEqual([
      { kind: 'discovery', name: 'Guard debt', handouts: ['An IOU'], private: false },
    ]);
    expect(occurrences(deterministicSummary(context), 'Guard debt')).toBe(1);
  });

  it('with no NPC answer, a discovery keeps its clue; with no handout, no pointer', () => {
    const s = session();
    const found = rule(s, [{ category: 'discovery', secretId: 'guard-debt', knownBy: 'party' }]);
    expect(deterministicSummary(found)).toBe(
      'Discovered: Guard debt. The guard owes the goblin money. New handout: “An IOU”.',
    );
    const plain = rule(s, [{ category: 'discovery', secretId: 'old-debt', knownBy: 'party' }]);
    expect(deterministicSummary(plain)).toBe(
      'Discovered: Guard debt. The guard owed the goblin before, too.',
    );
  });

  it('a told secret with no handout is named once, after the answer', () => {
    const s = session();
    const context = rule(s, [tell('old debt')]);
    expect(deterministicSummary(context)).toBe(
      'hero: "Last winter I owed him more." Discovered: Guard debt.',
    );
  });
});
