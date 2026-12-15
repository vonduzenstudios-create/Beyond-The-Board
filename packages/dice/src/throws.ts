import { type Vec3, quatMultiply, randomQuat, vec } from './math';
import type { ThrowParams } from './simulate';
import type { TraySpec } from './table';

/**
 * Cosmetic throw variety for the prototype and tests: a toss from the near-left of the tray toward
 * the far side with random spin. In play, the throw will come from the player's gesture (desktop
 * drag or VR release); `strength` stands in for it. Neither affects the result.
 */
export function randomThrow(tray: TraySpec, random: () => number, strength = 1): ThrowParams {
  const between = (a: number, b: number) => a + (b - a) * random();
  const spin = between(12, 30) * Math.max(0.5, strength);
  const axis = randomUnit(random);
  return {
    position: vec(-tray.width / 2 + between(0.05, 0.09), between(0.1, 0.17), between(-0.07, 0.07)),
    orientation: randomQuat(random),
    linearVelocity: vec(
      between(0.5, 1.0) * strength,
      between(-0.4, 0.4),
      between(-0.35, 0.35) * strength,
    ),
    angularVelocity: vec(axis.x * spin, axis.y * spin, axis.z * spin),
  };
}

/**
 * A random throw, then small variations of it for retries. Retries happen before anything is
 * shown, so they are never visible as a reroll.
 */
export function throwSequence(
  tray: TraySpec,
  random: () => number,
  strength = 1,
): (attempt: number) => ThrowParams {
  return retriesOf(randomThrow(tray, random, strength), random);
}

/**
 * Retries for a given throw (for example a player's gesture): attempt 0 is the throw itself; later
 * attempts nudge its spin, speed and starting orientation by a few percent, which is invisible to
 * the thrower but enough to change how a chaotic roll ends.
 */
export function retriesOf(
  base: ThrowParams,
  random: () => number,
): (attempt: number) => ThrowParams {
  const throws: ThrowParams[] = [base];
  return (attempt) => {
    while (throws.length <= attempt) {
      const nudge = (v: Vec3, amount: number) =>
        vec(
          v.x * (1 + (random() * 2 - 1) * amount),
          v.y * (1 + (random() * 2 - 1) * amount),
          v.z * (1 + (random() * 2 - 1) * amount),
        );
      const tilt = randomUnit(random);
      const angle = 0.05 * random();
      const s = Math.sin(angle / 2);
      throws.push({
        position: base.position,
        orientation: quatMultiply(
          { x: tilt.x * s, y: tilt.y * s, z: tilt.z * s, w: Math.cos(angle / 2) },
          base.orientation,
        ),
        linearVelocity: nudge(base.linearVelocity, 0.04),
        angularVelocity: nudge(base.angularVelocity, 0.08),
      });
    }
    return throws[attempt]!;
  };
}

function randomUnit(random: () => number): Vec3 {
  const z = random() * 2 - 1;
  const a = random() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return vec(r * Math.cos(a), r * Math.sin(a), z);
}
