import type { Encounter } from '@btb/content';
import { pendingSpellAttack } from './combat-magic';
import { createSeededRng } from '@btb/core';
import type {
  AttackOption,
  CombatDice,
  CombatSide,
  EncounterOutcome,
  PendingCombatRoll,
  RollInput,
} from '@btb/protocol';
import {
  attackOutcome,
  attackRequest,
  damageDealt,
  damageRequest,
  edgeOf,
  footprintCells,
  initiativeRequest,
  manualDiceProblem,
  resolveRoll,
  rollVirtualDice,
  type CombatAttack,
  type DiceRequest,
  type RawDie,
  type RollEdge,
} from '@btb/rules';
import {
  anchorCellAt,
  canStep,
  cellKey,
  findPath,
  occupancyFor,
  occupantOf,
  positionForAnchor,
  regionIndexAt,
  type GridCell,
  type GridMap,
} from '@btb/spatial';
import { effectiveSettings } from './adjudication/common';
import { stateChangedEvent, stateChangeProblem } from './adventure-state';
import { applyPending } from './adjudication/consequences';
import type { PendingEvent } from './handlers/types';
import {
  creatureFootprint,
  currentMap,
  distanceFeet,
  isCreatureVisibleToParty,
  regionIdsOf,
} from './knowledge';
import {
  effectsAtTurn,
  type CreatureRecord,
  type EncounterRecord,
  type SessionState,
} from './state';
import { requireTemplate, type SessionWorld } from './world';
import { hitPointsOf, isConscious, isDown, profileOf } from './vitality';

/**
 * Minimal combat (ADR 0035): the session runs one authored encounter at a time. Players roll
 * their own Initiative, attack and damage through the same roll stage as checks (Roll button or
 * their own dice); everyone else is rolled virtually and acts by authored tactics in the same
 * batch, so the fight only ever waits for a player. Hit Points are the C5b record.
 *
 * Not implemented yet, and labelled so: Death Saving Throws (a character at 0 Hit Points is out
 * of the fight until healed), general conditions, cover, surprise, class features
 * such as Sneak Attack, ammunition, thrown weapons.
 */

/** The most turns one submission may run before it stops (a guard against a loop). */
const MAX_STEPS = 400;

export { hitPointsOf, isDown, profileOf } from './vitality';

type Combatant = EncounterRecord['combatants'][number];

/** A combatant still in the fight: present, not fled, not down. */
function standing(world: SessionWorld, state: SessionState, combatant: Combatant): boolean {
  const creature = state.creatures[combatant.creatureId];
  return !combatant.fled && creature !== undefined && isConscious(world, creature);
}

/** Who fights on the party's side: party characters and the NPCs going with them (escort). */
function partySide(creature: CreatureRecord): boolean {
  return creature.faction === 'party' || creature.escortedBy !== undefined;
}

/** The encounter a player can start from where a character stands, or why not. */
export function encounterToStart(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  encounterId: string | undefined,
): Encounter | string {
  const ended = new Set(state.encountersEnded.map((entry) => entry.encounterId));
  const candidates = world.adventure.encounters.filter(
    (encounter) =>
      encounter.locationId === locationId &&
      !ended.has(encounter.id) &&
      (encounterId === undefined || encounter.id === encounterId) &&
      encounter.foes.some((id) => {
        const foe = state.creatures[id];
        return (
          foe !== undefined &&
          isConscious(world, foe) &&
          isCreatureVisibleToParty(world, state, foe)
        );
      }),
  );
  if (candidates.length === 0) return 'There is nobody here to fight.';
  return candidates[0]!;
}

/** Shared by path planning and the final check after movement, discovery and departures. */
export function encounterOnApproach(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  cell: GridCell,
): Encounter | undefined {
  if (state.encounter || state.attention || state.endingId) return;
  for (const encounter of world.adventure.encounters) {
    const area = encounter.approach;
    if (
      !area ||
      encounter.locationId !== locationId ||
      state.adventureState[area.when[0]]?.value !== area.when[1] ||
      !area.cells.some(([col, row]) => cell.col === col && cell.row === row)
    )
      continue;
    const eligible = encounterToStart(world, state, locationId, encounter.id);
    if (typeof eligible !== 'string') return eligible;
  }
  return;
}

/** EncounterStarted and everything it sets going (Initiative), or why it cannot start. */
export function startEncounterEvents(
  world: SessionWorld,
  state: SessionState,
  encounter: Encounter,
  startedBy: string | undefined,
  at: number,
): PendingEvent[] | string {
  if (state.encounter) return 'A fight is already under way.';
  const combatants: { creatureId: string; side: CombatSide }[] = [];
  for (const creature of Object.values(state.creatures).sort((a, b) =>
    a.entityId.localeCompare(b.entityId),
  )) {
    if (creature.locationId !== encounter.locationId) continue;
    if (!profileOf(world, creature)) continue;
    // At 0 HP a visible ally still has a place in initiative and may be healed.
    // Keep explicit knockouts, dead monsters and unseen bystanders out.
    if (
      !isConscious(world, creature) &&
      !(
        partySide(creature) &&
        !encounter.foes.includes(creature.entityId) &&
        !creature.effects.includes('knocked-out') &&
        isCreatureVisibleToParty(world, state, creature)
      )
    )
      continue;
    if (encounter.foes.includes(creature.entityId)) {
      // Only foes the party can see join: a hidden one stays out of the fight and out of every
      // player's view (ADR 0035).
      if (!isCreatureVisibleToParty(world, state, creature)) continue;
      combatants.push({ creatureId: creature.entityId, side: 'foes' });
    } else if (partySide(creature)) {
      combatants.push({ creatureId: creature.entityId, side: 'party' });
    }
  }
  if (!combatants.some((c) => c.side === 'foes')) return 'There is nobody here to fight.';
  if (
    !combatants.some(
      (c) => c.side === 'party' && isConscious(world, state.creatures[c.creatureId]!),
    )
  ) {
    return 'Nobody on your side can fight yet: no character here has combat numbers.';
  }
  const events: PendingEvent[] = [
    {
      type: 'EncounterStarted',
      payload: {
        encounterId: encounter.id,
        name: encounter.name,
        locationId: encounter.locationId,
        combatants,
        ...(startedBy !== undefined ? { startedBy } : {}),
      },
      audience: { kind: 'party' },
    },
  ];
  return [...events, ...continueCombat(world, applyPending(state, events), at)];
}

