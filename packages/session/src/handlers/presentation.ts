import { shownNameOf } from '../disguise';
import { findRecord, isTerminal } from '../adjudication/common';
import type { SessionState } from '../state';
import { accept, reject, type CommandDefinition, type HandlerOutcome } from './types';

/**
 * Presentation (ADR 0016 section 7): the outcome is already committed; the GM's narration holds
 * attention until it is complete, skipped by the host or expired. No client has to acknowledge it.
 */
function presenting(state: SessionState, adjudicationId: number): HandlerOutcome | undefined {
  if (
    state.attention?.adjudicationId !== adjudicationId ||
    state.attention.phase !== 'presenting'
  ) {
    return reject('not-now', 'That outcome is not being presented.');
  }
  return undefined;
}

/**
 * Commits the final narration text once, for recaps and saves. Private text goes to the actor.
 * Accepted after presentation ended too: the host usually skips while the text is still
 * streaming, and the text must still reach the chronicle (ADR 0016 section 7).
 */
export const deliverNarration: CommandDefinition<'DeliverNarration'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM narrates.',
  handle: ({ world, state }, command) => {
    const { adjudicationId, text } = command.payload;
    const found = findRecord(state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (!isTerminal(record)) return reject('not-now', 'That outcome is not settled yet.');
    if (record.narrated) return reject('no-change', 'This outcome has already been narrated.');
    const holder = command.payload.private
      ? { kind: 'character' as const, characterId: record.actorId }
      : { kind: 'party' as const };
    // Record the visible identity at delivery. A later rename or disguise
    // change must not change the result of replaying a conversation.
    const listener = record.targetIds[0];
    const listenerName =
      holder.kind === 'party' &&
      record.intentType === 'talk' &&
      record.targetIds.length === 1 &&
      listener &&
      state.creatures[listener]
        ? shownNameOf(world, state, listener)
        : undefined;
    return accept({
      type: 'NarrationDelivered',
      payload: { adjudicationId, text, holder, ...(listenerName ? { listenerName } : {}) },
      audience: { kind: 'holders', holders: [holder] },
    });
  },
};

export const completePresentation: CommandDefinition<'CompletePresentation'> = {
  issuers: { gm: true },
  notPermitted: 'Only the GM completes narration.',
  handle: ({ state }, command) => {
    const notNow = presenting(state, command.payload.adjudicationId);
    if (notNow) return notNow;
    return accept({
      type: 'PresentationEnded',
      payload: { adjudicationId: command.payload.adjudicationId, reason: 'complete' },
      audience: { kind: 'party' },
    });
  },
};

export const skipPresentation: CommandDefinition<'SkipPresentation'> = {
  issuers: { player: 'host' },
  notPermitted: 'Only the host can skip narration.',
  handle: ({ state }) => {
    if (state.attention?.phase !== 'presenting')
      return reject('not-now', 'Nothing is being narrated.');
    return accept({
      type: 'PresentationEnded',
      payload: { adjudicationId: state.attention.adjudicationId, reason: 'skipped' },
      audience: { kind: 'party' },
    });
  },
};

export const expirePresentation: CommandDefinition<'ExpirePresentation'> = {
  issuers: { system: true },
  notPermitted: 'Only the system expires narration.',
  handle: ({ state, at }, command) => {
    const notNow = presenting(state, command.payload.adjudicationId);
    if (notNow) return notNow;
    const deadline = state.attention!.presentationDeadlineAt;
    if (deadline !== null && at < deadline) return reject('not-now', 'Narration has time left.');
    return accept({
      type: 'PresentationEnded',
      payload: { adjudicationId: command.payload.adjudicationId, reason: 'expired' },
      audience: { kind: 'party' },
    });
  },
};
