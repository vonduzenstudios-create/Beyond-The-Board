import { afterEach, expect, it, vi } from 'vitest';
import { browserEngine, type Utterance } from '../src/speech/engine';

const request: Utterance = {
  voiceId: 'test',
  localOnly: true,
  text: 'Voice check',
  rate: 1,
  pitch: 1,
  volume: 1,
};

const local = { voiceURI: 'test', name: 'Test stored', lang: 'en-US', localService: true };
const online = { ...local, name: 'Test online', localService: false };

function setup() {
  vi.useFakeTimers();
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      constructor(readonly text: string) {}
    },
  );
  const speak = vi.fn<(utterance: SpeechSynthesisUtterance) => void>();
  const voices = vi.fn(() => [online, local]);
  const engine = browserEngine({
    getVoices: voices,
    speak,
    cancel: vi.fn(),
    resume: vi.fn(),
  } as unknown as SpeechSynthesis)!;
  const done = vi.fn(),
    failed = vi.fn();
  return { engine, voices, speak, done, failed };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('uses the stored match when a browser also offers the same identifier online (#726)', () => {
  const { engine, speak, done, failed } = setup();
  engine.speak(request, done, failed);
  expect(speak.mock.calls[0]?.[0].voice).toBe(local);
  expect(failed).not.toHaveBeenCalled();
  engine.stop();
  engine.speak({ ...request, localOnly: false }, done, failed);
  vi.advanceTimersByTime(250);
  expect(speak.mock.calls[1]?.[0].voice).toBe(online);
});

it('checks the voice list after the cancel delay and rejects a missing local voice (#726)', () => {
  const { engine, voices, speak, done, failed } = setup();
  engine.stop();
  engine.speak(request, done, failed);
  voices.mockReturnValue([online]);
  expect(speak).not.toHaveBeenCalled();
  vi.advanceTimersByTime(250);
  expect(failed).toHaveBeenCalledExactlyOnceWith('unavailable');
  expect(speak).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  voices.mockReturnValue([]);
  engine.speak(request, done, failed);
  engine.speak({ ...request, voiceId: undefined }, done, failed);
  expect(failed).toHaveBeenCalledTimes(3);
  expect(speak).not.toHaveBeenCalled();
});

it('does not restart an older voice request after another stop (#726)', () => {
  const { engine, speak, done, failed } = setup();
  engine.stop();
  engine.speak({ ...request, localOnly: false }, done, failed);
  engine.stop();
  vi.advanceTimersByTime(250);
  expect(speak).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
});
