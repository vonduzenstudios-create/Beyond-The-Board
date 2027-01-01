import type { Signal } from '@preact/signals';
import type { UiState } from '@btb/ui';

export type PreferenceStore = () => Pick<Storage, 'getItem' | 'setItem'>;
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
