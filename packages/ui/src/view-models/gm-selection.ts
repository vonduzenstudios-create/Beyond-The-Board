import type { CampaignSettingOverrides } from '@btb/rules';
import { campaignEditor, type CampaignEditor } from './campaign';
import type { ComparisonScenario, GameMasterProfile } from '@btb/content';
import type { PlayerView } from '@btb/protocol';
import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals-core';

/**
 * Game Master selection: which profile is focused, which comparison scenario is shown, and whether
 * the selector is open. Shared by the desktop screen and, later, the in-VR selector.
 */
export interface GmSelectionModel {
  readonly profiles: readonly GameMasterProfile[];
  readonly scenarios: readonly ComparisonScenario[];
  readonly open: ReadonlySignal<boolean>;
  readonly focused: ReadonlySignal<GameMasterProfile | undefined>;
  readonly scenarioId: Signal<string | undefined>;
  readonly onlyProfile?: string;
  readonly currentId: ReadonlySignal<string | null>;
  readonly campaign: ReadonlySignal<CampaignEditor | undefined>;
  readonly canChoose: ReadonlySignal<boolean>;
  focus(id: string): void;
  confirm(): void;
  reopen(): void;
  close(): void;
}

export interface GmSelectionDeps {
  readonly onlyProfile?: string;
  readonly profiles: readonly GameMasterProfile[];
  readonly scenarios: readonly ComparisonScenario[];
  readonly view: ReadonlySignal<PlayerView | undefined>;
  readonly changeCampaignSettings?: (overrides: CampaignSettingOverrides) => void;
  selectGameMaster(id: string): void;
}

export function createGmSelectionModel(deps: GmSelectionDeps): GmSelectionModel {
  const profiles = [...deps.profiles].sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name),
  );
  const onlyProfile = profiles.find((p) => p.id === deps.onlyProfile)?.id;
  if (onlyProfile)
    profiles.sort((a, b) => Number(b.id === onlyProfile) - Number(a.id === onlyProfile));
  const defaultId =
    onlyProfile ?? profiles.find((profile) => profile.isDefault)?.id ?? profiles[0]?.id;
  const focusedId = signal<string | undefined>(defaultId);
  const focused = computed(() => profiles.find((profile) => profile.id === focusedId.value));
  const forcedOpen = signal(false);
  const currentId = computed(() => deps.view.value?.gameMasterId ?? null);

  return {
    profiles,
    ...(onlyProfile ? { onlyProfile } : {}),
    scenarios: deps.scenarios,
    // Open until a GM is chosen, and whenever the host asks to change.
    open: computed(
      () => deps.view.value !== undefined && (currentId.value === null || forcedOpen.value),
    ),
    focused,
    campaign: computed(() => {
      const profile = focused.value;
      if (!deps.changeCampaignSettings || profile?.id !== 'aldric') return undefined;
      if (currentId.value && currentId.value !== profile.id) return undefined;
      return campaignEditor(
        () => deps.view.value,
        profile.defaultCampaignSettings,
        deps.changeCampaignSettings,
      );
    }),
    scenarioId: signal(deps.scenarios[0]?.id),
    currentId,
    canChoose: computed(() => deps.view.value?.you.isHost ?? false),
    focus(id) {
      if (onlyProfile && id !== onlyProfile) return;
      focusedId.value = id;
    },
    confirm() {
      const id = focusedId.value;
      if (!id) return;
      if (id !== currentId.value) deps.selectGameMaster(id);
      forcedOpen.value = false;
    },
    reopen() {
      focusedId.value = onlyProfile ?? currentId.value ?? defaultId;
      forcedOpen.value = true;
    },
    close() {
      forcedOpen.value = false;
    },
  };
}
