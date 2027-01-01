import { characterBuild, type Encounter } from '@btb/content';
import { pendingSpellAttack } from './combat-magic';
import { activeRage, rageDamage, rageDefenses, renewedRage } from './rage';
import { gearOf } from './gear';
import { ammunitionFor, ammunitionSpent } from './ammunition';
import { damageSurvival, rollDeathSave, survivalOf } from './survival';
import {
  activity,
  combatSpeed,
  halfSpeedFeet,
  armorClassOf,
  attackOrSaveModifiers,
  combatSkillCheck,
  movementCostFactor,
  hasNimbleness,
  statsOf,
  effectOn,
  innateSorcery,
  energyWard,
  unarmed,
  virtualDice,
  save,
} from './combat-tools';
import { combatLoadout } from './combat-magic';
import type {
  AttackOption,
  CombatDice,
  CombatSide,
  EncounterOutcome,
  PendingCombatRoll,
  RollInput,
} from '@btb/protocol';
import {
  abilityModifier,
  attackOutcome,
  shieldCanPrevent,
  attackRequest,
  absorbDamage,
  damageAfterDefenses,
  damageDealt,
  damageRequest,
  edgeOf,
  skillModifiers,
  footprintCells,
  GRID_STEP_COST_FEET,
  HALF_COVER_BONUS,
  THREE_QUARTERS_COVER_BONUS,
  type CoverBonus,
  coverLabel,
  initiativeRequest,
  manualDiceProblem,
  resolveRoll,
  type CombatAttack,
  type DiceRequest,
  type RawDie,
  type RollEdge,
} from '@btb/rules';
import {
  anchorCellAt,
  canStep,
  canFootprintStep,
  NEIGHBOR_OFFSETS,
  cellKey,
  combatPathCost,
  combatStepCost,
  type PathResult,
  findPath,
  findPathToAny,
  occupancyFor,
  withOccupiedTerrain,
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
 * Character ammunition is spent on a resolved weapon attack roll. See RULES_COVERAGE
 * for the supported conditions, saves, features and remaining combat rules.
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

/** Find Familiar forbids attacking. A spirit can be nearby without being able to use Help's benefit. */
export function hasAttackAlly(world: SessionWorld, state: SessionState, actorId: string) {
  return !!state.encounter?.combatants.some(
    (c) =>
      c.side === 'party' &&
      c.creatureId !== actorId &&
      !state.creatures[c.creatureId]?.familiarOf &&
      standing(world, state, c),
  );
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
    if (
      creature.locationId !== encounter.locationId ||
      creature.exhaustion === 6 ||
      creature.survival?.status === 'dead'
    )
      continue;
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
      (c) =>
        c.side === 'party' &&
        !state.creatures[c.creatureId]?.familiarOf &&
        isConscious(world, state.creatures[c.creatureId]!),
    )
  ) {
    return 'Nobody on your side can fight yet: no character here has combat numbers.';
  }
  // Settle free exploration positions on the tactical grid before initiative (ADR 0016).
  // The footprint is unchanged. No action, travel or movement allowance is consumed.
  const snapped: PendingEvent[] = [];
  for (const entry of combatants) {
    const creature = state.creatures[entry.creatureId]!;
    const size = footprintCells(requireTemplate(world, creature.templateId).size);
    const cell = anchorCellAt(creature.position, size);
    const center = positionForAnchor(cell, size, creature.position.y);
    if (center.x === creature.position.x && center.z === creature.position.z) continue;
    const snap = moveEvent(world, state, creature, [cell]);
    if (snap.type === 'CreatureMoved') snap.payload.distanceFeet = 0;
    snapped.push(snap);
  }
  const events: PendingEvent[] = [
    ...snapped,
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
    ...(request.bane ? { bane: true as const } : {}),
    ...(request.savageAttacker ? { savageSetSize: request.terms[0]!.count } : {}),
    ...(request.greatWeaponFighting ? { greatWeaponFighting: true as const } : {}),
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
  if (party.every((c) => state.creatures[c.creatureId]?.familiarOf || !standing(world, state, c)))
    return 'defeat';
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
        const profile = profileOf(world, creature)!;
        const request = initiativeRequest(profile.initiative, profile.initiativeEdges);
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
    const owner = current.creatures[turn.creatureId]?.familiarOf;
    if (!automated(current, turn.creatureId) || (owner && current.creatures[owner]?.controlledBy))
      return events;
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

/** Resolve each dying hero's initiative slot once, skipping stable and fallen combatants. */
export function nextTurnEvents(world: SessionWorld, state: SessionState): PendingEvent[] {
  const encounter = state.encounter!;
  const order = encounter.order;
  const turn = encounter.turn;
  const saves: PendingEvent[] = [];
  // Flight can remove the acting creature before its turn closes. Other
  // combatants' effects remain live, but the departed actor has no saves.
  const target = turn && state.creatures[turn.creatureId];
  if (target) {
    for (const e of encounter.effects ?? []) {
      if (e.targetId !== target.entityId || !e.dc || !isConscious(world, target)) continue;
      const kind = e.kind;
      if (
        !((kind === 'blinded' || kind === 'deafened') && e.source === 'blindness-deafness') &&
        !(kind === 'paralyzed' && e.source === 'hold-person') &&
        !(kind === 'poisoned' && e.source === 'cunning-poison')
      )
        continue;
      const ability = kind === 'paralyzed' ? 'wisdom' : 'constitution';
      const check = save(world, state, target, ability, e.dc, saves, 0, e.source);
      saves.push(
        activity(
          state,
          target.entityId,
          'end of turn · ' +
            ability +
            ' save ' +
            check.total +
            ' vs DC ' +
            e.dc +
            (check.success ? ' · ends ' : ' · still ') +
            kind,
          check.success
            ? { targetId: e.targetId, cure: kind, saveSource: e.creatureId }
            : { saveSource: e.creatureId },
        ),
      );
    }
  }
  const start = turn ? order.indexOf(turn.creatureId) : -1;
  for (let offset = 1; offset <= order.length; offset += 1) {
    const position = start + offset;
    const id = order[position % order.length]!;
    const combatant = encounter.combatants.find((c) => c.creatureId === id)!;
    const creature = state.creatures[id];
    if (!creature || combatant.fled) continue;
    if (!standing(world, state, combatant)) {
      const track = survivalOf(world, creature);
      if (
        combatant.side !== 'party' ||
        track?.status !== 'dying' ||
        !rollDeathSave(state, creature, track, saves) ||
        creature.effects.includes('knocked-out')
      )
        continue;
    }
    const round = turn === null ? 1 : encounter.round + (position >= order.length ? 1 : 0);
    return [
      ...saves,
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

export { combatSpeed };

/** Could this observer spot a creature entering the open here?
 * Hidden is the condition being checked, so it cannot disqualify the subject.
 * This check never grants party knowledge of a creature or a room. */
export function canSpotInOpen(
  world: SessionWorld,
  state: SessionState,
  observer: CreatureRecord,
  subject: CreatureRecord,
  rangeFeet = Infinity,
) {
  return (
    !observer.vanished &&
    !subject.vanished &&
    isConscious(world, observer) &&
    !effectOn(state, observer.entityId, 'blinded') &&
    clearPath(world, state, observer, subject, 'sight', rangeFeet)
  );
}

/** Ordinary sight of another participant in an already public scene.
 * Use the same sight path as familiar observations. No inference about
 * where the person came from or what the observer heard. */
export function publiclyVisibleTo(
  world: SessionWorld,
  state: SessionState,
  observer: CreatureRecord,
  subject: CreatureRecord,
  rangeFeet = Infinity,
): boolean {
  return (
    !effectOn(state, subject.entityId, 'hidden') &&
    isCreatureVisibleToParty(world, state, subject) &&
    canSpotInOpen(world, state, observer, subject, rangeFeet)
  );
}

/** Trace between cell centres, checking each crossed wall, including diagonal corners. */
export function clearPath(
  world: SessionWorld,
  state: SessionState,
  a: CreatureRecord,
  b: CreatureRecord,
  mode: 'effect' | 'sight' = 'effect',
  rangeFeet = Infinity,
) {
  if (a.locationId !== b.locationId) return false;
  const map = currentMap(world, state, a.locationId);
  const stairs =
    mode === 'sight' ? world.locations.get(a.locationId)?.definition.stairs : undefined;
  return cellsOf(world, a).some((from) =>
    cellsOf(world, b).some(
      (to) =>
        (rangeFeet === Infinity || distanceFeet([from], [to]) <= rangeFeet) &&
        clearLine(map, from, to, stairs),
    ),
  );
}

export function clearLine(
  map: GridMap,
  from: GridCell,
  to: GridCell,
  stairs?: readonly { via: string }[],
  crossed?: (cell: GridCell) => void,
): boolean {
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
    if (next.col !== to.col || next.row !== to.row) crossed?.(next);
    // A stair connector represents a floor change. It can be seen,
    // but is not a flat corridor with a view through to the next floor.
    if (
      stairs &&
      (next.col !== to.col || next.row !== to.row) &&
      stairs.some((s) => s.via === map.regions[regionIndexAt(map, next)]?.id)
    )
      return false;
    current = next;
  }
  return true;
}

/** SRD 5.2.1 p. 15. Known ground and upright bystanders grant one
 * bonus. clearLine only visits intervening cells, never the endpoints. */
export function coverBlockers(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  map: GridMap,
  includeCaster = false,
) {
  const key = (cell: GridCell) => cell.col + ',' + cell.row;
  const occupied = new Map<string, string>();
  for (const entry of state.encounter?.combatants ?? []) {
    const id = entry.creatureId;
    const other = state.creatures[id];
    if (
      !other ||
      (!includeCaster && id === attacker.entityId) ||
      other.locationId !== attacker.locationId ||
      entry.fled ||
      involvesUnseenFoe(world, state, id) ||
      effectOn(state, id, 'hidden') ||
      effectOn(state, id, 'prone') ||
      !isConscious(world, other)
    )
      continue;
    for (const cell of cellsOf(world, other)) occupied.set(key(cell), id);
  }

  if (!occupied.size && !map.halfCover?.size && !map.threeQuartersCover?.size) return null;
  return (cell: GridCell, targetId: string): CoverBonus => {
    if (map.threeQuartersCover?.has(cellKey(cell))) return THREE_QUARTERS_COVER_BONUS;
    const id = occupied.get(key(cell));
    return map.halfCover?.has(cellKey(cell)) || (id && id !== targetId) ? HALF_COVER_BONUS : 0;
  };
}

/** A wall cancels this line. An open line can cross several obstacles,
 * but the strongest one is the only bonus (SRD p. 15). */
export function coverOnLine(
  map: GridMap,
  start: GridCell,
  end: GridCell,
  targetId: string,
  blocks: NonNullable<ReturnType<typeof coverBlockers>>,
): CoverBonus | undefined {
  let best: CoverBonus = 0;
  const open = clearLine(map, start, end, undefined, (cell) => {
    const value = blocks(cell, targetId);
    if (value > best) best = value;
  });
  return open ? best : undefined;
}

/** Return just the covered targets to the controller, in original order.
 * The same grouping is used before committing an area of effect. */
export function coverGroups() {
  const halfCoverTargets: string[] = [],
    threeQuartersCoverTargets: string[] = [];
  return {
    add(id: string, bonus: CoverBonus | undefined) {
      if (bonus === HALF_COVER_BONUS) halfCoverTargets.push(id);
      if (bonus === THREE_QUARTERS_COVER_BONUS) threeQuartersCoverTargets.push(id);
    },
    result: () => ({
      ...(halfCoverTargets.length ? { halfCoverTargets } : {}),
      ...(threeQuartersCoverTargets.length ? { threeQuartersCoverTargets } : {}),
    }),
  };
}

/** Build once per attacking creature and snapshot. Use the party-visible,
 * upright combatants only so a concealed bystander cannot change a hint.
 * The board convention is a center line through an occupied cell (ADR 0035).
 * Check alternate footprint pairs in the attack's actual range band. */
export function rangedCover(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  map: GridMap,
) {
  const from = cellsOf(world, attacker);
  let blocks: ReturnType<typeof coverBlockers> | undefined;
  return (target: CreatureRecord, attack: CombatAttack): CoverBonus => {
    if (attack.type !== 'ranged' || !attack.range || attacker.locationId !== target.locationId)
      return 0;
    if (blocks === undefined) blocks = coverBlockers(world, state, attacker, map);
    if (!blocks) return 0;
    let normal: CoverBonus | undefined, long: CoverBonus | undefined;
    for (const end of cellsOf(world, target))
      for (const start of from) {
        const feet = distanceFeet([start], [end]);
        if (feet > attack.range.long) continue;
        const value = coverOnLine(map, start, end, target.entityId, blocks);
        if (value === undefined) continue;
        if (feet <= attack.range.normal) {
          if (value === 0) return 0;
          if (normal === undefined || value < normal) normal = value;
        } else if (long === undefined || value < long) long = value;
      }
    return normal ?? long ?? 0;
  };
}

/** Count distance and cover along the same pair of squares. A large creature
 * cannot use reach from one square with the unobstructed shot from another. */
function openDistance(
  map: GridMap,
  from: readonly GridCell[],
  to: readonly GridCell[],
  limit: number,
): number {
  let best = Infinity;
  for (const a of from)
    for (const b of to) {
      const distance = distanceFeet([a], [b]);
      if (distance <= limit && distance < best && clearLine(map, a, b)) best = distance;
    }
  return best;
}

function cellsOf(world: SessionWorld, creature: CreatureRecord): GridCell[] {
  return creatureFootprint(world, creature);
}

/** Within 5 feet with no wall between (a diagonal never cuts a wall's corner). */
export function adjacentOpen(
  map: GridMap,
  a: readonly GridCell[],
  b: readonly GridCell[],
): boolean {
  return a.some((p) => b.some((q) => canStep(map, p, q)));
}

/** SRD 5.2.1 p. 90. The first target may be down by the time the weapon
 * reaches its second target. Only the second must still be standing. */
export function cleaveTarget(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  first: CreatureRecord,
  weapon: CombatAttack,
  secondId: string,
) {
  const fight = state.encounter;
  if (
    !fight?.turn ||
    fight.turn.creatureId !== actor.entityId ||
    fight.turn.cleaveUsed ||
    !weapon.cleave ||
    weapon.type !== 'melee' ||
    first.entityId === secondId ||
    !fight.combatants.some((c) => c.creatureId === secondId && c.side === 'foes' && !c.fled)
  )
    return;
  const second = state.creatures[secondId];
  if (
    second &&
    isConscious(world, second) &&
    isCreatureVisibleToParty(world, state, second) &&
    !reachProblem(world, state, actor, second, weapon) &&
    distanceFeet(cellsOf(world, first), cellsOf(world, second)) <= 5
  )
    return second;
  return undefined;
}

/** Reuse the command's weapon and geometry checks for an already visible opponent. */
export function attackReaches(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attackId: string,
): boolean {
  const attack = findAttack(world, attacker, attackId, state);
  return (
    !!attack && isConscious(world, target) && !reachProblem(world, state, attacker, target, attack)
  );
}

/** One reach calculation for commands and previews. Only the map differs. */
export function weaponReach(
  map: GridMap,
  from: readonly GridCell[],
  to: readonly GridCell[],
  attack: CombatAttack,
) {
  const distance = distanceFeet(from, to);
  const limit = attack.type === 'melee' ? (attack.reachFeet ?? 5) : attack.range!.long;
  const shot = distance > limit ? Infinity : openDistance(map, from, to, limit);
  const reason =
    distance > limit
      ? ('distance' as const)
      : !Number.isFinite(shot)
        ? ('blocked' as const)
        : undefined;
  const longRange = !reason && attack.type === 'ranged' && shot > attack.range!.normal;
  return { distance, limit, reason, longRange };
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
  const { distance, limit, reason } = weaponReach(
    currentMap(world, state, attacker.locationId),
    cellsOf(world, attacker),
    cellsOf(world, target),
    attack,
  );
  if (reason === 'distance')
    return attack.type === 'melee'
      ? `${attack.name} reaches ${limit} ft; the target is ${distance} ft away.`
      : `${attack.name} reaches ${limit} ft at most; the target is ${distance} ft away.`;
  return reason === 'blocked' ? 'A wall is in the way.' : undefined;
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

/** Help is attached to the distracted foe and remains after the helper leaves reach. */
export function helpedAgainst(state: SessionState, attackerId: string, targetId: string) {
  const side = sideOfCombatant(state, attackerId);
  return (
    !!side &&
    !!state.encounter?.effects?.some(
      (e) =>
        e.kind === 'help' &&
        e.targetId === targetId &&
        e.creatureId !== attackerId &&
        sideOfCombatant(state, e.creatureId) === side,
    )
  );
}

/** SRD 5.2.1 pp. 15, 181. Resolve at attack time before a hidden attacker
 * gives away their position. This checks the observer, not party knowledge. */
function seesAttacker(
  world: SessionWorld,
  state: SessionState,
  observer: CreatureRecord,
  attacker: CreatureRecord,
  rangeFeet = Infinity,
) {
  return (
    !effectOn(state, attacker.entityId, 'hidden') &&
    canSpotInOpen(world, state, observer, attacker, rangeFeet)
  );
}

/** SRD 5.2.1 p. 15. Test each fighting enemy, not just the intended target.
 * The narrator can use this same check on visible combatants only. */
export function interferesWithRangedAttacks(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  enemy: CreatureRecord,
): boolean {
  return (
    !effectOn(state, enemy.entityId, 'paralyzed') && seesAttacker(world, state, enemy, attacker, 5)
  );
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
  // SRD 5.2.1 p. 29. Only the outgoing edge depends on the weapon ability.
  if (attack.attackAbility === 'strength' && effectOn(state, attacker.entityId, 'reckless'))
    edges.push({ effect: 'advantage', label: 'Reckless Attack', provenance: 'srd-5.2.1' });
  if (effectOn(state, target.entityId, 'reckless'))
    edges.push({ effect: 'advantage', label: 'Reckless target', provenance: 'srd-5.2.1' });
  if (effectOn(state, attacker.entityId, 'restrained'))
    edges.push({ effect: 'disadvantage', label: 'Restrained', provenance: 'srd-5.2.1' });
  if (effectOn(state, target.entityId, 'restrained'))
    edges.push({ effect: 'advantage', label: 'Restrained target', provenance: 'srd-5.2.1' });
  for (const kind of ['blinded', 'poisoned'] as const)
    if (effectOn(state, attacker.entityId, kind))
      edges.push({
        effect: 'disadvantage',
        label: kind === 'blinded' ? 'Blinded' : 'Poisoned',
        provenance: 'srd-5.2.1',
      });
  for (const kind of ['blinded', 'paralyzed'] as const)
    if (effectOn(state, target.entityId, kind))
      edges.push({
        effect: 'advantage',
        label: kind === 'blinded' ? 'Blinded target' : 'Paralyzed target',
        provenance: 'srd-5.2.1',
      });
  if (effectOn(state, target.entityId, 'protection-from-evil-and-good')) {
    const type = requireTemplate(world, attacker.templateId).creatureType;
    if (type && ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'].includes(type))
      edges.push({
        effect: 'disadvantage',
        label: 'Protection from Evil and Good',
        provenance: 'srd-5.2.1',
      });
  }
  if (effectOn(state, attacker.entityId, 'sap'))
    edges.push({ effect: 'disadvantage', label: 'Sap', provenance: 'srd-5.2.1' });
  if (effectOn(state, attacker.entityId, 'aim'))
    edges.push({ effect: 'advantage', label: 'Steady Aim', provenance: 'srd-5.2.1' });
  if (
    state.encounter?.effects?.some(
      (e) =>
        e.kind === 'vex' && e.targetId === target.entityId && e.creatureId === attacker.entityId,
    )
  )
    edges.push({ effect: 'advantage', label: 'Vex', provenance: 'srd-5.2.1' });
  // SRD 5.2.1 p. 14. A known square with a clear path can be out of
  // personal sight. Evaluate both directions before either side is revealed.
  // Keep the more specific Blinded and Hidden labels where they apply.
  const seenByTarget = seesAttacker(world, state, target, attacker);
  if (effectOn(state, attacker.entityId, 'hidden'))
    edges.push({ effect: 'advantage', label: 'Hidden', provenance: 'srd-5.2.1' });
  else if (!seenByTarget && !effectOn(state, target.entityId, 'blinded'))
    edges.push({ effect: 'advantage', label: 'Unseen attacker', provenance: 'srd-5.2.1' });
  if (
    !effectOn(state, attacker.entityId, 'blinded') &&
    !seesAttacker(world, state, attacker, target)
  )
    edges.push({ effect: 'disadvantage', label: 'Unseen target', provenance: 'srd-5.2.1' });
  if (effectOn(state, attacker.entityId, 'prone'))
    edges.push({ effect: 'disadvantage', label: 'Prone attacker', provenance: 'srd-5.2.1' });
  if (effectOn(state, target.entityId, 'prone'))
    edges.push({
      effect:
        distanceFeet(cellsOf(world, attacker), cellsOf(world, target)) <= 5
          ? 'advantage'
          : 'disadvantage',
      label: 'Prone target',
      provenance: 'srd-5.2.1',
    });
  if (
    effectOn(state, target.entityId, 'grapple')?.creatureId === attacker.entityId &&
    characterBuild(requireTemplate(world, attacker.templateId), world.content)?.combatFeatures.has(
      'grappler-advantage',
    )
  ) {
    edges.push({ effect: 'advantage', label: 'Grappler', provenance: 'srd-5.2.1' });
  }
  const held = effectOn(state, attacker.entityId, 'grapple');
  if (held && held.creatureId !== target.entityId)
    edges.push({ effect: 'disadvantage', label: 'Grappled', provenance: 'srd-5.2.1' });
  const side = sideOfCombatant(state, attacker.entityId);
  const effects = state.encounter?.effects?.filter((e) => e.targetId === target.entityId) ?? [];
  if (
    effects.some((e) => e.kind === 'dodge') &&
    combatSpeed(world, state, target) > 0 &&
    seenByTarget
  )
    edges.push({ effect: 'disadvantage', label: 'Dodge', provenance: 'srd-5.2.1' });
  if (helpedAgainst(state, attacker.entityId, target.entityId))
    edges.push({ effect: 'advantage', label: 'Help', provenance: 'srd-5.2.1' });
  if (effects.some((e) => e.kind === 'guiding-bolt'))
    edges.push({ effect: 'advantage', label: 'Guiding Bolt', provenance: 'srd-5.2.1' });
  if (attack.type === 'ranged' && side) {
    const distance = openDistance(
      currentMap(world, state, attacker.locationId),
      cellsOf(world, attacker),
      cellsOf(world, target),
      attack.range!.long,
    );
    if (distance > attack.range!.normal) {
      edges.push({ effect: 'disadvantage', label: 'Beyond normal range', provenance: 'srd-5.2.1' });
    }
    const close = opponentsOf(world, state, side).some((enemy) =>
      interferesWithRangedAttacks(world, state, attacker, enemy),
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
        !effectOn(state, c.creatureId, 'paralyzed') &&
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

/** SRD 5.2.1, Rogue. Eligibility is locked at declaration, use is recorded only on a hit. */
export function sneakDice(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
  weapon: CombatAttack,
): number {
  const level = requireTemplate(world, actor.templateId).character?.classes.find(
    (c) => c.class === 'rogue',
  )?.level;
  if (
    !level ||
    !characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'sneak-attack',
    ) ||
    !(weapon.finesse || weapon.type === 'ranged') ||
    state.encounter?.turn?.sneakUsed?.includes(actor.entityId)
  )
    return 0;
  const edge = edgeOf(attackEdges(world, state, actor, target, weapon));
  if (edge === 'disadvantage') return 0;
  const side = sideOfCombatant(state, actor.entityId);
  const ally = state.encounter?.combatants.some(
    (c) =>
      c.side === side &&
      c.creatureId !== actor.entityId &&
      !effectOn(state, c.creatureId, 'paralyzed') &&
      standing(world, state, c) &&
      distanceFeet(cellsOf(world, state.creatures[c.creatureId]!), cellsOf(world, target)) <= 5,
  );
  return edge === 'advantage' || ally ? Math.ceil(level / 2) : 0;
}
/** SRD 5.2.1 p. 63. Spend a Sneak Attack die before a critical
 * doubles the remaining dice. Called only for direct weapon attacks. */
function cunningDc(
  world: SessionWorld,
  actor: CreatureRecord,
  feature: 'cunning-trip' | 'cunning-poison',
) {
  const source = requireTemplate(world, actor.templateId);
  if (
    !source.character?.classes.some((c) => c.class === 'rogue' && c.level >= 5) ||
    !characterBuild(source, world.content)?.combatFeatures.has(feature)
  )
    return;
  const stats = statsOf(world, actor);
  return 8 + stats.proficiencyBonus + abilityModifier(stats.abilities?.dexterity ?? 10);
}

export function cunningPoisonDc(
  world: SessionWorld,
  actor: CreatureRecord,
  weapon: CombatAttack,
  extra: number,
) {
  if (extra < 2 || weapon.damage.kind !== 'dice') return;
  const hasKit = gearOf(world, actor).some((stack) => {
    if (stack.quantity <= 0) return false;
    if (stack.item === 'poisoners-kit') return true;
    const item = world.content.items.get(stack.item);
    return (
      item?.kind === 'pack' &&
      item.contents.some((part) => part.item === 'poisoners-kit' && part.quantity > 0)
    );
  });
  return hasKit ? cunningDc(world, actor, 'cunning-poison') : undefined;
}

export function cunningTripDc(
  world: SessionWorld,
  actor: CreatureRecord,
  target: CreatureRecord,
  weapon: CombatAttack,
  extra: number,
) {
  if (
    extra < 2 ||
    weapon.damage.kind === 'average' ||
    footprintCells(requireTemplate(world, target.templateId).size) > 2
  )
    return;
  return cunningDc(world, actor, 'cunning-trip');
}

/** SRD pp. 29, 48, 90. Track each Attack action independently. A Loading
 * weapon can fire once per action. Our weapon options group copies by item id. */
export function extraAttackIndex(
  world: SessionWorld,
  openings: readonly string[] | undefined,
  attackId: string,
): number {
  if (!openings?.length) return -1;
  const item = world.content.items.get(attackId);
  const loading = item?.kind === 'weapon' && item.weapon.properties.loading;
  return openings.findIndex((first) => !loading || first !== attackId);
}

/** When Extra Attack applies, spend a compatible follow-up before opening
 * another Attack action. Without an allowance the caller checks ordinary action cost. */
export function extraAttackCost(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  attackId: string,
) {
  const turn = state.encounter?.turn;
  if (
    turn?.creatureId !== actor.entityId ||
    !characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'extra-attack',
    )
  )
    return;
  const openings = turn.extraAttacks ?? [];
  const index = extraAttackIndex(world, openings, attackId);
  if (index >= 0)
    return { actionUsed: turn.actionUsed, extraAttacks: openings.filter((_, i) => i !== index) };
  if (!turn.actionUsed) return { actionUsed: true, extraAttacks: [...openings, attackId] };
  return;
}

/** Savage Attacker, SRD 5.2.1 p. 87. This option is only available for
 * a direct attack by the active player with a weapon that rolls damage. */
export function canUseSavageAttacker(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  weapon: CombatAttack,
): boolean {
  const turn = state.encounter?.turn;
  return (
    !!turn &&
    turn.creatureId === actor.entityId &&
    !turn.savageUsed &&
    weapon.id !== 'unarmed-strike' &&
    weapon.damage.kind === 'dice' &&
    !!characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'savage-attacker',
    )
  );
}

/** The second hand must be free. The worn shield was checked by the
 * weapon derivation. Grip changes neither the weapon ID nor its modifiers. */
export function versatileAttack(
  state: SessionState,
  actor: CreatureRecord,
  attack: CombatAttack,
): CombatAttack | undefined {
  if (
    !attack.versatileDice ||
    attack.damage.kind !== 'dice' ||
    attack.type !== 'melee' ||
    attack.blockedByShield ||
    state.encounter?.effects?.some((e) => e.kind === 'grapple' && e.creatureId === actor.entityId)
  )
    return;
  return {
    ...attack,
    name: attack.name + ' · two hands',
    damage: { ...attack.damage, dice: attack.versatileDice },
  };
}

/** SRD p. 88. A Versatile attack must have passed the two-hand grip
 * check. Neither an occupied hand nor a ranged weapon qualifies. */
export function canGreatWeaponFight(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  weapon: CombatAttack,
  gripped: boolean,
) {
  return (
    weapon.type === 'melee' &&
    weapon.damage.kind === 'dice' &&
    !weapon.blockedByShield &&
    (weapon.requiresTwoHands || (weapon.versatileDice && gripped)) &&
    !state.encounter?.effects?.some(
      (e) => e.kind === 'grapple' && e.creatureId === actor.entityId,
    ) &&
    !!characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'great-weapon-fighting',
    )
  );
}

export function canReckless(world: SessionWorld, state: SessionState, actor: CreatureRecord) {
  const turn = state.encounter?.turn;
  return (
    !!turn &&
    turn.creatureId === actor.entityId &&
    !turn.attacked &&
    !state.encounter?.roll &&
    !effectOn(state, actor.entityId, 'reckless') &&
    !!characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
      'reckless-attack',
    )
  );
}

/** A different copy also qualifies. Nick spends this extra attack without a Bonus Action. */
export function lightAttack(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  attack: CombatAttack,
) {
  const turn = state.encounter?.turn;
  if (
    !turn?.lightWeapon ||
    turn.lightAttackUsed ||
    !attack.light ||
    (!attack.nick && turn.bonusUsed)
  )
    return false;
  return (
    turn.differentLightWeapons ||
    turn.lightWeapon !== attack.id ||
    gearOf(world, actor).reduce((n, e) => n + (e.item === attack.id ? (e.quantity ?? 1) : 0), 0) > 1
  );
}
/** Already committed dice from older saves must still resolve. */
function committedAttack(
  world: SessionWorld,
  creature: CreatureRecord,
  attackId: string,
): CombatAttack | undefined {
  if (attackId === 'unarmed-strike') return unarmed(world, creature);
  return profileOf(world, creature)?.attacks.find((attack) => attack.id === attackId);
}

/** SRD pp. 89–90, 182. A character maintaining a grapple has one
 * hand occupied. The held creature doesn't. Stat block attacks can
 * represent other body parts, and unarmed strikes need no free hand. */
function canWield(
  world: SessionWorld,
  state: SessionState | undefined,
  actor: CreatureRecord,
  attack: CombatAttack,
) {
  if (attack.blockedByShield) return false;
  if (
    attack.id === 'unarmed-strike' ||
    !state?.encounter?.effects?.some((e) => e.kind === 'grapple' && e.creatureId === actor.entityId)
  )
    return true;
  if (!requireTemplate(world, actor.templateId).character) return true;
  const item = world.content.items.get(attack.id);
  if (item?.kind !== 'weapon') return true;
  const properties = item.weapon.properties;
  return (
    !properties.twoHanded &&
    !properties.ammunition &&
    !gearOf(world, actor).some(
      (g) => g.equipped && world.content.items.get(g.item)?.kind === 'shield',
    )
  );
}

/** Pass the encounter state for new attacks. The equipment profile alone is
 * also useful for inspecting a character outside a fight. */
export function findAttack(
  world: SessionWorld,
  creature: CreatureRecord,
  attackId: string,
  state?: SessionState,
): CombatAttack | undefined {
  const attack = committedAttack(world, creature, attackId);
  return attack && canWield(world, state, creature, attack) ? attack : undefined;
}

/** Keep an unarmed option when the character has no free weapon hand. */
function availableAttacks(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  attacks: readonly CombatAttack[],
) {
  const choices = attacks.filter((a) => canWield(world, state, creature, a));
  if (!choices.length && attacks.length) choices.push(unarmed(world, creature));
  return choices;
}

/** The attack roll's request for an attacker, target and attack. */
export function attackRollRequest(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
  spellSource?: string,
): DiceRequest {
  const edges = attackEdges(world, state, attacker, target, attack);
  if (innateSorcery(state, attacker.entityId, spellSource))
    edges.push({ effect: 'advantage', label: 'Innate Sorcery', provenance: 'srd-5.2.1' });
  return attackOrSaveModifiers(
    state,
    attacker.entityId,
    attackRequest(attack.attackBonus.parts, edges),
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
      // Mass Healing Word uses the same shared roll as group recovery
      // between encounters. Publish the dice once, then apply each other
      // recipient's capped recovery without another cast or throw.
      if (roll.attackId === 'mass-healing-word') {
        for (const id of roll.spell?.targets?.slice(1) ?? []) {
          const missing = hitPointsOf(world, state.creatures[id]!)!.lost;
          const healed = Math.min(missing, Math.max(0, dice.total));
          events.push(
            activity(state, roll.creatureId, 'restores ' + healed + ' HP to', {
              targetId: id,
              ...(healed ? { restoredHP: healed } : {}),
            }),
          );
        }
      }
      break;
    }
    case 'damage': {
      const now = after([]);
      const actor = now.creatures[roll.creatureId]!;
      if (roll.divineSpark) {
        const target = now.creatures[roll.targetId!]!,
          { type, dc } = roll.divineSpark;
        const check = save(world, now, target, 'constitution', dc, events);
        events.push(
          activity(
            now,
            target.entityId,
            'Divine Spark · Constitution save ' +
              check.total +
              ' vs DC ' +
              dc +
              (check.success ? ' succeeds, half damage' : ' fails'),
          ),
        );
        const amount = check.success ? Math.floor(dice.total / 2) : dice.total;
        const result = damageEvent(
          world,
          after([]),
          actor.entityId,
          target.entityId,
          { name: 'Divine Spark', damage: { type } },
          amount,
          dice,
          false,
        );
        events.push(...result);
        if (
          result.some((e) => e.type === 'DamageDealt' && e.payload.amount > 0) &&
          effectOn(now, actor.entityId, 'sanctuary')
        )
          events.push(
            activity(now, actor.entityId, 'ends Sanctuary by dealing damage', {
              remove: ['sanctuary'],
            }),
          );
        break;
      }
      const attack = roll.spell
        ? pendingSpellAttack(world, actor, roll)
        : committedAttack(world, actor, roll.attackId!)!;
      if (
        roll.spell?.targets &&
        (roll.attackId === 'thunderwave' ||
          roll.attackId === 'burning-hands' ||
          roll.attackId === 'lightning-bolt' ||
          roll.attackId === 'fireball' ||
          roll.attackId === 'shatter')
      ) {
        const wave = roll.attackId === 'thunderwave';
        const constitution = wave || roll.attackId === 'shatter';
        const prepared = combatLoadout(world, actor).spells.find(
          (s) => s.option.id === roll.attackId && s.option.source === roll.spell!.source,
        )!;
        const dc =
          prepared.numbers.saveDc.total +
          (innateSorcery(now, actor.entityId, prepared.option.source) ? 1 : 0);
        const distance = (id: string) =>
          distanceFeet(cellsOf(world, actor), cellsOf(world, now.creatures[id]!));
        // Resolve farthest first so a row of creatures can be pushed together.
        for (const id of [...roll.spell.targets].sort((a, b) => distance(b) - distance(a))) {
          const target = now.creatures[id]!;
          const covered = constitution
            ? 0
            : roll.spell.threeQuartersCoverTargets?.includes(id)
              ? THREE_QUARTERS_COVER_BONUS
              : roll.spell.halfCoverTargets?.includes(id)
                ? HALF_COVER_BONUS
                : 0;
          const check = save(
            world,
            now,
            target,
            constitution ? 'constitution' : 'dexterity',
            dc,
            events,
            covered,
            roll.attackId,
          );
          events.push(
            activity(
              now,
              id,
              (constitution ? 'makes a Constitution save' : 'makes a Dexterity save') +
                (covered && typeof check.total === 'number'
                  ? ' · ' + coverLabel(covered) + ' (+' + covered + ')'
                  : '') +
                ' · ' +
                check.total +
                ' vs DC ' +
                dc +
                (check.success ? ' succeeds, half damage' : ' fails'),
            ),
          );
          events.push(
            ...pendingDamage(
              world,
              after([]),
              actor.entityId,
              id,
              attack,
              check.success ? Math.floor(dice.total / 2) : dice.total,
              dice,
              false,
            ),
          );
          if (wave && !check.success)
            events.push(...forcedMove(world, after([]), actor, target, 2));
        }
        // Check final positions only. A wave can move both ends together.
        events.push(...separatedHolds(world, after([])));
        events.push(...fiendBlessings(world, state, events));
      } else if (roll.attackId === 'magic-missile' && roll.spell?.targets) {
        const darts = roll.spell.targets;
        for (const id of new Set(darts)) {
          const hits = rawDice.filter((_, i) => darts[i] === id);
          const total = hits.reduce((n, d) => n + 1 + d.value, 0);
          events.push(
            ...pendingDamage(
              world,
              after([]),
              actor.entityId,
              id,
              attack,
              total,
              {
                ...dice,
                total,
                rawDice: hits,
                kept: hits.map((d) => d.value),
                modifierTotal: hits.length,
              },
              false,
            ),
          );
        }
        events.push(...fiendBlessings(world, state, events));
      } else if (now.creatures[roll.targetId!]) {
        events.push(
          ...damageEvent(
            world,
            now,
            roll.creatureId,
            roll.targetId!,
            roll.twoHanded || roll.request.savageAttacker
              ? {
                  ...attack,
                  name:
                    attack.name +
                    (roll.twoHanded ? ' · two hands' : '') +
                    (roll.request.savageAttacker ? ' · Savage Attacker' : ''),
                }
              : attack,
            roll.spell?.half || roll.uncannyDodge ? Math.floor(dice.total / 2) : dice.total,
            dice,
            roll.critical ?? false,
            roll.nonlethal,
            roll.slow ? 'slow' : undefined,
          ),
        );
        const cunningSave = roll.poisonDc ?? roll.tripDc;
        if (
          cunningSave &&
          events.some(
            (e) =>
              e.type === 'DamageDealt' &&
              e.payload.targetId === roll.targetId &&
              e.payload.amount > 0 &&
              !e.payload.down,
          )
        ) {
          const hit = after([]);
          const target = hit.creatures[roll.targetId!]!;
          const poison = !!roll.poisonDc;
          const check = save(
            world,
            hit,
            target,
            poison ? 'constitution' : 'dexterity',
            cunningSave,
            events,
            0,
            poison ? 'cunning-poison' : undefined,
          );
          events.push(
            activity(
              hit,
              target.entityId,
              'Cunning Strike · ' +
                (poison ? 'Poison · Constitution' : 'Trip · Dexterity') +
                ' save ' +
                check.total +
                ' vs DC ' +
                cunningSave +
                (check.success ? ' succeeds' : poison ? ' fails · Poisoned' : ' fails · Prone'),
              check.success || (!poison && effectOn(hit, target.entityId, 'prone'))
                ? {}
                : {
                    effect: {
                      creatureId: actor.entityId,
                      targetId: target.entityId,
                      round: encounter.round,
                      ...(poison
                        ? {
                            kind: 'poisoned' as const,
                            source: 'cunning-poison',
                            dc: cunningSave,
                            duration: 10,
                          }
                        : { kind: 'prone' as const }),
                    },
                  },
            ),
          );
        }
      }
      break;
    }
  }
  const now = after([]);
  // Only a hit requests weapon damage. A miss leaves Cleave available
  // for a later attack this turn. Damage immunity does not undo the hit.
  if (roll.kind === 'damage' && roll.cleaveTargetId && now.encounter && !now.encounter.roll) {
    const actor = now.creatures[roll.creatureId],
      first = now.creatures[roll.targetId!];
    const weapon = actor && findAttack(world, actor, roll.attackId!, now);
    const second =
      actor &&
      first &&
      weapon &&
      cleaveTarget(world, now, actor, first, weapon, roll.cleaveTargetId);
    if (actor && weapon && second && isConscious(world, actor))
      events.push({
        type: 'CombatRollRequested',
        payload: {
          encounterId: encounter.encounterId,
          kind: 'attack',
          creatureId: actor.entityId,
          targetId: second.entityId,
          attackId: weapon.id,
          attackName: weapon.name + ' · Cleave',
          cleaveStrike: true,
          ...(roll.nonlethal ? { nonlethal: true } : {}),
          ...(roll.request.greatWeaponFighting ? { greatWeaponFighting: true as const } : {}),
          request: attackRollRequest(world, now, actor, second, weapon),
          deadlineAt: rollDeadline(world, now, at),
        },
        audience: { kind: 'party' },
      });
  }
  // A miss or completed damage roll advances one ray. No extra action or slot.
  if (roll.spell && roll.spell.rays > 1 && !now.encounter?.roll) {
    const actor = now.creatures[roll.creatureId]!;
    const remaining =
      roll.spell.targets?.slice(1) ?? Array<string>(roll.spell.rays - 1).fill(roll.targetId!);
    while (remaining.length && !isConscious(world, now.creatures[remaining[0]!]!))
      remaining.shift();
    const target = now.creatures[remaining[0]!];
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
          spell: { ...roll.spell, rays: remaining.length, targets: remaining },
          request: attackRollRequest(world, now, actor, target, attack, roll.spell.source),
          deadlineAt: rollDeadline(world, now, at),
        },
        audience: { kind: 'party' },
      });
    }
  }
  // SRD p. 63. A direct Sneak Attack shares one damage roll. Offer
  // Withdraw once the damage has resolved, never on a miss or immunity.
  if (
    roll.kind === 'damage' &&
    roll.cunningWithdraw &&
    now.encounter?.turn?.creatureId === roll.creatureId &&
    events.some(
      (e) =>
        e.type === 'DamageDealt' &&
        e.payload.attackerId === roll.creatureId &&
        e.payload.amount > 0 &&
        !e.payload.unseen,
    )
  ) {
    const actor = now.creatures[roll.creatureId]!;
    if (isConscious(world, actor) && halfSpeedFeet(world, now, actor) >= 5)
      events.push(
        activity(now, roll.creatureId, 'can Withdraw after Cunning Strike', {
          offerWithdraw: true,
        }),
      );
  }
  // SRD p. 49. Wait for damage and its riders. Do not interrupt someone
  // else's turn, an unfinished attack, or an automatic reaction.
  if (
    (roll.kind === 'attack' || roll.kind === 'damage') &&
    now.encounter?.turn?.creatureId === roll.creatureId &&
    !events.some((e) => e.type === 'CombatRollRequested') &&
    events.some(
      (e) =>
        e.type === 'DamageDealt' &&
        e.payload.attackerId === roll.creatureId &&
        e.payload.critical &&
        !e.payload.unseen,
    )
  ) {
    const actor = now.creatures[roll.creatureId]!;
    if (
      actor.controlledBy &&
      isConscious(world, actor) &&
      characterBuild(requireTemplate(world, actor.templateId), world.content)?.combatFeatures.has(
        'remarkable-athlete',
      )
    ) {
      events.push(
        activity(now, actor.entityId, 'scores a Critical Hit · Remarkable Athlete', {
          offerCriticalMove: true,
        }),
      );
    }
  }
  return [...events, ...continueCombat(world, after([]), at)];
}

