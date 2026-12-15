import { accept, reject, type CommandDefinition } from './types';

/** Takes a queued action back before it runs (ADR 0016 section 3). */
export const cancelQueuedAction: CommandDefinition<'CancelQueuedAction'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players cancel queued actions.',
  handle: ({ state, issuer }, command) => {
    const entry = state.actionQueue.find(
      (candidate) => candidate.queueId === command.payload.queueId,
    );
    if (!entry) return reject('unknown-target', 'That action is no longer waiting.');
    const controls = state.creatures[entry.characterId]?.controlledBy;
    if (
      issuer.kind !== 'player' ||
      (issuer.playerId !== entry.playerId && issuer.playerId !== controls)
    ) {
      return reject('not-authorized', 'You can only cancel your own queued actions.');
    }
    return accept({
      type: 'QueuedActionCancelled',
      payload: { queueId: entry.queueId, characterId: entry.characterId, reason: 'cancelled' },
      audience: { kind: 'party' },
    });
  },
};
