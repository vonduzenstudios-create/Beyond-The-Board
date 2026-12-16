import type { GestureSample } from '@btb/dice';
import { describe, expect, it } from 'vitest';
import {
  type CancelReason,
  type PointerLike,
  PointerThrow,
  type PointerThrowHost,
  type TrayPoint,
} from '../src/dev/dice-lab/pointer-throw';

/** A host that records calls; pixels map to metres at 1 px = 1 mm, die at (100, 100). */
function setup(options: { canPickUp?: boolean } = {}) {
  const calls: string[] = [];
  const released: { samples: readonly GestureSample[]; t: number }[] = [];
  const cancelled: CancelReason[] = [];
  const captured = new Set<number>();
  const pickedUpAt: TrayPoint[] = [];
  const moves: TrayPoint[] = [];
  const host: PointerThrowHost = {
    canPickUp: () => options.canPickUp ?? true,
    hitsDie: (x, y) => Math.hypot(x - 100, y - 100) < 20,
    trayPoint: (x, y): TrayPoint => ({ x: x / 1000, z: y / 1000 }),
    dieAt: () => ({ x: 0.1, z: 0.1 }),
    pickUp: (at) => {
      calls.push('pickUp');
      pickedUpAt.push(at);
    },
    move: (at) => {
      calls.push('move');
      moves.push(at);
    },
    release: (samples, t) => {
      calls.push('release');
      released.push({ samples, t });
    },
    cancel: (reason) => {
      calls.push('cancel');
      cancelled.push(reason);
    },
  };
  const target = {
    setPointerCapture: (id: number) => void captured.add(id),
    releasePointerCapture: (id: number) => void captured.delete(id),
    hasPointerCapture: (id: number) => captured.has(id),
  };
  const throws = new PointerThrow(target, host);
  return { throws, calls, released, cancelled, captured, pickedUpAt, moves };
}

let stopped = 0;
function ev(x: number, y: number, ms: number, pointerId = 1, button = 0): PointerLike {
  return {
    pointerId,
    button,
    clientX: x,
    clientY: y,
    timeStamp: ms,
    preventDefault: () => undefined,
    stopImmediatePropagation: () => void stopped++,
  };
}

describe('mouse pick-up, carry and release', () => {
  it('picks up only when pressing on the die with the main button, and captures the pointer', () => {
    const { throws, calls, captured } = setup();
    expect(throws.pointerDown(ev(300, 300, 0))).toBe(false); // empty space: camera's
    expect(throws.pointerDown(ev(100, 100, 0, 1, 2))).toBe(false); // right button: camera's
    expect(calls).toEqual([]);
    const before = stopped;
    expect(throws.pointerDown(ev(105, 98, 0))).toBe(true);
    expect(stopped).toBe(before + 1); // the camera never sees a grab
    expect(throws.holding).toBe(true);
    expect(captured.has(1)).toBe(true);
    expect(calls).toEqual(['pickUp']);
  });

  it('keeps the grab offset: a still grab off the die centre leaves the die where it rests', () => {
    // Regression (PR 21 review): the pointer's projection was used as the die position, so a
    // still click-and-hold moved the cup about 59 mm away from the die.
    const { throws, released, pickedUpAt, moves } = setup();
    throws.pointerDown(ev(112, 91, 0)); // 12 mm right of and 9 mm above the die's projection
    expect(pickedUpAt).toEqual([{ x: 0.1, z: 0.1 }]);
    throws.pointerMove(ev(112, 91, 30));
    throws.pointerUp(ev(112, 91, 60));
    for (const s of released[0]!.samples) {
      expect(s.x).toBeCloseTo(0.1, 12);
      expect(s.z).toBeCloseTo(0.1, 12);
    }
    expect(moves[0]!.x).toBeCloseTo(0.1, 12);
    expect(moves[0]!.z).toBeCloseTo(0.1, 12);
  });

  it('moves the die by exactly the pointer movement from the grab point', () => {
    const { throws, released } = setup();
    throws.pointerDown(ev(110, 95, 0));
    throws.pointerMove(ev(140, 75, 20));
    throws.pointerUp(ev(150, 70, 40));
    const last = released[0]!.samples.at(-1)!;
    expect(last.x).toBeCloseTo(0.1 + 0.04, 12);
    expect(last.z).toBeCloseTo(0.1 - 0.025, 12);
  });

  it('will not pick up while a roll is being prepared, rolled or checked', () => {
    const { throws, calls } = setup({ canPickUp: false });
    expect(throws.pointerDown(ev(100, 100, 0))).toBe(false);
    expect(calls).toEqual([]);
  });

  it('releases with the carried samples on the main button, then lets go of the capture', () => {
    const { throws, released, captured } = setup();
    throws.pointerDown(ev(100, 100, 1000));
    for (let i = 1; i <= 10; i++) throws.pointerMove(ev(100 + i * 10, 100, 1000 + i * 10));
    throws.pointerUp(ev(200, 100, 1100));
    expect(throws.holding).toBe(false);
    expect(captured.size).toBe(0);
    expect(released).toHaveLength(1);
    const r = released[0]!;
    expect(r.t).toBeCloseTo(1.1, 9);
    expect(r.samples.at(-1)).toEqual({ t: 1.1, x: 0.2, z: 0.1 });
    // 10 px per 10 ms at 1 mm per px: 1 m/s.
    const first = r.samples[1]!;
    const last = r.samples.at(-1)!;
    expect((last.x - first.x) / (last.t - first.t)).toBeCloseTo(1, 6);
  });

  it('ignores other pointers while holding (a second finger or a stray pen)', () => {
    const { throws, calls } = setup();
    throws.pointerDown(ev(100, 100, 0, 1));
    expect(throws.pointerDown(ev(100, 100, 5, 2))).toBe(false);
    throws.pointerMove(ev(500, 500, 6, 2));
    throws.pointerUp(ev(500, 500, 7, 2));
    expect(throws.holding).toBe(true);
    expect(calls).toEqual(['pickUp']);
  });

  it('uses coalesced events and drops out-of-order ones', () => {
    const { throws, released } = setup();
    throws.pointerDown(ev(100, 100, 0));
    const move = ev(130, 100, 30);
    throws.pointerMove({
      ...move,
      getCoalescedEvents: () => [ev(110, 100, 10), ev(105, 100, 5), ev(120, 100, 20), move],
    });
    throws.pointerUp(ev(130, 100, 31));
    expect(released[0]!.samples.map((s) => s.t * 1000)).toEqual([0, 10, 20, 30, 31]);
  });

  it('keeps only recent history during a long carry', () => {
    const { throws, released } = setup();
    throws.pointerDown(ev(100, 100, 0));
    for (let i = 1; i <= 600; i++) throws.pointerMove(ev(100 + (i % 50), 100, i * 10));
    throws.pointerUp(ev(100, 100, 6010));
    const samples = released[0]!.samples;
    expect(samples[0]!.t).toBeGreaterThanOrEqual(6.01 - 0.25 - 1e-9);
  });
});

