import { applyPending } from '../adjudication/consequences';
import {
  attackRollRequest,
  continueCombat,
  encounterToStart,
  endEncounterEvents,
  findAttack,
  nextTurnEvents,
  profileOf,
  reachProblem,
  resolveCombatRoll,
  startEncounterEvents,
} from '../combat';
import { isConscious } from '../vitality';
import { isCreatureVisibleToParty } from '../knowledge';
import type { CreatureRecord } from '../state';
import { effectiveSettings } from '../adjudication/common';
import {
  accept,
  reject,
  type CommandDefinition,
  type HandlerContext,
  type HandlerOutcome,
} from './types';

/** Combat commands (ADR 0035). The session runs the fight; these are a player's choices in it. */

function ownCharacter(
  { state, issuer }: HandlerContext,
  characterId: string,
): CreatureRecord | HandlerOutcome {
  const character = state.creatures[characterId];
  if (!character) return reject('unknown-target', `No character "${characterId}".`);
  if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
    return reject('not-authorized', 'You can only act for characters you control.');
  }
  return character;
}

const isOutcome = (value: CreatureRecord | HandlerOutcome): value is HandlerOutcome =>
  'ok' in value;

/**
 * The character's own turn, the one the command was sent for (`turnId`), with nothing waiting to
 * be rolled and the GM free. A choice sent for an earlier turn or an earlier fight is refused and
 * changes nothing.
 */
function onTurn(
  { world, state }: HandlerContext,
  character: CreatureRecord,
  turnId: number | undefined,
): HandlerOutcome | undefined {
  const encounter = state.encounter;
  if (!encounter) return reject('not-now', 'No fight is under way.');
  if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
  if (encounter.roll) return reject('not-now', 'A roll is waiting first.');
  if (encounter.turn?.creatureId !== character.entityId || turnId !== encounter.turn.turnId) {
    return reject('not-your-turn', 'It is not your turn.');
  }
  if (!isConscious(world, character))
    return reject('not-now', 'An unconscious character cannot act.');
  return undefined;
}

/** A creature the party can see; one it cannot see is answered as if it were not there at all. */
function seenTarget(context: HandlerContext, targetId: string): CreatureRecord | undefined {
  const target = context.state.creatures[targetId];
  return target && isCreatureVisibleToParty(context.world, context.state, target)
    ? target
    : undefined;
}

export const startEncounter: CommandDefinition<'StartEncounter'> = {
  issuers: { player: 'any', gm: true },
  notPermitted: 'Only players and the Game Master start a fight.',
  handle: (context, command) => {
    const { world, state, issuer, at } = context;
    const { characterId, encounterId } = command.payload;
    if (state.encounter) return reject('not-now', 'A fight is already under way.');
    let locationId: string;
    let startedBy: string | undefined;
    if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
    if (issuer.kind === 'gm') {
      const authored = world.adventure.encounters.find((e) => e.id === encounterId);
      if (!authored) return reject('unknown-target', 'Name the encounter to start.');
      locationId = authored.locationId;
    } else {
      if (characterId === undefined) return reject('unknown-target', 'Name the character.');
      const character = ownCharacter(context, characterId);
      if (isOutcome(character)) return character;
      if (!isConscious(world, character)) return reject('not-now', `${characterId} is down.`);
      locationId = character.locationId;
      startedBy = characterId;
    }
    const encounter = encounterToStart(world, state, locationId, encounterId);
    if (typeof encounter === 'string') return reject('unknown-target', encounter);
    const events = startEncounterEvents(world, state, encounter, startedBy, at);
    if (typeof events === 'string') return reject('not-now', events);
    return accept(...events);
  },
};

