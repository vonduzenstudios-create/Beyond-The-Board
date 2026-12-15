import type { SpeechEngine, Utterance } from '../src/speech/engine';
import type { DeviceVoice } from '../src/speech/voices';

/** A speech engine that records what it was asked to say and ends utterances on demand. */
export class FakeEngine implements SpeechEngine {
  readonly said: Utterance[] = [];
  stops = 0;
  private done: (() => void) | undefined;
  private failed: ((reason: string) => void) | undefined;
  private listeners: (() => void)[] = [];

  constructor(public list: DeviceVoice[] = []) {}

  voices(): DeviceVoice[] {
    return this.list;
  }

  onVoicesChanged(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => undefined;
  }

  speak(utterance: Utterance, done: () => void, failed: (reason: string) => void): void {
    this.said.push(utterance);
    this.done = done;
    this.failed = failed;
  }

  fireVoicesChanged(): void {
    for (const listener of this.listeners) listener();
  }

  stop(): void {
    this.stops += 1;
    this.done = undefined;
    this.failed = undefined;
  }

  /** The current utterance ends. */
  finish(): void {
    const done = this.done;
    this.done = undefined;
    done?.();
  }

  fail(reason: string): void {
    const failed = this.failed;
    this.failed = undefined;
    failed?.(reason);
  }

  get speaking(): boolean {
    return this.done !== undefined;
  }

  get texts(): string[] {
    return this.said.map((utterance) => utterance.text);
  }
}

export const VOICES: DeviceVoice[] = [
  { id: 'david', name: 'Microsoft David - English (United States)', lang: 'en-US', local: true },
  { id: 'mark', name: 'Microsoft Mark - English (United States)', lang: 'en-US', local: true },
  { id: 'zira', name: 'Microsoft Zira - English (United States)', lang: 'en-US', local: true },
  { id: 'hazel', name: 'Microsoft Hazel - English (Great Britain)', lang: 'en-GB', local: true },
  { id: 'google', name: 'Google UK English Male', lang: 'en-GB', local: false },
  { id: 'hortense', name: 'Microsoft Hortense - French (France)', lang: 'fr-FR', local: true },
];

/** Voices as Edge lists them: neural voices that the browser's vendor serves online. */
export const NATURAL: DeviceVoice[] = [
  {
    id: 'aria',
    name: 'Microsoft Aria Online (Natural) - English (United States)',
    lang: 'en-US',
    local: false,
  },
  {
    id: 'jenny',
    name: 'Microsoft Jenny Online (Natural) - English (United States)',
    lang: 'en-US',
    local: false,
  },
  {
    id: 'guy',
    name: 'Microsoft Guy Online (Natural) - English (United States)',
    lang: 'en-US',
    local: false,
  },
  {
    id: 'christopher',
    name: 'Microsoft Christopher Online (Natural) - English (United States)',
    lang: 'en-US',
    local: false,
  },
];
