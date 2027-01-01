import { activity, effectOn, halfSpeedFeet } from '../combat-tools';
import { ammunitionFor } from '../ammunition';
import { cast } from './cast';
import { tacticalRuling } from './tactical-ruling';
import { tactics } from './tactics';
import { combatLoadout } from '../combat-magic';
import { creatureFootprint, distanceFeet } from '../knowledge';
import { applyPending } from '../adjudication/consequences';
import {
  attackRollRequest,
  cleaveTarget,
  extraAttackCost,
  canReckless,
  canUseSavageAttacker,
  canGreatWeaponFight,
  clearPath,
  combatSpeed,
  hasAttackAlly,
  sneakDice,
  cunningPoisonDc,
  cunningTripDc,
  masteryPushDirection,
  lightAttack,
  versatileAttack,
  continueCombat,
  encounterToStart,
  endEncounterEvents,
  findAttack,
  nextTurnEvents,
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
  ending = false,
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
  if (!ending && effectOn(state, character.entityId, 'paralyzed'))
    return reject('not-now', 'Paralyzed. You can only end your turn.');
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
    const { bonusAttack, nonlethal, sneak } = command.payload;
    const turn = encounter.turn!;
    const attackAction = bonusAttack
      ? undefined
      : extraAttackCost(world, state, attacker, attackId);
    if (!bonusAttack && turn.actionUsed && !attackAction)
      return reject(
        'not-your-turn',
        turn.extraAttacks?.length
          ? 'Loading allows one shot per action. Choose another weapon or strike unarmed.'
          : 'You have used your action this turn.',
      );
    const attack = findAttack(world, attacker, attackId, state);
    if (!attack) return reject('unknown-target', 'Your character has no such attack.');
    if (command.payload.savageAttacker && !canUseSavageAttacker(world, state, attacker, attack))
      return reject(
        'not-now',
        'Savage Attacker needs an unused benefit and a weapon with damage dice.',
      );
    const grip = command.payload.twoHanded ? versatileAttack(state, attacker, attack) : undefined;
    if (command.payload.twoHanded && (!grip || bonusAttack))
      return reject('not-now', 'Choose a Versatile melee weapon and keep both hands free.');
    if (
      command.payload.greatWeaponFighting &&
      (bonusAttack || !canGreatWeaponFight(world, state, attacker, attack, !!grip))
    )
      return reject(
        'not-now',
        'Great Weapon Fighting requires training and a melee weapon held in both hands.',
      );
    if (
      command.payload.topple &&
      (!attack.toppleDc || command.payload.graze || command.payload.slow)
    )
      return reject('not-now', 'Choose a weapon with the Topple mastery.');
    if (command.payload.graze && (!attack.grazeDamage || command.payload.slow))
      return reject('not-now', 'Choose a trained Graze weapon with a positive ability modifier.');
    if (command.payload.slow && !attack.slow)
      return reject('not-now', 'Choose a weapon with the Slow mastery.');
    if (ammunitionFor(world, attacker, attack.id)?.left === 0)
      return reject('not-now', 'No matching ammunition left. Choose a different weapon.');
    if (bonusAttack && !lightAttack(world, state, attacker, attack))
      return reject('not-now', 'First attack with a different Light weapon this turn.');
    if (nonlethal && attack.type !== 'melee')
      return reject('not-now', 'Only a melee attack can knock a creature out.');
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
    const { cleaveTargetId } = command.payload;
    if (cleaveTargetId && !cleaveTarget(world, state, attacker, target, attack, cleaveTargetId))
      return reject(
        'not-now',
        'Cleave needs another foe within 5 feet of the first and within reach of the trained weapon.',
      );
    if (
      command.payload.pushFeet &&
      (!attack.push ||
        command.payload.slow ||
        command.payload.graze ||
        command.payload.topple ||
        !masteryPushDirection(world, attacker, target))
    )
      return reject(
        'not-now',
        'Push requires a trained weapon and a Large or smaller target in a straight grid line.',
      );
    if (command.payload.reckless && !canReckless(world, state, attacker))
      return reject('not-now', 'Declare Reckless Attack with your first attack roll this turn.');
    const declarations = command.payload.reckless
      ? [
          activity(state, characterId, 'declares Reckless Attack', {
            effect: {
              kind: 'reckless',
              // Reckless Attack must be declared during Rage. Entering Rage later
              // on the same turn cannot qualify the second attack retroactively.
              ...(effectOn(state, characterId, 'rage') ? { source: 'rage' } : {}),
              creatureId: characterId,
              targetId: characterId,
              round: encounter.round,
            },
          }),
        ]
      : [];
    const committed = declarations.length ? applyPending(state, declarations) : state;
    const eligible = sneak === false ? 0 : sneakDice(world, committed, attacker, target, attack);
    const poisonDc = command.payload.cunningPoison
      ? cunningPoisonDc(world, attacker, attack, eligible)
      : undefined;
    if (
      command.payload.cunningPoison &&
      (command.payload.cunningTrip || command.payload.cunningWithdraw || !poisonDc)
    )
      return reject(
        'not-now',
        'Poison requires a Poisoner’s Kit and an eligible Sneak Attack without another Cunning Strike.',
      );
    const tripDc = command.payload.cunningTrip
      ? cunningTripDc(world, attacker, target, attack, eligible)
      : undefined;
    if (command.payload.cunningTrip && !tripDc)
      return reject(
        'not-now',
        'Trip requires Cunning Strike and an eligible Sneak Attack against a Large or smaller creature.',
      );
    const withdraw = command.payload.cunningWithdraw;
    if (
      withdraw &&
      (tripDc ||
        eligible < 2 ||
        attack.damage.kind !== 'dice' ||
        halfSpeedFeet(world, committed, attacker) < 5 ||
        !combatLoadout(world, attacker).cunningWithdraw)
    )
      return reject(
        'not-now',
        'Withdraw needs an eligible Sneak Attack, no Trip and at least 10 ft of Speed.',
      );
    const extra = eligible - (tripDc || poisonDc || withdraw ? 1 : 0);
    if (sneak && !extra)
      return reject(
        'not-now',
        'Sneak Attack needs a Finesse or Ranged weapon, Advantage or an ally next to the target, no Disadvantage and an unused Sneak Attack this turn.',
      );
    const timeout = effectiveSettings(world, state).rollTimeoutSeconds;
    return accept(...declarations, {
      type: 'CombatRollRequested',
      payload: {
        encounterId: encounter.encounterId,
        kind: 'attack',
        creatureId: characterId,
        targetId,
        attackId,
        attackName:
          (grip ?? attack).name +
          (extra ? ' + Sneak Attack (' + extra + 'd6)' : '') +
          (poisonDc
            ? ' · Cunning Strike · Poison'
            : tripDc
              ? ' · Cunning Strike · Trip'
              : withdraw
                ? ' · Cunning Strike · Withdraw'
                : ''),
        ...(poisonDc ? { poisonDc } : {}),
        ...(withdraw ? { cunningWithdraw: true as const } : {}),
        ...(tripDc ? { tripDc } : {}),
        ...(grip ? { twoHanded: true as const } : {}),
        ...(command.payload.savageAttacker ? { savageAttacker: true as const } : {}),
        ...(command.payload.greatWeaponFighting ? { greatWeaponFighting: true as const } : {}),
        ...(extra ? { sneakDice: extra } : {}),
        ...(bonusAttack ? { bonusAttack: true, nick: attack.nick } : {}),
        ...(command.payload.slow ? { slow: true as const } : {}),
        ...(command.payload.graze ? { graze: true as const } : {}),
        ...(command.payload.topple && attack.toppleDc ? { toppleDc: attack.toppleDc } : {}),
        ...(command.payload.pushFeet ? { pushFeet: command.payload.pushFeet } : {}),
        ...(cleaveTargetId ? { cleaveTargetId } : {}),
        ...(attackAction ? { attackAction } : {}),
        ...(nonlethal ? { nonlethal: true } : {}),
        request: attackRollRequest(world, committed, attacker, target, attack),
        deadlineAt: timeout > 0 ? at + timeout * 1000 : null,
      },
      audience: { kind: 'party' },
    });
  },
};

