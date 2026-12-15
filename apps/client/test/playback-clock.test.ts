import { describe, expect, it } from 'vitest';
import { PlaybackClock } from '../src/dev/dice-lab/playback-clock';

describe('dice lab playback clock', () => {
  it('shows the first recorded pose first, however long planning or the frame took', () => {
    const clock = new PlaybackClock();
    // A 0.8 s gap (one-shot planning, a slow frame) before the first frame of the roll.
    expect(clock.tick(0.8, 1)).toBe(0);
    expect(clock.tick(1 / 60, 1)).toBeCloseTo(1 / 60, 12);
  });

  it('advances at the chosen playback speed after the first frame', () => {
    const clock = new PlaybackClock();
    clock.tick(5, 0.25);
    clock.tick(0.1, 0.25);
    clock.tick(0.1, 0.25);
    expect(clock.elapsed).toBeCloseTo(0.05, 12);
  });

  it('never runs backwards', () => {
    const clock = new PlaybackClock();
    clock.tick(0, 1);
    expect(clock.tick(-1, 1)).toBe(0);
  });
});
