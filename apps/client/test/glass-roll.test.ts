import { METERS_PER_CELL as CELL } from '@btb/core';
import { PerfMonitor } from '@btb/rendering';
import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { MINIATURE_SCALE } from '../src/dice/floor';
import { fitsGlass, physicalDice, throwOffer } from '../src/dice/surfaces';
import { cosmeticRandom, initPhysics, resultFace, visualOrientation } from '@btb/dice';
import type { CombatDice, GameEvent, PlayerView } from '@btb/protocol';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { diceWorkSample, GlassRoll, type DisplayDice } from '../src/app/glass-roll';
import {
  planThrow,
  cupRelease,
  planInFrames,
  planThrowSteps,
  readoutGrid,
  renderDicePass,
} from '../src/dice/throw';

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

it.each([true, false])(
  'includes the final dice pass in just its own frame, glass %s (#691)',
  (onGlass) => {
    const main = new Scene(),
      overlay = new Scene(),
      camera = new PerspectiveCamera();
    const counters = { calls: 0, triangles: 0 };
    const depth = vi.fn();
    const renderer = {
      xr: { isPresenting: false },
      autoClear: true,
      clearDepth: depth,
      info: { autoReset: true, render: counters, memory: { geometries: 3, textures: 1 } },
      render(scene: Scene) {
        if (this.info.autoReset) {
          counters.calls = 0;
          counters.triangles = 0;
        }
        expect(this.autoClear).toBe(scene === main);
        counters.calls += scene === main ? 4 : 2;
        counters.triangles += scene === main ? 140 : 60;
      },
    };
    const webgl = renderer as unknown as WebGLRenderer;
    const perf = new PerfMonitor(10);
    const draw = (t: number, dice: boolean) => {
      perf.beginFrame(t);
      webgl.render(main, camera);
      if (dice) renderDicePass(webgl, overlay, camera, onGlass);
      perf.endFrame(t + 2, webgl);
      expect(renderer.autoClear).toBe(true);
      expect(renderer.info.autoReset).toBe(true);
    };
    draw(0, false);
    draw(10, true);
    expect(perf.snapshot).toMatchObject({ drawCalls: 6, triangles: 200 });
    draw(20, true);
    expect(perf.snapshot).toMatchObject({ drawCalls: 6, triangles: 200 });
    expect(depth).toHaveBeenCalledTimes(onGlass ? 2 : 0);
    draw(30, false);
    expect(perf.snapshot).toMatchObject({ drawCalls: 4, triangles: 140 });
  },
);

it.each([true, false])(
  'restores caller flags on a failed dice pass, auto reset %s (#691)',
  (autoReset) => {
    const renderer = {
      autoClear: !autoReset,
      info: { autoReset },
      clearDepth: vi.fn(),
      render: () => {
        throw new Error('Render interrupted');
      },
    } as unknown as WebGLRenderer;
    expect(() => renderDicePass(renderer, new Scene(), new PerspectiveCamera(), true)).toThrow(
      'Render interrupted',
    );
    expect(renderer.info.autoReset).toBe(autoReset);
    expect(renderer.autoClear).toBe(!autoReset);
  },
);