/** SRD 5.2.1 p. 150. Check the hit after Shield. Only one image can
 * break. The existing attacker profiles have no Blindsight or Truesight.
 * Familiar forms cannot make attacks. */
function checkImages(
  state: SessionState,
  attackerId: string,
  targetId: string,
  events: PendingEvent[],
) {
  const n = effectOn(state, targetId, 'mirror-image')?.value;
  if (!n || n < 1 || n > 3 || effectOn(state, attackerId, 'blinded')) return;
  const faces = virtualDice(state, damageRequest({ count: n, die: 6 }, [], false), events).map(
    (d) => d.value,
  );
  return { faces, remaining: n - (faces.some((face) => face >= 3) ? 1 : 0) };
}

/** The AttackRolled event and, on a hit, the damage: rolled by the player or dealt at once. */
function attackResultEvents(
  world: SessionWorld,
  state: SessionState,
  roll: Pick<
    PendingCombatRoll,
    | 'creatureId'
    | 'targetId'
    | 'attackId'
    | 'spell'
    | 'sneakDice'
    | 'tripDc'
    | 'poisonDc'
    | 'cunningWithdraw'
    | 'bonusAttack'
    | 'nonlethal'
    | 'slow'
    | 'graze'
    | 'toppleDc'
    | 'pushFeet'
    | 'cleaveTargetId'
    | 'cleaveStrike'
    | 'twoHanded'
    | 'savageAttacker'
    | 'greatWeaponFighting'
  > & { reaction?: boolean; request: DiceRequest },
  dice: CombatDice & { natural: number },
  at: number,
): PendingEvent[] {
  const encounter = state.encounter!;
  const attacker = state.creatures[roll.creatureId]!;
  const target = state.creatures[roll.targetId!];
  const base = roll.spell
    ? pendingSpellAttack(world, attacker, roll)
    : committedAttack(world, attacker, roll.attackId!)!;
  const attack = roll.twoHanded ? (versatileAttack(state, attacker, base) ?? base) : base;
  const events: PendingEvent[] = [];
  if (!target) return events;
  const bonus =
    attack.type === 'ranged'
      ? rangedCover(
          world,
          state,
          attacker,
          currentMap(world, state, attacker.locationId),
        )(target, attack)
      : 0;
  let ac = armorClassOf(world, state, target) + bonus;
  const source = {
    spell: !!roll.spell,
    improvedCritical:
      dice.natural === 19 &&
      !!characterBuild(
        requireTemplate(world, attacker.templateId),
        world.content,
      )?.combatFeatures.has('improved-critical'),
  };
  let outcome = attackOutcome(dice.natural, dice.total, ac, source);
  const marker = effectOn(state, target.entityId, 'shield-auto');
  const reactionSpent = encounter.effects?.some(
    (e) => e.kind === 'reaction' && e.creatureId === target.entityId,
  );
  if (
    marker &&
    !activeRage(state, target.entityId) &&
    !effectOn(state, target.entityId, 'paralyzed') &&
    !reactionSpent &&
    !effectOn(state, target.entityId, 'shield') &&
    shieldCanPrevent(outcome, dice.total, ac) &&
    !(encounter.turn?.creatureId === target.entityId && encounter.turn.slotUsed)
  ) {
    const slot = combatLoadout(world, target).spells.find((s) => s.option.id === 'shield')?.option
      .slots[0];
    if (slot) {
      ac += 5;
      outcome = attackOutcome(dice.natural, dice.total, ac, source);
      const base = {
        creatureId: target.entityId,
        targetId: target.entityId,
        round: encounter.round,
      };
      events.push(
        activity(state, target.entityId, 'casts Shield · +5 AC until next turn', {
          cost: 'reaction',
          slot,
          casting: true,
          effects: [
            { ...base, kind: 'shield' },
            { ...base, kind: 'reaction' },
          ],
        }),
      );
    }
  }
  const mirrorImage = outcome.hit
    ? checkImages(state, attacker.entityId, target.entityId, events)
    : undefined;
  const diverted = !!mirrorImage && mirrorImage.remaining < mirrorImage.faces.length;
  const hit = outcome.hit && !diverted;
  const critical =
    hit &&
    (outcome.critical ||
      (!!effectOn(state, target.entityId, 'paralyzed') &&
        distanceFeet(cellsOf(world, attacker), cellsOf(world, target)) <= 5));
  const graze = !outcome.hit && roll.graze && !roll.spell ? attack.grazeDamage : undefined;
  const rageBonus = roll.spell ? 0 : rageDamage(state, attacker.entityId, attack);
  // SRD p. 30. The final hit after Shield spends Frenzy. Damage immunity
  // cannot refund it. Neither an earlier miss nor a Dexterity hit spends it.
  const frenzyDice =
    hit &&
    rageBonus &&
    encounter.turn?.creatureId === attacker.entityId &&
    !encounter.turn.frenzyUsed &&
    effectOn(state, attacker.entityId, 'reckless')?.source === 'rage' &&
    characterBuild(requireTemplate(world, attacker.templateId), world.content)?.combatFeatures.has(
      'frenzy',
    )
      ? rageBonus * (critical ? 2 : 1)
      : 0;
  const attackName =
    attack.name +
    (mirrorImage
      ? ' · Mirror Image d6 (' +
        mirrorImage.faces.join(', ') +
        ') · ' +
        (diverted ? 'duplicate hit' : 'no diversion') +
        ' · ' +
        mirrorImage.remaining +
        ' left'
      : '') +
    (roll.cleaveStrike ? ' · Cleave' : '') +
    (frenzyDice ? ' + Frenzy (' + frenzyDice + 'd6)' : '') +
    (graze ? ' · Graze' : '') +
    (hit && roll.savageAttacker ? ' · Savage Attacker' : '') +
    (hit && roll.greatWeaponFighting ? ' · Great Weapon Fighting' : '') +
    (critical && outcome.critical && dice.natural === 19 ? ' · Improved Critical' : '') +
    (hit && attack.sap ? ' · Sap' : '') +
    (hit && roll.toppleDc ? ' · Topple' : '') +
    (hit && roll.pushFeet ? ' · Push up to ' + roll.pushFeet + ' ft' : '') +
    (hit && roll.tripDc ? ' · Cunning Strike · Trip' : '') +
    (hit && roll.poisonDc ? ' · Cunning Strike · Poison' : '') +
    (hit && roll.cunningWithdraw ? ' · Cunning Strike · Withdraw' : '') +
    (hit && roll.sneakDice
      ? ' + Sneak Attack (' + roll.sneakDice * (critical ? 2 : 1) + 'd6)'
      : '');
  const { natural: _natural, ...shown } = dice;
  const seen = combatAudience(world, state, attacker.entityId, target.entityId);
  if (!roll.spell) {
    const spent = ammunitionSpent(world, attacker, attack.id);
    if (spent) events.push(spent);
  }
  events.push({
    type: 'AttackRolled',
    payload: {
      encounterId: encounter.encounterId,
      attackerId: attacker.entityId,
      targetId: target.entityId,
      attackId: attack.id,
      attackName,
      ...(roll.sneakDice && hit ? { sneakDice: roll.sneakDice } : {}),
      ...(frenzyDice ? { frenzyDice } : {}),
      ...(attack.light && !roll.bonusAttack ? { lightWeapon: true } : {}),
      ...((roll.bonusAttack && !attack.nick) || attack.id === 'spiritual-weapon'
        ? { bonusAttack: true }
        : {}),
      ...(roll.reaction ? { reaction: true } : {}),
      ...(hit &&
      roll.spell &&
      (attack.id === 'guiding-bolt' ||
        attack.id === 'ray-of-frost' ||
        attack.id === 'shocking-grasp' ||
        attack.id === 'ray-of-sickness')
        ? {
            effect: {
              kind: attack.id === 'ray-of-sickness' ? 'poisoned' : attack.id,
              ...(attack.id === 'ray-of-sickness' ? { source: attack.id } : {}),
              creatureId: attacker.entityId,
              targetId: target.entityId,
              round: encounter.round,
            },
          }
        : {}),
      ...shown,
      modifiers: roll.request.modifiers.map((m) => ({ label: m.label, value: m.value })),
      edge: edgeOf(roll.request.edges ?? []),
      ...(sideOfCombatant(state, target.entityId) === 'party' ? { armorClass: ac } : {}),
      ...(bonus === HALF_COVER_BONUS ? { halfCover: true as const } : {}),
      ...(bonus === THREE_QUARTERS_COVER_BONUS ? { threeQuartersCover: true as const } : {}),
      ...(mirrorImage ? { mirrorImage } : {}),
      ...(hit && attack.sap ? { sap: true as const } : {}),
      hit,
      critical,
      ...(seen.unseen ? { unseen: true as const } : {}),
    },
    audience: seen.audience,
  });
  // The attack roll is enough, even on a miss. A reaction made on
  // another creature's turn cannot extend the attacker's Rage.
  const renewed = renewedRage(encounter, attacker.entityId);
  if (
    renewed &&
    encounter.combatants.some(
      (c) => c.creatureId === target.entityId && c.side === 'foes' && !c.fled,
    )
  )
    events.push(
      activity(state, attacker.entityId, 'extends Rage by attacking an enemy', { effect: renewed }),
    );
  // An image took the hit. This is neither a hit on the intended
  // creature nor a miss that can deal Graze or Potent Cantrip damage.
  if (diverted) return events;
  // Graze is damage on a miss. Do not promote the miss to a hit or roll
  // a damage die. Resolve it after the ordinary attack and any Shield reaction.
  if (graze) {
    events.push(
      ...damageEvent(
        world,
        applyPending(state, events),
        attacker.entityId,
        target.entityId,
        attack,
        graze,
        undefined,
        false,
        roll.nonlethal,
        'graze',
      ),
    );
    return events;
  }
  if (!hit && !roll.spell?.potent) return events;
  // SRD 5.2.1 p. 90. Push on a hit, including one whose damage will
  // be resisted. A blocked step never cancels the pending damage roll.
  if (hit && roll.pushFeet && attack.push && !roll.spell && !roll.reaction) {
    const direction = masteryPushDirection(world, attacker, target);
    if (direction)
      events.push(
        ...pushAway(
          world,
          applyPending(state, events),
          attacker,
          target,
          roll.pushFeet / GRID_STEP_COST_FEET,
          direction,
        ),
      );
  }
  // Topple triggers on a hit. Resolve it after Shield and before the
  // damage prompt, even if the target will absorb all damage (SRD p. 90).
  if (hit && roll.toppleDc && !roll.spell && !roll.reaction) {
    const current = applyPending(state, events);
    const check = save(world, current, target, 'constitution', roll.toppleDc, events);
    events.push(
      activity(
        current,
        target.entityId,
        'Topple · Constitution save ' +
          check.total +
          ' vs DC ' +
          roll.toppleDc +
          (check.success ? ' succeeds' : ' fails · Prone'),
        check.success || effectOn(current, target.entityId, 'prone')
          ? {}
          : {
              effect: {
                kind: 'prone',
                creatureId: attacker.entityId,
                targetId: target.entityId,
                round: encounter.round,
              },
            },
      ),
    );
  }
  // SRD p. 63. Check sight before this attack reveals its source. Shield
  // can turn a hit into a miss first. Save spells and Graze never reach
  // this choice as hits. The setting lasts only for this encounter.
  const dodge =
    hit &&
    !reactionSpent &&
    !!effectOn(state, target.entityId, 'uncanny-auto') &&
    !effectOn(state, target.entityId, 'paralyzed') &&
    publiclyVisibleTo(world, state, target, attacker) &&
    !!characterBuild(requireTemplate(world, target.templateId), world.content)?.combatFeatures.has(
      'uncanny-dodge',
    );
  if (dodge)
    events.push(
      activity(state, target.entityId, 'uses Uncanny Dodge · halves attack damage', {
        cost: 'reaction',
        effect: {
          kind: 'reaction',
          creatureId: target.entityId,
          targetId: target.entityId,
          round: encounter.round,
        },
      }),
    );
  const afterDodge = (amount: number) => (dodge ? Math.floor(amount / 2) : amount);
  const damage = attack.damage;
  if (damage.kind === 'average' && !frenzyDice) {
    events.push(
      ...damageEvent(
        world,
        applyPending(state, events),
        attacker.entityId,
        target.entityId,
        attack,
        afterDodge(damage.amount + rageBonus),
        undefined,
        critical,
        roll.nonlethal,
        roll.slow ? 'slow' : undefined,
      ),
    );
    return events;
  }
  // An Unarmed Strike normally has flat damage. Only the Frenzy dice
  // roll in that case. Preserve the base damage and Rage as flat terms.
  const request =
    damage.kind === 'average'
      ? damageRequest(
          { count: frenzyDice, die: 6 },
          [
            { value: damage.amount, label: attack.name, provenance: 'srd-5.2.1' },
            { value: rageBonus, label: 'Rage', provenance: 'srd-5.2.1' },
          ],
          false,
        )
      : damageRequest(
          damage.dice,
          weaponDamageModifiers(attack, !!roll.bonusAttack, rageBonus, !!roll.cleaveStrike),
          critical,
        );
  if (roll.greatWeaponFighting) request.greatWeaponFighting = true;
  if (roll.savageAttacker) {
    // The first term already accounts for a Critical Hit. Duplicate that
    // whole set before appending any extra damage from other features.
    request.savageAttacker = true;
    request.terms.push({ ...request.terms[0]! });
  }
  if (frenzyDice && damage.kind === 'dice') request.terms.push({ count: frenzyDice, sides: 6 });
  if (roll.sneakDice) request.terms.push({ count: roll.sneakDice * (critical ? 2 : 1), sides: 6 });
  if (roll.reaction || automated(state, attacker.entityId)) {
    const rolled: PendingEvent[] = [];
    const damageDice = diceOf(
      request,
      virtualDice(applyPending(state, events), request, rolled),
      'virtual',
      'system',
    );
    events.push(...rolled);
    events.push(
      ...damageEvent(
        world,
        applyPending(state, events),
        attacker.entityId,
        target.entityId,
        attack,
        afterDodge(damageDice.total),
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
      attackName,
      ...(roll.twoHanded ? { twoHanded: true as const } : {}),
      ...(roll.tripDc ? { tripDc: roll.tripDc } : {}),
      ...(roll.poisonDc ? { poisonDc: roll.poisonDc } : {}),
      ...(roll.cleaveTargetId ? { cleaveTargetId: roll.cleaveTargetId } : {}),
      ...(roll.cunningWithdraw ? { cunningWithdraw: true as const } : {}),
      ...(roll.nonlethal ? { nonlethal: true } : {}),
      ...(roll.slow && attack.slow ? { slow: true as const } : {}),
      ...(dodge ? { uncannyDodge: true as const } : {}),
      critical,
      ...(roll.spell ? { spell: { ...roll.spell, half: !hit } } : {}),
      request,
      deadlineAt: rollDeadline(world, state, at),
    },
    audience: { kind: 'party' },
  });
  return events;
}

