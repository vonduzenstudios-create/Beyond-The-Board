import type { PlayerView } from '@btb/protocol';
import { computed, signal, type ReadonlySignal } from '@preact/signals-core';

/** One character a player may choose for their slot, in words for the picker. */
export interface CharacterOption {
  readonly templateId: string;
  readonly name: string;
  /** "Rogue 3 (Thief) · Halfling · Criminal", or empty for a stat block. */
  readonly line: string;
  readonly hitPoints?: number;
  readonly armorClass?: number;
}

export interface CharacterChoiceSlot {
  readonly characterId: string;
  /** The template the session has for the slot now. */
  readonly chosen: string;
  readonly options: readonly CharacterOption[];
}

/**
 * Choosing your character (slice S3), before the GM is chosen. Picking an option asks the session
 * at once, so the board, the sheet and everyone else see it; "confirm" only closes the picker.
 * Shared by the desktop screen and, later, the table flow and the in-VR picker.
 */
export interface CharacterChoiceModel {
  readonly open: ReadonlySignal<boolean>;
  readonly slots: ReadonlySignal<readonly CharacterChoiceSlot[]>;
  choose(characterId: string, templateId: string): void;
  confirm(): void;
}

export interface CharacterChoiceDeps {
  readonly view: ReadonlySignal<PlayerView | undefined>;
  /** The option in words, from public content; undefined if this client does not have it. */
  describe(templateId: string): CharacterOption | undefined;
  chooseCharacter(characterId: string, templateId: string): void;
}

export function createCharacterChoiceModel(deps: CharacterChoiceDeps): CharacterChoiceModel {
  const confirmed = signal(false);
  const slots = computed((): readonly CharacterChoiceSlot[] =>
    (deps.view.value?.characterChoices ?? []).map((choice) => ({
      characterId: choice.characterId,
      chosen: choice.templateId,
      options: choice.options.map(
        (templateId) => deps.describe(templateId) ?? { templateId, name: templateId, line: '' },
      ),
    })),
  );
  return {
    // Open while the session still takes a choice (until a GM is chosen) and you have not moved on.
    open: computed(() => slots.value.length > 0 && !confirmed.value),
    slots,
    choose(characterId, templateId) {
      const slot = slots.value.find((candidate) => candidate.characterId === characterId);
      if (!slot || slot.chosen === templateId) return;
      if (!slot.options.some((option) => option.templateId === templateId)) return;
      deps.chooseCharacter(characterId, templateId);
    },
    confirm() {
      confirmed.value = true;
    },
  };
}
