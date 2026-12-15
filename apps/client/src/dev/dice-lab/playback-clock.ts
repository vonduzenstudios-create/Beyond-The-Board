/**
 * Playback time for a recorded roll. The first frame after a roll is ready always shows the first
 * recorded pose: time spent planning, or waiting for the next animation frame, is never counted as
 * roll time, so the die cannot skip the start of its own throw.
 */
export class PlaybackClock {
  private seconds = 0;
  private started = false;

  /** Roll time to show this frame, given the real time since the previous frame. */
  tick(frameSeconds: number, speed: number): number {
    if (!this.started) {
      this.started = true;
      return 0;
    }
    this.seconds += Math.max(0, frameSeconds) * speed;
    return this.seconds;
  }

  get elapsed(): number {
    return this.seconds;
  }
}
