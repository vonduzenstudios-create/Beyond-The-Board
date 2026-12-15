import type { GmClock } from '@btb/gm';

/** Real time for the orchestrator on the server: stage timeouts and narration pacing. */
export const realClock: GmClock = {
  now: () => Date.now(),
  after(ms) {
    let handle: ReturnType<typeof setTimeout> | undefined;
    // A cancelled timer never fires (as with the virtual clock).
    const done = new Promise<void>((resolve) => {
      handle = setTimeout(resolve, Math.max(0, ms));
    });
    return { done, cancel: () => clearTimeout(handle) };
  },
};
