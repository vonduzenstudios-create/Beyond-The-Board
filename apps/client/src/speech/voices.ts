import { hashOf, type Gender } from './profiles';

/** The few things this feature needs to know about a voice the browser offers. */
export interface DeviceVoice {
  readonly id: string;
  readonly name: string;
  readonly lang: string;
  /** Stored on the device. False for voices the browser's vendor serves over the network. */
  readonly local: boolean;
}

/**
 * Names the common voice sets use. Includes the neural voices Edge offers ("Microsoft Aria Online
 * (Natural)"), the Windows and macOS system voices and Chrome's "Google UK English Male/Female".
 */
const MALE_NAMES =
  /\b(david|mark|george|james|richard|guy|ryan|sean|alfie|christopher|eric|steffan|brian|andrew|davis|jason|tony|roger|alex|daniel|fred|tom|lee|oliver|rishi|aaron|arthur|gordon|evan|nathan|reed|rocko|eddy|ralph|junior|albert|bruce|jacques|thomas|matthew|liam|noah|william|henry|stefan|paul|ravi|hemant|mike|jorge|diego|connor|mitchell|thomas|male)\b/i;
const FEMALE_NAMES =
  /\b(zira|hazel|susan|samantha|karen|moira|tessa|victoria|allison|ava|kate|fiona|serena|jenny|aria|sonia|libby|maisie|emma|michelle|ana|nancy|nicky|joanna|salli|kendra|kimberly|ivy|amy|ruth|catherine|linda|heather|sara|veena|shelley|flo|sandy|grandma|bella|nora|jane|clara|olivia|mia|natasha|clara|female)\b/i;

export function genderOf(name: string): Gender | undefined {
  // "Female" contains "male", so it is checked first.
  if (/\bfemale\b/i.test(name)) return 'female';
  if (FEMALE_NAMES.test(name)) return 'female';
  if (MALE_NAMES.test(name)) return 'male';
  return undefined;
}

/**
 * How natural a voice sounds, by how voice sets name themselves: neural voices ("Natural",
 * "Neural", "Online") are far better than the old system voices, and macOS "Premium" and
 * "Enhanced" voices come next. Everything else is the basic system voice.
 */
export function qualityOf(voice: DeviceVoice): number {
  if (/natural|neural|online/i.test(voice.name)) return 3;
  if (/premium|enhanced|siri/i.test(voice.name)) return 2;
  if (/google/i.test(voice.name)) return 1;
  return 0;
}

/**
 * The voices this feature may use: English, best first. Browsers list their natural voices along
 * with the system's; those are often served over the network by the browser's vendor, so
 * `localOnly` leaves them out and keeps the text on the device.
 */
export function usableVoices(all: readonly DeviceVoice[], localOnly = false): DeviceVoice[] {
  return all
    .filter((voice) => /^en([-_]|$)/i.test(voice.lang) && (voice.local || !localOnly))
    .sort(
      (a, b) =>
        qualityOf(b) - qualityOf(a) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
}

/**
 * A voice for a speaker: the best of the wanted gender that nobody else has taken, so characters
 * sound different where the voices allow and the narrator gets the best voice. The same speaker,
 * voices and `taken` give the same voice every time. `voices` must be best first.
 */
export function chooseVoice(
  key: string,
  gender: Gender,
  voices: readonly DeviceVoice[],
  taken: ReadonlySet<string>,
): DeviceVoice | undefined {
  if (voices.length === 0) return undefined;
  const matching = voices.filter((voice) => genderOf(voice.name) === gender);
  const neutral = voices.filter((voice) => genderOf(voice.name) === undefined);
  // A voice known to be the other gender is the worst fit, so it is used only as a last resort.
  const pool = matching.length > 0 ? matching : neutral.length > 0 ? neutral : voices;
  const free = pool.find((voice) => !taken.has(voice.id));
  if (free) return free;
  // All taken: share, spreading speakers over the best few.
  const best = pool.filter((voice) => qualityOf(voice) === qualityOf(pool[0]!));
  return best[hashOf(key) % best.length];
}
