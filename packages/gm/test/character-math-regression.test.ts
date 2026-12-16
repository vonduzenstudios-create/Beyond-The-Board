import { describe, expect, it } from 'vitest';
import { actorSummary, adjudicationContext, MockGmProvider, Playtest } from '../src';
import { realContent } from './content';

/**
 * Regression for C1a (the shared character derivation): what the GM is told about characters.
 * The snapshots were recorded on main before the arithmetic moved to `rules/src/statistics.ts`;
 * the serialized context is what the provider sends, so an unchanged snapshot means an unchanged
 * prompt (and an unchanged Phase 3 benchmark).
 */
describe('GM context character statistics (C1a regression, recorded before the refactor)', () => {
  it('summarises every creature in the playtest scenario the same way', () => {
    const t = new Playtest({
      content: realContent(),
      gameMasterId: 'magnus',
      provider: new MockGmProvider(),
    });
    const summaries = Object.values(t.state.creatures).map((creature) =>
      actorSummary(t.session.world, creature),
    );
    expect(summaries.length).toBeGreaterThan(1);
    expect(summaries).toMatchSnapshot();
  });

  it('serializes the adjudication and interpretation contexts the same way', async () => {
    const t = new Playtest({
      content: realContent(),
      gameMasterId: 'magnus',
      provider: new MockGmProvider(),
    });
    const id = t.declare(
      'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
      'persuade',
      ['warden'],
    );
    await t.settle();
    const record = t.state.adjudications[String(id)]!;
    expect(record.status).toBe('awaiting-roll');
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    expect(JSON.stringify(context, null, 2)).toMatchSnapshot();
    expect(record.request).toMatchSnapshot();
  });
});
