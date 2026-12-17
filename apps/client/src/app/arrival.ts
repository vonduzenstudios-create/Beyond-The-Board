import type { PerspectiveCamera } from 'three';
import { REVEAL_SECONDS } from '@btb/rendering';
import { MathUtils, Vector3 } from 'three';

/** A camera pose: where the eye is and what it looks at. */
export interface Pose {
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * Walking in from the door to your seat at the table (slice #95): the camera eases from the
 * world pack's arrival pose to its seat pose, with a slight step bob, then hands over to the
 * orbit controls. Presentation only.
 */
export class Arrival {
  private time = 0;
  private done = false;
  private readonly eye = new Vector3();
  private readonly target = new Vector3();

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly from: Pose,
    private readonly to: Pose,
    private readonly seconds: number,
    private readonly onDone: () => void,
    private readonly reveal?: (progress: number) => void,
  ) {
    this.apply(0);
  }

  /** Ease over the glass, linger, then return exactly to the seated view. */
  static introduction(
    camera: PerspectiveCamera,
    seat: Pose,
    lean: Pose,
    reveal: (progress: number) => void,
    onDone: () => void,
  ): Arrival {
    return new Arrival(camera, seat, lean, REVEAL_SECONDS + 1.65 + 4.25, onDone, reveal);
  }

  get finished(): boolean {
    return this.done;
  }

  /** Ends the walk at once (a click or key), seated. */
  skip(): void {
    if (this.done) return;
    this.apply(1);
    this.finish();
  }

  update(dt: number): void {
    if (this.done) return;
    this.time += dt;
    const t = Math.min(1, this.time / this.seconds);
    this.apply(t);
    if (t >= 1) this.finish();
  }

  private finish(): void {
    this.done = true;
    this.onDone();
  }

  private apply(t: number): void {
    const elapsed = t * this.seconds;
    this.reveal?.(Math.min(1, elapsed / REVEAL_SECONDS));
    const k = this.reveal
      ? MathUtils.smootherstep(elapsed, 0, REVEAL_SECONDS) -
        MathUtils.smootherstep(elapsed, REVEAL_SECONDS + 1.65, this.seconds)
      : smooth(t);
    const { from, to } = this;
    this.eye.set(
      from.eye[0] + (to.eye[0] - from.eye[0]) * k,
      from.eye[1] + (to.eye[1] - from.eye[1]) * k,
      from.eye[2] + (to.eye[2] - from.eye[2]) * k,
    );
    // Steps while walking, settling as you sit.
    const walking = this.reveal ? 0 : Math.max(0, 1 - t / 0.8);
    this.eye.y += Math.sin(this.time * 9) * 0.025 * walking;
    this.target.set(
      from.target[0] + (to.target[0] - from.target[0]) * k,
      from.target[1] + (to.target[1] - from.target[1]) * k,
      from.target[2] + (to.target[2] - from.target[2]) * k,
    );
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.target);
  }
}
