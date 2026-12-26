import { isCombatQuestion } from '@btb/core';
import { effectOn } from '../combat-tools';
import { TERMS } from '@btb/core';
import type { CombatChoice, CommandOf } from '@btb/protocol';
import {
  ASSIST_RANGE_FEET,
  endEvent,
  enginePreconditions,
  failingPrecondition,
  findRecord,
  isTerminal,
  preconditionMessage,
} from '../adjudication/common';
import { forceConclusion } from '../adjudication/resolution';
import { creatureFootprint, distanceFeet } from '../knowledge';
import { accept, reject, type CommandDefinition, type HandlerOutcome } from './types';
import type { HandlerContext } from './types';
import type { IntentType } from '@btb/rules';
import { isDown } from '../combat';
import { isConscious } from '../vitality';
import type { AdjudicationRecord, CreatureRecord, SessionState } from '../state';
import type { SessionWorld } from '../world';

/**
 * A creative action for the GM (ADR 0016). The session only records it: waiting for the AI
 * happens in the orchestrator. Consequential, so it waits in the queue while attention is held;
 * the session checks the engine's preconditions here and again at every GM answer.
 */
export const declareIntent: CommandDefinition<'DeclareIntent'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players declare actions.',
  consequential: { actingCharacter: (command) => command.payload.actorId },
  handle: (context, command) => declare(context, command.payload),
};

/** Only validated combat commands may reserve a turn for a tactical ruling. */
export function declare(
  { world, state, issuer, at }: HandlerContext,
  { actorId, intentType, targetIds, text }: CommandOf<'DeclareIntent'>['payload'],
  combatChoice?: CombatChoice,
): HandlerOutcome {
  const actor = state.creatures[actorId];
  if (!actor) return reject('unknown-target', `No character "${actorId}".`);
  if (issuer.kind !== 'player' || actor.controlledBy !== issuer.playerId) {
    return reject('not-authorized', 'You can only act for characters you control.');
  }
  if (state.gameMasterId === null) {
    return reject('not-now', `Choose a ${TERMS.gameMaster} first.`);
  }
  if (state.attention !== null) {
    // The session queues consequential commands while attention is held; reaching here would
    // be a bug in that routing.
    return reject('not-now', `The ${TERMS.gameMaster} is busy.`);
  }
  if (
    effectOn(state, actorId, 'paralyzed') &&
    !(intentType === 'talk' && !targetIds.length && isCombatQuestion(text))
  )
    return reject(
      'not-now',
      'Paralyzed. You cannot speak in character. You may ask a combat rules question.',
    );
  const fight = !combatChoice && combatIntentProblem(world, state, actor, intentType);
  if (fight) return fight;
  const engine = enginePreconditions(world, actor, intentType, targetIds, state);
  if (!engine.ok) return { ok: false, rejection: engine.rejection };
  const failed = failingPrecondition(world, state, engine.value);
  if (failed) return reject('precondition-failed', preconditionMessage(world, state, failed));
  return accept({
    type: 'IntentDeclared',
    payload: {
      // The record's id is this event's sequence number (ADR 0016 section 5).
      adjudicationId: state.lastSeq + 1,
      actorId,
      declaredBy: issuer.playerId,
      ...(combatChoice ? { combatChoice } : {}),
      intentType,
      targetIds: [...targetIds],
      text,
      locationId: actor.locationId,
      createdAt: at,
      capAt: at + state.timing.capMs,
      deadlineAt: at + state.timing.startMs,
    },
    audience: { kind: 'party' },
  });
}

/**
 * Free speech and reading people still use DeclareIntent. Paid actions enter
 * through CombatAction only, bound to their own turn. Nothing starts during a roll. A
 * character at 0 Hit Points does nothing until healed or corrected.
 */
