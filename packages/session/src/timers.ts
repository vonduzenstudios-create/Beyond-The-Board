import type { Command } from '@btb/protocol';
import { activeAdjudication, type SessionState } from './state';

/**
 * The system commands whose deadlines have passed at host time `now` (ADR 0016 section 10). The
 * session has no clock: the host calls this on a tick and submits what it returns as the system
 * issuer. Ids derive from what expires, so a repeated tick is answered from the ledger and a
 * timer for a state that has moved on is rejected without effect.
 */
export function dueTimers(state: SessionState, now: number): Command[] {
  const due: Command[] = [];
  // A combat roll left too long is rolled virtually (ADR 0035), like a check's.
  // It waits while the GM decides: one mechanical ruling at a time.
  const roll = state.attention ? undefined : state.encounter?.roll;
  if (roll && roll.deadlineAt !== null && now >= roll.deadlineAt) {
    due.push({
      id: `sys:combat-roll:${roll.rollId}`,
      type: 'AutoRollCombat',
      payload: { rollId: roll.rollId },
    });
  }
  const attention = state.attention;
  if (!attention) return due;
  if (attention.phase === 'presenting') {
    if (attention.presentationDeadlineAt !== null && now >= attention.presentationDeadlineAt) {
      due.push({
        id: `sys:present:${attention.adjudicationId}`,
        type: 'ExpirePresentation',
        payload: { adjudicationId: attention.adjudicationId },
      });
    }
    return due;
  }
  const record = activeAdjudication(state);
  if (!record) return due;
  switch (record.status) {
    case 'awaiting-roll':
      if ((record.rollDeadlineAt !== null && now >= record.rollDeadlineAt) || now >= record.capAt) {
        due.push({
          id: `sys:autoroll:${record.id}`,
          type: 'AutoRoll',
          payload: { adjudicationId: record.id, reason: 'timeout' },
        });
      }
      break;
    case 'pending':
    case 'clarifying':
    case 'rolled':
      if (now >= Math.min(record.deadlineAt, record.capAt)) {
        due.push({
          id: `sys:expire:${record.id}:${record.status}:${record.attempt}:${record.deadlineAt}`,
          type: 'ExpireAdjudication',
          payload: { adjudicationId: record.id, status: record.status, attempt: record.attempt },
        });
      }
      break;
    default:
      break;
  }
  return due;
}

/** The next host time at which `dueTimers` will return something, or undefined if none. */
export function nextDeadline(state: SessionState): number | undefined {
  const combat = state.attention ? undefined : (state.encounter?.roll?.deadlineAt ?? undefined);
  const other = adjudicationDeadline(state);
  if (combat === undefined) return other;
  return other === undefined ? combat : Math.min(combat, other);
}

function adjudicationDeadline(state: SessionState): number | undefined {
  const attention = state.attention;
  if (!attention) return undefined;
  if (attention.phase === 'presenting') return attention.presentationDeadlineAt ?? undefined;
  const record = activeAdjudication(state);
  if (!record) return undefined;
  if (record.status === 'awaiting-roll') {
    return record.rollDeadlineAt === null
      ? record.capAt
      : Math.min(record.rollDeadlineAt, record.capAt);
  }
  return Math.min(record.deadlineAt, record.capAt);
}
