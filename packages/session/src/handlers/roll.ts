import { findRecord } from '../adjudication/common';
import { rollEvents } from '../adjudication/resolution';
import { accept, reject, type CommandDefinition } from './types';

/**
 * The player rolls a committed check, virtually or by entering real dice (ADR 0016 section 6,
 * ADR 0019). Only a record awaiting its roll can be rolled, and the same batch moves it on, so no
 * second result can exist; a resend of the same command id is answered from the ledger.
 */
export const rollCheck: CommandDefinition<'RollCheck'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players roll.',
  handle: ({ world, state, issuer, at }, command) => {
    const found = findRecord(state, command.payload.adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (record.status !== 'awaiting-roll') {
      return reject('not-awaiting-roll', 'There is no roll waiting for this action.');
    }
    if (
      issuer.kind !== 'player' ||
      state.creatures[record.actorId]?.controlledBy !== issuer.playerId
    ) {
      return reject('not-authorized', "Only the acting character's player rolls.");
    }
    const events = rollEvents(
      world,
      state,
      record,
      command.payload.input,
      'player',
      undefined,
      at,
      command.payload.tacticalMind,
    );
    if ('problem' in events) return reject('invalid-dice-entry', events.problem);
    return accept(...events);
  },
};

/**
 * The system rolls virtually when the roll deadline passes or the roller stays disconnected
 * (ADR 0016 section 6). Always virtual: the system cannot roll the player's dice.
 */
export const autoRoll: CommandDefinition<'AutoRoll'> = {
  issuers: { system: true },
  notPermitted: 'Only the system rolls automatically.',
  handle: ({ world, state, at }, command) => {
    const { adjudicationId, reason } = command.payload;
    const found = findRecord(state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (record.status !== 'awaiting-roll') return reject('not-awaiting-roll', 'Nothing to roll.');
    if (reason === 'timeout') {
      const due =
        (record.rollDeadlineAt !== null && at >= record.rollDeadlineAt) || at >= record.capAt;
      if (!due) return reject('not-now', 'The roll deadline has not passed.');
    }
    const events = rollEvents(world, state, record, { method: 'virtual' }, 'system', reason, at);
    if ('problem' in events) throw new Error(events.problem);
    return accept(...events);
  },
};