/** SRD p. 76. Check distances at the instant of defeat. Finish all
 * simultaneous damage before replacing a smaller temporary HP balance,
 * so the new points cannot absorb damage from the triggering spell. */
function fiendBlessings(
  world: SessionWorld,
  before: SessionState,
  events: readonly PendingEvent[],
): PendingEvent[] {
  const defeats = events.flatMap((e) => {
    if (
      e.type !== 'DamageDealt' ||
      e.payload.unseen ||
      !e.payload.down ||
      sideOfCombatant(before, e.payload.targetId) !== 'foes'
    )
      return [];
    const enemy = before.creatures[e.payload.targetId]!;
    const hp = hitPointsOf(world, enemy);
    if (!hp || hp.lost >= hp.maximum || e.payload.hitPointsLost !== hp.maximum) return [];
    return [{ enemy, attacker: e.payload.attackerId }];
  });
  if (!defeats.length) return [];
  const grants: PendingEvent[] = [];
  let after: SessionState | undefined;
  for (const entry of before.encounter!.combatants) {
    if (entry.side !== 'party' || entry.fled) continue;
    const id = entry.creatureId;
    const actor = before.creatures[id]!;
    if (actor.vanished || actor.familiarOf) continue;
    const template = requireTemplate(world, actor.templateId);
    const level = template.character?.classes.find((c) => c.class === 'warlock')?.level;
    if (
      !level ||
      !characterBuild(template, world.content)?.combatFeatures.has('dark-ones-blessing')
    )
      continue;
    if (
      !defeats.some(
        ({ enemy, attacker }) =>
          enemy.locationId === actor.locationId &&
          (attacker === id || distanceFeet(cellsOf(world, actor), cellsOf(world, enemy)) <= 10),
      )
    )
      continue;
    after ??= applyPending(before, events);
    const current = after.creatures[id]!;
    const value = Math.max(
      1,
      level + abilityModifier(statsOf(world, actor).abilities?.charisma ?? 10),
    );
    if (
      (current.temporaryHp ?? 0) >= value ||
      current.exhaustion === 6 ||
      current.survival?.status === 'dead'
    )
      continue;
    grants.push(
      activity(after, id, 'gains ' + value + ' temporary HP from Dark One’s Blessing', {
        blessingHp: value,
      }),
    );
  }
  return grants;
}

