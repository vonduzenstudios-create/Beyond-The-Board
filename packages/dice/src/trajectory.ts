import { type Quat, type Vec3, lerp, slerp } from './math';

/** Floats per recorded frame: position xyz, orientation xyzw. */
const STRIDE = 7;

export interface Pose {
  readonly position: Vec3;
  readonly orientation: Quat;
}

/**
 * A die's recorded path: one pose per physics step. Playback samples it at any frame rate, so the
 * rendered die follows exactly what was simulated. The same record is what a spectator would
 * receive to replay someone else's roll without running physics (not built yet).
 */
export class Trajectory {
  constructor(
    readonly hz: number,
    readonly data: Float32Array,
  ) {}

  get frames(): number {
    return this.data.length / STRIDE;
  }

  get duration(): number {
    return (this.frames - 1) / this.hz;
  }

  pose(frame: number): Pose {
    const i = Math.max(0, Math.min(this.frames - 1, frame)) * STRIDE;
    const d = this.data;
    return {
      position: { x: d[i]!, y: d[i + 1]!, z: d[i + 2]! },
      orientation: { x: d[i + 3]!, y: d[i + 4]!, z: d[i + 5]!, w: d[i + 6]! },
    };
  }

  /** Interpolated pose at `seconds` after release; clamps to the first and last frames. */
  sample(seconds: number): Pose {
    const f = Math.max(0, Math.min(this.frames - 1, seconds * this.hz));
    const i = Math.floor(f);
    const t = f - i;
    const a = this.pose(i);
    if (t === 0 || i >= this.frames - 1) return a;
    const b = this.pose(i + 1);
    return {
      position: lerp(a.position, b.position, t),
      orientation: slerp(a.orientation, b.orientation, t),
    };
  }

  finalOrientation(): Quat {
    return this.pose(this.frames - 1).orientation;
  }

  /** A copy with extra poses appended (used by the guided settle fallback). */
  extend(poses: readonly Pose[]): Trajectory {
    const data = new Float32Array(this.data.length + poses.length * STRIDE);
    data.set(this.data);
    poses.forEach((p, k) =>
      writePose(data, this.data.length + k * STRIDE, p.position, p.orientation),
    );
    return new Trajectory(this.hz, data);
  }

  /** The first `frames` frames. */
  truncate(frames: number): Trajectory {
    return new Trajectory(this.hz, this.data.slice(0, Math.max(1, frames) * STRIDE));
  }
}

function writePose(data: Float32Array, at: number, p: Vec3, q: Quat): void {
  data[at] = p.x;
  data[at + 1] = p.y;
  data[at + 2] = p.z;
  data[at + 3] = q.x;
  data[at + 4] = q.y;
  data[at + 5] = q.z;
  data[at + 6] = q.w;
}

/** Collects poses into a growable buffer without per-step allocation of arrays. */
export class TrajectoryRecorder {
  private data = new Float32Array(STRIDE * 512);
  private length = 0;

  constructor(private readonly hz: number) {}

  push(p: Vec3, q: Quat): void {
    if (this.length + STRIDE > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    writePose(this.data, this.length, p, q);
    this.length += STRIDE;
  }

  finish(): Trajectory {
    return new Trajectory(this.hz, this.data.slice(0, this.length));
  }
}
