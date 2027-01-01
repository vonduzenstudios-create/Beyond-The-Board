import { canDeliver, spiritOf } from '../familiar-link';
import { spellSupplies } from '../gear';
import type { Companion, CommandOf } from '@btb/protocol';
import {
  anchorCellAt,
  canStep,
  combatPathCost,
  positionForAnchor,
  type GridCell,
} from '@btb/spatial';
import { applyPending } from '../adjudication/consequences';
import {
  combatSpeed,
  clearPath,
  hasAttackAlly,
  involvesUnseenFoe,
  continueCombat,
  moveEvent,
  nextTurnEvents,
  opportunityAttacks,
  settleCombatEvents,
} from '../combat';
import { teleportSpaces } from '../combat-choices';
import { combatLoadout } from '../combat-magic';
import { activity, effectOn, movementCostFactor } from '../combat-tools';
import {
  creatureFootprint,
  distanceFeet,
  partyKnownMap,
  isCreatureVisibleToParty,
} from '../knowledge';
import { primaryRegionOf, regionName } from '../rooms';
import { hearingProblem } from '../access';
import { shownName } from '../disguise';
import { familiarSense } from '../familiar-forms';
import { isConscious } from '../vitality';
import { knowledgeOf, type CreatureRecord, type SessionState } from '../state';
import type { SessionWorld } from '../world';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

type Order = CommandOf<'FamiliarOrder'>['payload'];
const directions: Record<NonNullable<Order['direction']>, [number, number]> = {
  northwest: [-1, -1],
  north: [0, -1],
  northeast: [1, -1],
  west: [-1, 0],
  east: [1, 0],
  southwest: [-1, 1],
  south: [0, 1],
  southeast: [1, 1],
};
function occupants(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  cell: GridCell,
) {
  return Object.values(state.creatures).filter(
    (c) =>
      !c.vanished &&
      c.locationId === actor.locationId &&
      creatureFootprint(world, c).some((o) => o.col === cell.col && o.row === cell.row),
  );
}
// SRD 5.2.1 Find Familiar. Use the nearest clear space on the explored board.
export function appearance(
  world: SessionWorld,
  state: SessionState,
  owner: CreatureRecord,
  range: 10 | 30,
): PendingEvent | undefined {
  const to = teleportSpaces(world, state, owner).find(
    (c) => c.feet <= range && !occupants(world, state, owner, c).length,
  );
  if (!to) return;
  let n = state.lastSeq + 1;
  while (state.creatures['familiar-' + n] || state.departed?.['familiar-' + n]) n++;
  return {
    type: 'CompanionChanged',
    audience: { kind: 'party' },
    payload: {
      characterId: owner.entityId,
      entityId: 'familiar-' + n,
      action: 'appear',
      position: positionForAnchor(to, 1, owner.position.y),
      label: 'summons a familiar ' + to.feet + ' ft away.',
    },
  };
}
function route(
  world: SessionWorld,
  state: SessionState,
  owner: CreatureRecord,
  spirit: CreatureRecord,
  direction: string,
  feet: number,
  known = partyKnownMap(world, state, owner.locationId),
  seekLanding = false,
) {
  const vector = Object.entries(directions).find(([name]) => name === direction)?.[1];
  if (!vector || owner.locationId !== spirit.locationId) return;
  const path: GridCell[] = [];
  let cell = anchorCellAt(spirit.position, 1);
  for (let n = 0; n < feet; n += 5) {
    const to = { col: cell.col + vector[0], row: cell.row + vector[1] };
    if (!canStep(known, cell, to) || distanceFeet(creatureFootprint(world, owner), [to]) > 100)
      return;
    path.push(to);
    cell = to;
    // The compass searches only through known allies. Stop at the first
    // open square. Explicit distances still have to validate every step.
    if (seekLanding) {
      const here = occupants(world, state, owner, to);
      if (!here.length) {
        if (path.length === 1) return;
        break;
      }
      if (!here.every((c) => canPass(world, state, c)) || n + 5 === feet) return;
    }
  }
  const turn = state.encounter?.turn;
  const cost =
    turn?.creatureId === spirit.entityId
      ? combatPathCost(known, path, 1, movementCostFactor(world, state, spirit.entityId))
      : path.length * 5;
  // When over budget the price may explain a disabled step. Do not expose
  // occupancy through that price. Only check for creatures on payable paths.
  if (turn && cost > turn.movementLeftFeet) return { cost, path: undefined };
  if (
    !seekLanding &&
    path.some((to, i) =>
      occupants(world, state, owner, to).some(
        (c) => i === path.length - 1 || !canPass(world, state, c),
      ),
    )
  )
    return;
  return { cost, path };
}
// SRD 5.2.1 p.14. Willing escorts travel with the party (ADR 0024).
function canPass(world: SessionWorld, state: SessionState, c: CreatureRecord) {
  return (
    (c.faction === 'party' || c.escortedBy !== undefined) &&
    isCreatureVisibleToParty(world, state, c)
  );
}
// SRD 5.2.1 Help. Project the same legal targets we accept on the server.
function helpTargets(world: SessionWorld, state: SessionState, spirit: CreatureRecord) {
  if (!hasAttackAlly(world, state, spirit.entityId)) return [];
  return state.encounter!.combatants.flatMap(({ side, fled, creatureId }) => {
    const foe = state.creatures[creatureId];
    return side === 'foes' &&
      !fled &&
      foe &&
      isConscious(world, foe) &&
      !involvesUnseenFoe(world, state, creatureId) &&
      clearPath(world, state, spirit, foe, 'effect', 5)
      ? [creatureId]
      : [];
  });
}
/** SRD 5.2.1 p.130. Report only the party's projected people and disguises.
 * Being in earshot establishes reach, never what anyone said in private. */