/** Draws virtual dice for a request and records the new RNG state. */
export function virtualDice(
  state: SessionState,
  request: DiceRequest,
  events: PendingEvent[],
): RawDie[] {
  const rng = createSeededRng(state.rng);
  const dice = rollVirtualDice(request, rng);
  events.push({
    type: 'RngAdvanced',
    payload: { state: rng.getState() },
    audience: { kind: 'server' },
  });
  return dice;
}

function diceOf(
  request: DiceRequest,
  rawDice: readonly RawDie[],
  method: CombatDice['method'],
  initiatedBy: CombatDice['initiatedBy'],
): CombatDice & { readonly natural: number } {
  const resolved = resolveRoll(request, rawDice);
  return {
    method,
    initiatedBy,
    rawDice: rawDice.map((die) => ({ ...die })),
    kept: resolved.terms.flatMap((term) => [...term.kept]),
    modifierTotal: resolved.modifierTotal,
    total: resolved.total,
    natural: resolved.terms[0]?.kept[0] ?? 0,
  };
}

export function rollDeadline(world: SessionWorld, state: SessionState, at: number): number | null {
  const timeout = effectiveSettings(world, state).rollTimeoutSeconds;
  return timeout > 0 ? at + timeout * 1000 : null;
}

/** Whether a creature acts by itself: nobody plays it. */
function automated(state: SessionState, creatureId: string): boolean {
  return (state.creatures[creatureId]?.controlledBy ?? null) === null;
}

/** How the fight ends now, if it does. */
function outcomeOf(world: SessionWorld, state: SessionState): EncounterOutcome | undefined {
  const encounter = state.encounter!;
  const foes = encounter.combatants.filter((c) => c.side === 'foes');
  const party = encounter.combatants.filter((c) => c.side === 'party');
  if (party.every((c) => !standing(world, state, c))) return 'defeat';
  if (foes.every((c) => !standing(world, state, c))) {
    // Counted over every authored foe, also those that fled an earlier, unfinished fight.
    const fledBefore = state.encountersFled[encounter.encounterId] ?? [];
    return foes.some((c) => c.fled) || fledBefore.length > 0 ? 'foes-fled' : 'victory';
  }
  return undefined;
}

/** EncounterEnded, then the declared state the module sets for that ending (`onEnd`). */
export function endEncounterEvents(
  world: SessionWorld,
  state: SessionState,
  outcome: EncounterOutcome,
  stalemate = false,
): PendingEvent[] {
  const encounter = state.encounter!;
  const authored = world.adventure.encounters.find((e) => e.id === encounter.encounterId);
  // The party won against everyone it could see, but an authored foe it never saw is still
  // there: the fight it saw is over, the encounter is not. It is not recorded as ended and sets
  // nothing, so it can start again once that foe is found. Only the server knows (ADR 0035).
  // A stalemate is the same: nobody left can reach anybody, so the fight stops, unsettled.
  const unfinished =
    stalemate ||
    ((outcome === 'victory' || outcome === 'foes-fled') &&
      hiddenFoesRemain(world, state, authored?.foes ?? []));
  const events: PendingEvent[] = [
    {
      type: 'EncounterEnded',
      payload: {
        encounterId: encounter.encounterId,
        name: encounter.name,
        outcome,
        ...(unfinished ? { unfinished: true as const } : {}),
      },
      audience: { kind: 'party' },
    },
  ];
  if (unfinished) return events;
  let current = applyPending(state, events);
  for (const end of authored?.onEnd ?? []) {
    if (!end.when.includes(outcome)) continue;
    const [id, value] = end.setState;
    if (stateChangeProblem(world, current, id, value)) continue;
    const changed = stateChangedEvent(world, current, id, value);
    events.push(changed);
    current = applyPending(current, [changed]);
  }
  return events;
}

/** Authored foes of the encounter that never joined the fight and could still fight here. */
function hiddenFoesRemain(
  world: SessionWorld,
  state: SessionState,
  foes: readonly string[],
): boolean {
  const encounter = state.encounter!;
  const joined = new Set(encounter.combatants.map((c) => c.creatureId));
  return foes.some((id) => {
    const foe = state.creatures[id];
    return (
      !joined.has(id) &&
      foe !== undefined &&
      foe.locationId === encounter.locationId &&
      profileOf(world, foe) !== undefined &&
      isConscious(world, foe)
    );
  });
}

/** Initiative order (SRD 5.2.1 p. 13): highest first; ties by Dexterity, party, then id. */
function initiativeOrder(world: SessionWorld, state: SessionState): string[] {
  const encounter = state.encounter!;
  const dexterity = (id: string) => {
    const creature = state.creatures[id];
    return creature ? (profileOf(world, creature)?.dexterity ?? 10) : 10;
  };
  return [...encounter.combatants]
    .sort(
      (a, b) =>
        (b.initiative ?? 0) - (a.initiative ?? 0) ||
        dexterity(b.creatureId) - dexterity(a.creatureId) ||
        (a.side === b.side ? 0 : a.side === 'party' ? -1 : 1) ||
        a.creatureId.localeCompare(b.creatureId),
    )
    .map((c) => c.creatureId);
}

