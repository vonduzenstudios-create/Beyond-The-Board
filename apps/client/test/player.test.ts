import { describe, expect, it, vi } from 'vitest';
import { SpeechPlayer, type Job } from '../src/speech/player';
import { FakeEngine } from './fake-engine';

const job = (text: string, group = 'g'): Job => ({
  group,
  speakerKey: 'gm',
  speakerLabel: 'Magnus',
  text,
});
const sound = () => ({ voiceId: undefined, pitch: 1, rate: 1, volume: 1 });

describe('speech player', () => {
  it('says one thing at a time, in order', () => {
    const engine = new FakeEngine();
    const player = new SpeechPlayer({ engine, sound });
    player.enqueue([job('one'), job('two'), job('three')]);
    expect(engine.texts).toEqual(['one']);
    engine.finish();
    engine.finish();
    expect(engine.texts).toEqual(['one', 'two', 'three']);
    engine.finish();
    expect(player.busy).toBe(false);
    expect(player.speaking.value).toBeNull();
  });

  it('moves on from an utterance that never ends', () => {
    vi.useFakeTimers();
    const engine = new FakeEngine();
    const player = new SpeechPlayer({ engine, sound });
    player.enqueue([job('stuck'), job('next')]);
    vi.advanceTimersByTime(10_000);
    expect(engine.texts).toEqual(['stuck', 'next']);
    vi.useRealTimers();
    player.stop();
  });

  it('moves on from an utterance that fails', () => {
    const engine = new FakeEngine();
    const player = new SpeechPlayer({ engine, sound });
    player.enqueue([job('bad'), job('good')]);
    engine.fail('synthesis-failed');
    expect(engine.texts).toEqual(['bad', 'good']);
  });

  it('replays only the latest narration, and never a preview', () => {
    const engine = new FakeEngine();
    const player = new SpeechPlayer({ engine, sound });
    player.enqueue([job('old', 'a')]);
    engine.finish();
    player.enqueue([job('new one', 'b'), job('new two', 'b')]);
    player.preview(job('sample', 'preview'));
    player.replay();
    expect(engine.texts.slice(-1)).toEqual(['new one']);
    engine.finish();
    expect(engine.texts.slice(-1)).toEqual(['new two']);
  });
});
