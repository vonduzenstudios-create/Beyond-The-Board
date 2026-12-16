import type { PlayerView } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { createHandoutReader, newHandouts, ownTemplateId, paragraphs } from '../src';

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

describe('handout reader (task #87)', () => {
  const party = (handout: typeof note) => ({ ...handout, private: false });
  const ids = (reader: ReturnType<typeof createHandoutReader>) => [
    reader.current.value?.id,
    reader.waiting.value,
  ];

  it('shows a handout the first time this viewer learns of it, and only then', () => {
    const reader = createHandoutReader();
    reader.receive(view({ handouts: [] }));
    expect(ids(reader)).toEqual([undefined, 0]);
    reader.receive(view({ handouts: [note] }));
    expect(reader.current.value).toEqual(note);
    reader.next();
    expect(ids(reader)).toEqual([undefined, 0]);
    // A view refresh or a reconnect delivers the same handouts: nothing comes back.
    reader.receive(view({ handouts: [note] }));
    // The note becomes the party's (a change of scope): same handout, not new.
    reader.receive(view({ handouts: [party(note)] }));
    expect(ids(reader)).toEqual([undefined, 0]);
  });

  it('shows nothing on a first view: a reload or a join is not a reveal', () => {
    const reader = createHandoutReader();
    reader.receive(view({ handouts: [map, note] }));
    expect(ids(reader)).toEqual([undefined, 0]);
  });

  it('queues several new handouts, one at a time, and can put them all away', () => {
    const reader = createHandoutReader();
    reader.receive(view({ handouts: [] }));
    reader.receive(view({ handouts: [map, note] }));
    expect(ids(reader)).toEqual(['map', 1]);
    expect(reader.requested.value).toBe(false);
    reader.next();
    expect(ids(reader)).toEqual(['note', 0]);
    reader.receive(view({ handouts: [] }));
    reader.receive(view({ handouts: [map, note] }));
    reader.close();
    expect(ids(reader)).toEqual([undefined, 0]);
  });

  it('reopens a known handout from the list, with its latest text', () => {
    const reader = createHandoutReader();
    reader.receive(view({ handouts: [note] }));
    reader.show('note');
    expect(reader.current.value).toEqual(note);
    // Asked for, so it may take the focus; one that opens by itself never does.
    expect(reader.requested.value).toBe(true);
    reader.receive(view({ handouts: [party(note)] }));
    expect(reader.current.value).toEqual(party(note));
    reader.next();
    expect(ids(reader)).toEqual([undefined, 0]);
  });

  it('drops what waited when the game changes or the handout is gone', () => {
    const reader = createHandoutReader();
    reader.receive(view({ handouts: [] }));
    reader.receive(view({ handouts: [map, note] }));
    reader.receive(view({ sessionId: 's-2', handouts: [] }));
    expect(ids(reader)).toEqual([undefined, 0]);
    reader.receive(view({ sessionId: 's-2', handouts: [map] }));
    expect(ids(reader)).toEqual(['map', 0]);
    reader.receive(view({ sessionId: 's-2', handouts: [] }));
    expect(ids(reader)).toEqual([undefined, 0]);
  });
});
