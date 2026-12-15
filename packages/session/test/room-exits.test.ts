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
    expect(text(t, t.state, 'hall')).toMatch(/the Arch, on the east side\./);
    // hero-1 stands at (1,1): the opening at (4,2)-(5,2) is east of them.
    expect(text(t, t.state, 'hall', 'hero-1')).toMatch(/the Arch, east of you\./);
  });

  it('the same opening reads differently from another spot in the room', () => {
    const t = withIdol();
    t.ok(
      t.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 4, row: 1 } },
      }),
    );
    expect(text(t, t.state, 'hall', 'hero-1')).toMatch(/the Arch, south-east of you\./);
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
    expect(arch).toMatch(/back to the Hall/);
    expect(arch).toMatch(/the Den/);
    expect(arch).not.toMatch(/back to the Den/);
    // Coming the other way, the same arch says the opposite.
    const fromDen = text(t, t.state, 'arch', 'hero-1', ['den']);
    expect(fromDen).toMatch(/back to the Den/);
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
