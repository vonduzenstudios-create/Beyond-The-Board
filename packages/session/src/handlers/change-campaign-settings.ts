import { accept, reject, type CommandHandler } from './types';

/** The host replaces their setting overrides; unset settings follow the GM's defaults. */
export const changeCampaignSettings: CommandHandler<'ChangeCampaignSettings'> = (
  { state, issuer },
  command,
) => {
  if (!issuer.isHost)
    return reject('not-authorized', 'Only the host can change campaign settings.');
  const { overrides } = command.payload;
  if (JSON.stringify(sortKeys(overrides)) === JSON.stringify(sortKeys(state.campaignOverrides))) {
    return reject('no-change', 'Those settings are already in effect.');
  }
  return accept({
    type: 'CampaignSettingsChanged',
    payload: { overrides },
    audience: { kind: 'everyone' },
  });
};

function sortKeys(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
