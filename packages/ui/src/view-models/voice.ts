import type { ReadonlySignal } from '@preact/signals-core';

/**
 * What the voice panel needs from spoken narration (an interim playtesting aid, ADR 0022). The
 * client implements it; the panel only reads signals and calls these methods, so a different
 * speech provider later changes nothing here.
 */
export interface VoiceSettings {
  readonly enabled: boolean;
  /** The narrator's device voice, or null to pick one that suits the Game Master. */
  readonly voiceId: string | null;
  /** Multipliers on each speaker's own rate and pitch; volume is absolute (0 to 1). */
  readonly rate: number;
  readonly pitch: number;
  readonly volume: number;
}

export interface VoiceOption {
  readonly id: string;
  readonly label: string;
}

export type VoiceAvailability = 'checking' | 'ready' | 'no-voices' | 'unsupported';

export interface VoiceModel {
  readonly availability: ReadonlySignal<VoiceAvailability>;
  readonly settings: ReadonlySignal<VoiceSettings>;
  readonly voices: ReadonlySignal<readonly VoiceOption[]>;
  /** The Game Master whose voice is configured, for the panel's label. */
  readonly narrator: ReadonlySignal<string | null>;
  /** Who is speaking right now, or null. */
  readonly speaking: ReadonlySignal<string | null>;
  readonly canReplay: ReadonlySignal<boolean>;
  update(patch: Partial<VoiceSettings>): void;
  preview(): void;
  /** Silences what is being said and what is waiting to be said. */
  skip(): void;
  replay(): void;
}