describe('interruptible desktop dice planning (#537)', () => {
  beforeAll(async () => initPhysics());
  function clock(tick = 5) {
    let id = 0,
      elapsed = 0;
    const callbacks = new Map<number, () => void>();
    return {
      now: () => (elapsed += tick),
      request(cb: () => void) {
        callbacks.set(++id, cb);
        return id;
      },
      cancel(key: number) {
        callbacks.delete(key);
      },
      next() {
        const pair = callbacks.entries().next();
        if (pair.done) return false;
        callbacks.delete(pair.value[0]);
        pair.value[1]();
        return true;
      },
      count: () => id,
    };
  }
  it.each([0, 5])(
    'preserves the trajectories, ordered faces and kept die with %i ms clock ticks',
    async (tick) => {
      const frames = clock(tick);
      const pending = planInFrames(
        planThrowSteps(roll, cosmeticRandom(807)),
        new AbortController().signal,
        frames,
      );
      while (frames.next()) expect(frames.count()).toBeLessThan(10000);
      expect(frames.count() > 0).toBe(tick > 0);
      const view = (plan: ReturnType<typeof planThrow>) =>
        plan.map((d) => ({
          kept: d.kept,
          target: d.target,
          symmetry: d.symmetry,
          poses: Array.from({ length: d.trajectory.frames }, (_, i) => d.trajectory.pose(i)),
        }));
      expect(view(await pending)).toEqual(view(planThrow(roll, cosmeticRandom(807))));
    },
  );
  it('measures the planning slices without including waits between frames (#693)', async () => {
    let now = 10;
    const frames = clock();
    const work = { bodies: 0, peak: 0, ms: 0 };
    function* steps() {
      now += 2;
      yield;
      now += 3;
      yield;
      now += 1;
      return [1];
    }
    const pending = planInFrames(
      steps(),
      new AbortController().signal,
      { ...frames, now: () => now },
      work,
    );
    expect(work.ms).toBe(5);
    now += 1000;
    expect(frames.next()).toBe(true);
    expect(await pending).toEqual([1]);
    expect(work.ms).toBe(6);
    expect(frames.count()).toBe(1);
  });

  it.each([true, false])(
    'counts percentile bodies and clears them on cancellation or playback, cancel %s (#693)',
    async (cancel) => {
      const frames = clock();
      const work = { bodies: 0, peak: 0, ms: 0 };
      const request = new AbortController();
      const dice = {
        ...roll,
        rawDice: [{ sides: 100 as const, value: 43 }],
        kept: [43],
        total: 48,
      };
      expect(diceWorkSample(work, false)).toBeNull();
      expect(diceWorkSample(undefined, true)).toBeNull();
      const pending = planInFrames(
        planThrowSteps(dice, cosmeticRandom(807), undefined, undefined, work),
        request.signal,
        frames,
        work,
      );
      const first = diceWorkSample(work, false);
      expect(first).toEqual({ bodies: 2, peak: 2, ms: 5 });
      if (cancel) {
        request.abort();
        await expect(pending).rejects.toThrow('canceled');
        expect(frames.next()).toBe(false);
      } else {
        while (frames.next()) expect(frames.count()).toBeLessThan(10000);
        const plan = await pending;
        expect(plan.map((die) => die.target)).toEqual(
          planThrow(dice, cosmeticRandom(807)).map((die) => die.target),
        );
        expect(diceWorkSample(work, true)).toEqual({
          bodies: 0,
          peak: 2,
          ms: (frames.count() + 1) * 5,
        });
      }
      expect(work.bodies).toBe(0);
      expect(diceWorkSample(work, false)).toBeNull();
      expect(first?.bodies).toBe(2);
    },
  );

  it('rejects a broken planner and releases its frame callback', async () => {
    const frames = clock();
    const failed = new Error('Could not plan this throw');
    const step = vi.fn<() => number>().mockImplementation(() => {
      throw failed;
    });
    function* broken() {
      yield;
      return [step()];
    }
    const pending = planInFrames(broken(), new AbortController().signal, frames);
    expect(frames.next()).toBe(true);
    await expect(pending).rejects.toBe(failed);
    expect(frames.next()).toBe(false);
  });
  it.each(['skip', 'sync', 'view', 'replace'])(
    'closes the suspended generator immediately on %s',
    async (reason) => {
      const frames = clock(),
        finished = vi.fn(),
        seen = vi.fn();
      function* steps() {
        try {
          yield;
          seen();
          return [1];
        } finally {
          finished();
        }
      }
      const ready = animation();
      const glass: GlassRoll = new GlassRoll(async (_, signal) => {
        const work = glass.measureThrow();
        work.peak = work.bodies = 2;
        await planInFrames(steps(), signal, frames, work);
        work.bodies = 0;
        return ready;
      });
      glass.expect('ours');
      glass.receive(update(event('AttackRolled')));
      expect(glass.measurement).toEqual({ bodies: 2, peak: 2, ms: 5 });
      expect(frames.count()).toBe(1);
      expect(finished).not.toHaveBeenCalled();
      if (reason === 'skip') glass.skip();
      if (reason === 'sync') glass.receive(sync);
      if (reason === 'view') glass.changePerspective();
      if (reason === 'replace') glass.expect('next');
      expect(glass.measurement).toBeNull();
      expect(finished).toHaveBeenCalledOnce();
      expect(seen).not.toHaveBeenCalled();
      expect(frames.next()).toBe(false);
      if (reason !== 'replace') glass.expect('next');
      glass.receive(update(event('AttackRolled', roll, 'next')));
      expect(frames.next()).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
      expect(seen).toHaveBeenCalledOnce();
      expect(finished).toHaveBeenCalledTimes(2);
      expect(glass.active).toBe(true);
      expect(glass.measurement).toEqual({ bodies: 0, peak: 2, ms: 10 });
      if (reason === 'view') {
        glass.clearMeasurement();
        expect(glass.measurement).toBeNull();
        expect(glass.active).toBe(true);
      }
      ready.draw.mockReturnValueOnce(false);
      glass.draw(0.1);
      expect(glass.measurement).toBeNull();
      expect(ready.dispose).toHaveBeenCalledOnce();
    },
  );
});