/**
 * Moves the fight on until it waits for a player or ends: Initiative for everyone nobody plays,
 * the order, then turns. Called after every combat change.
 */
export function continueCombat(
  world: SessionWorld,
  state: SessionState,
  at: number,
): PendingEvent[] {
  const events: PendingEvent[] = [];
  let current = state;
  const push = (...more: PendingEvent[]) => {
    events.push(...more);
    current = applyPending(current, more);
  };
  // Automated turns in a row in which nobody moved or attacked.
  let idle = 0;
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const encounter = current.encounter;
    if (!encounter || encounter.roll) return events;
    // One mechanical ruling at a time: while the GM decides, the fight holds where it is and
    // goes on once the GM is free (`settleCombatEvents`).
    if (current.attention) return events;
    const outcome = outcomeOf(world, current);
    if (outcome) {
      push(...endEncounterEvents(world, current, outcome));
      return events;
    }
    if (encounter.order.length === 0) {
      const next = encounter.combatants.find((c) => c.initiative === null);
      if (next) {
        const creature = current.creatures[next.creatureId]!;
        const request = initiativeRequest(profileOf(world, creature)!.initiative);
        if (!automated(current, next.creatureId) && standing(world, current, next)) {
          push({
            type: 'CombatRollRequested',
            payload: {
              encounterId: encounter.encounterId,
              kind: 'initiative',
              creatureId: next.creatureId,
              request,
              deadlineAt: rollDeadline(world, current, at),
            },
            audience: { kind: 'party' },
          });
          return events;
        }
        const rolled: PendingEvent[] = [];
        const dice = diceOf(request, virtualDice(current, request, rolled), 'virtual', 'system');
        push(...rolled, initiativeEvent(encounter.encounterId, next.creatureId, dice));
        continue;
      }
      push({
        type: 'InitiativeOrderSet',
        payload: { encounterId: encounter.encounterId, order: initiativeOrder(world, current) },
        audience: { kind: 'party' },
      });
      push(...nextTurnEvents(world, current));
      continue;
    }
    const turn = encounter.turn;
    if (!turn) {
      push(...nextTurnEvents(world, current));
      continue;
    }
    // A player's turn waits for the player.
    if (!automated(current, turn.creatureId)) return events;
    const acted = automatedTurnEvents(world, current, at);
    push(...acted);
    if (!current.encounter) return events;
    if (current.encounter.roll) return events;
    idle = acted.some((event) => PROGRESS.has(event.type)) ? 0 : idle + 1;
    // Only automated combatants are left and a whole round went by with nobody able to move or
    // attack (a wall or a closed door between them): the fight stops, unsettled, instead of
    // turning forever (ADR 0035).
    if (idle >= current.encounter.order.length) {
      push(...endEncounterEvents(world, current, 'stopped', true));
      return events;
    }
    if (!outcomeOf(world, current)) push(...nextTurnEvents(world, current));
  }
  // A backstop: a fight of automated combatants that still has not settled stops the same way,
  // so the command that set it going is never lost.
  if (current.encounter && !current.encounter.roll) {
    push(...endEncounterEvents(world, current, 'stopped', true));
  }
  return events;
}

/** What counts as something happening on an automated turn. */
const PROGRESS: ReadonlySet<string> = new Set(['CreatureMoved', 'AttackRolled', 'CombatantFled']);

/**
 * After any accepted command (ADR 0035), once the GM is free: when the creature whose roll or turn
 * it is can no longer fight (a player's Hit Point correction, ADR 0032), the fight moves on past
 * it, or ends; its pending attack or damage roll lapses with the turn, and a pending Initiative is
 * rolled for it. A fight that held while the GM decided goes on from where it stopped. While the
 * GM is deciding nothing moves: corrections are still taken, and their effect on the fight waits.
 */
export function settleCombatEvents(
  world: SessionWorld,
  state: SessionState,
  at: number,
): PendingEvent[] {
  const encounter = state.encounter;
  if (!encounter || state.attention) return [];
  const out = (id: string) => {
    const combatant = encounter.combatants.find((c) => c.creatureId === id);
    return combatant !== undefined && !standing(world, state, combatant);
  };
  const roll = encounter.roll;
  if (roll && out(roll.creatureId)) {
    if (roll.kind === 'initiative') {
      const events = resolveCombatRoll(world, state, { method: 'virtual' }, 'system', at);
      if ('problem' in events) throw new Error(events.problem);
      return events;
    }
    return passTurn(world, state, at);
  }
  if (roll) return [];
  if (encounter.turn && out(encounter.turn.creatureId)) return passTurn(world, state, at);
  // Automated turns or Initiative that waited for the GM, if any.
  return continueCombat(world, state, at);
}

/** Ends the turn of a creature that can no longer fight: the next turn, or the end. */
function passTurn(world: SessionWorld, state: SessionState, at: number): PendingEvent[] {
  const outcome = outcomeOf(world, state);
  if (outcome) return endEncounterEvents(world, state, outcome);
  const next = nextTurnEvents(world, state);
  return [...next, ...continueCombat(world, applyPending(state, next), at)];
}

function initiativeEvent(
  encounterId: string,
  creatureId: string,
  dice: CombatDice & { natural?: number },
): PendingEvent {
  const { natural: _natural, ...rest } = dice;
  return {
    type: 'InitiativeRolled',
    payload: { encounterId, creatureId, ...rest },
    audience: { kind: 'party' },
  };
}

