/**
 * Who sounds how. Pitch and rate come from the owner's table of Game Master voices; characters
 * with no entry get a stable voice derived from their id. All of it is presentation: nothing here
 * touches the game session.
 */
export type Gender = 'male' | 'female';

export interface VoiceProfile {
  readonly label: string;
  readonly gender: Gender;
  readonly pitch: number;
  readonly rate: number;
}

/** The five Game Masters, by profile id (content/game-masters). */
const GAME_MASTER_VOICES: Readonly<Record<string, VoiceProfile>> = {
  magnus: { label: 'Magnus', gender: 'male', pitch: 0.95, rate: 1.0 },
  aldric: { label: 'Aldric', gender: 'male', pitch: 0.8, rate: 0.9 },
  grimble: { label: 'Grimble', gender: 'male', pitch: 1.35, rate: 1.15 },
  morvane: { label: 'Morvane', gender: 'male', pitch: 0.6, rate: 0.8 },
  seraphina: { label: 'Seraphina', gender: 'female', pitch: 1.05, rate: 0.95 },
};

/** Characters with a written voice, by creature template id (so a rename keeps the voice). */
const CHARACTER_VOICES: Readonly<Record<string, Omit<VoiceProfile, 'label'>>> = {
  'crypt-warden': { gender: 'male', pitch: 0.75, rate: 0.85 },
};

/** A small, stable hash (FNV-1a) for picking things from an id. */
export function hashOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function derived(key: string): Omit<VoiceProfile, 'label'> {
  const hash = hashOf(key);
  return {
    gender: hash % 2 === 0 ? 'male' : 'female',
    pitch: 0.75 + ((hash >>> 3) % 50) / 100,
    rate: 0.85 + ((hash >>> 11) % 21) / 100,
  };
}

export function gameMasterVoice(gameMasterId: string, name?: string): VoiceProfile {
  return (
    GAME_MASTER_VOICES[gameMasterId] ?? { label: name ?? gameMasterId, ...derived(gameMasterId) }
  );
}

/** A character's voice follows their template, so the same kind of creature always sounds alike. */
export function characterVoice(templateId: string, name: string): VoiceProfile {
  return { label: name, ...(CHARACTER_VOICES[templateId] ?? derived(templateId)) };
}