function combatIntentProblem(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  intentType: IntentType,
): HandlerOutcome | undefined {
  if (actor.exhaustion === 6)
    return reject('not-now', 'Dead from Exhaustion. A dead character cannot act.');
  if (isDown(world, actor)) return reject('not-now', 'A character at 0 Hit Points cannot act.');
  const encounter = state.encounter;
  if (!encounter) return undefined;
  // A combat roll waiting anywhere comes first, wherever this character is.
  if (encounter.roll) return reject('not-now', 'A roll is waiting first.');
  if (encounter.locationId !== actor.locationId) return undefined;
  if (!COMBAT_FREE_INTENTS.has(intentType)) {
    return reject(
      'not-now',
      'Use the initiative panel or Spellbook for combat actions. You can also name a weapon or spell and its target, talk or read someone.',
    );
  }
  return undefined;
}

const COMBAT_FREE_INTENTS: ReadonlySet<IntentType> = new Set(['talk', 'insight']);

function mayControl(context: HandlerContext, record: AdjudicationRecord): boolean {
  const { issuer, state } = context;
  return (
    issuer.kind === 'player' &&
    (issuer.playerId === record.declaredBy ||
      state.creatures[record.actorId]?.controlledBy === issuer.playerId)
  );
}

/** The player takes back their action, but only before a check is committed. */
export const cancelIntent: CommandDefinition<'CancelIntent'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players cancel their actions.',
  handle: (context, command) => {
    const found = findRecord(context.state, command.payload.adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (!mayControl(context, record)) {
      return reject('not-authorized', 'Only the player who declared it can cancel it.');
    }
    if (isTerminal(record)) return reject('not-now', 'That action is already over.');
    if (record.status !== 'pending' && record.status !== 'clarifying') {
      return reject('not-now', 'The check is committed: the roll must be made.');
    }
    return accept(endEvent(context.state, record, 'cancelled', 'cancelled', context.at));
  },
};

export const answerClarification: CommandDefinition<'AnswerClarification'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players answer the GM.',
  handle: (context, command) => {
    const found = findRecord(context.state, command.payload.adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (!mayControl(context, record)) {
      return reject('not-authorized', 'The GM asked the player who declared the action.');
    }
    if (record.status !== 'clarifying')
      return reject('not-now', 'The GM is not waiting for an answer.');
    // Anything picked on the board with the answer is checked like a declared target (task #86).
    const picked = command.payload.targetIds ?? [];
    const actor = context.state.creatures[record.actorId];
    if (record.combatChoice && picked.some((id) => !record.targetIds.includes(id)))
      return reject('not-now', 'Cancel and choose the new target on your turn.');
    if (picked.length > 0) {
      if (!actor) return reject('unknown-target', 'The actor is not in play.');
      const engine = enginePreconditions(
        context.world,
        actor,
        record.intentType,
        picked,
        context.state,
      );
      if (!engine.ok) return { ok: false, rejection: engine.rejection };
      const failed = failingPrecondition(context.world, context.state, engine.value);
      if (failed) {
        return reject(
          'precondition-failed',
          preconditionMessage(context.world, context.state, failed),
        );
      }
    }
    return accept({
      type: 'ClarificationAnswered',
      payload: {
        adjudicationId: record.id,
        text: command.payload.text,
        ...(picked.length > 0 ? { targetIds: [...picked] } : {}),
        deadlineAt: Math.min(context.at + context.state.timing.startMs, record.capAt),
      },
      audience: { kind: 'party' },
    });
  },
};

