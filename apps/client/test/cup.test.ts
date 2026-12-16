import { describe, expect, it } from 'vitest';
import { CUP, DiceCup } from '../src/dev/dice-lab/cup';

const FRAME = 1 / 60;

function run(cup: DiceCup, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += FRAME) {
    cup.update(FRAME);
    each?.();
  }
}

describe('dice cup (PR 21 review: concealment and release continuity)', () => {
  it('drops straight down over the resting die, even if the hand has already moved', () => {
    const cup = new DiceCup();
    cup.cover(0.1, -0.05);
    cup.moveTo(0.25, 0.08); // a flick that began before the cup arrived
    while (!cup.covered) {
      cup.update(FRAME);
      // Never slides off the die while it is still visible.
      expect(cup.distanceTo(0.1, -0.05)).toBeLessThan(1e-12);
    }
    expect(cup.object.position.y).toBeCloseTo(CUP.hover, 12);
  });

  it('is ready for release only once covered and exactly at the release point', () => {
    const cup = new DiceCup();
    cup.cover(0, 0);
    cup.moveTo(0.12, 0.03);
    expect(cup.readyForRelease).toBe(false);
    let frames = 0;
    while (!cup.readyForRelease) {
      expect(frames++).toBeLessThan(60); // catches up within a second at 60 Hz (in fact ~0.25 s)
      cup.update(FRAME);
    }
    expect(cup.covered).toBe(true);
    expect(cup.distanceTo(0.12, 0.03)).toBe(0);
  });

  it('an immediate release is ready after the covering time, without moving', () => {
    const cup = new DiceCup();
    cup.cover(0.02, 0.02);
    cup.moveTo(0.02, 0.02);
    run(cup, 0.1);
    expect(cup.readyForRelease).toBe(false); // still covering
    run(cup, 0.05);
    expect(cup.readyForRelease).toBe(true);
  });

  it('lifts from where it is, so the die emerges from its mouth', () => {
    const cup = new DiceCup();
    cup.cover(0.05, 0.05);
    cup.moveTo(0.05, 0.05);
    run(cup, 0.2);
    expect(cup.readyForRelease).toBe(true);
    cup.lift(1, 0);
    cup.update(FRAME);
    expect(cup.distanceTo(0.05, 0.05)).toBeLessThan(0.002);
    run(cup, 0.4);
    expect(cup.object.visible).toBe(false);
    expect(cup.busy).toBe(false);
  });
});