/** The next turn in Initiative order, skipping combatants who are down or fled. */
export function nextTurnEvents(world: SessionWorld, state: SessionState): PendingEvent[] {
  const encounter = state.encounter!;
  const order = encounter.order;
  const turn = encounter.turn;
  const start = turn ? order.indexOf(turn.creatureId) : -1;
  for (let offset = 1; offset <= order.length; offset += 1) {
    const position = start + offset;
    const id = order[position % order.length]!;
    const combatant = encounter.combatants.find((c) => c.creatureId === id)!;
    if (!standing(world, state, combatant)) continue;
    const round = turn === null ? 1 : encounter.round + (position >= order.length ? 1 : 0);
    const creature = state.creatures[id]!;
    return [
      {
        type: 'CombatTurnStarted',
        payload: {
          encounterId: encounter.encounterId,
          creatureId: id,
          round,
          movementFeet: combatSpeed(
            world,
            state,
            creature,
            effectsAtTurn(encounter, id, round) ?? [],
          ),
        },
        audience: combatAudience(world, state, id).audience,
      },
    ];
  }
  return [];
}

// Reach, range and attack modifiers.

export function combatSpeed(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  effects = state.encounter?.effects,
) {
  const slow = effects?.some((e) => e.kind === 'ray-of-frost' && e.targetId === creature.entityId);
  return Math.max(0, profileOf(world, creature)!.speedFeet - (slow ? 10 : 0));
}

/** Trace between cell centres, checking each crossed wall, including diagonal corners. */
export function clearPath(
  world: SessionWorld,
  state: SessionState,
  a: CreatureRecord,
  b: CreatureRecord,
) {
  if (a.locationId !== b.locationId) return false;
  const map = currentMap(world, state, a.locationId);
  return cellsOf(world, a).some((from) =>
    cellsOf(world, b).some((to) => {
      const dx = to.col - from.col,
        dy = to.row - from.row;
      let x = 0,
        y = 0,
        current = from;
      while (x < Math.abs(dx) || y < Math.abs(dy)) {
        const diff = (1 + 2 * x) * Math.abs(dy) - (1 + 2 * y) * Math.abs(dx);
        if (diff <= 0) x++;
        if (diff >= 0) y++;
        const next = { col: from.col + x * Math.sign(dx), row: from.row + y * Math.sign(dy) };
        if (!canStep(map, current, next)) return false;
        current = next;
      }
      return true;
    }),
  );
}

function cellsOf(world: SessionWorld, creature: CreatureRecord): GridCell[] {
  return creatureFootprint(world, creature);
}

/** Within 5 feet with no wall between (a diagonal never cuts a wall's corner). */
function adjacentOpen(map: GridMap, a: readonly GridCell[], b: readonly GridCell[]): boolean {
  return a.some((p) => b.some((q) => canStep(map, p, q)));
}

/** Reuse the command's weapon and geometry checks for an already visible opponent. */
export function attackReaches(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attackId: string,
): boolean {
  const attack = findAttack(world, attacker, attackId);
  return (
    !!attack && isConscious(world, target) && !reachProblem(world, state, attacker, target, attack)
  );
}

/** Why an attack cannot reach its target from where the attacker stands, if it cannot. */
export function reachProblem(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
): string | undefined {
  if (target.locationId !== attacker.locationId) return 'That target is not here.';
  const distance = distanceFeet(cellsOf(world, attacker), cellsOf(world, target));
  if (attack.type === 'melee') {
    const reach = attack.reachFeet ?? 5;
    if (distance > reach)
      return `${attack.name} reaches ${reach} ft; the target is ${distance} ft away.`;
    if (reach === 5) {
      const map = currentMap(world, state, attacker.locationId);
      if (!adjacentOpen(map, cellsOf(world, attacker), cellsOf(world, target))) {
        return 'A wall is in the way.';
      }
    }
    return undefined;
  }
  const range = attack.range!;
  if (distance > range.long)
    return `${attack.name} reaches ${range.long} ft at most; the target is ${distance} ft away.`;
  return undefined;
}

/**
 * Whether a combat event about these creatures must stay on the server: one of them is a foe the
 * party cannot see now (ADR 0035). Such events are server-only and add nothing to the transcript.
 */
export function involvesUnseenFoe(
  world: SessionWorld,
  state: SessionState,
  ...creatureIds: readonly string[]
): boolean {
  return creatureIds.some((id) => {
    if (sideOfCombatant(state, id) !== 'foes') return false;
    const creature = state.creatures[id];
    return creature === undefined || !isCreatureVisibleToParty(world, state, creature);
  });
}

/** The audience and flag for a combat event about these creatures. */
function combatAudience(
  world: SessionWorld,
  state: SessionState,
  ...creatureIds: readonly string[]
): { readonly unseen?: true; readonly audience: PendingEvent['audience'] } {
  return involvesUnseenFoe(world, state, ...creatureIds)
    ? { unseen: true, audience: { kind: 'server' } }
    : { audience: { kind: 'party' } };
}

/** Opponents of a side that are still fighting. */
function opponentsOf(world: SessionWorld, state: SessionState, side: CombatSide): CreatureRecord[] {
  const encounter = state.encounter!;
  return encounter.combatants
    .filter((c) => c.side !== side && standing(world, state, c))
    .map((c) => state.creatures[c.creatureId]!);
}

function sideOfCombatant(state: SessionState, creatureId: string): CombatSide | undefined {
  return state.encounter?.combatants.find((c) => c.creatureId === creatureId)?.side;
}

/**
 * Advantage and Disadvantage on an attack: the attack's own (a Heavy weapon), a ranged attack
 * beyond normal range or with an enemy within 5 feet (SRD 5.2.1 p. 15), and a pack rule.
 */