function sensesFor(
  world: SessionWorld,
  state: SessionState,
  owner: CreatureRecord,
  spirit: CreatureRecord,
  feet: number,
): NonNullable<Companion['senses']> {
  const turn = state.encounter?.turn;
  const form = owner.familiar!.form;
  const linked = feet <= 100 && isConscious(world, owner) && isConscious(world, spirit);
  const active =
    linked &&
    (state.encounter ? !!effectOn(state, owner.entityId, 'familiar-senses') : !!owner.sensing);
  // This is the option the player can use after Aldric answers. Attention
  // still blocks commands in the handler and controls in the client.
  const available =
    linked &&
    !active &&
    !state.casting &&
    !state.encounter?.roll &&
    (state.encounter
      ? turn?.creatureId === owner.entityId &&
        !turn.bonusUsed &&
        !effectOn(state, owner.entityId, 'paralyzed')
      : !owner.resting);
  const canSee = form === 'bat' || !effectOn(state, spirit.entityId, 'blinded');
  const canHear = !effectOn(state, spirit.entityId, 'deafened');
  const result = { active, available, special: familiarSense[form], canSee, canHear };
  if (!active) return result;
  const visible: string[] = [],
    earshot: string[] = [];
  const location = spirit.locationId;
  const known = knowledgeOf(state, 'party').revealedRegions[location] ?? [];
  const areaOf = (id: string) => {
    const area = primaryRegionOf(world, state, id);
    return area && known.includes(area) ? regionName(world, location, area) : undefined;
  };
  for (const other of Object.values(state.creatures)) {
    if (
      other.entityId === spirit.entityId ||
      other.locationId !== location ||
      other.vanished ||
      effectOn(state, other.entityId, 'hidden') ||
      !isCreatureVisibleToParty(world, state, other)
    )
      continue;
    const name = shownName(world, state, other);
    const distance = distanceFeet(
      creatureFootprint(world, spirit),
      creatureFootprint(world, other),
    );
    if (canSee && clearPath(world, state, spirit, other, 'sight', form === 'bat' ? 60 : Infinity)) {
      const area = areaOf(other.entityId);
      visible.push(name + ' · ' + distance + ' ft' + (area ? ' · ' + area : ''));
    }
    if (
      canHear &&
      isConscious(world, other) &&
      !hearingProblem(world, state, other.entityId, spirit.entityId)
    )
      earshot.push(name);
  }
  const region = areaOf(spirit.entityId);
  return {
    ...result,
    visible,
    earshot,
    ...(region ? { region } : {}),
  };
}