describe('the desktop glass watches only one committed command', () => {
  it.each([
    'CheckRolled',
    'AttackRolled',
    'InitiativeRolled',
    'DamageDealt',
    'CombatHealing',
  ] as const)(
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
      expect(prepare).toHaveBeenCalledExactlyOnceWith(roll, expect.any(AbortSignal), undefined);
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

  it('keeps a private copy of motion for its own command and drops it on a view change', () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    const samples = [{ x: 0.08, z: 0, t: 1 }];
    glass.expect('ours', samples);
    samples[0]!.x = 5;
    glass.receive(update(event('CheckRolled', roll, 'other')));
    expect(prepare).not.toHaveBeenCalled();
    glass.receive(update(event('CheckRolled')));
    expect(prepare).toHaveBeenCalledExactlyOnceWith(roll, expect.any(AbortSignal), [
      { x: 0.08, z: 0, t: 1 },
    ]);
    glass.expect('next', samples);
    glass.changePerspective();
    glass.receive(update(event('AttackRolled', roll, 'next')));
    expect(prepare).toHaveBeenLastCalledWith(roll, expect.any(AbortSignal), undefined);
  });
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

describe('optional shared playback at the table', () => {
  const view = {
    seq: 12,
    you: { playerId: 'me' },
    creatures: [
      { entityId: 'hero', controlledBy: 'friend' },
      { entityId: 'mine', controlledBy: 'me' },
      { entityId: 'rat', controlledBy: null },
    ],
  } as unknown as PlayerView;
  function publicRoll(seq: number, actor = 'hero', dice = roll) {
    return {
      type: 'InitiativeRolled',
      watchableRoll: true,
      seq,
      payload: { ...dice, creatureId: actor, encounterId: 'fight' },
    } as GameEvent;
  }
  const live = (...events: GameEvent[]) => ({ ...update(...events), view });
  it('shows the committed Tactical Mind face separately on glass and floor without another roll (#597)', async () => {
    await initPhysics();
    const check = { ...roll, tacticalMindDie: 7, modifierTotal: 12, total: 19, actorId: 'hero' };
    const original = JSON.stringify(check);
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.expect('ours');
    glass.receive(update(event('CheckRolled', check)));
    expect(prepare).toHaveBeenCalledTimes(1);
    const shown = prepare.mock.calls[0]![0] as DisplayDice;
    expect(shown).toMatchObject({ kept: [7, 7], modifierTotal: 5, total: 19, mindIndex: 2 });
    for (const floor of [undefined, { x: 0, z: 0, side: 4 * CELL }]) {
      const plan = planThrow(shown, cosmeticRandom(138), floor);
      expect(plan.map((d) => d.kept)).toEqual([true, false, false]);
      expect(plan[2]?.caption).toBe('MIND d10');
      expect(
        plan.map(
          (d) =>
            resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
              .label,
        ),
      ).toEqual([7, 17, 7]);
    }
    expect(JSON.stringify(check)).toBe(original);
    const observer = new GlassRoll(prepare);
    const watch = { type: 'CheckRolled', seq: 15, payload: check } as GameEvent;
    observer.receive(live(watch), true);
    expect(prepare).toHaveBeenCalledTimes(1);
    observer.receive(live({ ...watch, seq: 16, watchableRoll: true }), true);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare.mock.calls[1]![0]).toEqual(shown);
  });
  it('never inserts a Tactical Mind die on a check without the committed bonus (#597)', () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.expect('ours');
    glass.receive(update(event('CheckRolled', roll)));
    expect(prepare).toHaveBeenCalledExactlyOnceWith(roll, expect.any(AbortSignal), undefined);
  });

  it('uses only opted-in fresh virtual recovery rolls and attributes Medicine to the rescuer (#752)', async () => {
    const healing: CombatDice = {
      ...roll,
      rawDice: [{ sides: 10, value: 7 }],
      kept: [7],
      modifierTotal: 2,
      total: 9,
    };
    const hit = (seq: number, actor = 'hero', dice = healing): GameEvent => ({
      seq,
      type: 'RecoveryChanged',
      watchableRoll: true,
      payload: { action: 'spend', characterId: actor, label: 'spends 1d10', dice },
    });
    const survival = (seq: number, patient: string, helper?: string, dice = roll): GameEvent => ({
      seq,
      type: 'SurvivalResolved',
      watchableRoll: true,
      payload: {
        characterId: patient,
        label: helper ? 'First aid · Medicine' : 'Death save',
        result: { status: 'dying', successes: 1, failures: 0 },
        roll: helper ? { kind: 'medicine', rescuerId: helper, dice } : { kind: 'death-save', dice },
      },
    });
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.receive({ ...sync, view }, true);
    glass.receive(live(hit(12)), true);
    glass.receive(live(hit(13)), false);
    glass.receive(live(hit(13)), true);
    glass.receive(
      live(
        hit(14, 'away'),
        hit(15, 'mine'),
        hit(16, 'hero', { ...healing, method: 'manual' }),
        survival(17, 'hero', 'mine'),
        survival(18, 'mine', 'away'),
        survival(19, 'away', 'hero'),
        survival(20, 'hero', undefined, { ...roll, initiatedBy: 'system' }),
        { ...hit(21), watchableRoll: undefined },
        { ...survival(22, 'hero'), causedBy: 'ours' },
        {
          seq: 23,
          type: 'RecoveryChanged',
          watchableRoll: true,
          payload: { characterId: 'hero', action: 'finish', label: 'finishes a Short Rest' },
        },
        {
          seq: 24,
          type: 'SurvivalResolved',
          watchableRoll: true,
          payload: {
            characterId: 'hero',
            label: 'First aid · Healer’s Kit',
            result: { status: 'stable', hours: 1 },
          },
        },
      ),
      true,
    );
    expect(prepare).not.toHaveBeenCalled();
    glass.receive(live(hit(25), survival(26, 'hero')), true);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(healing, expect.any(AbortSignal), undefined);
    await Promise.resolve();
    glass.receive(live(survival(27, 'mine', 'hero')), true);
    glass.skip();
    glass.receive(live(survival(27, 'mine', 'hero')), true);
    expect(prepare).toHaveBeenCalledTimes(1);
    glass.receive(live(survival(28, 'mine', 'hero')), true);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare).toHaveBeenLastCalledWith(roll, expect.any(AbortSignal), undefined);
    glass.skip();
    glass.receive(live(survival(29, 'hero')), true);
    expect(prepare).toHaveBeenCalledTimes(3);
    glass.skip();
    glass.expect('ours');
    glass.receive(live(hit(30), event('CheckRolled')), true);
    expect(prepare).toHaveBeenCalledTimes(4);
    expect(prepare).toHaveBeenLastCalledWith(roll, expect.any(AbortSignal), undefined);
    glass.skip();
  });

  it('offers a fresh public result once and forgets skipped or busy ones', async () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.receive({ ...sync, view }, true);
    glass.receive(live(publicRoll(12)), true);
    glass.receive(live(publicRoll(13)));
    glass.receive(live(publicRoll(13)), true);
    expect(prepare).not.toHaveBeenCalled();
    const first = publicRoll(14);
    glass.receive(live(first, publicRoll(15)), true);
    glass.receive(live(publicRoll(16)), true);
    await Promise.resolve();
    expect(glass.active).toBe(true);
    glass.receive(live(publicRoll(17)), true);
    glass.skip();
    glass.receive(live(first, publicRoll(15), publicRoll(16), publicRoll(17)), true);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(
      first.payload,
      expect.any(AbortSignal),
      undefined,
    );
  });
  it('ignores private, off-board, own, automated, manual and oversized rolls', () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.receive(
      live(
        { ...publicRoll(1), watchableRoll: undefined },
        publicRoll(2, 'away'),
        publicRoll(3, 'mine'),
        publicRoll(4, 'rat'),
        publicRoll(5, 'hero', { ...roll, initiatedBy: 'system' }),
        publicRoll(6, 'hero', { ...roll, method: 'manual' }),
        publicRoll(7, 'hero', {
          ...roll,
          rawDice: Array.from({ length: 9 }, () => roll.rawDice[0]!),
        }),
        { ...publicRoll(8), causedBy: 'mine' },
      ),
      true,
    );
    expect(prepare).not.toHaveBeenCalled();
  });
  it('offers all eight dice from a public roll once to an opted-in observer', () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    const dice: CombatDice = {
      ...roll,
      rawDice: Array.from({ length: 8 }, () => ({ sides: 6, value: 2 })),
      kept: Array(8).fill(2) as number[],
      modifierTotal: 0,
      total: 16,
    };
    const entry = publicRoll(19, 'hero', dice);
    glass.receive(live(entry), true);
    glass.receive(live(entry), true);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(
      entry.payload,
      expect.any(AbortSignal),
      undefined,
    );
    glass.skip();
  });
  it('keeps a local command ahead of a public roll in the same update', () => {
    const prepare = vi.fn().mockResolvedValue(animation());
    const glass = new GlassRoll(prepare);
    glass.expect('ours');
    glass.receive(live(publicRoll(10), event('CheckRolled')), true);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(roll, expect.any(AbortSignal), undefined);
  });
});
it('offers an accurate alternative without inspecting or naming floor obstacles (#800)', () => {
  const pair = [20, 20, 100] as const;
  expect(throwOffer([], true, true, 0)).toEqual({ available: false });
  expect(throwOffer(pair, false, true, 0)).toEqual({ available: false });
  expect(throwOffer(pair, true, false, 0)).toEqual({ available: true });
  expect(throwOffer(pair, true, true, 4)).toEqual({ available: true });
  for (const clear of [0, 3]) {
    expect(throwOffer(pair, true, true, clear)).toEqual({
      available: false,
      hint: 'Face clear floor to throw here, or press F to return to the table.',
    });
  }
  const bonus = [...pair, 10] as const;
  expect(throwOffer(bonus, true, true, 5)).toEqual({
    available: false,
    hint: 'This roll needs 5 dice. The floor fits 4. Press F to throw on the table.',
  });
  expect(throwOffer(bonus, true, false, 0).available).toBe(true);
  const eight = [100, 100, 100, 100] as const;
  expect(throwOffer(eight, true, false, 0).available).toBe(true);
  for (const floor of [true, false]) {
    expect(throwOffer([...eight, 6], true, floor, 0)).toEqual({
      available: false,
      hint: 'This roll needs 9 dice. The table fits 8. Roll instantly or enter your own dice.',
    });
    expect(throwOffer([...eight, 6], false, floor, 0)).toEqual({ available: false });
  }
});

