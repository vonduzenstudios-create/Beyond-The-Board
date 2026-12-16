import { loadContent } from '@btb/content';
import { disguiseRawContent, handoutRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { Table } from './table';

/**
 * Handouts (ADR 0024, R7) and miniatures in the view (§6). A handout reaches a player once a
 * holder whose knowledge reaches them knows its secret: the party's for the table, a character's
 * own for its player alone. Neutral fixture; every handout text carries a canary.
 */
function content() {
  const result = loadContent(handoutRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function resolveWithoutRoll(
  table: Table,
  adjudicationId: number,
  consequences: Parameters<Table['interpret']>[1],
) {
  const ref = table.start(adjudicationId, 'adjudication');
  return table.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences } });
}

describe('handouts (R7)', () => {
  it('reach nobody before their secret is known', () => {
    const table = new Table({ content: content() });
    for (const player of ['host', 'guest']) {
      const view = table.session.projectFor(player);
      expect(view.handouts).toEqual([]);
      expect(JSON.stringify(view)).not.toContain('CANARY-HANDOUT');
    }
  });

  it('reach the whole table with a party discovery', () => {
    const table = new Table({ content: content() });
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(resolveWithoutRoll(table, a1, [{ category: 'discovery', secretId: 'vault-door' }]));
    for (const player of ['host', 'guest']) {
      expect(table.session.projectFor(player).handouts).toEqual([
        {
          id: 'vault-map',
          title: 'A map of the vault',
          text: 'A rough sketch of the den.\n\nCANARY-HANDOUT-MAP: the vault lies under the den floor.',
          private: false,
        },
      ]);
    }
  });

  it('reach only the character who learned the secret privately', () => {
    const table = new Table({ content: content() });
    const a1 = table.declare('host', 'hero-1', 'insight', ['guard'])!;
    table.ok(
      resolveWithoutRoll(table, a1, [
        { category: 'discovery', secretId: 'guard-debt', knownBy: 'actor' },
      ]),
    );
    expect(table.session.projectFor('host').handouts).toEqual([
      expect.objectContaining({ id: 'debt-note', private: true }),
    ]);
    const guest = table.session.projectFor('guest');
    expect(guest.handouts).toEqual([]);
    expect(JSON.stringify(guest)).not.toContain('CANARY-HANDOUT');
    expect(JSON.stringify(table.session.eventsFor('guest', 0))).not.toContain('CANARY-HANDOUT');
  });
});

describe('miniatures in the view (ADR 0024 §6)', () => {
  it('come from the template, and not while a disguise holds', () => {
    const table = new Table({ content: content() });
    const view = table.session.projectFor('host');
    const hero = view.creatures.find((creature) => creature.entityId === 'hero-1')!;
    expect(hero.miniature).toEqual(table.session.world.content.creatures.get('hero')!.miniature);

    // The disguise fixture's statue in the den is a creature in disguise (R5).
    const disguised = loadContent(disguiseRawContent());
    if (!disguised.ok) throw new Error('disguise fixture should load');
    const t = new Table({ content: disguised.bundle });
    for (const [col, row] of [
      [5, 2],
      [8, 1],
    ] as const) {
      t.ok(
        t.player('host', {
          type: 'MoveCharacter',
          payload: { characterId: 'hero-1', destination: { col, row } },
        }),
      );
    }
    const figure = () =>
      t.session.projectFor('host').creatures.find((creature) => creature.entityId === 'figure');
    expect(figure()).toBeDefined();
    expect(figure()?.miniature).toBeUndefined();
    const a1 = t.declare('host', 'hero-1', 'search', ['figure'])!;
    t.ok(resolveWithoutRoll(t, a1, [{ category: 'discovery', secretId: 'figure-alive' }]));
    expect(figure()?.miniature).toEqual(
      disguised.bundle.creatures.get(figure()!.templateId!)!.miniature,
    );
  });
});