export function companionFor(
  world: SessionWorld,
  state: SessionState,
  owner: CreatureRecord,
): Companion | undefined {
  const familiar = owner.familiar;
  if (!familiar) return;
  const spirit = spiritOf(state, owner);
  if (!spirit) return { characterId: owner.entityId, familiar, turn: false, steps: [] };
  const turn = state.encounter?.turn;
  const active = turn?.creatureId === spirit.entityId;
  const restrained = !!effectOn(state, spirit.entityId, 'restrained');
  const speed = restrained ? 0 : active ? turn.movementLeftFeet : combatSpeed(world, state, spirit);
  const feet = distanceFeet(creatureFootprint(world, owner), creatureFootprint(world, spirit));
  const enabled =
    (!state.encounter || active) &&
    !state.casting &&
    !state.attention &&
    !state.encounter?.roll &&
    (active || (!owner.resting && isConscious(world, owner))) &&
    isConscious(world, spirit) &&
    (active || speed >= 5) &&
    feet <= 100 &&
    !restrained &&
    !effectOn(state, spirit.entityId, 'paralyzed');
  const steps: string[] = [];
  const stepCosts: NonNullable<Companion['stepCosts']> = [];
  const passages: NonNullable<Companion['passages']> = [];
  if (enabled) {
    const known = partyKnownMap(world, state, owner.locationId);
    for (const direction of Object.keys(directions)) {
      const offer = route(world, state, owner, spirit, direction, 5, known);
      if (!offer) {
        // At most four allied squares plus a free landing.
        const crossing = route(
          world,
          state,
          owner,
          spirit,
          direction,
          Math.min(25, Math.floor(speed / 5) * 5),
          known,
          true,
        );
        if (crossing?.path?.length)
          passages.push({ direction, distance: crossing.path.length * 5, cost: crossing.cost });
        continue;
      }
      if (offer.path) steps.push(direction);
      if (active) stepCosts.push({ direction, feet: offer.cost });
    }
  }
  return {
    characterId: owner.entityId,
    familiar,
    entityId: spirit.entityId,
    senses: sensesFor(world, state, owner, spirit, feet),
    reactionReady: canDeliver(world, state, owner, spirit),
    feet,
    bearing:
      (spirit.position.z < owner.position.z
        ? 'north'
        : spirit.position.z > owner.position.z
          ? 'south'
          : '') +
      (spirit.position.x < owner.position.x
        ? 'west'
        : spirit.position.x > owner.position.x
          ? 'east'
          : ''),
    speed,
    turn: active,
    ...(active &&
    !turn.actionUsed &&
    !state.encounter?.roll &&
    feet <= 100 &&
    !effectOn(state, spirit.entityId, 'paralyzed')
      ? { helpTargets: helpTargets(world, state, spirit) }
      : {}),
    steps,
    ...(stepCosts.length ? { stepCosts } : {}),
    ...(passages.length ? { passages } : {}),
  };
}
export const familiarOrder: CommandDefinition<'FamiliarOrder'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only the summoner controls a familiar.',
  handle: ({ world, state, issuer, at }, { payload: p }) => {
    const owner = state.creatures[p.characterId],
      { characterId, action } = p;
    if (issuer.kind !== 'player' || owner?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    const deny = (message: string) => reject('not-now', message);
    if (
      p.seq !== state.lastSeq ||
      state.attention ||
      state.casting ||
      state.encounter?.roll ||
      (!state.encounter && owner.resting)
    )
      return deny('Wait for the table, then check your familiar again.');
    const spirit = spiritOf(state, owner),
      turn = state.encounter?.turn;
    if (action === 'senses' || action === 'release-senses') {
      const senses = companionFor(world, state, owner)?.senses;
      const starting = action === 'senses';
      if (!spirit || !senses || (starting ? !senses.available : !senses.active))
        return deny('Use an available Bonus Action on your turn with your familiar within 100 ft.');
      const label = starting
        ? 'shares the familiar’s sight and hearing · ' + senses.special
        : 'stops sharing senses';
      if (state.encounter)
        return accept(
          activity(
            state,
            characterId,
            label,
            starting
              ? {
                  cost: 'bonus',
                  effect: {
                    kind: 'familiar-senses',
                    creatureId: characterId,
                    targetId: characterId,
                    round: state.encounter.round,
                  },
                }
              : { remove: ['familiar-senses'] },
          ),
        );
      return accept({
        type: 'CompanionChanged',
        audience: { kind: 'party' },
        payload: { characterId, action, label },
      });
    }
    if (state.encounter && (!spirit || !turn || turn.creatureId !== spirit.entityId))
      return deny('Wait for your familiar’s turn.');
    if (!state.encounter && !isConscious(world, owner))
      return deny('Your character is unconscious.');
    if (!state.encounter && action === 'incense') {
      const { spells, bookRitual } = combatLoadout(world, owner);
      if (
        (!bookRitual && !spells.some((s) => s.option.id === 'find-familiar')) ||
        (world.content.items.get('incense')?.costCp ?? 0) < 1000 ||
        spellSupplies(world, owner).some((s) => s.item === 'incense' && s.remaining > 0)
      )
        return deny('Check your familiar spell and incense first.');
      return accept({
        type: 'CompanionChanged',
        audience: { kind: 'party' },
        payload: {
          characterId,
          action,
          label: 'records 10 GP of incense already acquired at the table.',
        },
      });
    }
    if (!owner.familiar) return deny('Cast Find Familiar first.');
    if (!state.encounter && action === 'return' && !spirit && owner.pocket) {
      const event = appearance(world, state, owner, 30);
      return event ? accept(event) : deny('There is no open space within 30 ft.');
    }
    if (!spirit || !isConscious(world, spirit)) return deny('Recall your familiar first.');
    if (!state.encounter && action === 'dismiss')
      return accept({
        type: 'CompanionChanged',
        audience: { kind: 'party' },
        payload: { characterId, action, label: 'temporarily dismisses the familiar.' },
      });
    if (turn && action === 'end') {
      const next = nextTurnEvents(world, state);
      return accept(...next, ...continueCombat(world, applyPending(state, next), at));
    }
    if (effectOn(state, spirit.entityId, 'paralyzed'))
      return deny('Paralyzed. End the familiar’s turn.');
    if ((action === 'dash' || action === 'dodge') && effectOn(state, spirit.entityId, 'restrained'))
      return deny('Restrained. Your familiar has Speed zero.');
    const view = companionFor(world, state, owner)!;
    if ((view.feet ?? 0) > 100) return deny('Move within 100 ft for telepathic orders.');
    if (
      turn &&
      !turn.actionUsed &&
      (action === 'dash' || action === 'dodge' || action === 'disengage')
    ) {
      const id = spirit.entityId;
      return accept(
        activity(state, id, action, {
          cost: 'action',
          ...(action === 'dash'
            ? { movementFeet: turn.movementLeftFeet + combatSpeed(world, state, spirit) }
            : action === 'dodge'
              ? {
                  effect: {
                    kind: 'dodge',
                    creatureId: id,
                    targetId: id,
                    round: state.encounter!.round,
                  },
                }
              : { disengaged: true }),
        }),
      );
    }
    if (turn && action === 'help') {
      const targetId = p.targetId;
      if (!targetId || !view.helpTargets?.includes(targetId))
        return deny(
          'Help needs an unused action, an ally who can attack and a visible foe within 5 ft.',
        );
      return accept(
        activity(state, spirit.entityId, 'uses Help to distract', {
          cost: 'action',
          targetId,
          effect: {
            kind: 'help',
            creatureId: spirit.entityId,
            targetId,
            round: state.encounter!.round,
          },
        }),
      );
    }
    const feet = p.feet ?? 5;
    const path =
      action === 'move' &&
      p.direction &&
      feet <= (view.speed ?? 0) &&
      (view.steps.includes(p.direction) ||
        view.passages?.some((c) => c.direction === p.direction && feet >= c.distance)) &&
      route(world, state, owner, spirit, p.direction, feet)?.path;
    if (!path)
      return deny('Choose an open path on explored floor within movement and telepathy range.');
    const { events, steps } =
      owner.familiar.form === 'owl'
        ? { events: [] as PendingEvent[], steps: path.length }
        : opportunityAttacks(world, state, spirit, path);
    if (steps)
      events.push(
        moveEvent(
          world,
          state,
          spirit,
          path.slice(0, steps),
          turn ? partyKnownMap(world, state, spirit.locationId) : undefined,
        ),
      );
    if (turn) events.push(...settleCombatEvents(world, applyPending(state, events), at));
    return accept(...events);
  },
};
