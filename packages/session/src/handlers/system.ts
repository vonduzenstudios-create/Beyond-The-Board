import { endEvent, findRecord, isTerminal } from '../adjudication/common';
import { defaultOutcomeEvents, rollEvents } from '../adjudication/resolution';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

/**
 * A waiting state passed its deadline (ADR 0016 section 10). The command names the status and
 * attempt it expires, so a repeat or a late timer for a state that has moved on changes nothing.
 * Before a check: the adjudication times out at no AI cost. After the roll: the committed default
 * outcome applies, so a roll is never lost.
 */
export const expireAdjudication: CommandDefinition<'ExpireAdjudication'> = {
  issuers: { system: true },
  notPermitted: 'Only the system expires adjudications.',
  handle: ({ world, state, at }, command) => {
    const { adjudicationId, status, attempt } = command.payload;
    const found = findRecord(state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (isTerminal(record) || record.status !== status || record.attempt !== attempt) {
      return reject('not-now', 'That adjudication has moved on.');
    }
    if (at < Math.min(record.deadlineAt, record.capAt)) {
      return reject('not-now', 'The deadline has not passed.');
    }
    switch (record.status) {
      case 'pending':
      case 'clarifying':
        return accept(endEvent(state, record, 'timed-out', 'timed-out', at));
      case 'rolled':
        return accept(...defaultOutcomeEvents(world, state, record, at));
      default:
        return reject('not-now', 'A committed check is expired by rolling for it.');
    }
  },
};

/**
 * A player stayed disconnected past the grace period (ADR 0016 section 10). If they hold the GM's
 * attention: before a check, the action is cancelled; awaiting the roll, the system rolls. Their
 * queued actions are dropped. Presentation never waits for anyone, so it is not affected.
 */
export const handleDisconnect: CommandDefinition<'HandleDisconnect'> = {
  issuers: { system: true },
  notPermitted: 'Only the system handles disconnects.',
  handle: ({ world, state, at }, command) => {
    const { playerId } = command.payload;
    if (!state.players[playerId]) return reject('unknown-target', 'Unknown player.');
    const events: PendingEvent[] = [];
    for (const entry of state.actionQueue) {
      if (entry.playerId !== playerId) continue;
      events.push({
        type: 'QueuedActionCancelled',
        payload: { queueId: entry.queueId, characterId: entry.characterId, reason: 'disconnected' },
        audience: { kind: 'party' },
      });
    }
    const active = state.attention ? findRecord(state, state.attention.adjudicationId) : undefined;
    const record = active?.ok ? active.value : undefined;
    if (record && !isTerminal(record)) {
      const theirs =
        record.declaredBy === playerId ||
        state.creatures[record.actorId]?.controlledBy === playerId;
      if (theirs && (record.status === 'pending' || record.status === 'clarifying')) {
        events.push(endEvent(state, record, 'cancelled', 'cancelled', at));
      } else if (theirs && record.status === 'awaiting-roll') {
        // The disconnect only forces the roll; interpretation still follows (scenario S12).
        const rolled = rollEvents(
          world,
          state,
          record,
          { method: 'virtual' },
          'system',
          'disconnect',
          at,
        );
        if ('problem' in rolled) throw new Error(rolled.problem);
        events.push(...rolled);
      }
    }
    if (events.length === 0) return reject('no-change', 'Nothing was waiting on that player.');
    return accept(...events);
  },
};
