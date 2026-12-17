import type { RollInput } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import { downTheHatch, takeTheJob } from './route';
import { Steps, table } from './table';

/**
 * The cellar rat fight (engine combat, ADR 0035): two giant rats in the cask cellar, Hilda on the
 * hero's side, survivors flee east once half are down, and the fight sets "cellar-rats" to "fled".
 */
async function inTheCellar() {
  const { t, gm } = table('aldric');
  const s = new Steps(t, gm);
  await takeTheJob(s);
  await downTheHatch(s);
  return s;
}

const d20 = (value: number): RollInput => ({ method: 'manual', dice: [{ sides: 20, value }] });

function rollPending(s: Steps, input: RollInput) {
  const roll = s.state.encounter?.roll;
  if (!roll) throw new Error('No combat roll is pending');
  const result = s.t.player({
    type: 'RollCombat',
    payload: { characterId: roll.creatureId, rollId: roll.rollId, input },
  });
  if (result.outcome !== 'accepted') throw new Error(JSON.stringify(result));
}

function ok(s: Steps, command: Parameters<Steps['t']['player']>[0]) {
  const result = s.t.player(command);
  if (result.outcome !== 'accepted') throw new Error(JSON.stringify(result));
}

describe('The cellar rats fight', () => {
  it('Hilda fights beside the hero; one rat down sends the other east and the rats count as fled', async () => {
    const s = await inTheCellar();
    expect(s.state.encounter).toBeNull();
    s.walk([10, 15]);
    expect(s.state.creatures.hero?.position.z).toBe(17.5 * 600);
    const stepped = await inTheCellar();
    stepped.walk([11, 18], [11, 17]);
    for (const id of ['hero', 'hilda']) {
      expect(s.state.creatures[id]?.position).toEqual(stepped.state.creatures[id]?.position);
    }
    expect(s.state.encounter?.roll).toBeDefined();
    const sides = s.state.encounter?.combatants.map((c) => [c.creatureId, c.side]);
    expect(sides).toEqual(
      expect.arrayContaining([
        ['hero', 'party'],
        ['hilda', 'party'],
        ['cellar-rat-1', 'foes'],
        ['cellar-rat-2', 'foes'],
      ]),
    );
    rollPending(s, d20(15)); // Initiative 15 + 5 = 20: the hero goes first.
    expect(s.state.encounter?.turn?.creatureId).toBe('hero');
    ok(s, {
      type: 'MoveCharacter',
      payload: {
        characterId: 'hero',
        destination: { col: 10, row: 15 },
        turnId: s.state.encounter!.turn!.turnId,
      },
    });
    expect(s.state.encounter?.turn?.movementLeftFeet).toBe(20);
    ok(s, {
      type: 'CombatAttack',
      payload: {
        characterId: 'hero',
        targetId: 'cellar-rat-1',
        attackId: 'shortsword',
        turnId: s.state.encounter!.turn!.turnId,
      },
    });
    rollPending(s, d20(15)); // 15 + 5 hits AC 13.
    rollPending(s, { method: 'manual', dice: [{ sides: 6, value: 6 }] }); // 9 piercing: down.
    expect(s.state.creatures['cellar-rat-1']?.expended?.hitPointsLost).toBe(7);
    expect(s.value('cellar-rats')).toBe('raiding');
    for (let i = 0; i < 6 && s.state.encounter; i += 1) {
      ok(s, {
        type: 'EndTurn',
        payload: { characterId: 'hero', turnId: s.state.encounter.turn!.turnId },
      });
    }
    expect(s.state.encounter).toBeNull();
    expect(s.state.encountersEnded).toEqual([
      { encounterId: 'cellar-rats-fight', outcome: 'foes-fled' },
    ]);
    expect(s.value('cellar-rats')).toBe('fled');
    // Both figures leave once the fight is over: the rat that fled and the one that went down.
    expect(s.state.creatures['cellar-rat-2']).toBeUndefined();
    expect(s.state.creatures['cellar-rat-1']).toBeUndefined();
    s.walk([13, 17], [15, 17], [17, 16]);
    expect(s.state.encounter).toBeNull();
  });
});