function damageEvent(...args: Parameters<typeof pendingDamage>): PendingEvent[] {
  const events = pendingDamage(...args);
  return [...events, ...fiendBlessings(args[0], args[1], events)];
}

function pendingDamage(
  world: SessionWorld,
  state: SessionState,
  attackerId: string,
  targetId: string,
  attack: Pick<CombatAttack, 'name' | 'vex' | 'slow'> & {
    damage: Pick<CombatAttack['damage'], 'type'>;
  },
  total: number,
  dice: (CombatDice & { natural?: number }) | undefined,
  critical: boolean,
  nonlethal = false,
  mastery?: 'slow' | 'graze',
): PendingEvent[] {
  const events: PendingEvent[] = [];
  const encounter = state.encounter!;
  const target = state.creatures[targetId]!;
  const profile = profileOf(world, target)!;
  const hp = hitPointsOf(world, target, profile)!;
  // Graze permits damage reductions, but only the attack ability may
  // increase its damage (SRD 5.2.1 p. 90).
  const baseDefenses = rageDefenses(
    state,
    targetId,
    mastery === 'graze'
      ? { ...profile.damageDefenses, vulnerabilities: undefined }
      : profile.damageDefenses,
  );
  const type = attack.damage.type;
  const defenses =
    energyWard(state, targetId)?.detail === type ||
    (type === 'poison' && effectOn(state, targetId, 'protection-from-poison'))
      ? {
          ...baseDefenses,
          resistances: [...(baseDefenses?.resistances ?? []), type],
        }
      : baseDefenses;
  // A creature immune to this damage does not spend its once-per-turn Resistance spell roll.
  let reduction = 0;
  const resist = effectOn(state, targetId, 'resistance');
  if (
    resist &&
    resist.detail === attack.damage.type &&
    resist.turnId !== encounter.turn?.turnId &&
    !defenses?.immunities?.includes(type) &&
    damageDealt(total) > 0
  ) {
    reduction = virtualDice(state, damageRequest({ count: 1, die: 4 }, [], false), events)[0]!
      .value;
    events.push(
      activity(state, targetId, 'reduces damage by ' + reduction + ' with Resistance', {
        effect: { ...resist, turnId: encounter.turn?.turnId },
      }),
    );
  }
  const amount = damageAfterDefenses(total, type, defenses, reduction);
  const { absorbed, loss } = absorbDamage(amount, target.temporaryHp);
  const knockout = loss > 0 && nonlethal && hp.lost < hp.maximum && hp.lost + loss >= hp.maximum;
  const lost = knockout ? hp.maximum - 1 : Math.min(hp.maximum, hp.lost + loss);
  const party = sideOfCombatant(state, targetId) === 'party';
  const seen = combatAudience(world, state, attackerId, targetId);
  let shown: CombatDice | undefined;
  if (dice) {
    const { natural: _natural, ...rest } = dice;
    shown = rest;
  }
  events.push({
    type: 'DamageDealt',
    payload: {
      encounterId: encounter.encounterId,
      attackerId,
      targetId,
      attackName: attack.name,
      amount,
      damageType: attack.damage.type,
      ...(absorbed ? { absorbed } : {}),
      ...(mastery === 'slow' && attack.slow && amount > 0 && !knockout && lost < hp.maximum
        ? { slow: true as const }
        : {}),
      ...(shown ? { dice: shown } : {}),
      critical,
      // A foe's running total and maximum stay on the server: projection drops them (ADR 0035).
      hitPointsLost: lost,
      ...(party ? { maximum: hp.maximum } : {}),
      down: knockout || lost >= hp.maximum,
      ...(seen.unseen ? { unseen: true as const } : {}),
    },
    audience: seen.audience,
  });
  if (!knockout && lost >= hp.maximum) {
    const survival = damageSurvival(target, hp, amount, critical, absorbed);
    if (survival) events.push(survival);
  }
  if (knockout)
    events.push({
      type: 'TemporaryEffectChanged',
      payload: { entityId: targetId, effect: 'knocked-out', applied: true },
      audience: seen.audience,
    });
  if (amount && encounter.effects?.some((e) => e.creatureId === targetId && e.concentration)) {
    if (knockout || lost >= hp.maximum)
      events.push(activity(state, targetId, 'loses Concentration', { breakConcentration: true }));
    else {
      const dc = Math.min(30, Math.max(10, Math.floor(amount / 2)));
      const check = save(world, state, target, 'constitution', dc, events);
      events.push(
        activity(
          state,
          targetId,
          (check.success ? 'keeps' : 'loses') +
            ' Concentration · Con ' +
            check.total +
            ' vs DC ' +
            dc,
          { breakConcentration: !check.success },
        ),
      );
    }
  }
  if (amount && lost < hp.maximum && !knockout && attack.vex) {
    events.push(
      activity(state, attackerId, 'gains Advantage on the next attack against', {
        targetId,
        effect: { creatureId: attackerId, targetId, kind: 'vex', round: encounter.round },
      }),
    );
  }
  return events;
}

