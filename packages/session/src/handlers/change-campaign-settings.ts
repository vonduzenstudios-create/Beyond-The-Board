import { accept, reject, type CommandDefinition } from './types';

/** Allow a host pause between decisions, including during an idle turn.
 * No pending roll, narration or queued work is interrupted or retimed. */
export const setSessionPaused: CommandDefinition<'SetSessionPaused'> = {
  issuers: { player: 'host' },
  notPermitted: 'Only the host can pause or resume the game.',
  handle: ({ state }, { payload: { revision, paused } }) => {
    // A private delivery can advance lastSeq without notifying the host.
    // Bind this toggle to the current break, and recheck live work below.
    if (revision !== (state.pauseRevision ?? 0))
      return reject('not-now', 'The host has already changed the pause setting.');
    if (!!state.pausedByHost === paused)
      return reject('no-change', 'The game is already in that state.');
    if (
      paused &&
      (!state.gameMasterId || state.attention || state.actionQueue.length || state.encounter?.roll)
    )
      return reject(
        'not-now',
        'Wait until the table is ready and any pending roll or ruling is complete.',
      );
    return accept({
      type: 'SessionPauseChanged',
      payload: { paused },
      audience: { kind: 'everyone' },
    });
  },
};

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
