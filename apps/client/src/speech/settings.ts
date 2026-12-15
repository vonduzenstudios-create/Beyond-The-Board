import type { VoiceSettings } from '@btb/ui';
import { z } from 'zod';

const STORAGE_KEY = 'btb.voice';

const clamped = (min: number, max: number, fallback: number) =>
  z
    .number()
    .finite()
    .catch(fallback)
    .transform((value) => Math.min(max, Math.max(min, value)));

/** Stored preferences are outside data: anything unreadable falls back to the defaults. */
const SettingsSchema = z.object({
  enabled: z.boolean().catch(true),
  voiceId: z.string().nullable().catch(null),
  rate: clamped(0.5, 1.5, 1),
  pitch: clamped(0.6, 1.4, 1),
  volume: clamped(0, 1, 1),
});

export const DEFAULT_SETTINGS: VoiceSettings = SettingsSchema.parse({});

/** Where the preferences live: this browser only, never sent anywhere. */
export interface SettingsStore {
  load(): VoiceSettings;
  save(settings: VoiceSettings): void;
}

export function localSettingsStore(storage: Storage | undefined = safeStorage()): SettingsStore {
  return {
    load() {
      try {
        const raw = storage?.getItem(STORAGE_KEY);
        const parsed = SettingsSchema.safeParse(raw ? JSON.parse(raw) : {});
        return parsed.success ? parsed.data : DEFAULT_SETTINGS;
      } catch {
        return DEFAULT_SETTINGS;
      }
    },
    save(settings) {
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // Storage can be unavailable (private windows); the choice then lasts this session.
      }
    },
  };
}

export function parseSettings(value: unknown): VoiceSettings {
  const parsed = SettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