export function attackEdges(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
): RollEdge[] {
  const edges: RollEdge[] = [...attack.edges];
  const side = sideOfCombatant(state, attacker.entityId);
  const effects = state.encounter?.effects?.filter((e) => e.targetId === target.entityId) ?? [];
  if (
    effects.some((e) => e.kind === 'dodge') &&
    isConscious(world, target) &&
    combatSpeed(world, state, target) > 0 &&
    clearPath(world, state, target, attacker)
  )
    edges.push({ effect: 'disadvantage', label: 'Dodge', provenance: 'srd-5.2.1' });
  if (
    effects.some(
      (e) =>
        e.kind === 'help' &&
        e.creatureId !== attacker.entityId &&
        sideOfCombatant(state, e.creatureId) === side,
    )
  )
    edges.push({ effect: 'advantage', label: 'Help', provenance: 'srd-5.2.1' });
  if (effects.some((e) => e.kind === 'guiding-bolt'))
    edges.push({ effect: 'advantage', label: 'Guiding Bolt', provenance: 'srd-5.2.1' });
  if (attack.type === 'ranged' && side) {
    const distance = distanceFeet(cellsOf(world, attacker), cellsOf(world, target));
    if (distance > attack.range!.normal) {
      edges.push({ effect: 'disadvantage', label: 'Beyond normal range', provenance: 'srd-5.2.1' });
    }
    const close = opponentsOf(world, state, side).some(
      (enemy) =>
        distanceFeet(cellsOf(world, attacker), cellsOf(world, enemy)) <= 5 &&
        clearPath(world, state, enemy, attacker),
    );
    if (close) {
      edges.push({
        effect: 'disadvantage',
        label: 'Ranged attack with an enemy within 5 ft',
        provenance: 'srd-5.2.1',
      });
    }
  }
  if (attack.allyAdjacentAdvantage && side) {
    const ally = state.encounter!.combatants.some(
      (c) =>
        c.side === side &&
        c.creatureId !== attacker.entityId &&
        standing(world, state, c) &&
        distanceFeet(cellsOf(world, state.creatures[c.creatureId]!), cellsOf(world, target)) <= 5,
    );
    if (ally) {
      edges.push({
        effect: 'advantage',
        label: 'An ally is next to the target',
        provenance: attack.provenance,
      });
    }
  }
  return edges;
}

export function findAttack(
  world: SessionWorld,
  creature: CreatureRecord,
  attackId: string,
): CombatAttack | undefined {
  return profileOf(world, creature)?.attacks.find((attack) => attack.id === attackId);
}

/** The attack roll's request for an attacker, target and attack. */
export function attackRollRequest(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
): DiceRequest {
  return attackRequest(
    attack.attackBonus.parts,
    attackEdges(world, state, attacker, target, attack),
  );
}

// Resolving rolls.

/** Resolves the roll waiting in the encounter, with the player's dice or virtual ones. */
export function resolveCombatRoll(
  world: SessionWorld,
  state: SessionState,
  input: RollInput,
  initiatedBy: CombatDice['initiatedBy'],
  at: number,
): PendingEvent[] | { problem: string } {
  const encounter = state.encounter!;
  const roll = encounter.roll!;
  const events: PendingEvent[] = [];
  let rawDice: RawDie[];
  if (input.method === 'manual') {
    const problem = manualDiceProblem(roll.request, input.dice);
    if (problem) return { problem };
    rawDice = input.dice.map((die) => ({ ...die }));
  } else {
    rawDice = virtualDice(state, roll.request, events);
  }
  const dice = diceOf(roll.request, rawDice, input.method, initiatedBy);
  const after = (more: PendingEvent[]) => applyPending(state, [...events, ...more]);
  switch (roll.kind) {
    case 'initiative':
      events.push(initiativeEvent(encounter.encounterId, roll.creatureId, dice));
      break;
    case 'attack':
      events.push(...attackResultEvents(world, after([]), roll, dice, at));
      break;
    case 'healing': {
      const hp = hitPointsOf(world, state.creatures[roll.targetId!]!)!;
      const amount = Math.min(hp.lost, Math.max(0, dice.total));
      const { natural: _natural, ...shown } = dice;
      events.push({
        type: 'CombatHealing',
        payload: {
          ...shown,
          encounterId: encounter.encounterId,
          creatureId: roll.creatureId,
          targetId: roll.targetId!,
          amount,
          hitPointsLost: hp.lost - amount,
        },
        audience: { kind: 'party' },
      });
      break;
    }
    case 'damage': {
      const now = after([]);
      const actor = now.creatures[roll.creatureId]!;
      const attack = roll.spell
        ? pendingSpellAttack(world, actor, roll)
        : findAttack(world, actor, roll.attackId!)!;
      if (now.creatures[roll.targetId!]) {
        events.push(
          damageEvent(
            world,
            now,
            roll.creatureId,
            roll.targetId!,
            attack,
            roll.spell?.half ? Math.floor(dice.total / 2) : dice.total,
            dice,
            roll.critical ?? false,
          ),
        );
      }
      break;
    }
  }
  // A miss or completed damage roll advances one ray. No extra action or slot.
  const now = after([]);
  if (roll.spell && roll.spell.rays > 1 && !now.encounter?.roll) {
    const actor = now.creatures[roll.creatureId]!;
    const target = now.creatures[roll.targetId!];
    if (target && isConscious(world, target)) {
      const attack = pendingSpellAttack(world, actor, roll);
      events.push({
        type: 'CombatRollRequested',
        payload: {
          encounterId: encounter.encounterId,
          kind: 'attack',
          creatureId: actor.entityId,
          targetId: target.entityId,
          attackId: attack.id,
          attackName: attack.name,
          spell: { ...roll.spell, rays: roll.spell.rays - 1 },
          request: attackRollRequest(world, now, actor, target, attack),
          deadlineAt: rollDeadline(world, now, at),
        },
        audience: { kind: 'party' },
      });
    }
  }
  return [...events, ...continueCombat(world, after([]), at)];
}