/** Use the nearest squares of the two footprints. For oblique shots a
 * compass step would change the line, so offer only an ordinary attack.
 * This checks size and alignment without probing the space behind a foe. */
export function masteryPushDirection(
  world: SessionWorld,
  actor: CreatureRecord,
  target: CreatureRecord,
) {
  if (footprintCells(requireTemplate(world, target.templateId).size) > 2) return;
  const from = cellsOf(world, actor),
    to = cellsOf(world, target);
  const gap = (axis: 'col' | 'row') => {
    const a = from.map((c) => c[axis]),
      b = to.map((c) => c[axis]);
    return (
      Math.max(0, Math.min(...b) - Math.max(...a)) + Math.min(0, Math.max(...b) - Math.min(...a))
    );
  };
  const x = gap('col'),
    y = gap('row');
  if ((!x && !y) || (x && y && Math.abs(x) !== Math.abs(y))) return;
  return { dx: Math.sign(x), dy: Math.sign(y) };
}

/** Forced movement never spends the target's movement or provokes an attack. */
function forcedMove(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
  count: number,
  direction?: { dx: number; dy: number },
): PendingEvent[] {
  const map = currentMap(world, state, target.locationId);
  const { impassable, noStopping } = moverObstacles(world, state, target, 'forced');
  const size = footprintCells(requireTemplate(world, target.templateId).size);
  const from = creatureFootprint(world, actor)[0]!;
  let to = anchorCellAt(target.position, size);
  const dx = direction?.dx ?? Math.sign(to.col - from.col),
    dy = direction?.dy ?? Math.sign(to.row - from.row);
  const steps: GridCell[] = [];
  for (let i = 0; i < count; i++) {
    const next = { col: to.col + dx, row: to.row + dy };
    if (
      !canStep(map, to, next) ||
      !findPath(map, to, next, { footprint: size, impassable, noStopping, maxCostFeet: 5 })
    )
      break;
    steps.push(next);
    to = next;
  }
  if (!steps.length) return [];
  const move = moveEvent(world, state, target, steps);
  if (move.type === 'CreatureMoved') move.payload.distanceFeet = 0;
  return [move];
}