export const combatAttack: CommandDefinition<'CombatAttack'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players attack with their characters.',
  handle: (context, command) => {
    const { world, state, at } = context;
    const { characterId, targetId, attackId } = command.payload;
    const attacker = ownCharacter(context, characterId);
    if (isOutcome(attacker)) return attacker;
    const target = seenTarget(context, targetId);
    if (!target) return reject('unknown-target', 'That target is not here.');
    if (!state.encounter) {
      // A choice made for a turn of a fight that is over is late: it starts nothing.
      if (command.payload.turnId !== undefined) {
        return reject('not-your-turn', 'That turn is over.');
      }
      // Aggression starts the fight it belongs to; everyone rolls Initiative first.
      const encounter = world.adventure.encounters.find((e) => e.foes.includes(targetId));
      if (!encounter) return reject('not-now', 'No fight is under way.');
      if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
      if (!isConscious(world, attacker)) {
        return reject('not-now', 'An unconscious character cannot act.');
      }
      const startable = encounterToStart(world, state, attacker.locationId, encounter.id);
      if (typeof startable === 'string') return reject('unknown-target', startable);
      const events = startEncounterEvents(world, state, startable, characterId, at);
      if (typeof events === 'string') return reject('not-now', events);
      return accept(...events);
    }
    const problem = onTurn(context, attacker, command.payload.turnId);
    if (problem) return problem;
    const encounter = state.encounter;
    if (encounter.turn!.actionUsed)
      return reject('not-your-turn', 'You have used your action this turn.');
    const attack = findAttack(world, attacker, attackId);
    if (!attack) return reject('unknown-target', 'Your character has no such attack.');
    const mine = encounter.combatants.find((c) => c.creatureId === characterId)!;
    const theirs = encounter.combatants.find((c) => c.creatureId === targetId);
    if (!theirs || theirs.fled)
      return reject('unknown-target', 'That creature is not in this fight.');
    if (theirs.side === mine.side)
      return reject('unknown-target', 'That creature is on your side.');
    if (!isConscious(world, target))
      return reject('unknown-target', 'That creature is already down.');
    const reach = reachProblem(world, state, attacker, target, attack);
    if (reach) return reject('unreachable', reach);
    const timeout = effectiveSettings(world, state).rollTimeoutSeconds;
    return accept({
      type: 'CombatRollRequested',
      payload: {
        encounterId: encounter.encounterId,
        kind: 'attack',
        creatureId: characterId,
        targetId,
        attackId,
        attackName: attack.name,
        request: attackRollRequest(world, state, attacker, target, attack),
        deadlineAt: timeout > 0 ? at + timeout * 1000 : null,
      },
      audience: { kind: 'party' },
    });
  },
};

export const combatDash: CommandDefinition<'CombatDash'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players act for their characters.',
  handle: (context, command) => {
    const { world, state } = context;
    const character = ownCharacter(context, command.payload.characterId);
    if (isOutcome(character)) return character;
    const problem = onTurn(context, character, command.payload.turnId);
    if (problem) return problem;
    const turn = state.encounter!.turn!;
    if (turn.actionUsed) return reject('not-your-turn', 'You have used your action this turn.');
    const speed = profileOf(world, character)!.speedFeet;
    return accept({
      type: 'CombatDashed',
      payload: {
        encounterId: state.encounter!.encounterId,
        creatureId: character.entityId,
        movementFeet: turn.movementLeftFeet + speed,
      },
      audience: { kind: 'party' },
    });
  },
};

export const endTurn: CommandDefinition<'EndTurn'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players end their turns.',
  handle: (context, command) => {
    const { world, state, at } = context;
    const character = ownCharacter(context, command.payload.characterId);
    if (isOutcome(character)) return character;
    const problem = onTurn(context, character, command.payload.turnId);
    if (problem) return problem;
    const next = nextTurnEvents(world, state);
    return accept(...next, ...continueCombat(world, applyPending(state, next), at));
  },
};

export const rollCombat: CommandDefinition<'RollCombat'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players roll.',
  handle: (context, command) => {
    const { world, state, at } = context;
    const character = ownCharacter(context, command.payload.characterId);
    if (isOutcome(character)) return character;
    const roll = state.encounter?.roll;
    // Bound to the prompt answered: a late or repeated answer never settles the next roll.
    if (!roll || roll.creatureId !== character.entityId || roll.rollId !== command.payload.rollId) {
      return reject('not-awaiting-roll', 'There is no roll waiting for this character.');
    }
    if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
    const events = resolveCombatRoll(world, state, command.payload.input, 'player', at);
    if ('problem' in events) return reject('invalid-dice-entry', events.problem);
    return accept(...events);
  },
};

export const endEncounter: CommandDefinition<'EndEncounter'> = {
  issuers: { player: 'host', gm: true },
  notPermitted: 'Only the Game Master or the host stops a fight.',
  handle: ({ world, state }, command) => {
    if (state.encounter?.encounterId !== command.payload.encounterId) {
      return reject('not-now', 'That fight is not under way.');
    }
    return accept(...endEncounterEvents(world, state, 'stopped'));
  },
};

/** The system rolls a combat roll virtually once its deadline has passed. */
export const autoRollCombat: CommandDefinition<'AutoRollCombat'> = {
  issuers: { system: true },
  notPermitted: 'Only the system rolls automatically.',
  handle: ({ world, state, at }, command) => {
    const roll = state.encounter?.roll;
    if (!roll || roll.rollId !== command.payload.rollId)
      return reject('not-awaiting-roll', 'Nothing to roll.');
    if (roll.deadlineAt === null || at < roll.deadlineAt) {
      return reject('not-now', 'The roll deadline has not passed.');
    }
    // One mechanical ruling at a time: the fight waits while the GM decides (ADR 0035).
    if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
    const events = resolveCombatRoll(world, state, { method: 'virtual' }, 'system', at);
    if ('problem' in events) throw new Error(events.problem);
    return accept(...events);
  },
};