function participantProblem(
  context: HandlerContext,
  record: AdjudicationRecord,
  characterId: string,
): HandlerOutcome | undefined {
  const { state, issuer, world } = context;
  const character = state.creatures[characterId];
  if (!character) return reject('unknown-target', `No character "${characterId}".`);
  if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
    return reject('not-authorized', 'You can only act for characters you control.');
  }
  if (characterId === record.actorId)
    return reject('not-now', 'The actor cannot assist themselves.');
  // Down means down (ADR 0035): at 0 Hit Points a character neither helps nor joins in.
  if (!isConscious(world, character) || effectOn(state, characterId, 'paralyzed'))
    return reject('precondition-failed', 'That character cannot act.');
  const actor = state.creatures[record.actorId];
  if (!actor || actor.locationId !== character.locationId) {
    return reject('precondition-failed', 'Your character is not there.');
  }
  if (
    distanceFeet(creatureFootprint(world, actor), creatureFootprint(world, character)) >
    ASSIST_RANGE_FEET
  ) {
    return reject('precondition-failed', `Get within ${ASSIST_RANGE_FEET} feet to help.`);
  }
  return undefined;
}

/**
 * Help or join in before the check is committed (participation window, ADR 0016 section 4). An
 * assisting character proficient in the check's skill gives advantage (SRD 5.2.1 Help action).
 */
export const assist: CommandDefinition<'Assist'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players assist.',
  handle: (context, command) => {
    const { adjudicationId, characterId, kind, text } = command.payload;
    const found = findRecord(context.state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (record.status !== 'pending' && record.status !== 'clarifying') {
      return reject('window-closed', 'Help must be offered before the check is set.');
    }
    const problem = participantProblem(context, record, characterId);
    if (problem) return problem;
    if (record.participants.some((participant) => participant.characterId === characterId)) {
      return reject('no-change', 'That character is already helping.');
    }
    return accept({
      type: 'ParticipantJoined',
      payload: { adjudicationId, characterId, kind, text },
      audience: { kind: 'party' },
    });
  },
};

/** Answers a GM request for participation, within its window. */
export const participate: CommandDefinition<'Participate'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players answer the GM.',
  handle: (context, command) => {
    const { adjudicationId, characterId, text } = command.payload;
    const found = findRecord(context.state, adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    const window = record.participation;
    if (isTerminal(record) || !window || context.at > window.deadlineAt) {
      return reject('window-closed', 'The GM is no longer asking.');
    }
    if (!window.characterIds.includes(characterId)) {
      return reject('window-closed', 'The GM did not ask that character.');
    }
    const character = context.state.creatures[characterId];
    if (
      !character ||
      context.issuer.kind !== 'player' ||
      character.controlledBy !== context.issuer.playerId
    ) {
      return reject('not-authorized', 'You can only act for characters you control.');
    }
    // Down means down (ADR 0035): at 0 Hit Points a character does not answer the GM either.
    if (
      !isConscious(context.world, character) ||
      effectOn(context.state, characterId, 'paralyzed')
    ) {
      return reject('precondition-failed', 'That character cannot act.');
    }
    if (
      record.participants.some(
        (participant) =>
          participant.characterId === characterId && participant.kind === 'requested',
      )
    ) {
      return reject('no-change', 'That character has already answered.');
    }
    return accept({
      type: 'ParticipantJoined',
      payload: { adjudicationId, characterId, kind: 'requested', text },
      audience: { kind: 'party' },
    });
  },
};

/**
 * The host (or the system, when the session closes) ends an adjudication. Before a check is
 * committed it is simply cancelled; after, the check is rolled if needed and the committed default
 * outcome applies, so a check cannot be escaped (ADR 0016 section 10).
 */
export const cancelAdjudication: CommandDefinition<'CancelAdjudication'> = {
  issuers: { player: 'host', system: true },
  notPermitted: 'Only the host can stop an adjudication.',
  handle: ({ world, state, at }, command) => {
    const found = findRecord(state, command.payload.adjudicationId);
    if (!found.ok) return { ok: false, rejection: found.rejection };
    const record = found.value;
    if (isTerminal(record)) return reject('not-now', 'That adjudication is already over.');
    if (record.status === 'pending' || record.status === 'clarifying') {
      return accept(endEvent(state, record, 'cancelled', 'cancelled', at));
    }
    return accept(...forceConclusion(world, state, record, 'cancelled', at));
  },
};