export const combatAction: CommandDefinition<'CombatAction'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players act for their characters.',
  handle: (context, { payload: p }) => {
    const { world, state } = context;
    const { characterId, action, targetId } = p;
    const actor = ownCharacter(context, characterId);
    if (isOutcome(actor)) return actor;
    const problem = onTurn(context, actor, p.turnId);
    if (problem) return problem;
    const encounter = state.encounter!;
    const { encounterId, round } = encounter;
    const turn = encounter.turn!;
    const loadout = combatLoadout(world, actor);
    if (action === 'cast' && effectOn(state, characterId, 'rage'))
      return reject('not-now', 'You cannot cast a spell during Rage.');
    const special = tactics(context, actor, p, {
      ...loadout,
      shield: loadout.spells.some((s) => s.option.id === 'shield'),
    });
    if (special) return special;
    const prepared =
      action === 'cast'
        ? loadout.spells.find((s) => s.option.id === p.spellId && s.option.source === p.source)
        : undefined;
    if (action === 'cast' && !prepared)
      return reject('not-now', 'That spell is not prepared for combat.');
    const bonus = prepared ? prepared.option.bonus : !!p.bonus;
    if (
      !prepared &&
      bonus &&
      (!loadout.cunningAction || (action !== 'dash' && action !== 'disengage'))
    )
      return reject('not-now', 'You cannot use that as a Bonus Action.');
    if (bonus ? turn.bonusUsed : turn.actionUsed)
      return reject(
        'not-your-turn',
        bonus ? 'Bonus Action already spent.' : 'Action already spent.',
      );
    if (action === 'search' || action === 'study' || action === 'utilize' || action === 'influence')
      return tacticalRuling(context, actor, action, p);
    if (prepared) return cast(context, actor, p, prepared);
    const cost = bonus ? ('bonus' as const) : ('action' as const);
    const base = { encounterId, creatureId: characterId, cost };
    const audience = { kind: 'party' as const };
    if (action === 'dodge' || action === 'disengage' || action === 'dash') {
      const speed = combatSpeed(world, state, actor);
      if (!speed && action !== 'disengage') return reject('not-now', 'Your Speed is zero.');
      if (turn.disengaged && action === 'disengage')
        return reject('not-now', 'Already disengaged.');
      return accept({
        type: 'CombatActionTaken',
        audience,
        payload: {
          ...base,
          label:
            (bonus ? 'uses Cunning Action to ' : 'uses ') +
            { dodge: 'Dodge', dash: 'Dash', disengage: 'Disengage' }[action],
          ...(action === 'dodge'
            ? { effect: { kind: 'dodge', creatureId: characterId, targetId: characterId, round } }
            : action === 'dash'
              ? { movementFeet: turn.movementLeftFeet + speed }
              : { disengaged: true }),
        },
      });
    }
    const target = targetId && seenTarget(context, targetId);
    const other = encounter.combatants.find((c) => c.creatureId === targetId && !c.fled);
    if (!target || !other || other.side !== 'foes' || !isConscious(world, target))
      return reject('unknown-target', 'Choose a visible foe still fighting.');
    const feet = distanceFeet(creatureFootprint(world, actor), creatureFootprint(world, target));
    const range = 5;
    if (feet > range)
      return reject(
        'unreachable',
        'Range is ' + range + ' ft. That target is ' + feet + ' ft away.',
      );
    if (!clearPath(world, state, actor, target, 'effect', range))
      return reject('unreachable', 'No clear path within reach.');
    if (action === 'help') {
      if (!hasAttackAlly(world, state, characterId))
        return reject('not-now', 'Help needs an ally who can attack.');
      return accept({
        type: 'CombatActionTaken',
        audience,
        payload: {
          ...base,
          targetId,
          label: 'uses Help to distract',
          effect: { kind: 'help', creatureId: characterId, targetId: target.entityId, round },
        },
      });
    }
    return reject('not-now', 'Unknown combat action.');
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
    const speed = combatSpeed(world, state, character);
    if (!speed) return reject('not-now', 'Your Speed is zero.');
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
    const problem = onTurn(context, character, command.payload.turnId, true);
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

/** Explicit table correction. No arbitrary effect, target, cost or duration from a client. */
export const setCombatCondition: CommandDefinition<'SetCombatCondition'> = {
  issuers: { player: 'host' },
  notPermitted: 'Only the host can correct a condition.',
  handle: (context, { payload: p }) => {
    const { state, world } = context;
    const encounter = state.encounter;
    if (!encounter?.turn || encounter.turn.turnId !== p.turnId || encounter.roll || state.attention)
      return reject('not-now', 'Wait for an open turn.');
    const id = p.targetId;
    const target = seenTarget(context, id);
    if (
      !target ||
      !encounter.combatants.some((c) => c.creatureId === id && !c.fled) ||
      !isConscious(world, target)
    )
      return reject('unknown-target', 'Choose a visible, standing combatant.');
    if (!!effectOn(state, id, p.condition) === p.active)
      return reject('not-now', 'That condition is already set this way.');
    return accept(
      activity(
        state,
        id,
        (p.active ? 'gains ' : 'loses ') + p.condition + ' (host correction)',
        p.active
          ? {
              effect: { kind: p.condition, creatureId: id, targetId: id, round: encounter.round },
            }
          : {
              targetId: id,
              cure: p.condition,
              // Grant a missing starting allowance only once. Standing up
              // can spend the entire allowance without leaving a square.
              ...((p.condition === 'paralyzed' || p.condition === 'restrained') &&
              encounter.turn.creatureId === id &&
              encounter.turn.movementPending &&
              !encounter.turn.moved &&
              !encounter.turn.aimed &&
              encounter.turn.movementLeftFeet === 0
                ? {
                    movementFeet: combatSpeed(
                      world,
                      state,
                      target,
                      encounter.effects?.filter(
                        (e) => !(e.kind === p.condition && e.targetId === id),
                      ),
                    ),
                  }
                : {}),
            },
      ),
    );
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
