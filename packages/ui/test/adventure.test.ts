import type { PlayerView } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { newHandouts, ownTemplateId, paragraphs } from '../src';

/** R7 view helpers: handout notices, the character card's template and handout paragraphs. */
function view(overrides: Partial<PlayerView>): PlayerView {
  return {
    sessionId: 's-1',
    you: { playerId: 'p', displayName: 'P', isHost: true, characterIds: ['hero'] },
    creatures: [],
    handouts: [],
    ...overrides,
  } as PlayerView;
}

const map = { id: 'map', title: 'A map', text: 'Lines.', private: false };
const note = { id: 'note', title: 'A note', text: 'Words.', private: true };

describe('adventure helpers (R7)', () => {
  it('announces only handouts new since the last view of the same session', () => {
    expect(newHandouts(undefined, view({ handouts: [map] }))).toEqual([]);
    expect(newHandouts(view({ handouts: [map] }), view({ handouts: [map, note] }))).toEqual([note]);
    expect(
      newHandouts(view({ handouts: [] }), view({ sessionId: 's-2', handouts: [map] })),
    ).toEqual([]);
  });

  it('finds your character’s template in the view, not while it is unknown', () => {
    const hero = { entityId: 'hero', templateId: 'test-adventurer' };
    expect(ownTemplateId(undefined)).toBeUndefined();
    expect(ownTemplateId(view({ creatures: [] }))).toBeUndefined();
    expect(
      ownTemplateId(view({ creatures: [hero, { entityId: 'npc', templateId: 'x' }] as never })),
    ).toEqual(hero);
  });

  it('splits handout text into paragraphs at blank lines', () => {
    expect(paragraphs('One line\nsame paragraph.\n\n  \nTwo.\n')).toEqual([
      'One line\nsame paragraph.',
      'Two.',
    ]);
  });
});