describe('interrupted gestures put the die down instead of throwing', () => {
  const reasons: [CancelReason, (t: PointerThrow) => void][] = [
    ['pointercancel', (t) => t.pointerCancel(ev(0, 0, 50))],
    ['lost-capture', (t) => t.lostCapture(ev(0, 0, 50))],
    ['blur', (t) => t.cancel('blur')],
    ['escape', (t) => t.cancel('escape')],
    ['hidden', (t) => t.cancel('hidden')],
  ];
  for (const [reason, interrupt] of reasons) {
    it(`cancels on ${reason}`, () => {
      const { throws, calls, cancelled, captured } = setup();
      throws.pointerDown(ev(100, 100, 0));
      throws.pointerMove(ev(150, 100, 20));
      interrupt(throws);
      expect(throws.holding).toBe(false);
      expect(cancelled).toEqual([reason]);
      expect(captured.size).toBe(0);
      // The late pointerup of the interrupted gesture must not throw.
      throws.pointerUp(ev(150, 100, 60));
      expect(calls).toEqual(['pickUp', 'move', 'cancel']);
    });
  }

  it('does nothing when nothing is held', () => {
    const { throws, calls } = setup();
    throws.cancel('blur');
    throws.pointerCancel(ev(0, 0, 0));
    throws.lostCapture(ev(0, 0, 0));
    throws.pointerUp(ev(100, 100, 0));
    expect(calls).toEqual([]);
  });

  it('a capture failure on a vanished pointer still allows the hold to end normally', () => {
    const { throws, released } = setup();
    const t = new PointerThrow(
      {
        setPointerCapture: () => {
          throw new Error('InvalidPointerId');
        },
        releasePointerCapture: () => undefined,
        hasPointerCapture: () => false,
      },
      {
        canPickUp: () => true,
        hitsDie: () => true,
        trayPoint: () => ({ x: 0, z: 0 }),
        dieAt: () => ({ x: 0, z: 0 }),
        pickUp: () => undefined,
        move: () => undefined,
        release: () => void released.push({ samples: [], t: 0 }),
        cancel: () => undefined,
      },
    );
    expect(t.pointerDown(ev(0, 0, 0))).toBe(true);
    t.pointerUp(ev(0, 0, 10));
    expect(released).toHaveLength(1);
    expect(throws.holding).toBe(false);
  });
});