/** The AttackRolled event and, on a hit, the damage: rolled by the player or dealt at once. */
function attackResultEvents(
  world: SessionWorld,
  state: SessionState,
  roll: Pick<PendingCombatRoll, 'creatureId' | 'targetId' | 'attackId' | 'spell'> & {
    request: DiceRequest;
  },
  dice: CombatDice & { natural: number },
  at: number,
): PendingEvent[] {
  const encounter = state.encounter!;
  const attacker = state.creatures[roll.creatureId]!;
  const target = state.creatures[roll.targetId!];
  const attack = roll.spell
    ? pendingSpellAttack(world, attacker, roll)
    : findAttack(world, attacker, roll.attackId!)!;
  const events: PendingEvent[] = [];
  if (!target) return events;
  const profile = profileOf(world, target)!;
  const { hit, critical } = attackOutcome(dice.natural, dice.total, profile.armorClass);
  const { natural: _natural, ...shown } = dice;
  const seen = combatAudience(world, state, attacker.entityId, target.entityId);
  events.push({
    type: 'AttackRolled',
    payload: {
      encounterId: encounter.encounterId,
      attackerId: attacker.entityId,
      targetId: target.entityId,
      attackId: attack.id,
      attackName: attack.name,
      ...(hit && roll.spell && (attack.id === 'guiding-bolt' || attack.id === 'ray-of-frost')
        ? {
            effect: {
              kind: attack.id,
              creatureId: attacker.entityId,
              targetId: target.entityId,
              round: encounter.round,
            },
          }
        : {}),
      ...shown,
      modifiers: roll.request.modifiers.map((m) => ({ label: m.label, value: m.value })),
      edge: edgeOf(roll.request.edges ?? []),
      ...(sideOfCombatant(state, target.entityId) === 'party'
        ? { armorClass: profile.armorClass }
        : {}),
      hit,
      critical,
      ...(seen.unseen ? { unseen: true as const } : {}),
    },
    audience: seen.audience,
  });
  if (!hit && !roll.spell?.potent) return events;
  const damage = attack.damage;
  if (damage.kind === 'average') {
    events.push(
      damageEvent(
        world,
        applyPending(state, events),
        attacker.entityId,
        target.entityId,
        attack,
        damage.amount,
        undefined,
        critical,
      ),
    );
    return events;
  }
  const request = damageRequest(damage.dice, damage.modifier, critical);
  if (automated(state, attacker.entityId)) {
    const rolled: PendingEvent[] = [];
    const damageDice = diceOf(
      request,
      virtualDice(applyPending(state, events), request, rolled),
      'virtual',
      'system',
    );
    events.push(...rolled);
    events.push(
      damageEvent(
        world,
        applyPending(state, events),
        attacker.entityId,
        target.entityId,
        attack,
        damageDice.total,
        damageDice,
        critical,
      ),
    );
    return events;
  }
  events.push({
    type: 'CombatRollRequested',
    payload: {
      encounterId: encounter.encounterId,
      kind: 'damage',
      creatureId: attacker.entityId,
      targetId: target.entityId,
      attackId: attack.id,
      attackName: attack.name,
      critical,
      ...(roll.spell ? { spell: { ...roll.spell, half: !hit } } : {}),
      request,
      deadlineAt: rollDeadline(world, state, at),
    },
    audience: { kind: 'party' },
  });
  return events;
}

function damageEvent(
  world: SessionWorld,
  state: SessionState,
  attackerId: string,
  targetId: string,
  attack: CombatAttack,
  total: number,
  dice: (CombatDice & { natural?: number }) | undefined,
  critical: boolean,
): PendingEvent {
  const encounter = state.encounter!;
  const target = state.creatures[targetId]!;
  const hp = hitPointsOf(world, target)!;
  const amount = damageDealt(total);
  const lost = Math.min(hp.maximum, hp.lost + amount);
  const party = sideOfCombatant(state, targetId) === 'party';
  const seen = combatAudience(world, state, attackerId, targetId);
  let shown: CombatDice | undefined;
  if (dice) {
    const { natural: _natural, ...rest } = dice;
    shown = rest;
  }
  return {
    type: 'DamageDealt',
    payload: {
      encounterId: encounter.encounterId,
      attackerId,
      targetId,
      attackName: attack.name,
      amount,
      damageType: attack.damage.type,
      ...(shown ? { dice: shown } : {}),
      critical,
      // A foe's running total and maximum stay on the server: projection drops them (ADR 0035).
      hitPointsLost: lost,
      ...(party ? { maximum: hp.maximum } : {}),
      down: lost >= hp.maximum,
      ...(seen.unseen ? { unseen: true as const } : {}),
    },
    audience: seen.audience,
  };
}

// Automated turns: authored tactics.

/** A visible automated foe may spend its reaction immediately before the step
 * out of its reach. Test every step, including an approach followed by a retreat
 * within a single board click. A lethal hit stops the path at the last safe cell. */
