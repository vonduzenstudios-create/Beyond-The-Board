import type { Signal } from '@preact/signals';
import type { RollMethod } from '@btb/rules';
import type { UiState } from '@btb/ui';

export type PreferenceStore = () => Pick<Storage, 'getItem' | 'setItem'>;

/** The player's own default roll method, kept in this browser (ADR 0019). */
export function rollPreferences(storage: PreferenceStore = () => localStorage) {
  const key = 'btb.rollMethod';
  return {
    get: (): RollMethod | undefined => {
      try {
        const stored = storage().getItem(key);
        return stored === 'manual' || stored === 'virtual' ? stored : undefined;
      } catch {
        return undefined;
      }
    },
    set: (method: RollMethod): void => {
      try {
        storage().setItem(key, method);
      } catch {
        // The in-memory preference remains available for this session.
      }
    },
  };
}

export function rememberControl<T extends number | boolean>(
  control: Signal<T>,
  storage: PreferenceStore,
  key: string,
  choices: readonly T[],
) {
  try {
    const value = storage().getItem(key);
    const chosen = choices.find((choice) => String(choice) === value);
    if (chosen !== undefined) control.value = chosen;
  } catch {
    // Storage may be disabled. The control still works for this session.
  }
  let current = control.value;
  return control.subscribe((next) => {
    if (next === current) return;
    current = next;
    try {
      storage().setItem(key, String(next));
    } catch {
      // Retain the session preference even if the write fails.
    }
  });
}

export function rememberResolution(
  percent: UiState['renderPercent'],
  storage: PreferenceStore = () => localStorage,
) {
  return rememberControl(percent, storage, 'btb.renderPercent', [50, 75, 100]);
}
export function rememberReadingSize(
  percent: UiState['readingPercent'],
  storage: PreferenceStore = () => localStorage,
) {
  return rememberControl(percent, storage, 'btb.readingPercent', [100, 125, 150]);
}

export function rememberTableHeight(
  height: UiState['tableHeight'],
  storage: PreferenceStore = () => localStorage,
) {
  return rememberControl(height, storage, 'btb.tableHeight', [-1, 0, 1]);
}

export function rememberBackgroundLimit(
  enabled: UiState['limitBackground'],
  storage: PreferenceStore = () => localStorage,
) {
  return rememberControl(enabled, storage, 'btb.limitBackground', [false, true]);
}

export function rememberFrameLimit(
  limit: UiState['frameLimit'],
  storage: PreferenceStore = () => localStorage,
) {
  return rememberControl(limit, storage, 'btb.frameLimit', [0, 30, 60]);
}

/** Gate only drawing. Camera, input, session and animation updates still
 * run each tick. Accumulate from the last deadline to avoid rate drift on
 * high refresh displays. Drop missed frames rather than queueing them. */
export class DesktopFrameLimit {
  private next = 0;
  private previous = -1;
  private rate: 0 | 15 | 30 | 60 = 0;

  /** Last draw decision, including background limits and dice playback. */
  get activeLimit() {
    return this.rate;
  }

  reset() {
    this.rate = 0;
  }
  shouldDraw(now: number, preferred: 0 | 30 | 60, bypass: boolean, background = false): boolean {
    const limit = background ? 15 : preferred;
    if (bypass || limit === 0 || !Number.isFinite(now)) {
      this.reset();
      return true;
    }
    const period = 1000 / limit;
    if (this.rate !== limit || now < this.previous) {
      this.rate = limit;
      this.next = now;
    }
    this.previous = now;
    // Allow a tenth of a millisecond of timestamp rounding.
    if (now + 0.1 < this.next) return false;
    this.next = (now >= this.next + period ? now : this.next) + period;
    return true;
  }
}