function separatedHolds(world: SessionWorld, state: SessionState): PendingEvent[] {
  return (state.encounter?.effects ?? []).flatMap((e) => {
    if (e.kind !== 'grapple') return [];
    const source = state.creatures[e.creatureId],
      target = state.creatures[e.targetId];
    if (
      source &&
      target &&
      adjacentOpen(
        currentMap(world, state, source.locationId),
        cellsOf(world, source),
        cellsOf(world, target),
      )
    )
      return [];
    return [activity(state, e.creatureId, 'releases the grapple', { remove: ['grapple'] })];
  });
}

export function pushAway(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
  count: number,
  direction?: { dx: number; dy: number },
) {
  const events = forcedMove(world, state, actor, target, count, direction);
  return [...events, ...separatedHolds(world, applyPending(state, events))];
}

// Automated turns: authored tactics.

/** The attacker loses the attack on a failed Sanctuary save. */
function wardStops(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  target: CreatureRecord,
  events: PendingEvent[],
) {
  const ward = effectOn(state, target.entityId, 'sanctuary');
  if (!ward?.dc) return false;
  const result = save(world, state, attacker, 'wisdom', ward.dc, events);
  const event = activity(
    state,
    attacker.entityId,
    'tests Sanctuary · Wisdom ' +
      result.total +
      ' vs DC ' +
      ward.dc +
      (result.success ? ' succeeds' : ' fails, attack lost'),
  );
  event.audience = combatAudience(world, state, attacker.entityId, target.entityId).audience;
  events.push(event);
  return !result.success;
}

/** Resolve a readied weapon at the trigger's position before any subsequent move. */
export function readiedAttacks(
  world: SessionWorld,
  state: SessionState,
  attacker: CreatureRecord,
  at: number,
  trigger: { approachFrom: CreatureRecord } | { attackedId: string },
): PendingEvent[] {
  const events: PendingEvent[] = [];
  let current = state;
  const push = (...more: PendingEvent[]) => {
    events.push(...more);
    current = applyPending(current, more);
  };
  const encounter = state.encounter!;
  const side = sideOfCombatant(state, attacker.entityId);
  const attackedId = 'attackedId' in trigger ? trigger.attackedId : undefined;
  if (!isCreatureVisibleToParty(world, current, attacker)) return events;
  for (const ready of current.encounter?.effects ?? []) {
    if (
      ready.kind !== 'ready' ||
      (attackedId
        ? ready.source !== 'counter' || ready.creatureId !== attackedId
        : ready.source === 'counter') ||
      !ready.detail ||
      effectOn(current, ready.creatureId, 'paralyzed') ||
      effectOn(current, ready.creatureId, 'blinded') ||
      sideOfCombatant(current, ready.creatureId) === side ||
      current.encounter?.effects?.some(
        (e) => e.kind === 'reaction' && e.creatureId === ready.creatureId,
      )
    )
      continue;
    const reactor = current.creatures[ready.creatureId];
    if (!reactor || !isConscious(world, reactor)) continue;
    const weapon = findAttack(world, reactor, ready.detail, current);
    if (
      !weapon ||
      ammunitionFor(world, reactor, weapon.id)?.left === 0 ||
      // A readied approach responds to a foe entering visible reach.
      // An attack on the reactor is a separate, perceptible trigger.
      ('approachFrom' in trigger &&
        (!seesAttacker(world, current, reactor, attacker) ||
          (seesAttacker(world, state, reactor, trigger.approachFrom) &&
            !reachProblem(world, state, reactor, trigger.approachFrom, weapon)))) ||
      reachProblem(world, current, reactor, attacker, weapon)
    )
      continue;
    const request = attackRollRequest(world, current, reactor, attacker, weapon);
    const reaction: PendingEvent[] = [
      activity(current, reactor.entityId, 'uses a readied attack against', {
        cost: 'reaction',
        targetId: attacker.entityId,
        remove: ['ready'],
        effect: { ...ready, kind: 'reaction', round: encounter.round },
      }),
    ];
    const dice = diceOf(request, virtualDice(current, request, reaction), 'virtual', 'system');
    push(...reaction);
    push(
      ...attackResultEvents(
        world,
        current,
        {
          creatureId: reactor.entityId,
          targetId: attacker.entityId,
          attackId: weapon.id,
          request,
          reaction: true,
          sneakDice: sneakDice(world, current, reactor, attacker, weapon) || undefined,
        },
        dice,
        at,
      ),
    );
    if (!isConscious(world, current.creatures[attacker.entityId]!)) return events;
  }
  return events;
}

/** Shared checks for the initial warning and the reaction before each actual step. */
function canReactToDeparture(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  enemy: CreatureRecord,
): boolean {
  // A creature being dragged stays beside the mover throughout the path.
  if (effectOn(state, enemy.entityId, 'grapple')?.creatureId === mover.entityId) return false;
  if (
    !automated(state, enemy.entityId) ||
    effectOn(state, enemy.entityId, 'shocking-grasp') ||
    effectOn(state, enemy.entityId, 'paralyzed') ||
    effectOn(state, enemy.entityId, 'blinded') ||
    !isCreatureVisibleToParty(world, state, enemy) ||
    state.encounter?.effects?.some((e) => e.creatureId === enemy.entityId && e.kind === 'reaction')
  )
    return false;
  return true;
}

/** Only visible threats on known ground. A preview never rolls, lists
 * attackers or predicts a reveal. State can change during the actual move. */
