import type { DeviceVoice } from './voices';

/**
 * The only part that touches the browser's `speechSynthesis`. A later provider (streamed audio
 * from a higher-quality voice service, phase 9) implements the same interface and nothing above
 * it changes.
 */
export interface Utterance {
  readonly text: string;
  readonly recording?: string;
  readonly voiceId: string | undefined;
  /** Check the live voice list again, even after a delayed start. */
  readonly localOnly?: boolean;
  readonly pitch: number;
  readonly rate: number;
  readonly volume: number;
}

export interface SpeechEngine {
  voices(): DeviceVoice[];
  /** Calls back whenever the list of voices may have changed. Returns an unsubscribe. */
  onVoicesChanged(listener: () => void): () => void;
  /** Says one utterance. Exactly one of `done` or `failed` is called, unless `stop` comes first. */
  speak(utterance: Utterance, done: () => void, failed: (reason: string) => void): void;
  /** Silences the current utterance. Its callbacks are no longer called. */
  stop(): void;
}

const SETTLE_MS = 200;

/** The browser's engine, or undefined where speech synthesis does not exist. */
export function browserEngine(
  synthesis: SpeechSynthesis | undefined = typeof speechSynthesis === 'undefined'
    ? undefined
    : speechSynthesis,
): SpeechEngine | undefined {
  if (!synthesis || typeof SpeechSynthesisUtterance === 'undefined') return undefined;
  let current: SpeechSynthesisUtterance | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let stoppedAt = 0;
  // Some browsers drop an utterance when its object is collected; keep it until it ends.
  return {
    voices: () =>
      synthesis.getVoices().map((voice) => ({
        id: voice.voiceURI || voice.name,
        name: voice.name,
        lang: voice.lang,
        local: voice.localService,
      })),
    onVoicesChanged(listener) {
      synthesis.addEventListener('voiceschanged', listener);
      return () => synthesis.removeEventListener('voiceschanged', listener);
    },
    speak(utterance, done, failed) {
      // Speaking at once after a cancel is dropped by some browsers.
      const wait = Math.max(0, SETTLE_MS - (Date.now() - stoppedAt));
      if (wait > 0) {
        pending = setTimeout(() => this.speak(utterance, done, failed), wait);
        return;
      }
      const voice = synthesis
        .getVoices()
        .find(
          (candidate) =>
            (candidate.voiceURI || candidate.name) === utterance.voiceId &&
            (!utterance.localOnly || candidate.localService === true),
        );
      // Voice identifiers can disappear or be shared with an online
      // voice. Never leave a stored-only request to the browser default.
      if (utterance.localOnly && (!utterance.voiceId || !voice)) {
        failed('unavailable');
        return;
      }
      const spoken = new SpeechSynthesisUtterance(utterance.text);
      if (voice) {
        spoken.voice = voice;
        spoken.lang = voice.lang;
      }
      spoken.pitch = utterance.pitch;
      spoken.rate = utterance.rate;
      spoken.volume = utterance.volume;
      spoken.onend = () => {
        if (current === spoken) done();
      };
      spoken.onerror = (event) => {
        if (current === spoken) failed(event.error);
      };
      current = spoken;
      // A browser left idle can stay paused.
      synthesis.resume();
      synthesis.speak(spoken);
    },
    stop() {
      // The cancelled utterance reports an error in some browsers and an end in others; neither
      // is passed on.
      current = undefined;
      clearTimeout(pending);
      stoppedAt = Date.now();
      synthesis.cancel();
    },
  };
}
