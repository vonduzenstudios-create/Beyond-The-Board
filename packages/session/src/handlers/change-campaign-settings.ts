import { accept, reject, type CommandDefinition } from './types';

/** The host replaces their setting overrides; unset settings follow the GM's defaults. */
export const changeCampaignSettings: CommandDefinition<'ChangeCampaignSettings'> = {
  issuers: { player: 'host' },
  // No character acts: refused while the GM is busy rather than queued (ADR 0016 section 1).
  consequential: { actingCharacter: () => undefined },
  notPermitted: 'Only the host can change campaign settings.',
  handle: ({ state }, command) => {
    // A settings request can be in flight when another player starts an encounter.
    if (state.encounter) return reject('not-now', 'Change campaign settings between fights.');
    const { overrides } = command.payload;
    if (JSON.stringify(sortKeys(overrides)) === JSON.stringify(sortKeys(state.campaignOverrides))) {
      return reject('no-change', 'Those settings are already in effect.');
    }
    return accept({
      type: 'CampaignSettingsChanged',
      payload: { overrides },
      audience: { kind: 'everyone' },
    });
  },
};

function sortKeys(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