export function departureRisks(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  map: GridMap,
): { departureRisks?: GridCell[]; routeRisks?: { from: GridCell; to: GridCell[] }[] } {
  const turn = state.encounter?.turn;
  if (
    !turn ||
    turn.creatureId !== mover.entityId ||
    turn.disengaged ||
    turn.movementLeftFeet < GRID_STEP_COST_FEET ||
    mover.familiarOf ||
    mover.vanished ||
    !isConscious(world, mover) ||
    effectOn(state, mover.entityId, 'hidden')
  )
    return {};
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const anchor = anchorCellAt(mover.position, size);
  const body = cellsOf(world, mover);
  const stairs = world.locations.get(mover.locationId)?.definition.stairs;
  // A twelve-step preview has at most 23 × 23 possible origins. Only
  // visit those within a visible melee weapon's reach. Account for
  // all cells of the mover, including large creatures with a NW anchor.
  const radius = Math.min(12, Math.floor(turn.movementLeftFeet / GRID_STEP_COST_FEET)) - 1;
  const warned = new Map<string, { from: GridCell; to: Map<string, GridCell> }>();
  for (const enemy of opponentsOf(world, state, 'party')) {
    if (
      enemy.locationId !== mover.locationId ||
      enemy.vanished ||
      effectOn(state, enemy.entityId, 'hidden') ||
      !canReactToDeparture(world, state, mover, enemy)
    )
      continue;
    const melee = availableAttacks(
      world,
      state,
      enemy,
      profileOf(world, enemy)?.attacks ?? [],
    ).filter((a) => a.type === 'melee');
    if (!melee.length) continue;
    const source = cellsOf(world, enemy);
    const reach = Math.max(...melee.map((a) => a.reachFeet ?? 5)) / GRID_STEP_COST_FEET;
    const cols = source.map((c) => c.col),
      rows = source.map((c) => c.row);
    const left = Math.max(anchor.col - radius, Math.min(...cols) - reach - size + 1),
      right = Math.min(anchor.col + radius, Math.max(...cols) + reach);
    const top = Math.max(anchor.row - radius, Math.min(...rows) - reach - size + 1),
      bottom = Math.min(anchor.row + radius, Math.max(...rows) + reach);
    const footprint = (col: number, row: number) =>
      body.map((c) => ({ col: c.col + col - anchor.col, row: c.row + row - anchor.row }));
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const origin = { col, row },
          from = footprint(col, row);
        const available = melee.filter((a) => !weaponReach(map, source, from, a).reason);
        if (!available.length) continue;
        for (const [dc, dr] of NEIGHBOR_OFFSETS) {
          const next = { col: col + dc, row: row + dr };
          if (!canFootprintStep(map, origin, next, size)) continue;
          // As in opportunityAttacks, select the first weapon whose reach
          // the mover leaves, then test sight just before the step.
          const to = footprint(next.col, next.row);
          const attack = available.find((a) => weaponReach(map, source, to, a).reason);
          if (
            !attack ||
            !source.some((a) =>
              from.some(
                (b) =>
                  distanceFeet([a], [b]) <= (attack.reachFeet ?? 5) && clearLine(map, a, b, stairs),
              ),
            )
          )
            continue;
          const key = cellKey(origin);
          let rowRisk = warned.get(key);
          if (!rowRisk) {
            rowRisk = { from: origin, to: new Map() };
            warned.set(key, rowRisk);
          }
          rowRisk.to.set(cellKey(next), next);
        }
      }
  }
  const first = warned.get(cellKey(anchor));
  warned.delete(cellKey(anchor));
  return {
    ...(first ? { departureRisks: [...first.to.values()] } : {}),
    ...(warned.size
      ? { routeRisks: [...warned.values()].map(({ from, to }) => ({ from, to: [...to.values()] })) }
      : {}),
  };
}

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
    const foes = opponentsOf(world, current, 'party');
    // Simulate the reveal at an intermediate step for the next reaction.
    // MoveCharacter records it once for the actual distance travelled.
    if (
      index > 0 &&
      effectOn(current, mover.entityId, 'hidden') &&
      foes.some((foe) => canSpotInOpen(world, current, foe, before))
    )
      current = applyPending(current, [
        activity(current, mover.entityId, 'steps into view', { remove: ['hidden'] }),
      ]);
    for (const enemy of foes) {
      if (!canReactToDeparture(world, current, mover, enemy)) continue;
      const attack = availableAttacks(
        world,
        current,
        enemy,
        profileOf(world, enemy)?.attacks ?? [],
      ).find(
        (a) =>
          a.type === 'melee' &&
          !reachProblem(world, current, enemy, before, a) &&
          !!reachProblem(world, current, enemy, after, a),
      );
      if (!attack || !seesAttacker(world, current, enemy, before, attack.reachFeet ?? 5)) continue;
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
      if (wardStops(world, current, enemy, before, more)) {
        events.push(...more);
        current = applyPending(current, more);
        continue;
      }
      const dice = diceOf(request, virtualDice(current, request, more), 'virtual', 'system');
      more.push(
        ...attackResultEvents(
          world,
          applyPending(current, more),
          { creatureId, targetId, attackId: attack.id, request, reaction: true },
          dice,
          0,
        ),
      );
      events.push(...more);
      current = applyPending(current, more);
      if (!isConscious(world, current.creatures[targetId]!)) return { events, steps: index };
      const counter = readiedAttacks(world, current, current.creatures[creatureId]!, 0, {
        attackedId: targetId,
      });
      events.push(...counter);
      current = applyPending(current, counter);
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
    return creature !== undefined && !isConscious(world, creature);
  }).length;
  return down * 100 >= authored.whenDownAtLeastPercent * foes.length ? authored : undefined;
}

/** SRD 5.2.1 p. 14. Declared movement uses the same public size and condition
 * rules as the board. Automatic movers use their combat side. Shoves do not
 * grant voluntary passage through a different-sized creature. */
export function moverObstacles(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  mode: 'automatic' | 'player' | 'forced' = 'automatic',
) {
  const voluntary = mode !== 'forced';
  const asOccupant = (c: CreatureRecord) => (mode === 'player' ? c : moverSideOccupant(state, c));
  return occupancyFor(
    occupantOf(
      asOccupant(mover),
      [],
      voluntary ? requireTemplate(world, mover.templateId).size : undefined,
    ),
    Object.values(state.creatures)
      .filter((c) => c.locationId === mover.locationId && c.entityId !== mover.entityId)
      .map((other) => {
        const known =
          voluntary && (mode === 'automatic' || isCreatureVisibleToParty(world, state, other));
        return occupantOf(
          asOccupant(other),
          creatureFootprint(world, other),
          known ? requireTemplate(world, other.templateId).size : undefined,
          isDown(world, other) ||
            (known &&
              (!isConscious(world, other) || !!effectOn(state, other.entityId, 'paralyzed'))),
        );
      }),
    voluntary && hasNimbleness(world, mover),
  );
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
  map?: GridMap,
  factor = 1,
): GridCell[] {
  let steps = 0;
  for (const cell of cells) {
    budgetFeet -= map ? combatStepCost(map, cell, size, factor) : GRID_STEP_COST_FEET;
    if (budgetFeet < 0) break;
    steps++;
  }
  for (let count = steps; count > 0; count -= 1) {
    const stop = cellsAt(cells[count - 1]!, size);
    if (!stop.some((cell) => noStopping.has(cellKey(cell)))) return cells.slice(0, count);
  }
  return [];
}

export function moveEvent(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  cells: readonly GridCell[],
  // Pass a map only for voluntary movement. Shoves, teleportation and snapping
  // to the grid keep their physical distance independent of ground cost.
  walkingMap?: GridMap,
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
      distanceFeet: walkingMap
        ? combatPathCost(walkingMap, cells, size, movementCostFactor(world, state, mover.entityId))
        : cells.length * GRID_STEP_COST_FEET,
      fromRegions: regionIdsOf(world, mover),
      toRegions: regionIdsOf(world, { ...mover, position: to }),
    },
    audience: isCreatureVisibleToParty(world, state, mover)
      ? { kind: 'party' }
      : { kind: 'server' },
  };
}

/** Compare only equally cheap ranged approaches. Sight outweighs cover. */
function firingRank(
  world: SessionWorld,
  state: SessionState,
  map: GridMap,
  mover: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
  anchor: GridCell,
) {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const from = { ...mover, position: positionForAnchor(anchor, size, mover.position.y) };
  return (
    (seesAttacker(world, state, from, target) ? 0 : THREE_QUARTERS_COVER_BONUS + 1) +
    rangedCover(world, state, from, map)(target, attack)
  );
}

/** The best path for a mover to a cell from which `attack` reaches `target`, if any. */
function approach(
  world: SessionWorld,
  state: SessionState,
  map: GridMap,
  mover: CreatureRecord,
  target: CreatureRecord,
  attack: CombatAttack,
  budget = 0,
): PathResult | undefined {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const start = anchorCellAt(mover.position, size);
  const { impassable, noStopping } = moverObstacles(world, state, mover);
  const reachCells = Math.max(
    1,
    Math.floor((attack.type === 'melee' ? (attack.reachFeet ?? 5) : attack.range!.normal) / 5),
  );
  const targetCells = creatureFootprint(world, target);
  const combatCostFactor = movementCostFactor(world, state, mover.entityId);
  // Never spend extra movement to improve a shot. Keep the old route
  // when the destination is beyond this turn's movement budget.
  const shotRank = (anchor: GridCell, cost: number) =>
    cost > budget ? 0 : firingRank(world, state, map, mover, target, attack, anchor);
  if (attack.type === 'ranged' || reachCells > 1) {
    return (
      findPathToAny(
        map,
        start,
        (anchor) =>
          Number.isFinite(openDistance(map, cellsAt(anchor, size), targetCells, reachCells * 5)),
        { footprint: size, impassable, noStopping, combatCostFactor },
        attack.type === 'ranged' ? shotRank : undefined,
      ) ?? undefined
    );
  }
  // Preserve the original row-by-row tie break for adjacent melee.
  let best: PathResult | undefined;
  const cols = targetCells.map((p) => p.col),
    rows = targetCells.map((p) => p.row);
  const bottom = Math.min(map.height - 1, Math.max(...rows) + 1);
  const right = Math.min(map.minCol + map.width - 1, Math.max(...cols) + 1);
  for (let row = Math.max(0, Math.min(...rows) - size); row <= bottom; row += 1) {
    for (let col = Math.max(map.minCol, Math.min(...cols) - size); col <= right; col += 1) {
      const anchor = { col, row };
      const footprint = cellsAt(anchor, size);
      if (distanceFeet(footprint, targetCells) > reachCells * 5) continue;
      // The same reach rule as the attack itself: from this spot, with the whole footprint, a
      // 5-foot melee attack needs a step with no wall between (reachProblem).
      if (!adjacentOpen(map, footprint, targetCells)) continue;
      const path = findPath(map, start, anchor, {
        footprint: size,
        impassable,
        noStopping,
        combatCostFactor,
      });
      if (path && (!best || path.costFeet < best.costFeet)) best = path;
    }
  }
  return best;
}

/** SRD 5.2.1, Grappling. An escape check costs the action even on failure. */
export function escapeGrapple(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  dc: number,
  detail: 'athletics' | 'acrobatics',
  primalKnowledge = false,
): PendingEvent[] {
  const id = actor.entityId,
    encounter = state.encounter!,
    turn = encounter.turn!;
  const events: PendingEvent[] = [];
  const request = combatSkillCheck(world, state, actor, detail, 'escape-grapple', primalKnowledge);
  const result = resolveRoll(request, virtualDice(state, request, events));
  const escaped = result.total >= dc;
  const speed = turn.aimed
    ? 0
    : combatSpeed(
        world,
        state,
        actor,
        encounter.effects?.filter((e) => e.kind !== 'grapple' || e.targetId !== id),
      );
  const check = primalKnowledge
    ? 'Primal Knowledge · Strength (Acrobatics)'
    : detail === 'athletics'
      ? 'Athletics'
      : 'Acrobatics';
  return [
    ...events,
    activity(
      state,
      id,
      'tries to escape · ' +
        check +
        ' ' +
        result.total +
        ' vs DC ' +
        dc +
        (escaped ? ' · escaped' : ' · held'),
      { cost: 'action', ...(escaped ? { escaped: true, movementFeet: speed } : {}) },
    ),
  ];
}

interface AttackPlan {
  attack: CombatAttack;
  target: CreatureRecord;
  path: PathResult;
}

/** Prefer melee in reach, then a clear normal-range shot. Preserve the authored
 * weapon order on ties. With the same weapon and distance, compare what
 * the attacker sees, then cover, attack modifiers and stable ID.
 * Never inspect HP or AC. */
