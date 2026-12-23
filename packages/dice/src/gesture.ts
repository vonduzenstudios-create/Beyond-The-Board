import { type Vec3, length, normalize, randomQuat, randomUnit, scale, vec } from './math';
import type { ThrowParams } from './simulate';
import type { TraySpec } from './table';

/**
 * Turning a pointer gesture into a throw. Input is device-independent: positions on the tray's
 * horizontal plane (metres) with timestamps (seconds), as a desktop drag or, later, a tracked hand
 * would produce. The gesture shapes the trajectory only. It is never given the result and cannot
 * change it.
 */

export interface GestureSample {
  /** Seconds, on any monotonic clock. */
  readonly t: number;
  readonly x: number;
  readonly z: number;
}

export interface GestureSettings {
  /** Release velocity is fitted over this much recent movement. */
  readonly windowSeconds: number;
  /** Horizontal speed cap (m/s): a fast flick, not a cannon. */
  readonly maxSpeed: number;
  /** Below this the release counts as a gentle drop. */
  readonly dropSpeed: number;
  /** Height of the die's centre while held, above the felt. */
  readonly holdHeight: number;
  /** Distance kept from the inner walls at release. */
  readonly wallMargin: number;
  /** Downward speed added per unit of horizontal speed (a flick also pushes down). */
  readonly downPerSpeed: number;
  /** Forward-rolling spin (rad/s) per m/s, and its cap. */
  readonly rollPerSpeed: number;
  readonly maxSpin: number;
  /** Random tumble (rad/s) added to every release, so no two throws look alike. */
  readonly tumble: readonly [number, number];
}

export const DEFAULT_GESTURE: GestureSettings = {
  windowSeconds: 0.08,
  maxSpeed: 2.2,
  dropSpeed: 0.08,
  holdHeight: 0.06,
  wallMargin: 0.036,
  downPerSpeed: 0.25,
  rollPerSpeed: 22,
  maxSpin: 45,
  tumble: [3, 9],
};

const MIN_SAMPLES = 3;
const SPARSE_WINDOW = 0.15;

/**
 * Velocity on the tray plane at release: a least-squares line through the samples inside the
 * window ending at `releaseT`, which smooths jitter and, because the release sample is included,
 * drops toward zero when the pointer had stopped before letting go. With fewer than three samples
 * in the window it widens to the last three, up to 0.15 s back.
 */
export function releaseVelocity(
  samples: readonly GestureSample[],
  releaseT: number,
  windowSeconds = DEFAULT_GESTURE.windowSeconds,
): Vec3 {
  const past = samples.filter((s) => s.t <= releaseT);
  let recent = past.filter((s) => s.t >= releaseT - windowSeconds);
  if (recent.length < MIN_SAMPLES) {
    // Sparse input (a slow frame, a coarse device): widen to the last few samples, but never
    // reach back further than SPARSE_WINDOW, so an old movement cannot become a throw.
    recent = past.slice(-MIN_SAMPLES).filter((s) => s.t >= releaseT - SPARSE_WINDOW);
  }
  if (recent.length < 2) return vec(0, 0, 0);
  const n = recent.length;
  const mt = recent.reduce((a, s) => a + s.t, 0) / n;
  const mx = recent.reduce((a, s) => a + s.x, 0) / n;
  const mz = recent.reduce((a, s) => a + s.z, 0) / n;
  let stt = 0,
    stx = 0,
    stz = 0;
  for (const s of recent) {
    const dt = s.t - mt;
    stt += dt * dt;
    stx += dt * (s.x - mx);
    stz += dt * (s.z - mz);
  }
  if (stt < 1e-12) return vec(0, 0, 0);
  return vec(stx / stt, 0, stz / stt);
}

/** Clamps a point on the tray plane to the interior, `margin` from the walls. */
export function clampToTray(x: number, z: number, tray: TraySpec, margin: number): Vec3 {
  const hx = tray.width / 2 - margin;
  const hz = tray.depth / 2 - margin;
  const px = Math.max(-hx, Math.min(hx, x));
  const pz = Math.max(-hz, Math.min(hz, z));
  if (tray.outline !== 'octagon') return vec(px, 0, pz);
  // Each diagonal edge is the line |x| + |z| = sqrt(2) * apothem. Project
  // points outside a cut corner back along its inward normal.
  const over = Math.max(0, Math.abs(px) + Math.abs(pz) - Math.SQRT2 * hx) / 2;
  return vec(px - Math.sign(px) * over, 0, pz - Math.sign(pz) * over);
}

export interface ReleasedGesture {
  /** The throw to simulate. */
  readonly params: ThrowParams;
  /** Horizontal release speed after clamping (m/s), for diagnostics. */
  readonly speed: number;
  /** True when the raw gesture was faster than `maxSpeed`. */
  readonly clamped: boolean;
  readonly gentle: boolean;
}

/**
 * The throw for a release at the last sample. The die's orientation inside the cup is random
 * (cosmetic): it was never visible, so any orientation is as valid as any other.
 */
export function throwFromGesture(
  samples: readonly GestureSample[],
  releaseT: number,
  tray: TraySpec,
  random: () => number,
  settings: GestureSettings = DEFAULT_GESTURE,
): ReleasedGesture {
  const last = samples[samples.length - 1];
  const at = clampToTray(last?.x ?? 0, last?.z ?? 0, tray, settings.wallMargin);
  const raw = releaseVelocity(samples, releaseT, settings.windowSeconds);
  const rawSpeed = length(raw);
  const speed = Math.min(rawSpeed, settings.maxSpeed);
  const gentle = speed < settings.dropSpeed;
  const dir = rawSpeed > 1e-9 ? normalize(raw) : vec(1, 0, 0);
  const horizontal = gentle ? vec(0, 0, 0) : scale(dir, speed);

  // Rolling spin about the axis perpendicular to the motion (up × direction), plus tumble.
  const rollAxis = vec(dir.z, 0, -dir.x);
  const roll = gentle ? 0 : Math.min(settings.maxSpin, speed * settings.rollPerSpeed);
  const [tMin, tMax] = settings.tumble;
  const tumbleMag = tMin + (tMax - tMin) * random();
  const tumbleAxis = randomUnit(random);
  const spin = vec(
    rollAxis.x * roll + tumbleAxis.x * tumbleMag,
    rollAxis.y * roll + tumbleAxis.y * tumbleMag,
    rollAxis.z * roll + tumbleAxis.z * tumbleMag,
  );
  const capped = length(spin) > settings.maxSpin ? scale(normalize(spin), settings.maxSpin) : spin;

  return {
    params: {
      position: vec(at.x, settings.holdHeight, at.z),
      orientation: randomQuat(random),
      linearVelocity: vec(horizontal.x, -settings.downPerSpeed * speed, horizontal.z),
      angularVelocity: capped,
    },
    speed: gentle ? 0 : speed,
    clamped: rawSpeed > settings.maxSpeed,
    gentle,
  };
}
