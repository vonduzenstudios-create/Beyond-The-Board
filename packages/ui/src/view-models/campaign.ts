import type { PlayerView } from '@btb/protocol';
import {
  CampaignSettingOverridesSchema,
  type CampaignSettingOverrides,
  type CampaignSettings,
} from '@btb/rules';

export interface CampaignEditor {
  readonly key: string;
  readonly defaults: CampaignSettings;
  readonly overrides: CampaignSettingOverrides;
  readonly locked: string | null;
  apply(draft: CampaignDraft): boolean;
}

export interface CampaignDraft {
  readonly difficulty: string;
  readonly dcVisibility: string;
  readonly seconds: string | null;
}

export function campaignDraft(overrides: CampaignSettingOverrides): CampaignDraft {
  return {
    difficulty: overrides.difficulty ?? '',
    dcVisibility: overrides.dcVisibility ?? '',
    seconds:
      overrides.rollTimeoutSeconds === 0
        ? 'off'
        : (overrides.rollTimeoutSeconds?.toString() ?? null),
  };
}

/** The command replaces all overrides. Only replace the fields edited here. */
export function campaignChanges(current: CampaignSettingOverrides, draft: CampaignDraft) {
  if (draft.seconds !== null && draft.seconds !== 'off' && !/^[1-9]\d*$/.test(draft.seconds))
    return undefined;
  const { difficulty, dcVisibility, rollTimeoutSeconds, ...rest } = current;
  const result = CampaignSettingOverridesSchema.safeParse({
    ...rest,
    ...(draft.difficulty ? { difficulty: draft.difficulty } : {}),
    ...(draft.dcVisibility ? { dcVisibility: draft.dcVisibility } : {}),
    ...(draft.seconds === null
      ? {}
      : { rollTimeoutSeconds: draft.seconds === 'off' ? 0 : Number(draft.seconds) }),
  });
  if (!result.success) return undefined;
  return {
    overrides: result.data,
    changed:
      result.data.difficulty !== difficulty ||
      result.data.dcVisibility !== dcVisibility ||
      result.data.rollTimeoutSeconds !== rollTimeoutSeconds,
  };
}

function lockReason(view: PlayerView) {
  if (view.attention) return 'Wait for the current ruling and narration to finish.';
  if (view.locations.some((board) => board.encounter))
    return 'Change campaign settings between fights.';
  return null;
}

// A draft must not replace changes made by a second host connection. Unrelated moves
// may advance the sequence while the panel is open and should not erase local edits.
function revision(view: PlayerView) {
  return JSON.stringify([view.sessionId, view.gameMasterId, view.campaignSettings.overrides]);
}

export function campaignEditor(
  read: () => PlayerView | undefined,
  defaults: CampaignSettings,
  submit: (overrides: CampaignSettingOverrides) => void,
): CampaignEditor | undefined {
  const view = read();
  if (!view?.you.isHost) return undefined;
  const key = revision(view);
  const overrides = view.campaignSettings.overrides;
  return {
    key,
    defaults,
    overrides,
    locked: lockReason(view),
    apply(draft) {
      const latest = read();
      if (!latest?.you.isHost || lockReason(latest) || revision(latest) !== key) return false;
      const next = campaignChanges(overrides, draft);
      if (!next?.changed) return false;
      submit(next.overrides);
      return true;
    },
  };
}
