import { describe, it, expect, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { partyCharacterIds } from '@btb/content';
import { Arrival } from '../src/app/arrival';
import { loadBundledContent } from '../src/app/content';
import {
  publishedAsset,
  publishedLocation,
  requirePublishedLocation,
} from '../src/app/published-world';
import { openingFor, recordedEngine, tableWelcome } from '../src/speech/recordings';
import { FakeEngine } from './fake-engine';

describe('Pages playtest', () => {
  it('keeps either opening map and releases a pack that misses both (#779)', () => {
    for (const id of [publishedLocation, 'copper-hen-below']) {
      const pack = { dispose: vi.fn() };
      requirePublishedLocation(id, pack);
      expect(pack.dispose).not.toHaveBeenCalled();
    }
    for (const id of ['another-place', undefined]) {
      const pack = { dispose: vi.fn() };
      expect(() => requirePublishedLocation(id, pack)).toThrow('Unexpected opening location');
      expect(pack.dispose).toHaveBeenCalledTimes(1);
    }
  });
  it('publishes the playable module with its three scenes and no server partitions', () => {
    const adventure = loadBundledContent().adventures.get('ratcatcher')!;
    expect(adventure.startLocationId).toBe(publishedLocation);
    expect(partyCharacterIds(adventure).length).toBeGreaterThan(0);
    for (const name of ['hall', 'surface', 'below'])
      expect(publishedAsset(name + '.glb')).toBeTruthy();
    expect(() => publishedAsset('part-0.glb')).toThrow();
  });
  it('holds above the open glass and settles back into the seat, including on skip', () => {
    const camera = new PerspectiveCamera();
    const seat = { eye: [0, 1.66, 2.15], target: [0, 0.96, 0] } as const;
    const lean = { eye: [0, 1.85, 1.25], target: [0, 0.5, -0.1] } as const;
    const done = vi.fn(),
      reveal = vi.fn();
    const shot = Arrival.introduction(camera, seat, lean, reveal, done);
    expect(reveal).toHaveBeenLastCalledWith(0);
    shot.update(3.4);
    expect(reveal).toHaveBeenLastCalledWith(0.5);
    shot.update(4.2);
    expect(camera.position.toArray()).toEqual(lean.eye);
    shot.update(5);
    expect(done).not.toHaveBeenCalled();
    shot.update(0.11);
    expect(camera.position.toArray()).toEqual(seat.eye);
    expect(done).toHaveBeenCalledTimes(1);
    const skipped = Arrival.introduction(camera, seat, lean, reveal, done);
    skipped.update(2);
    skipped.skip();
    expect(camera.position.toArray()).toEqual(seat.eye);
    expect(reveal).toHaveBeenLastCalledWith(1);
    expect(done).toHaveBeenCalledTimes(2);
  });
  it('matches the new script only to Aldric at the right table', () => {
    expect(openingFor('proving-grounds', 'aldric')).toBeUndefined();
    expect(openingFor('ratcatcher', 'magnus')).toBeUndefined();
    const lines = openingFor('ratcatcher', 'aldric')!;
    expect(lines.map((l) => l.text)).toEqual([
      'I’m Aldric. I’ll be fair. The dice make no such promise.',
      'Two nights ago, the Copper Hen hired a ratcatcher.',
      'The rats are still there.',
      'The ratcatcher isn’t.',
    ]);
    expect(new Set(lines.map((l) => l.recording)).size).toBe(4);
  });
  it('cancels stale media callbacks and falls back to the chosen voice on a missing file', () => {
    const audio = {
      play: vi.fn(() => Promise.resolve()),
      pause: vi.fn(),
    } as unknown as HTMLAudioElement;
    const device = new FakeEngine();
    const engine = recordedEngine(device, audio);
    const done = vi.fn(),
      failed = vi.fn();
    const line = { ...tableWelcome, volume: 0.7, pitch: 1, rate: 1.2, voiceId: 'david' };
    engine.speak(line, done, failed);
    expect(audio.volume).toBe(0.7);
    expect(audio.playbackRate).toBe(1.2);
    const old = audio.onended!;
    engine.stop();
    old.call(audio, new Event('ended'));
    expect(done).not.toHaveBeenCalled();
    engine.speak(line, done, failed);
    audio.onerror!(new Event('error'));
    expect(device.texts).toEqual([line.text]);
    device.finish();
    expect(done).toHaveBeenCalledTimes(1);
  });
});