describe('the visible tabletop faces', () => {
  beforeAll(async () => initPhysics());
  it('fits up to eight physical dice and never truncates a percentile pair', () => {
    expect(fitsGlass([20, 20, 100, 4])).toBe(true);
    expect(fitsGlass([100, 100, 100, 100])).toBe(true);
    expect(fitsGlass([100, 100, 100, 20, 100])).toBe(false);
    expect(fitsGlass([])).toBe(false);
    for (let count = 1; count <= 8; count++) {
      const grid = readoutGrid(count);
      expect(grid.columns).toBeLessThanOrEqual(4);
      expect(grid.rows).toBe(count <= 4 ? 1 : 2);
      expect(grid.rows * grid.columns).toBeGreaterThanOrEqual(count);
      // Farthest corner of the readout at either 140 mm placement.
      const z = 0.14 + grid.height / 2;
      expect(z).toBeLessThan(0.2);
      expect((z + grid.width / 2) / Math.SQRT2).toBeLessThan(0.2);
    }
  });
  it.each(['click', 'flick', 'drop'])(
    'shows all eight original faces for a %s and keeps the complete second set (#538)',
    (how) => {
      const values = [2, 2, 3, 1, 2, 6, 3, 5];
      const dice: CombatDice = {
        ...roll,
        rawDice: values.map((value) => ({ sides: 6, value })),
        savageSetSize: 4,
        kept: values.slice(4),
        total: 21,
      };
      const edge = { x: 0.35, z: -0.35, t: 0.04 };
      const gesture =
        how === 'click'
          ? undefined
          : how === 'drop'
            ? [edge, { ...edge, t: 0.6 }]
            : [{ x: 0, z: 0, t: 0 }, edge];
      const plan = planThrow(dice, cosmeticRandom(2027), undefined, gesture);
      expect(plan.map((d) => d.caption)).toEqual([
        'SET A',
        'SET A',
        'SET A',
        'SET A',
        'B KEPT',
        'B KEPT',
        'B KEPT',
        'B KEPT',
      ]);
      expect(
        plan.map(
          (d) =>
            resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
              .label,
        ),
      ).toEqual(values);
      for (const d of plan) {
        const { x, z } = d.trajectory.pose(0).position;
        expect(
          Math.max(Math.abs(x), Math.abs(z), (Math.abs(x) + Math.abs(z)) / Math.SQRT2) +
            d.shape.circumradius,
        ).toBeLessThan(0.2);
      }
      expect(() => planThrow(dice, cosmeticRandom(2), { x: 0, z: 0, side: 4 * CELL })).toThrow(
        'Dice group too large',
      );
    },
  );
  it('keeps a full eight-die spell together without adding weapon labels or a kept result', () => {
    const values = [1, 2, 3, 4, 5, 6, 2, 3];
    const spell: CombatDice = {
      ...roll,
      modifierTotal: 0,
      total: 26,
      kept: values,
      rawDice: values.map((value) => ({ sides: 6, value })),
    };
    const plan = planThrow(spell, cosmeticRandom(527));
    expect(plan.every((d) => !d.kept && !d.set)).toBe(true);
    expect(
      plan.map(
        (d) =>
          resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry)).label,
      ),
    ).toEqual(values);
    expect(() =>
      planThrow({ ...spell, rawDice: [...spell.rawDice, spell.rawDice[0]!] }, cosmeticRandom(2)),
    ).toThrow('Dice group too large');
  });
  it('shows the original healing die even when the target only recovers part of the roll', async () => {
    const result: CombatDice = {
      method: 'virtual',
      initiatedBy: 'player',
      rawDice: [{ sides: 10, value: 9 }],
      kept: [9],
      modifierTotal: 2,
      total: 11,
    };
    const healing = {
      ...event('CombatHealing', result),
      payload: {
        ...result,
        encounterId: 'encounter',
        creatureId: 'hero',
        targetId: 'hero',
        amount: 6,
        hitPointsLost: 0,
      },
    } as GameEvent;
    const shown: number[] = [];
    const glass = new GlassRoll((dice) => {
      for (const die of planThrow(dice, cosmeticRandom(2026))) {
        shown.push(
          resultFace(die.shape, visualOrientation(die.trajectory.finalOrientation(), die.symmetry))
            .label,
        );
      }
      return Promise.resolve(animation());
    });
    glass.expect('ours');
    glass.changePerspective();
    glass.receive(update(healing));
    await Promise.resolve();
    expect(shown).toEqual([9]);
    glass.receive(sync);
    glass.receive(update(healing));
    expect(shown).toEqual([9]);
    expect(glass.active).toBe(false);
  });

  it.each([false, true])(
    'keeps the complete weapon set on the correct dice, floor %s (#381)',
    (onFloor) => {
      const floor = onFloor ? { x: 0, z: 0, side: 4 * CELL - 0.2 } : undefined;
      for (const [values, kept, selected] of [
        [[5, 1, 5, 4], [5, 4], 'B'],
        [[6, 2, 6, 1], [6, 2], 'A'],
        [[2, 5, 4, 3], [2, 5], 'A'],
        [[6, 6, 6, 6], [6, 6], 'A'],
      ] as const) {
        const dice: CombatDice = {
          ...roll,
          rawDice: values.map((value) => ({ sides: 6, value })),
          kept: [...kept],
          savageSetSize: 2,
          total: kept[0] + kept[1] + 5,
        };
        const original = JSON.stringify(dice);
        const plan = planThrow(dice, cosmeticRandom(124), floor);
        expect(plan.map((d) => d.set)).toEqual(['A', 'A', 'B', 'B']);
        expect(plan.map((d) => d.kept)).toEqual([
          selected === 'A',
          selected === 'A',
          selected === 'B',
          selected === 'B',
        ]);
        expect(plan.map((d) => d.caption)).toEqual(
          selected === 'A'
            ? ['A KEPT', 'A KEPT', 'SET B', 'SET B']
            : ['SET A', 'SET A', 'B KEPT', 'B KEPT'],
        );
        expect(
          plan.map(
            (d) =>
              resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
                .label,
          ),
        ).toEqual(values);
        expect(JSON.stringify(dice)).toBe(original);
      }
    },
  );
  it('leaves additional dice outside the choice and never guesses a missing set', () => {
    const dice: CombatDice = {
      ...roll,
      savageSetSize: 1,
      rawDice: [2, 4, 4].map((value) => ({ sides: 6, value })),
      kept: [4, 4],
      total: 13,
    };
    const plan = planThrow(dice, cosmeticRandom(123));
    expect(plan.map((d) => [d.set, d.kept])).toEqual([
      ['A', false],
      ['B', true],
      [undefined, false],
    ]);
    expect(
      planThrow({ ...dice, kept: [3, 4] }, cosmeticRandom(123)).every((d) => !d.kept && !d.set),
    ).toBe(true);
    expect(
      planThrow({ ...dice, kept: [4, 3] }, cosmeticRandom(123)).every((d) => !d.kept && !d.set),
    ).toBe(true);
  });
  it('keeps the positive d4 separate from the Bane penalty on glass and floor (#623)', () => {
    const dice: CombatDice = {
      ...roll,
      bane: true,
      rawDice: [
        { sides: 20, value: 10 },
        { sides: 20, value: 12 },
        { sides: 4, value: 3 },
        { sides: 4, value: 3 },
      ],
      kept: [12, 3, 3],
      total: 12 + roll.modifierTotal,
    };
    for (const floor of [undefined, { x: 0, z: 0, side: 4 * CELL }]) {
      const plan = planThrow(dice, cosmeticRandom(117), floor);
      expect(plan[2]?.caption).toBe('BONUS ' + plan[2]!.shape.name);
      expect(plan[3]?.caption).toBe('BANE −d4');
      expect(plan.map((d) => d.target)).toEqual([10, 12, 3, 3]);
    }
  });
  it('uses the gesture to shape a drop or bounded flick and lands both committed faces', () => {
    const flick = [
      { t: 0, x: 0, z: 0 },
      { t: 0.02, x: 0.06, z: -0.06 },
      { t: 0.04, x: 0.24, z: -0.24 },
    ];
    const drop = [...flick, { t: 0.6, x: 0.02, z: 0.01 }];
    const fast = cupRelease(flick, cosmeticRandom(97));
    const soft = cupRelease(drop, cosmeticRandom(97));
    expect(fast.speed).toBe(1.6);
    expect(fast.params.linearVelocity.x).toBeGreaterThan(0);
    expect(fast.params.linearVelocity.z).toBeLessThan(0);
    expect(fast.params.position.x - fast.params.position.z).toBeLessThan(0.192);
    expect(soft.gentle).toBe(true);
    for (const [samples, expected] of [
      [flick, fast],
      [drop, soft],
    ] as const) {
      const plan = planThrow(roll, cosmeticRandom(2026), undefined, samples);
      const center =
        plan.reduce((sum, d) => sum + d.trajectory.sample(0).position.x, 0) / plan.length;
      expect(center).toBeCloseTo(expected.params.position.x, 3);
      expect(
        plan.map(
          (d) =>
            resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
              .label,
        ),
      ).toEqual([7, 17]);
      expect(plan.map((d) => d.kept)).toEqual([true, false]);
    }
  });
  it.each([
    [3, 14, 14, 3],
    [3, 14, 3, 3],
    [3, 3, 3, 3],
  ] as const)(
    'marks only the selected d20 in %i, %i keeping %i plus a d4 of %i (#595)',
    (a, b, keep, bonus) => {
      const dice: CombatDice = {
        ...roll,
        rawDice: [
          { sides: 20, value: a },
          { sides: 20, value: b },
          { sides: 4, value: bonus },
        ],
        kept: [keep, bonus],
        total: roll.modifierTotal + keep + bonus,
      };
      for (const floor of [undefined, { x: 0, z: 0, side: 4 * CELL }]) {
        const plan = planThrow(dice, cosmeticRandom(117), floor);
        expect(plan.map((d) => d.kept)).toEqual([a === keep, b === keep, false]);
        expect(plan.map((d) => d.tie)).toEqual([a === b, a === b, false]);
        expect(plan[2]!.caption).toBe('BONUS ' + plan[2]!.shape.name);
        expect(plan[0]!.caption).toBe(a === b ? 'TIE' : a === keep ? 'KEPT' : plan[0]!.shape.name);
        expect(
          plan.map(
            (d) =>
              resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
                .label,
          ),
        ).toEqual([a, b, bonus]);
      }
    },
  );
  it('leaves ordinary or inconsistent pools unmarked (#595)', () => {
    for (const kept of [
      [7, 17, 2],
      [7, 3],
      [4, 2],
    ]) {
      const plan = planThrow(
        { ...roll, rawDice: [...roll.rawDice, { sides: 4, value: 2 }], kept },
        cosmeticRandom(122),
      );
      expect(plan.every((d) => !d.kept && !d.tie && d.caption === d.shape.name)).toBe(true);
    }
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
describe('first-person throws use the same committed request', () => {
  beforeAll(async () => initPhysics());

  it('keeps a pending command while switching cameras, skips once in flight and never replays', async () => {
    const active = animation();
    const prepare = vi.fn().mockResolvedValue(active);
    const glass = new GlassRoll(prepare);
    glass.expect('ours');
    glass.changePerspective();
    const result = update(event('InitiativeRolled'));
    glass.receive(result);
    await Promise.resolve();
    glass.draw(0.1);
    expect(active.draw).toHaveBeenCalledOnce();
    glass.changePerspective();
    glass.receive(result);
    glass.receive(sync);
    glass.draw(1);
    expect(active.dispose).toHaveBeenCalledOnce();
    expect(active.draw).toHaveBeenCalledOnce();
    expect(prepare).toHaveBeenCalledExactlyOnceWith(roll, expect.any(AbortSignal), undefined);
  });
  it('disposes a stale load and stops presenting when the surface is revoked', async () => {
    const stale = animation(),
      next = { ...animation(), valid: vi.fn(() => true) };
    const glass = new GlassRoll(vi.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(next));
    glass.expect('ours');
    glass.receive(update(event('CheckRolled')));
    glass.changePerspective();
    await Promise.resolve();
    expect(stale.dispose).toHaveBeenCalledOnce();
    glass.expect('new');
    glass.receive(update(event('CheckRolled', roll, 'new')));
    await Promise.resolve();
    expect(glass.active).toBe(true);
    next.valid.mockReturnValue(false);
    expect(glass.camera).toBeUndefined();
    expect(glass.active).toBe(false);
    expect(next.dispose).toHaveBeenCalledOnce();
  });
  it('keeps human dice inside the available floor and preserves committed faces including percentile pairs', () => {
    const groups: CombatDice['rawDice'][] = [
      [{ sides: 20, value: 7 }],
      roll.rawDice,
      [{ sides: 100, value: 100 }],
      [
        { sides: 6, value: 5 },
        { sides: 6, value: 1 },
        { sides: 6, value: 3 },
      ],
      [
        { sides: 4, value: 3 },
        { sides: 6, value: 4 },
        { sides: 8, value: 2 },
        { sides: 12, value: 11 },
      ],
    ];
    for (const rawDice of groups) {
      const n = physicalDice(rawDice.map((d) => d.sides));
      const side = (n === 1 ? 2 : n === 4 ? 4 : 3) * CELL - 0.2;
      const dice = planThrow({ ...roll, rawDice }, cosmeticRandom(120 + n), { x: 0, z: 0, side });
      expect(dice.length).toBe(n);
      expect(
        dice.map(
          (d) =>
            resultFace(d.shape, visualOrientation(d.trajectory.finalOrientation(), d.symmetry))
              .label,
        ),
      ).toEqual(rawDice[0]?.sides === 100 ? [0, 0] : rawDice.map((d) => d.value));
      for (const { trajectory, shape } of dice) {
        if (shape.name === 'd20') expect(shape.inradius * 2 * MINIATURE_SCALE).toBeCloseTo(1.2);
        let edge = 0;
        for (let i = 0; i < trajectory.frames; i++) {
          const { x, z } = trajectory.pose(i).position;
          edge = Math.max(edge, Math.abs(x), Math.abs(z));
        }
        expect(edge * MINIATURE_SCALE).toBeLessThan(side / 2);
      }
    }
  });
});
