import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';

/**
 * An opaque leather dice cup, held mouth-down over the tray. While the player carries the die it
 * hides it completely, so the die's orientation is never seen before release; at release the cup
 * whips up and away and the die is first seen at its first recorded pose, inside the cup's mouth.
 * Presentation only: it has no collider and never touches the physics.
 *
 * Phases: `covering` drops straight down over the resting die (it does not slide, so the visible
 * die is always under it); `held` follows the hand, catching up quickly if the hand moved while
 * it was covering; `lifting` whips away from wherever it is. `readyForRelease` is true only once
 * the die is covered and the cup sits exactly at the release point, so a throw never starts
 * outside the cup.
 */

export const CUP = {
  mouthRadius: 0.032,
  baseRadius: 0.027,
  height: 0.075,
  /** Gap between the cup's mouth and the felt while carried. */
  hover: 0.012,
} as const;

type Phase =
  | { kind: 'hidden' }
  | { kind: 'covering'; t: number; from: Vector3; over: Vector3 }
  | { kind: 'held' }
  | { kind: 'lifting'; t: number; from: Vector3; dir: Vector3 };

const COVER_SECONDS = 0.12;
/** Catch-up rate (1/s) while held, and the distance below which the cup snaps to the hand. */
const CATCH_UP = 30;
const SNAP = 0.002;
const LIFT_SECONDS = 0.3;

export class DiceCup {
  readonly object = new Group();
  private phase: Phase = { kind: 'hidden' };
  private readonly goal = new Vector3();
  private readonly velocity = new Vector3();
  private readonly lean = new Vector3();

  constructor() {
    const leather = new MeshStandardMaterial({ color: '#4a2716', roughness: 0.75 });
    const brass = new MeshStandardMaterial({ color: '#b8893b', roughness: 0.35, metalness: 0.7 });
    const body = new Mesh(
      // Mouth (wider) at the bottom: the cup is held upside down.
      new CylinderGeometry(CUP.baseRadius, CUP.mouthRadius, CUP.height, 28, 1, false),
      leather,
    );
    body.position.y = CUP.height / 2;
    body.castShadow = true;
    const rim = new Mesh(new TorusGeometry(CUP.mouthRadius, 0.0025, 8, 32), brass);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.002;
    rim.castShadow = true;
    const band = new Mesh(new TorusGeometry(CUP.baseRadius + 0.0005, 0.0018, 8, 32), brass);
    band.rotation.x = Math.PI / 2;
    band.position.y = CUP.height - 0.008;
    this.object.add(body, rim, band);
    this.object.visible = false;
    this.object.name = 'dice-cup';
  }

  get busy(): boolean {
    return this.phase.kind === 'covering' || this.phase.kind === 'lifting';
  }

  /** The cup drops straight down over the die at `x, z` (the die is hidden once covered). */
  cover(x: number, z: number): void {
    this.goal.set(x, CUP.hover, z);
    this.velocity.set(0, 0, 0);
    this.lean.set(0, 0, 0);
    this.object.position.set(x, CUP.hover + 0.06, z);
    this.object.rotation.set(0, 0, 0);
    this.object.visible = true;
    this.phase = {
      kind: 'covering',
      t: 0,
      from: this.object.position.clone(),
      over: new Vector3(x, CUP.hover, z),
    };
  }

  /** The current phase, for diagnostics. */
  get phaseName(): Phase['kind'] {
    return this.phase.kind;
  }

  get covered(): boolean {
    return this.phase.kind === 'held';
  }

  /** Covered, and exactly at the hand's (release) point. */
  get readyForRelease(): boolean {
    const o = this.object.position;
    return this.phase.kind === 'held' && o.x === this.goal.x && o.z === this.goal.z;
  }

  /** Horizontal distance from the cup's axis to a point. */
  distanceTo(x: number, z: number): number {
    return Math.hypot(this.object.position.x - x, this.object.position.z - z);
  }

  /** Where the carried cup should be. Takes effect once the die is covered. */
  moveTo(x: number, z: number): void {
    this.goal.set(x, CUP.hover, z);
  }

  /** Whip the cup up and back, away from the throw direction, then hide it. */
  lift(dirX: number, dirZ: number): void {
    const dir = new Vector3(-dirX, 0, -dirZ);
    if (dir.lengthSq() > 1e-9) dir.normalize();
    this.phase = { kind: 'lifting', t: 0, from: this.object.position.clone(), dir };
  }

  /** Put the die down where the cup is: lift straight up. */
  liftStraight(): void {
    this.lift(0, 0);
  }

  update(dt: number): void {
    const p = this.phase;
    const o = this.object;
    if (p.kind === 'hidden') return;
    if (p.kind === 'covering') {
      p.t = Math.min(1, p.t + dt / COVER_SECONDS);
      const e = 1 - (1 - p.t) ** 3;
      o.position.lerpVectors(p.from, p.over, e);
      if (p.t >= 1) this.phase = { kind: 'held' };
      return;
    }
    if (p.kind === 'held') {
      // Follow the hand (catching up fast after covering); lean into the motion like a hand would.
      const prev = o.position.clone();
      if (o.position.distanceTo(this.goal) <= SNAP) o.position.copy(this.goal);
      else o.position.lerp(this.goal, Math.min(1, dt * CATCH_UP));
      if (dt > 0) this.velocity.copy(o.position).sub(prev).divideScalar(dt);
      const k = Math.min(1, dt * 12);
      this.lean.lerp(this.velocity.clone().multiplyScalar(0.35), k);
      o.rotation.set(
        Math.max(-0.45, Math.min(0.45, this.lean.z)),
        0,
        Math.max(-0.45, Math.min(0.45, -this.lean.x)),
      );
      return;
    }
    p.t = Math.min(1, p.t + dt / LIFT_SECONDS);
    const e = p.t * p.t * (3 - 2 * p.t);
    o.position.set(
      p.from.x + p.dir.x * 0.05 * e,
      p.from.y + 0.16 * e,
      p.from.z + p.dir.z * 0.05 * e,
    );
    // The top tips back (away from the throw) so the mouth swings open toward it.
    o.rotation.set(p.dir.z * 1.1 * e, 0, -p.dir.x * 1.1 * e);
    if (p.t >= 1) {
      o.visible = false;
      this.phase = { kind: 'hidden' };
    }
  }
}
