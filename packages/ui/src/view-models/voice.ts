import type { ReadonlySignal } from '@preact/signals-core';

/**
 * What the voice panel needs from spoken narration (an interim playtesting aid, ADR 0022). The
 * client implements it; the panel only reads signals and calls these methods, so a different
 * speech provider later changes nothing here.
 */
export interface VoiceSettings {
  readonly extraNarration?: boolean;
  readonly enabled: boolean;
  /** Chosen voice per speaker (`gm`, or `npc:<creature template>`); others are picked for them. */
  readonly voices: Readonly<Record<string, string>>;
  /** Only voices stored on the device, never the network voices some browsers add. */
  readonly localOnly: boolean;
  /** Multipliers on each speaker's own rate and pitch; volume is absolute (0 to 1). */
  readonly rate: number;
  readonly pitch: number;
  readonly volume: number;
}

export interface VoiceOption {
  readonly id: string;
  readonly label: string;
}

/** Someone who can be given a voice: the Game Master and the characters in the scene. */
export interface VoiceSpeaker {
  readonly key: string;
  readonly label: string;
  /** The voice they use now, chosen or automatic. */
  readonly current: string | null;
}

export type VoiceAvailability = 'checking' | 'recorded' | 'ready' | 'no-voices' | 'unsupported';

export interface VoiceModel {
  readonly availability: ReadonlySignal<VoiceAvailability>;
  readonly settings: ReadonlySignal<VoiceSettings>;
  /** Voices on offer, best first. */
  readonly voices: ReadonlySignal<readonly VoiceOption[]>;
  readonly speakers: ReadonlySignal<readonly VoiceSpeaker[]>;
  /** Who is speaking right now, or null. */
  readonly speaking: ReadonlySignal<string | null>;
  readonly canReplay: ReadonlySignal<boolean>;
  update(patch: Partial<Omit<VoiceSettings, 'voices'>>): void;
  /** Gives a speaker a voice (null: pick one for them) and lets the player hear it. */
  setVoice(speakerKey: string, voiceId: string | null): void;
  preview(speakerKey?: string): void;
  /** Back to automatic voices and normal speed, pitch and volume. */
  reset(): void;
  /** Silences what is being said and what is waiting to be said. */
  skip(): void;
  replay(): void;
}
