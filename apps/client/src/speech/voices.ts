import { hashOf, type Gender } from './profiles';

/** The few things this feature needs to know about a device voice. */
export interface DeviceVoice {
  readonly id: string;
  readonly name: string;
  readonly lang: string;
  /** Installed on the device (no network, no account, no cost). */
  readonly local: boolean;
}

const MALE_NAMES =
  /\b(david|mark|george|james|richard|guy|ryan|sean|alfie|christopher|eric|steffan|brian|andrew|davis|jason|tony|roger|alex|daniel|fred|tom|lee|oliver|rishi|aaron|arthur|gordon|evan|nathan|reed|rocko|eddy|ralph|junior|albert|bruce|jacques|thomas|matthew|liam|noah|guy|william|henry|stefan|paul|ravi|hemant|mike|jorge|diego|male)\b/i;
const FEMALE_NAMES =
  /\b(zira|hazel|susan|samantha|karen|moira|tessa|victoria|allison|ava|kate|fiona|serena|jenny|aria|sonia|libby|emma|michelle|ana|nicky|joanna|salli|kendra|kimberly|ivy|amy|ruth|catherine|linda|heather|sara|veena|shelley|flo|sandy|grandma|bella|nora|jane|clara|olivia|mia|female)\b/i;

export function genderOf(name: string): Gender | undefined {
  // "Female" contains "male", so it is checked first.
  if (/\bfemale\b/i.test(name)) return 'female';
  if (FEMALE_NAMES.test(name)) return 'female';
  if (MALE_NAMES.test(name)) return 'male';
  return undefined;
}

/**
 * The device voices this feature may use: installed locally and speaking English. A voice that
 * streams from a network service is left out on purpose (this feature never leaves the device).
 */
export function usableVoices(all: readonly DeviceVoice[]): DeviceVoice[] {
  return all
    .filter((voice) => voice.local && /^en([-_]|$)/i.test(voice.lang))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * A voice for a speaker. Prefers the wanted gender, then voices nobody else has taken, so
 * characters sound different where the device allows; the same key and the same device voices
 * give the same voice every time.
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
  const free = pool.filter((voice) => !taken.has(voice.id));
  const candidates = free.length > 0 ? free : pool;
  return candidates[hashOf(key) % candidates.length];
}