export function opportunityAttacks(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  path: readonly GridCell[],
) {
  const events: PendingEvent[] = [];
  const encounter = state.encounter;
  if (!encounter || encounter.turn?.creatureId !== mover.entityId || encounter.turn.disengaged)
    return { events, steps: path.length };
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  let current = state;
  for (const [index, cell] of path.entries()) {
    const before = current.creatures[mover.entityId]!;
    const after = { ...before, position: positionForAnchor(cell, size, mover.position.y) };
    for (const enemy of opponentsOf(world, current, 'party')) {
      if (
        !automated(current, enemy.entityId) ||
        !isCreatureVisibleToParty(world, current, enemy) ||
        current.encounter?.effects?.some(
          (e) => e.creatureId === enemy.entityId && e.kind === 'reaction',
        )
      )
        continue;
      const attack = profileOf(world, enemy)?.attacks.find(
        (a) =>
          a.type === 'melee' &&
          !reachProblem(world, current, enemy, before, a) &&
          !!reachProblem(world, current, enemy, after, a),
      );
      if (!attack || !clearPath(world, current, enemy, before)) continue;
      const creatureId = enemy.entityId,
        targetId = mover.entityId;
      const request = attackRollRequest(world, current, enemy, before, attack);
      const more: PendingEvent[] = [
        {
          type: 'CombatActionTaken',
          audience: { kind: 'party' },
          payload: {
            encounterId: encounter.encounterId,
            creatureId,
            targetId,
            cost: 'reaction',
            label: 'makes an Opportunity Attack against',
            effect: { kind: 'reaction', creatureId, targetId, round: encounter.round },
          },
        },
      ];
      const dice = diceOf(request, virtualDice(current, request, more), 'virtual', 'system');
      more.push(
        ...attackResultEvents(
          world,
          applyPending(current, more),
          { creatureId, targetId, attackId: attack.id, request },
          dice,
          0,
        ),
      );
      events.push(...more);
      current = applyPending(current, more);
      if (!isConscious(world, current.creatures[targetId]!)) return { events, steps: index };
    }
    current = {
      ...current,
      creatures: {
        ...current.creatures,
        [mover.entityId]: { ...current.creatures[mover.entityId]!, position: after.position },
      },
    };
  }
  return { events, steps: path.length };
}

/** Whether the foes' authored retreat is on: enough of them are down. */
function retreating(world: SessionWorld, state: SessionState): Encounter['retreat'] | undefined {
  const encounter = state.encounter!;
  const authored = world.adventure.encounters.find((e) => e.id === encounter.encounterId)?.retreat;
  if (!authored) return undefined;
  // The share of the encounter's authored foes that is down, hidden ones included: a foe the
  // party has not seen still counts toward the force that breaks (ADR 0035).
  const foes = world.adventure.encounters.find((e) => e.id === encounter.encounterId)!.foes;
  const down = foes.filter((id) => {
    const creature = state.creatures[id] ?? state.departed?.[id];
    return creature !== undefined && isDown(world, creature);
  }).length;
  return down * 100 >= authored.whenDownAtLeastPercent * foes.length ? authored : undefined;
}

/** Occupancy for an automated mover; creatures that are down can be passed but not stopped on. */
function moverObstacles(world: SessionWorld, state: SessionState, mover: CreatureRecord) {
  const here = Object.values(state.creatures).filter(
    (other) => other.locationId === mover.locationId,
  );
  const standingOthers = here.filter((other) => !isDown(world, other));
  const occupancy = occupancyFor(
    occupantOf(moverSideOccupant(state, mover), []),
    standingOthers.map((other) =>
      occupantOf(moverSideOccupant(state, other), creatureFootprint(world, other)),
    ),
  );
  for (const other of here) {
    if (other.entityId === mover.entityId || !isDown(world, other)) continue;
    for (const cell of creatureFootprint(world, other)) occupancy.noStopping.add(cellKey(cell));
  }
  return occupancy;
}

/** In combat, foes count as hostile to the party's side for movement, whatever their faction. */
function moverSideOccupant(state: SessionState, creature: CreatureRecord) {
  const side = sideOfCombatant(state, creature.entityId);
  if (side === 'foes') return { entityId: creature.entityId, faction: 'hostile' as const };
  if (side === 'party') return { entityId: creature.entityId, faction: 'party' as const };
  return creature;
}

/** The cells a footprint of `size` covers from its anchor (top-left), as the path finder does. */
function cellsAt(anchor: GridCell, size: number): GridCell[] {
  const cells: GridCell[] = [];
  for (let dr = 0; dr < size; dr += 1) {
    for (let dc = 0; dc < size; dc += 1) cells.push({ col: anchor.col + dc, row: anchor.row + dr });
  }
  return cells;
}

/**
 * A path cut to what the mover can afford, ending where its whole footprint may stop (not on a
 * creature that is down or an ally).
 */
export function affordable(
  cells: readonly GridCell[],
  budgetFeet: number,
  noStopping: ReadonlySet<string>,
  size: number,
): GridCell[] {
  const steps = Math.min(cells.length, Math.floor(budgetFeet / 5));
  for (let count = steps; count > 0; count -= 1) {
    const stop = cellsAt(cells[count - 1]!, size);
    if (!stop.some((cell) => noStopping.has(cellKey(cell)))) return cells.slice(0, count);
  }
  return [];
}

function moveEvent(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  cells: readonly GridCell[],
): PendingEvent {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const to = positionForAnchor(cells.at(-1)!, size, mover.position.y);
  return {
    type: 'CreatureMoved',
    payload: {
      entityId: mover.entityId,
      locationId: mover.locationId,
      from: mover.position,
      to,
      path: cells.map((cell) => ({ col: cell.col, row: cell.row })),
      distanceFeet: cells.length * 5,
      fromRegions: regionIdsOf(world, mover),
      toRegions: regionIdsOf(world, { ...mover, position: to }),
    },
    audience: isCreatureVisibleToParty(world, state, mover)
      ? { kind: 'party' }
      : { kind: 'server' },
  };
}

/** The best path for a mover to a cell from which `attack` reaches `target`, if any. */
function approach(
  world: SessionWorld,
  state: SessionState,
  map: GridMap,
  mover: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
): GridCell[] | undefined {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const start = anchorCellAt(mover.position, size);
  const { impassable, noStopping } = moverObstacles(world, state, mover);
  const reachCells = Math.max(
    1,
    Math.floor((attack.type === 'melee' ? (attack.reachFeet ?? 5) : attack.range!.normal) / 5),
  );
  const targetCells = creatureFootprint(world, target);
  const melee5 = attack.type === 'melee' && (attack.reachFeet ?? 5) === 5;
  let best: GridCell[] | undefined;
  for (let row = 0; row < map.height; row += 1) {
    for (let col = 0; col < map.width; col += 1) {
      const anchor = { col, row };
      const footprint = cellsAt(anchor, size);
      if (distanceFeet(footprint, targetCells) > reachCells * 5) continue;
      // The same reach rule as the attack itself: from this spot, with the whole footprint, a
      // 5-foot melee attack needs a step with no wall between (reachProblem).
      if (melee5 && !adjacentOpen(map, footprint, targetCells)) continue;
      const path = findPath(map, start, anchor, { footprint: size, impassable, noStopping });
      if (!path) continue;
      if (!best || path.cells.length < best.length) best = [...path.cells];
    }
  }
  return best;
}

