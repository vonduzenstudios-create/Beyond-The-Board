import { attackRequest, damageAtZero, deathSave, DYING, type Survival } from '@btb/rules';
import type { GameEventOf } from '@btb/protocol';
import { attackOrSaveModifiers, diceOf, virtualDice } from './combat-tools';
import type { PendingEvent } from './handlers/types';
import type { CreatureRecord, SessionState } from './state';
import { hitPointsOf } from './vitality';
import type { SessionWorld } from './world';

/** Old saves, and manual corrections to zero, may have no counters yet. */
export function survivalOf(world: SessionWorld, c: CreatureRecord): Survival | undefined {
  if (c.faction !== 'party' || c.controlledBy === null || c.exhaustion === 6 || c.familiarOf)
    return;
  const hp = hitPointsOf(world, c);
  if (hp && hp.lost >= hp.maximum) return c.survival ?? DYING;
  return;
}

export function recoveryHours(state: SessionState, events: PendingEvent[]) {
  return virtualDice(
    state,
    { purpose: 'healing', terms: [{ count: 1, sides: 4 }], modifiers: [] },
    events,
  )[0]!.value;
}

export function survivalEvent(
  target: CreatureRecord,
  result: Survival | 'recover',
  label: string,
  roll?: GameEventOf<'SurvivalResolved'>['payload']['roll'],
): PendingEvent {
  return {
    type: 'SurvivalResolved',
    audience: { kind: 'party' },
    payload: {
      characterId: target.entityId,
      ...(roll ? { roll } : {}),
      result,
      label:
        label +
        ' · ' +
        (result === 'recover'
          ? 'regains 1 HP'
          : result.status === 'stable'
            ? 'Stable · 1 HP after ' + result.hours + ' h'
            : result.status === 'dead'
              ? 'Dead'
              : result.successes + ' successes, ' + result.failures + ' failures'),
    },
  };
}

/** Previewing this request must not advance the random state. */
export function deathSaveRequest(state: SessionState, targetId: string) {
  return attackOrSaveModifiers(state, targetId, {
    ...attackRequest([]),
    purpose: 'saving-throw',
  });
}

/** Roll once on passing this initiative slot. A natural 20 also restores the turn. */
export function rollDeathSave(
  state: SessionState,
  target: CreatureRecord,
  track: Extract<Survival, { status: 'dying' }>,
  initiatedBy: 'player' | 'system',
  events: PendingEvent[],
) {
  const request = deathSaveRequest(state, target.entityId);
  const raw = virtualDice(state, request, events);
  const { natural: face, ...dice } = diceOf(request, raw, 'virtual', initiatedBy);
  const result = deathSave(track, face, dice.total, () => recoveryHours(state, events));
  events.push(
    survivalEvent(target, result, 'Death save · d20 ' + face + ' · ' + dice.total + ' vs DC 10', {
      kind: 'death-save',
      dice,
    }),
  );
  return result === 'recover';
}

export function damageSurvival(
  target: CreatureRecord,
  hp: { lost: number; maximum: number },
  amount: number,
  critical: boolean,
  absorbed = 0,
) {
  if (
    target.controlledBy === null ||
    target.faction !== 'party' ||
    target.exhaustion === 6 ||
    target.familiarOf ||
    amount === 0
  )
    return;
  const before = Math.max(0, hp.maximum - hp.lost);
  const result = damageAtZero(target.survival, before, hp.maximum, amount, critical, absorbed);
  if (result) return survivalEvent(target, result, before ? 'Reduced to 0 HP' : 'Damage at 0 HP');
  return;
}
