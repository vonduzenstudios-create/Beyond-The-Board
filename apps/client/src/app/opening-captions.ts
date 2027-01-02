import type { UiState } from '@btb/ui';

/** Keep subtitles independent of frame rate and motion preferences. If a recording cannot play,
 * leave a readable transcript for the same time as the shot. Never erase a newer message. */
export function openingCaptions(
  target: UiState['subtitle'],
  script: { speaker: string; text: string },
) {
  let owned: typeof script | undefined;
  let transcript = false;
  return (text: string | null, failed = false): void => {
    if (failed) {
      // Several clips can fail in one group. The first failure owns
      // the transcript and its timer until the group ends, even if
      // the reader dismisses it or another speaker takes its place.
      if (transcript) return;
      if (!owned || target.peek() === owned) {
        const fallback = { ...script };
        target.value = fallback;
        setTimeout(() => {
          if (target.peek() === fallback) target.value = null;
        }, 12700);
      }
      transcript = true;
      owned = undefined;
    } else if (text === null) {
      if (owned && target.peek() === owned) target.value = null;
      owned = undefined;
      transcript = false;
    } else if (!transcript && (!owned || target.peek() === owned)) {
      owned = { speaker: script.speaker, text };
      target.value = owned;
    }
  };
}