/** One automated combatant's turn: retreat if its side gives up, else close in and attack. */
function automatedTurnEvents(world: SessionWorld, state: SessionState, at: number): PendingEvent[] {
  const encounter = state.encounter!;
  const turn = encounter.turn!;
  const mover = state.creatures[turn.creatureId];
  if (!mover) return [];
  const side = sideOfCombatant(state, mover.entityId)!;
  const profile = profileOf(world, mover)!;
  const map = currentMap(world, state, mover.locationId);
  const events: PendingEvent[] = [];
  let current = state;
  const push = (...more: PendingEvent[]) => {
    events.push(...more);
    current = applyPending(current, more);
  };

  const retreat = side === 'foes' ? retreating(world, state) : undefined;
  if (retreat) {
    const index = map.regions.findIndex((region) => region.id === retreat.toRegion);
    const size = footprintCells(requireTemplate(world, mover.templateId).size);
    const start = anchorCellAt(mover.position, size);
    const { impassable, noStopping } = moverObstacles(world, current, mover);
    let best: GridCell[] | undefined;
    for (let row = 0; row < map.height; row += 1) {
      for (let col = 0; col < map.width; col += 1) {
        if (regionIndexAt(map, { col, row }) !== index) continue;
        const path = findPath(
          map,
          start,
          { col, row },
          { footprint: size, impassable, noStopping },
        );
        if (path && (!best || path.cells.length < best.length)) best = [...path.cells];
      }
    }
    if (best !== undefined) {
      // Retreating foes Disengage before moving.
      const steps = affordable(best, turn.movementLeftFeet, noStopping, size);
      if (steps.length > 0) push(moveEvent(world, current, mover, steps));
      const moved = current.creatures[mover.entityId]!;
      const arrived = best.length === 0 || steps.length === best.length;
      if (arrived) {
        const seen = combatAudience(world, current, mover.entityId);
        push({
          type: 'CombatantFled',
          payload: {
            encounterId: encounter.encounterId,
            creatureId: mover.entityId,
            ...(seen.unseen ? { unseen: true as const } : {}),
          },
          audience: seen.audience,
        });
        push({
          type: 'NpcDeparted',
          payload: { npcId: moved.entityId, locationId: moved.locationId },
          audience: isCreatureVisibleToParty(world, current, moved)
            ? { kind: 'party' }
            : { kind: 'server' },
        });
      }
      return events;
    }
    // Cornered: no way out, so it fights.
  }

  const opponents = opponentsOf(world, current, side);
  if (opponents.length === 0) return events;
  const attack = profile.attacks.find((a) => a.type === 'melee') ?? profile.attacks[0];
  if (!attack) return events;
  // The nearest opponent it can reach, by path; ties by id.
  let choice: { target: CreatureRecord; path: GridCell[] } | undefined;
  for (const target of opponents.sort((a, b) => a.entityId.localeCompare(b.entityId))) {
    if (!reachProblem(world, current, mover, target, attack)) {
      choice = { target, path: [] };
      break;
    }
    const path = approach(world, current, map, mover, target, attack);
    if (path && (!choice || path.length < choice.path.length)) choice = { target, path };
  }
  if (!choice) return events;
  if (choice.path.length > 0) {
    const { noStopping } = moverObstacles(world, current, mover);
    const size = footprintCells(requireTemplate(world, mover.templateId).size);
    const steps = affordable(choice.path, turn.movementLeftFeet, noStopping, size);
    if (steps.length > 0) push(moveEvent(world, current, mover, steps));
  }
  const attacker = current.creatures[mover.entityId]!;
  const target = current.creatures[choice.target.entityId]!;
  if (reachProblem(world, current, attacker, target, attack)) return events;
  const request = attackRollRequest(world, current, attacker, target, attack);
  const rolled: PendingEvent[] = [];
  const dice = diceOf(request, virtualDice(current, request, rolled), 'virtual', 'system');
  push(...rolled);
  push(
    ...attackResultEvents(
      world,
      current,
      { creatureId: attacker.entityId, targetId: target.entityId, attackId: attack.id, request },
      dice,
      at,
    ),
  );
  return events;
}

// Views.

function damageText(attack: CombatAttack): string {
  const damage = attack.damage;
  if (damage.kind === 'average') return `${damage.amount} ${damage.type}`;
  const modifier = damage.modifier.reduce((sum, part) => sum + part.value, 0);
  const sign = modifier === 0 ? '' : modifier > 0 ? ` + ${modifier}` : ` − ${-modifier}`;
  return `${damage.dice.count}d${damage.dice.die}${sign} ${damage.type}`;
}

export function attackOptions(world: SessionWorld, creature: CreatureRecord): AttackOption[] {
  return (profileOf(world, creature)?.attacks ?? []).map((attack) => ({
    attackId: attack.id,
    name: attack.name,
    type: attack.type,
    attackBonus: attack.attackBonus.total,
    damage: damageText(attack),
    damageType: attack.damage.type,
    ...(attack.reachFeet !== undefined ? { reachFeet: attack.reachFeet } : {}),
    ...(attack.range ? { range: { normal: attack.range.normal, long: attack.range.long } } : {}),
  }));
}
