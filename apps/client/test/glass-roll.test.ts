import { cosmeticRandom, initPhysics, resultFace, visualOrientation } from '@btb/dice';
import type { CombatDice, GameEvent } from '@btb/protocol';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { GlassRoll, fitsGlass } from '../src/app/glass-roll';
import { planThrow } from '../src/dice/throw';

const roll: CombatDice = {
  initiatedBy: 'player',
  method: 'virtual',
  rawDice: [
    { sides: 20, value: 7 },
    { sides: 20, value: 17 },
  ],
  kept: [7],
  modifierTotal: 5,
  total: 12,
};
const event = (type: GameEvent['type'], dice = roll, causedBy = 'ours') =>
  ({ type, causedBy, payload: type === 'DamageDealt' ? { dice } : dice }) as GameEvent;
const update = (...events: GameEvent[]) => ({ snapshot: false, events });
const sync = { snapshot: true, events: [] };
const animation = () => ({ draw: vi.fn(() => true), dispose: vi.fn() });

describe('the desktop glass watches only one committed command', () => {
  it.each(['CheckRolled', 'AttackRolled', 'InitiativeRolled', 'DamageDealt'] as const)(
    'presents %s once even in a batch with another roll or a repeated update',
    async (type) => {
      const throwView = animation();
      const prepare = vi.fn(() => Promise.resolve(throwView));
      const glass = new GlassRoll(prepare);
      const result = update(event(type));
      glass.receive(result);
      glass.expect('ours');
      glass.receive(
        update(
          event(type, roll, 'different'),
          event(type, { ...roll, method: 'manual' }),
          event(type, { ...roll, initiatedBy: 'system' }),
        ),
      );
      expect(prepare).not.toHaveBeenCalled();
      glass.receive(result);
      glass.receive(result);
      await Promise.resolve();
      expect(prepare).toHaveBeenCalledExactlyOnceWith(roll);
      expect(glass.active).toBe(true);
      glass.draw(0.05);
      glass.skip();
      glass.skip();
      glass.receive(result);
      glass.draw(0.05);
      expect(throwView.draw).toHaveBeenCalledTimes(1);
      expect(throwView.dispose).toHaveBeenCalledTimes(1);
      expect(glass.active).toBe(false);
      expect(prepare).toHaveBeenCalledTimes(1);
    },
  );

  it('discards a pending command and an in-flight load on resync, without losing a newer throw', async () => {
    const stale = animation(),
      next = animation();
    const prepare = vi.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(next);
    const glass = new GlassRoll(prepare);
    const committed = update(event('AttackRolled'));
    glass.expect('ours');
    glass.receive(sync);
    glass.receive(committed);
    expect(prepare).not.toHaveBeenCalled();
    glass.expect('ours');
    glass.receive(committed);
    glass.receive(sync);
    glass.expect('next');
    glass.receive(update(event('DamageDealt', roll, 'next')));
    await Promise.resolve();
    glass.draw(0.02);
    expect(stale.dispose).toHaveBeenCalledOnce();
    expect(stale.draw).not.toHaveBeenCalled();
    expect(next.draw).toHaveBeenCalledOnce();
    glass.receive(sync);
    expect(next.dispose).toHaveBeenCalledOnce();
    expect(glass.active).toBe(false);
  });

  it('does not retry an unavailable animation or replay one that finished', async () => {
    const view = animation();
    view.draw.mockReturnValue(false);
    const prepare = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(view);
    const glass = new GlassRoll(prepare);
    for (const id of ['ours', 'next']) {
      const result = update(event('CheckRolled', roll, id));
      glass.expect(id);
      glass.receive(result);
      await Promise.resolve();
      glass.draw(0.01);
      glass.receive(result);
      expect(glass.active).toBe(false);
    }
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(view.dispose).toHaveBeenCalledOnce();
  });
});

describe('the visible tabletop faces', () => {
  beforeAll(async () => initPhysics());
  it('fits a maximum of four physical dice and never truncates a percentile pair', () => {
    expect(fitsGlass([20, 20, 100])).toBe(true);
    expect(fitsGlass([20, 20, 100, 4])).toBe(false);
    expect(fitsGlass([])).toBe(false);
  });
  it('uses committed faces for advantage, disadvantage, ties and 100', () => {
    const faces = (result: CombatDice) =>
      planThrow(result, cosmeticRandom(2026)).map((die) => ({
        value: resultFace(
          die.shape,
          visualOrientation(die.trajectory.finalOrientation(), die.symmetry),
        ).label,
        kept: die.kept,
        tie: die.tie,
      }));
    expect(faces(roll)).toEqual([
      { value: 7, kept: true, tie: false },
      { value: 17, kept: false, tie: false },
    ]);
    expect(faces({ ...roll, kept: [17] })).toEqual([
      { value: 7, kept: false, tie: false },
      { value: 17, kept: true, tie: false },
    ]);
    expect(faces({ ...roll, rawDice: [roll.rawDice[0]!, roll.rawDice[0]!] })).toEqual(
      Array(2).fill({ value: 7, kept: true, tie: true }),
    );
    expect(faces({ ...roll, rawDice: [{ sides: 100, value: 100 }], kept: [100] })).toEqual(
      Array(2).fill({ value: 0, kept: false, tie: false }),
    );
  });
});
