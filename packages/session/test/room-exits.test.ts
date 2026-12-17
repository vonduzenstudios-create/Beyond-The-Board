import { loadContent } from '@btb/content';
import { adventureData, rawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { describeRoom, observerOf, type SessionState } from '../src';
import { Table } from './table';

/**
 * Exits are placed by where the opening is, seen from the observer, and a way back says so
 * (playtest log 02, run 2, events 50 to 61, transferred to the fixture cave: hall, arch, den).
 */
function withIdol(): Table {
  const raw = rawContent();
  const result = loadContent({
    ...raw,
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: adventureData({
          objects: [
            {
              id: 'idol',
              name: 'Jade idol',
              description: 'A small green idol.',
              locationId: 'cave',
              place: { kind: 'feature', cell: [3, 1] },
              state: 'closed',
              portable: true,
              stateDescriptions: { closed: 'A jade idol sits on a pedestal by the north wall.' },
            },
          ],
          objective: {
            text: 'Bring back the idol.',
            completeWhen: { objectId: 'idol', states: ['closed'], carriedByParty: true },
          },
        }),
      },
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return new Table({ content: result.bundle });
}

const text = (
  t: Table,
  state: SessionState,
  regionId: string,
  observer?: string,
  from?: string[],
) =>
  describeRoom(
    t.session.world,
    state,
    'cave',
    regionId,
    'requested',
    undefined,
    observer ? observerOf(t.session.world, state, observer, from) : undefined,
  )?.text ?? '';

describe('exits from the observer’s side', () => {
  it('names the side of the room without an observer, and the observer’s view with one', () => {
    const t = withIdol();
    expect(text(t, t.state, 'hall')).toMatch(/The Arch lies to the east\./);
    // hero-1 stands at (1,1): the opening at (4,2)-(5,2) is east of them.
    expect(text(t, t.state, 'hall', 'hero-1')).toMatch(/The Arch lies east of you\./);
  });

  it('the same opening reads differently from another spot in the room', () => {
    const t = withIdol();
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 4, row: 1 } },
      }),
    );
    expect(text(t, t.state, 'hall', 'hero-1')).toMatch(/The Arch lies south-east of you\./);
  });

  it('on the way back, the way you came is named as the way back', () => {
    const t = withIdol();
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 5, row: 2 } },
      }),
    );
    const arch = text(t, t.state, 'arch', 'hero-1', ['hall']);
    // The arch is narrow: both openings are right beside whoever stands in it.
    expect(arch).toMatch(/The way back to the Hall is right beside you\./);
    expect(arch).toMatch(/The Den is right beside you\./);
    expect(arch).not.toMatch(/back to the Den/);
    // Coming the other way, the same arch says the opposite.
    const fromDen = text(t, t.state, 'arch', 'hero-1', ['den']);
    expect(fromDen).toMatch(/The way back to the Den is right beside you\./);
    expect(fromDen).not.toMatch(/back to the Hall/);
  });

  it('a carried object is no longer described where it was authored', () => {
    const t = withIdol();
    expect(text(t, t.state, 'hall')).toMatch(/jade idol sits on a pedestal/);
    const record = t.state.objects['idol']!;
    const carried: SessionState = {
      ...t.state,
      objects: { ...t.state.objects, idol: { ...record, carriedBy: 'hero-1' } },
    };
    expect(text(t, carried, 'hall')).not.toMatch(/jade idol/);
  });
});

/**
 * Task #87: no "Ways on:" list. Each visible way out is one plain sentence of a region's name and
 * a direction; a door or a secret not yet found is never one of them, and a room with no visible
 * way out says nothing about exits.
 */
describe('exits in plain sentences (task #87)', () => {
  const intoArch = (t: Table) =>
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 5, row: 2 } },
      }),
    );

  it('says each visible way out as its own sentence, with no "Ways on" list', () => {
    const t = withIdol();
    const hall = text(t, t.state, 'hall', 'hero-1');
    expect(hall).not.toMatch(/Ways on/);
    expect(hall).toMatch(/\. The Arch lies east of you\./);
    intoArch(t);
    const arch = text(t, t.state, 'arch', 'hero-1');
    expect(arch).toBe('Arch. The Den is right beside you. The Hall is right beside you.');
  });

  it('never names a way through a door, nor a secret region the party has not found', () => {
    const t = new Table();
    intoArch(t);
    // The gate between the arch and the den is a door: it describes itself, it is not an exit.
    const arch = text(t, t.state, 'arch', 'hero-1', ['hall']);
    expect(arch).toContain('The way back to the Hall is right beside you.');
    expect(arch).not.toMatch(/Den (lies|is)/);
    // The den's only other neighbour is the hidden vault: no way out is named at all.
    const den = text(t, t.state, 'den');
    expect(den).not.toMatch(/Vault/);
    expect(den).not.toMatch(/lies|way back|right beside/);
  });

  it('keeps an article the author already gave a region', () => {
    const raw = rawContent();
    const data = adventureData();
    const location = (data['locations'] as Record<string, unknown>[])[0]!;
    const map = location['map'] as Record<string, unknown>;
    const regions = map['regions'] as Record<string, Record<string, unknown>>;
    const result = loadContent({
      ...raw,
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: {
            ...data,
            locations: [
              {
                ...location,
                map: { ...map, regions: { ...regions, A: { id: 'hall', name: 'The Great Hall' } } },
              },
            ],
          },
        },
      ],
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    const t = new Table({ content: result.bundle });
    intoArch(t);
    expect(text(t, t.state, 'arch', 'hero-1')).toContain('The Great Hall is right beside you.');
    expect(text(t, t.state, 'arch', 'hero-1', ['hall'])).toContain(
      'The way back to the Great Hall is right beside you.',
    );
  });
});
