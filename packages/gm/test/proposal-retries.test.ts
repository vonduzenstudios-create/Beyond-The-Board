import { loadContent } from '@btb/content';
import { rawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { Playtest } from '../src';
import { answer, ScriptedProvider } from './scripted';

/**
 * ADR 0023 on the fixture cave, independent of the playtest scenario: an invalid proposal is
 * recognised by what it changes, not by its words, so rewording it never buys another submission,
 * and validation stays strict until the GM proposes something the world allows.
 */
function cave() {
  const result = loadContent(rawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

describe('equivalent invalid proposals', () => {
  it('are rejected once and then recognised however the prose changes', async () => {
    const provider = new ScriptedProvider();
    const t = new Playtest({
      content: cave(),
      gameMasterId: 'alpha',
      adventureId: 'test-dungeon',
      characterIds: ['hero-1', 'hero-2'],
      provider,
    });
    // The chest is locked, in the sealed vault: nobody here can reach or open it.
    const open = (narration: string) =>
      answer({
        kind: 'resolve_without_roll',
        purpose: 'operate',
        consequences: [{ category: 'environment', objectId: 'chest', state: 'open' }],
        narration,
      });
    const seen: (readonly string[] | undefined)[] = [];
    provider.adjudicateOnce.push(open('The chest springs open.'), (context) => {
      seen.push(context.retry?.problems);
      return open('With a gentle touch the lid lifts; it was never locked at all.')();
    });
    const id = t.declare('I open the chest from here.', 'improvise', [], 'hero-1');
    await t.settle();
    const outcomes = t.metrics.filter((m) => m.adjudicationId === id).map((m) => m.outcome);
    expect(outcomes.slice(0, 4)).toEqual(['ok', 'rejected', 'ok', 'repeated']);
    expect(seen[0]?.join(' ')).toMatch(/Not possible now: environment chest -> open/);
    expect(t.state.objects['chest']?.state).toBe('locked');
    expect(t.state.objectivesCompleted).toEqual([]);
  });
});