function planAttack(
  world: SessionWorld,
  state: SessionState,
  map: GridMap,
  mover: CreatureRecord,
  attacks: readonly CombatAttack[],
  opponents: CreatureRecord[],
  budget: number,
): AttackPlan | undefined {
  const here = cellsOf(world, mover);
  const targets = opponents
    .map((target) => ({ target, cells: cellsOf(world, target) }))
    .sort((a, b) => a.target.entityId.localeCompare(b.target.entityId));
  let immediate: AttackPlan | undefined;
  const covered = rangedCover(world, state, mover, map);
  // Only compare sight on a real tie. An unseen target can still be a
  // legal choice, for example a known square beyond the stairs.
  const betterTarget = (candidate: CreatureRecord, best: AttackPlan) => {
    const visible = seesAttacker(world, state, mover, candidate);
    if (visible !== seesAttacker(world, state, mover, best.target)) return visible;
    if (best.attack.type === 'ranged') {
      const cover = covered(candidate, best.attack) - covered(best.target, best.attack);
      if (cover !== 0) return cover < 0;
    }
    if (!visible) return false;
    // Compare real attack conditions only on a visible tie. This neither
    // rolls the attack nor consumes any once-per-attack effects.
    const rankByEdge = { advantage: 2, none: 1, disadvantage: 0 };
    const score = (target: CreatureRecord) =>
      rankByEdge[edgeOf(attackEdges(world, state, mover, target, best.attack))];
    return score(candidate) > score(best.target);
  };
  let rank = Infinity,
    bestDistance = Infinity;
  for (const attack of attacks) {
    const limit = attack.type === 'melee' ? (attack.reachFeet ?? 5) : attack.range!.long;
    for (const { target, cells } of targets) {
      const feet = openDistance(map, here, cells, limit);
      if (!Number.isFinite(feet)) continue;
      const tier = attack.type === 'melee' ? 0 : feet <= attack.range!.normal ? 1 : 2;
      const preferred =
        tier === rank &&
        feet === bestDistance &&
        immediate?.attack === attack &&
        betterTarget(target, immediate);
      if (tier < rank || (tier === rank && feet < bestDistance) || preferred) {
        rank = tier;
        bestDistance = feet;
        immediate = { attack, target, path: { cells: [], costFeet: 0 } };
      }
    }
  }
  if (rank < 2 || !budget) return immediate;
  // No clear normal attack now. Improve a long shot only when a better
  // attack is reachable this turn. Never sacrifice the shot for a partial move.
  let closest: AttackPlan | undefined;
  const endpointRank = (plan: AttackPlan) => {
    const anchor = plan.path.cells.at(-1);
    return anchor ? firingRank(world, state, map, mover, plan.target, plan.attack, anchor) : 0;
  };
  for (const attack of attacks) {
    for (const { target } of targets) {
      const path = approach(world, state, map, mover, target, attack, budget);
      if (!path) continue;
      const candidate = { target, attack, path };
      if (
        !closest ||
        path.costFeet < closest.path.costFeet ||
        (attack.type === 'ranged' &&
          closest.attack === attack &&
          path.costFeet === closest.path.costFeet &&
          path.costFeet <= budget &&
          endpointRank(candidate) < endpointRank(closest))
      )
        closest = candidate;
    }
  }
  if (immediate && (!closest || closest.path.costFeet > budget)) return immediate;
  return closest;
}

/** One automated combatant's turn, with forced actions and retreat taking priority. */
function automatedTurnEvents(world: SessionWorld, state: SessionState, at: number): PendingEvent[] {
  const encounter = state.encounter!;
  const turn = encounter.turn!;
  const mover = state.creatures[turn.creatureId];
  if (!mover || mover.familiarOf || effectOn(state, mover.entityId, 'paralyzed')) return [];
  const side = sideOfCombatant(state, mover.entityId)!;
  const profile = profileOf(world, mover)!;
  // Keep one cost surface for destination scoring, path truncation and the movement event.
  const map = withOccupiedTerrain(
    currentMap(world, state, mover.locationId),
    moverObstacles(world, state, mover),
  );
  const events: PendingEvent[] = [];
  let current = state;
  const push = (...more: PendingEvent[]) => {
    events.push(...more);
    current = applyPending(current, more);
  };

  let budget = effectOn(state, mover.entityId, 'restrained') ? 0 : turn.movementLeftFeet;
  const command = effectOn(state, mover.entityId, 'command');
  const self = { creatureId: mover.entityId, targetId: mover.entityId, round: encounter.round };
  if (command) {
    push(
      activity(state, mover.entityId, 'obeys Command · ' + command.detail, {
        remove: ['command'],
        ...(command.detail === 'grovel' ? { effect: { ...self, kind: 'prone' } } : {}),
      }),
    );
    if (command.detail !== 'approach' && command.detail !== 'flee') return events;
  }
  if (effectOn(current, mover.entityId, 'prone') && budget > 0) {
    budget -= Math.floor(budget / 2);
    const stands = activity(current, mover.entityId, 'stands up', {
      remove: ['prone'],
      movementFeet: budget,
    });
    stands.audience = combatAudience(world, state, mover.entityId).audience;
    push(stands);
  }
  const combatCostFactor = movementCostFactor(world, current, mover.entityId);
  const walk = (path: PathResult, limit = budget) => {
    const { noStopping } = moverObstacles(world, current, mover);
    const size = footprintCells(requireTemplate(world, mover.templateId).size);
    const steps = affordable(path.cells, limit, noStopping, size, map, combatCostFactor);
    if (steps.length) push(moveEvent(world, current, mover, steps, map));
    return steps.length === path.cells.length;
  };
  if (command) {
    const source = current.creatures[command.creatureId];
    if (!source || !budget) return events;
    const size = footprintCells(requireTemplate(world, mover.templateId).size);
    const obstacles = moverObstacles(world, current, mover);
    if (command.detail === 'approach') {
      const path = approach(world, current, map, mover, source, unarmed(world, mover));
      if (path) walk(path);
    } else {
      const start = anchorCellAt(mover.position, size);
      let best: PathResult | undefined;
      const distance = (c: GridCell) => distanceFeet(cellsAt(c, size), cellsOf(world, source));
      let greatest = distance(start);
      const radius = Math.floor((2 * budget) / 5);
      for (
        let row = Math.max(0, start.row - radius);
        row <= Math.min(map.height - 1, start.row + radius);
        row++
      )
        for (
          let col = Math.max(map.minCol, start.col - radius);
          col <= Math.min(map.minCol + map.width - 1, start.col + radius);
          col++
        ) {
          const dest = { col, row };
          if (distance(dest) <= greatest) continue;
          const path = findPath(map, start, dest, {
            ...obstacles,
            footprint: size,
            maxCostFeet: 2 * budget,
            combatCostFactor,
          });
          if (path) {
            best = path;
            greatest = distance(dest);
          }
        }
      if (best) walk(best, 2 * budget);
    }
    return events;
  }
  const retreat = side === 'foes' ? retreating(world, state) : undefined;
  if (retreat) {
    const hold = effectOn(current, mover.entityId, 'grapple');
    if (hold?.dc && isCreatureVisibleToParty(world, current, mover)) {
      const stats = statsOf(world, mover);
      const modifier = (skill: 'athletics' | 'acrobatics') =>
        skillModifiers(stats, skill).reduce((n, m) => n + m.value, 0);
      push(
        ...escapeGrapple(
          world,
          current,
          mover,
          hold.dc,
          modifier('athletics') >= modifier('acrobatics') ? 'athletics' : 'acrobatics',
        ),
      );
      // Escape spent the action, so wait until a later turn to disengage and flee.
      return events;
    }
    const index = map.regions.findIndex((region) => region.id === retreat.toRegion);
    const size = footprintCells(requireTemplate(world, mover.templateId).size);
    const start = anchorCellAt(mover.position, size);
    const { impassable, noStopping } = moverObstacles(world, current, mover);
    let best: PathResult | undefined;
    for (let row = 0; row < map.height; row += 1) {
      for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
        if (regionIndexAt(map, { col, row }) !== index) continue;
        const path = findPath(
          map,
          start,
          { col, row },
          { footprint: size, impassable, noStopping, combatCostFactor },
        );
        if (path && (!best || path.costFeet < best.costFeet)) best = path;
      }
    }
    if (best !== undefined) {
      // Retreating foes Disengage before moving.
      const arrived = walk(best);
      const moved = current.creatures[mover.entityId]!;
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

  for (const other of opponentsOf(world, current, side)) {
    if (effectOn(current, other.entityId, 'hidden') && canSpotInOpen(world, current, mover, other))
      push(activity(current, other.entityId, 'is spotted', { remove: ['hidden'] }));
  }
  const opponents = opponentsOf(world, current, side).filter(
    (c) => !effectOn(current, c.entityId, 'hidden'),
  );
  if (opponents.length === 0) return events;
  const attacks = availableAttacks(world, current, mover, profile.attacks).filter(
    (a) => ammunitionFor(world, mover, a.id)?.left !== 0,
  );
  const choice = planAttack(world, current, map, mover, attacks, opponents, budget);
  if (!choice) return events;
  const { attack } = choice;
  if (choice.path.cells.length > 0) walk(choice.path);
  const attacker = current.creatures[mover.entityId]!;
  if (current !== state)
    push(...readiedAttacks(world, current, attacker, at, { approachFrom: mover }));
  if (!isConscious(world, current.creatures[attacker.entityId]!)) return events;
  const target = current.creatures[choice.target.entityId]!;
  if (reachProblem(world, current, attacker, target, attack)) return events;
  const ward: PendingEvent[] = [];
  const blocked = wardStops(world, current, attacker, target, ward);
  push(...ward);
  if (blocked) return events;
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
  push(...readiedAttacks(world, current, attacker, at, { attackedId: target.entityId }));
  return events;
}

// Views.

/** SRD 5.2.1 pp. 88–89. The weapon already carries the selected ability.
 * For a Light extra attack omit its positive modifier unless trained. Keep
 * negative modifiers once. Nick only changes the action cost. */
export function weaponDamageModifiers(
  attack: CombatAttack,
  lightExtra: boolean,
  rageBonus = 0,
  cleave = false,
) {
  if (attack.damage.kind !== 'dice') return [];
  const parts = attack.damage.modifier;
  const base =
    cleave || (lightExtra && !attack.twoWeaponFighting) ? parts.filter((m) => m.value < 0) : parts;
  return rageBonus
    ? [...base, { value: rageBonus, label: 'Rage', provenance: 'srd-5.2.1' as const }]
    : base;
}

export function damageText(attack: CombatAttack, lightExtra = false, rageBonus = 0): string {
  const damage = attack.damage;
  if (damage.kind === 'average') return `${damage.amount + rageBonus} ${damage.type}`;
  const modifier = weaponDamageModifiers(attack, lightExtra, rageBonus).reduce(
    (sum, part) => sum + part.value,
    0,
  );
  const sign = modifier === 0 ? '' : modifier > 0 ? ` + ${modifier}` : ` − ${-modifier}`;
  return `${damage.dice.count}d${damage.dice.die}${sign} ${damage.type}`;
}

export function attackOptions(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  includeUnarmed = false,
): AttackOption[] {
  const attacks = availableAttacks(
    world,
    state,
    creature,
    profileOf(world, creature)?.attacks ?? [],
  );
  if (includeUnarmed && !attacks.some((a) => a.id === 'unarmed-strike'))
    attacks.push(unarmed(world, creature));
  return attacks.map((attack) => {
    const ammo = ammunitionFor(world, creature, attack.id);
    return {
      ...(ammo ? { ammunition: { left: ammo.left, type: ammo.type } } : {}),
      ...(attack.sap ? { sap: true as const } : {}),
      ...(attack.slow ? { slow: true as const } : {}),
      ...(attack.grazeDamage ? { grazeDamage: attack.grazeDamage } : {}),
      ...(attack.toppleDc ? { toppleDc: attack.toppleDc } : {}),
      attackId: attack.id,
      name: attack.name,
      type: attack.type,
      attackBonus: attack.attackBonus.total - 2 * (creature.exhaustion ?? 0),
      damage: damageText(attack, false, rageDamage(state, creature.entityId, attack)),
      damageType: attack.damage.type,
      ...(attack.reachFeet !== undefined ? { reachFeet: attack.reachFeet } : {}),
      ...(attack.range ? { range: { normal: attack.range.normal, long: attack.range.long } } : {}),
    };
  });
}
