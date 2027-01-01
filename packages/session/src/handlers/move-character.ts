import { arrive, knownGate } from './arrival';
import type { Position } from '@btb/core';
import { activity, effectOn, movementCostFactor } from '../combat-tools';
import {
  canSpotInOpen,
  moverObstacles,
  encounterOnApproach,
  opportunityAttacks,
  moveEvent,
} from '../combat';
import { footprintCells, GRID_STEP_COST_FEET } from '@btb/rules';
import {
  anchorCellAt,
  canStep,
  cellKey,
  combatPathCost,
  edgeKey,
  findPath,
  traceStep,
  isFloor,
  NO_REGION,
  occupancyFor,
  occupantOf,
  withOccupiedTerrain,
  positionForAnchor,
  regionIndexAt,
  type GridCell,
} from '@btb/spatial';
import { applyPending } from '../adjudication/consequences';
import {
  creatureFootprint,
  newlyRevealedRegionIds,
  partyKnownMap,
  regionIdsOf,
} from '../knowledge';
import { isDown, isConscious } from '../vitality';
import { followEvents } from '../escort';
import { regionName, roomEntryEvents, roomOf } from '../rooms';
import { knowledgeOf, type CreatureRecord, type SessionState } from '../state';
import { requireTemplate, type SessionWorld } from '../world';
import {
  accept,
  reject,
  type CommandDefinition,
  type HandlerContext,
  type HandlerOutcome,
  type PendingEvent,
} from './types';

function obstacles(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  combat: boolean,
) {
  if (combat) return moverObstacles(world, state, mover, 'player');
  // Ordinary exploration does not impose turn-based passage or terrain rules.
  return occupancyFor(
    occupantOf(mover, []),
    Object.values(state.creatures)
      .filter((c) => c.locationId === mover.locationId)
      .map((other) =>
        occupantOf(other, creatureFootprint(world, other), undefined, isDown(world, other)),
      ),
  );
}

/**
 * Whether a move belongs to the moment it names (ADR 0035): a combatant's move names its own
 * current turn; any other move names none. A move made for a turn that is over arrives late and
 * is refused, never replayed as ordinary movement. Checked again whenever an old save releases a pending move.
 */
function turnBindingProblem(
  state: SessionState,
  mover: CreatureRecord,
  turnId: number | undefined,
): HandlerOutcome | undefined {
  const encounter = state.encounter;
  const combatant =
    encounter && encounter.locationId === mover.locationId
      ? encounter.combatants.find((c) => c.creatureId === mover.entityId && !c.fled)
      : undefined;
  if (!encounter || !combatant) {
    return turnId === undefined ? undefined : reject('not-your-turn', 'That turn is over.');
  }
  if (encounter.turn?.creatureId !== mover.entityId || turnId !== encounter.turn.turnId) {
    return reject('not-your-turn', 'In a fight you move on your turn.');
  }
  return undefined;
}

/** ADR 0016 amendment. Only player movement freezes, never an effect of the ruling. */
export function movementFrozen(): HandlerOutcome {
  return reject('movement-frozen', 'Movement is paused while the Game Master resolves an action.');
}

interface ProtectedMove {
  kind: 'tacticalShift' | 'athleteMove' | 'withdrawMove';
  feet: number;
}

/**
 * In a fight, a combatant moves only on its turn, with nothing waiting to be rolled, and no
 * farther than the movement it has left (ADR 0035). Undefined when the move may go ahead.
 */
function combatMoveProblem(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  costFeet: number | undefined,
  turnId: number | undefined,
  shift?: ProtectedMove,
): HandlerOutcome | undefined {
  // Down stays down, in a fight or after it, until healed or corrected (ADR 0035).
  if (!isConscious(world, mover)) return reject('not-now', 'An unconscious character cannot move.');
  const encounter = state.encounter;
  const combatant =
    encounter && encounter.locationId === mover.locationId
      ? encounter.combatants.find((c) => c.creatureId === mover.entityId && !c.fled)
      : undefined;
  const binding = turnBindingProblem(state, mover, turnId);
  if (binding) return binding;
  if (!encounter || !combatant) return undefined;
  if (state.attention) return reject('not-now', 'Wait until the Game Master is free.');
  if (encounter.roll) return reject('not-now', 'A roll is waiting first.');
  if (effectOn(state, mover.entityId, 'paralyzed'))
    return reject('not-now', 'Paralyzed. Your Speed is zero.');
  if (effectOn(state, mover.entityId, 'restrained'))
    return reject('not-now', 'Restrained. Your Speed is zero.');
  if (shift)
    return costFeet !== undefined && costFeet > shift.feet
      ? reject(
          'out-of-bounds',
          shift.kind === 'withdrawMove'
            ? 'Choose a Withdraw move within half your Speed.'
            : shift.kind === 'athleteMove'
              ? 'Choose a Remarkable Athlete move within half your Speed.'
              : 'Choose a Tactical Shift within half your Speed.',
        )
      : undefined;
  const left = encounter.turn!.movementLeftFeet;
  if (costFeet !== undefined && costFeet > left) {
    return reject(
      'out-of-bounds',
      left === 0
        ? 'You have no movement left this turn.'
        : `That is ${costFeet} ft; you have ${left} ft of movement left this turn.`,
    );
  }
  return undefined;
}

/** Feature eligibility is checked by tactics. Reuse the full movement
 * handler, including stairs, discovery and dragging, with a separate budget. */
export function protectedMove(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  destination: GridCell,
  turnId: number,
  shift: ProtectedMove,
) {
  return moveEvents(world, state, mover, destination, turnId, true, undefined, true, shift);
}

/**
 * The events of one move along the shortest valid path on the map the party knows (SRD 5.2.1 grid
 * movement), shared by board clicks and "enter the room" in chat. A party character entering a
 * significant room hears it described in the same batch, and any NPC going with it follows.
 */
function moveEvents(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  destination: GridCell,
  turnId: number | undefined,
  allowStairs = true,
  precise?: Position,
  faceTravel = false,
  shift?: ProtectedMove,
): HandlerOutcome {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const notNow = combatMoveProblem(world, state, mover, undefined, turnId);
  if (notNow) return notNow;
  const occupied = obstacles(world, state, mover, turnId !== undefined);
  const known = withOccupiedTerrain(partyKnownMap(world, state, mover.locationId), occupied);
  if (!isFloor(known, destination)) {
    return reject('not-visible', 'That space is not explored floor.');
  }
  const { impassable, noStopping } = occupied;
  const stairs = world.locations.get(mover.locationId)?.definition.stairs;
  const start = anchorCellAt(mover.position, size);
  const factor =
    turnId === undefined ? undefined : movementCostFactor(world, state, mover.entityId);
  const options = {
    footprint: size,
    impassable,
    noStopping,
    ...(factor !== undefined ? { combatCostFactor: factor } : {}),
  };
  const prefix = (cells: readonly GridCell[], length: number) => {
    const taken = cells.slice(0, length);
    return {
      cells: taken,
      costFeet:
        factor === undefined
          ? taken.length * GRID_STEP_COST_FEET
          : combatPathCost(known, taken, size, factor),
    };
  };
  let path = precise
    ? traceStep(known, mover.position, precise, options)
    : findPath(known, start, destination, options);
  if (!path) {
    const blockedByCreature = [...impassable, ...noStopping].includes(cellKey(destination));
    return blockedByCreature
      ? reject('occupied', 'Another creature is in that space.')
      : reject('unreachable', 'There is no path to that space.');
  }
  if (!precise && path.cells.length === 0)
    return reject('no-change', 'The character is already there.');
  // A segment must stop at an inter-map threshold, even when its endpoint is beyond it.
  if (allowStairs && stairs && path.cells.length > 1) {
    const crossing = path.cells.findIndex((c) =>
      stairs.some(
        (stair) => stair.toLocationId && stair.via === known.regions[regionIndexAt(known, c)]?.id,
      ),
    );
    if (crossing >= 0 && crossing < path.cells.length - 1) {
      destination = path.cells[crossing]!;
      const end = { ...mover, position: positionForAnchor(destination, size, mover.position.y) };
      if (creatureFootprint(world, end).some((c) => noStopping.has(cellKey(c))))
        return reject('occupied', 'The crossing is occupied.');
      path = prefix(path.cells, crossing + 1);
      precise = undefined;
    }
  }
  // Resolve the same first contact for a distant click as for a single walking step.
  // Truncate before deriving the position, fog, room description or companion path.
  if (mover.faction === 'party' && path.cells.length > 1 && !state.encounter) {
    const index = path.cells.findIndex(
      (cell) => encounterOnApproach(world, state, mover.locationId, cell) !== undefined,
    );
    if (index >= 0 && index < path.cells.length - 1) {
      destination = path.cells[index]!;
      precise = undefined;
      const stopped = {
        ...mover,
        position: positionForAnchor(destination, size, mover.position.y),
      };
      if (creatureFootprint(world, stopped).some((c) => noStopping.has(cellKey(c))))
        return reject(
          'occupied',
          'The fight would begin in an occupied space. Choose another approach.',
        );
      path = prefix(path.cells, index + 1);
    }
  }
  // SRD 5.2.1 Grappled, Movable. One-cell targets follow in the vacated
  // squares. Validate the entire trail before rolling any opportunity attacks.
  const hold = state.encounter?.effects?.find(
    (e) => e.kind === 'grapple' && e.creatureId === mover.entityId,
  );
  const dragged = hold && state.creatures[hold.targetId];
  if (dragged) {
    const targetSize = requireTemplate(world, dragged.templateId).size;
    const previous = creatureFootprint(world, dragged)[0]!;
    if (
      size !== 1 ||
      footprintCells(targetSize) !== 1 ||
      !canStep(known, previous, start) ||
      path.cells.slice(0, -1).some((cell) => noStopping.has(cellKey(cell)))
    )
      return reject(
        'unreachable',
        'No clear trail to drag the target. Release the grapple to move alone.',
      );
  }
  const tooFar = combatMoveProblem(world, state, mover, path.costFeet, turnId, shift);
  if (tooFar) return tooFar;

  const reactions =
    shift === undefined
      ? opportunityAttacks(world, state, mover, path.cells)
      : { events: [], steps: path.cells.length };
  if (reactions.steps < path.cells.length) {
    let steps = reactions.steps;
    while (
      steps &&
      creatureFootprint(world, {
        ...mover,
        position: positionForAnchor(path.cells[steps - 1]!, size, mover.position.y),
      }).some((c) => noStopping.has(cellKey(c)))
    )
      steps--;
    if (!steps) return accept(...reactions.events);
    destination = path.cells[steps - 1]!;
    path = prefix(path.cells, steps);
    allowStairs = false;
  }
  let to = precise ?? positionForAnchor(destination, size, mover.position.y);
  if (faceTravel && path.cells.length) {
    const previous = path.cells.at(-2) ?? start;
    const last = path.cells.at(-1)!;
    const degrees = Math.round(
      (Math.atan2(last.col - previous.col, previous.row - last.row) * 180) / Math.PI,
    );
    to = { ...to, heading: (degrees + 360) % 360 };
  }
  const fromRegions = regionIdsOf(world, mover);
  const events: PendingEvent[] = [
    ...reactions.events,
    {
      type: 'CreatureMoved',
      payload: {
        entityId: mover.entityId,
        locationId: mover.locationId,
        from: mover.position,
        to,
        path: path.cells.map((cell) => ({ col: cell.col, row: cell.row })),
        distanceFeet: path.costFeet,
        ...(shift?.kind === 'tacticalShift'
          ? { tacticalShift: true as const }
          : shift?.kind === 'withdrawMove'
            ? { withdrawMove: true as const }
            : shift?.kind === 'athleteMove'
              ? { athleteMove: true as const }
              : {}),
        fromRegions,
        toRegions: regionIdsOf(world, { ...mover, position: to }),
      },
      audience: { kind: 'party' },
    },
  ];

  if (dragged) events.push(moveEvent(world, state, dragged, [start, ...path.cells.slice(0, -1)]));
  if (
    effectOn(state, mover.entityId, 'hidden') &&
    path.cells.some((cell) => {
      const walking = { ...mover, position: positionForAnchor(cell, size, mover.position.y) };
      return state.encounter?.combatants.some((c) => {
        const foe = state.creatures[c.creatureId];
        return c.side === 'foes' && !c.fled && foe && canSpotInOpen(world, state, foe, walking);
      });
    })
  )
    events.push(activity(state, mover.entityId, 'steps into view', { remove: ['hidden'] }));
  if (mover.faction === 'party') {
    const covered: GridCell[] = [];
    for (const anchor of [start, ...path.cells]) {
      for (let dr = 0; dr < size; dr += 1) {
        for (let dc = 0; dc < size; dc += 1)
          covered.push({ col: anchor.col + dc, row: anchor.row + dr });
      }
    }
    const regionIds = newlyRevealedRegionIds(world, state, mover.locationId, covered);
    if (regionIds.length > 0) {
      events.push({
        type: 'RegionsRevealed',
        payload: { locationId: mover.locationId, regionIds, holder: { kind: 'party' } },
        audience: { kind: 'party' },
      });
    }
    events.push(
      ...roomEntryEvents(world, applyPending(state, events), mover.entityId, fromRegions),
    );
    // Whoever goes with this character follows it into the new room (escort, ADR 0024 R6). In a
    // fight everyone moves on their own turn instead.
    const crossing = stairs?.some(
      (s) => s.toLocationId && regionIdsOf(world, { ...mover, position: to }).includes(s.via),
    );
    if (!state.encounter && !crossing) {
      events.push(...followEvents(world, state, applyPending(state, events), mover.entityId));
    }
  }
  // Resolve both legs atomically. Only the first leg can reveal the far landing, and
  // each leg must pass occupancy, visibility, walls and companion following.
  if (allowStairs && path.cells.length && stairs && mover.faction === 'party') {
    const via = regionIdsOf(world, { ...mover, position: to });
    // A cross-map click can approach the connector from a different room than it started in.
    const flights = stairs.filter((s) => via.includes(s.via));
    const entry =
      flights.length &&
      [start, ...path.cells]
        .reverse()
        .map((cell) => known.regions[regionIndexAt(known, cell)]?.id)
        .find((id) => id && !via.includes(id));
    const flight = flights.find((s) => entry === s.from);
    if (flights.length && !flight)
      return reject('unreachable', 'Choose a landing at the top or bottom of the stairs.');
    if (flight) {
      const middle = applyPending(state, events);
      if (flight.toLocationId) {
        if (
          ![flight.from, flight.via].every((id) => known.regions.some((r) => r.id === id)) ||
          !knownGate(world, state, flight, mover.locationId)
        )
          return reject('not-visible', 'You do not know a way there.');
        if (encounterOnApproach(world, middle, mover.locationId, destination))
          return accept(...events);
        const result = arrive(world, middle, mover.entityId, flight);
        return result.ok ? accept(...events, ...result.events) : result;
      }
      const [col, row] = flight.landing;
      const finish = moveEvents(
        world,
        middle,
        middle.creatures[mover.entityId]!,
        { col, row },
        turnId,
        false,
        undefined,
        shift !== undefined && faceTravel,
        shift ? { ...shift, feet: shift.feet - path.costFeet } : undefined,
      );
      if (!finish.ok && state.encounter) return finish;
      if (!finish.ok)
        return reject('unreachable', 'The stairs are blocked. Clear the landing first.');
      events.push(...finish.events);
    }
  }
  return accept(...events);
}

function controlledMover(
  { state, issuer }: HandlerContext,
  characterId: string,
): CreatureRecord | HandlerOutcome {
  const mover = state.creatures[characterId];
  if (!mover) return reject('unknown-target', `No character "${characterId}".`);
  if (issuer.kind !== 'player' || mover.controlledBy !== issuer.playerId) {
    return reject('not-authorized', 'You can only move characters you control.');
  }
  return mover;
}

const isOutcome = (value: CreatureRecord | HandlerOutcome): value is HandlerOutcome =>
  'ok' in value;

/**
 * Moves a character to a destination cell. Outside encounters there is no movement budget;
 * encounters (Phase 7) will pass the creature's remaining speed as the limit.
 */
export const moveCharacter: CommandDefinition<'MoveCharacter'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players move their characters.',
  consequential: {
    actingCharacter: (command) => command.payload.characterId,
    beforeQueue: () => movementFrozen(),
  },
  handle: (context, command) => {
    const mover = controlledMover(context, command.payload.characterId);
    if (isOutcome(mover)) return mover;
    return moveEvents(
      context.world,
      context.state,
      mover,
      command.payload.destination,
      command.payload.turnId,
      true,
      undefined,
      command.payload.faceTravel,
    );
  },
};

/** Regions next to where the character stands that the party can walk into now. */
function neighbourRegions(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
): string[] {
  const map = partyKnownMap(world, state, mover.locationId);
  const here = new Set(creatureFootprint(world, mover).map((cell) => regionIndexAt(map, cell)));
  const found = new Set<number>();
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      const cell = { col, row };
      if (!here.has(regionIndexAt(map, cell))) continue;
      for (const next of [
        { col: col + 1, row },
        { col: col - 1, row },
        { col, row: row + 1 },
        { col, row: row - 1 },
      ]) {
        const there = regionIndexAt(map, next);
        if (there === NO_REGION || here.has(there)) continue;
        if (!map.walls.has(edgeKey(cell, next))) found.add(there);
      }
    }
  }
  return [...found].map((index) => map.regions[index]!.id);
}

/** The nearest cell of a region the character can reach and stop in, if any. */
function nearestReachable(
  world: SessionWorld,
  state: SessionState,
  mover: CreatureRecord,
  regionId: string,
): GridCell | undefined {
  const size = footprintCells(requireTemplate(world, mover.templateId).size);
  const combat = state.encounter?.turn?.creatureId === mover.entityId;
  const occupied = obstacles(world, state, mover, combat);
  const map = withOccupiedTerrain(partyKnownMap(world, state, mover.locationId), occupied);
  const index = map.regions.findIndex((region) => region.id === regionId);
  const start = anchorCellAt(mover.position, size);
  const { impassable, noStopping } = occupied;
  const cells: GridCell[] = [];
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      if (regionIndexAt(map, { col, row }) === index) cells.push({ col, row });
    }
  }
  cells.sort(
    (a, b) =>
      Math.max(Math.abs(a.col - start.col), Math.abs(a.row - start.row)) -
        Math.max(Math.abs(b.col - start.col), Math.abs(b.row - start.row)) ||
      a.row - b.row ||
      a.col - b.col,
  );
  const options = {
    footprint: size,
    impassable,
    noStopping,
    ...(combat ? { combatCostFactor: movementCostFactor(world, state, mover.entityId) } : {}),
  };
  let best: { cell: GridCell; cost: number } | undefined;
  for (const cell of cells) {
    if (
      best &&
      Math.max(Math.abs(cell.col - start.col), Math.abs(cell.row - start.row)) *
        GRID_STEP_COST_FEET >=
        best.cost
    )
      break;
    const path = findPath(map, start, cell, options);
    if (!path) continue;
    if (!combat || !map.difficultTerrain) return cell;
    if (!best || path.costFeet < best.cost) best = { cell, cost: path.costFeet };
  }
  return best?.cell;
}

/**
 * "Enter the vault": the same move a click on the board makes, into the nearest reachable space of
 * a room the party knows. With no room named, the one room the character is plainly heading for:
 * the only neighbouring room not yet described to the party, else the only neighbour. Otherwise
 * the player is asked which.
 */
export const enterRegion: CommandDefinition<'EnterRegion'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players move their characters.',
  consequential: {
    actingCharacter: (command) => command.payload.characterId,
    beforeQueue: () => movementFrozen(),
  },
  handle: (context, command) => {
    const { world, state } = context;
    const mover = controlledMover(context, command.payload.characterId);
    if (isOutcome(mover)) return mover;
    const locationId = mover.locationId;
    const here = regionIdsOf(world, mover);
    let regionId = command.payload.regionId;
    if (regionId === undefined) {
      const neighbours = neighbourRegions(world, state, mover);
      const described = knowledgeOf(state, 'party').describedRooms;
      const fresh = neighbours.filter(
        (id) => roomOf(world, locationId, id) && !described[`${locationId}/${id}`],
      );
      if (fresh.length === 1) regionId = fresh[0];
      else if (neighbours.length === 1) regionId = neighbours[0];
      else if (neighbours.length === 0) {
        return reject('unreachable', 'There is no open way out of here that you know of.');
      } else {
        const names = neighbours.map((id) => `the ${regionName(world, locationId, id)}`);
        return reject(
          'ambiguous',
          `Which way: ${names.slice(0, -1).join(', ')} or ${names.at(-1)}?`,
        );
      }
    }
    const known = partyKnownMap(world, state, locationId);
    if (!known.regions.some((region) => region.id === regionId)) {
      return reject('not-visible', 'You do not know a way there.');
    }
    const name = regionName(world, locationId, regionId!);
    if (here.includes(regionId!)) return reject('no-change', `You are already in the ${name}.`);
    const destination = nearestReachable(world, state, mover, regionId!);
    if (!destination) return reject('unreachable', `There is no open way into the ${name}.`);
    return moveEvents(world, state, mover, destination, command.payload.turnId);
  },
};

export const stepCharacter: CommandDefinition<'StepCharacter'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players move their characters.',
  consequential: {
    actingCharacter: (command) => command.payload.characterId,
    beforeQueue: () => movementFrozen(),
  },
  handle: (context, command) => {
    const { world, state } = context;
    const { characterId, locationId, from, destination } = command.payload;
    const mover = controlledMover(context, characterId);
    if (isOutcome(mover)) return mover;
    if (state.encounter) return reject('not-now', 'In a fight, move on the grid on your turn.');
    if (
      locationId !== mover.locationId ||
      from.x !== mover.position.x ||
      from.y !== mover.position.y ||
      from.z !== mover.position.z
    )
      return reject('no-change', 'Your position changed. Try walking again.');
    const cell = anchorCellAt(
      destination,
      footprintCells(requireTemplate(world, mover.templateId).size),
    );
    return moveEvents(world, state, mover, cell, undefined, true, destination);
  },
};

/** Travel uses the same known path and transition as walking onto the connector. */
export const travel: CommandDefinition<'Travel'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players move their characters.',
  consequential: {
    actingCharacter: (c) => c.payload.characterId,
    beforeQueue: () => movementFrozen(),
  },
  handle: (context, command) => {
    const { world, state } = context;
    const { characterId, locationId, via } = command.payload;
    const actor = controlledMover(context, characterId);
    if (isOutcome(actor)) return actor;
    if (state.encounter || !isConscious(world, actor))
      return reject('not-now', 'You cannot travel now.');
    const notKnown = () => reject('not-visible', 'You do not know a way there.');
    if (locationId !== actor.locationId) return notKnown();
    const map = partyKnownMap(world, state, locationId);
    const route = world.locations
      .get(locationId)
      ?.definition.stairs?.find(
        (s) =>
          s.toLocationId &&
          s.via === via &&
          [s.from, s.via].every((id) => map.regions.some((r) => r.id === id)) &&
          knownGate(world, state, s, locationId),
      );
    if (!route) return notKnown();
    if (regionIdsOf(world, actor).includes(via)) return arrive(world, state, characterId, route);
    const entry = nearestReachable(world, state, actor, via);
    if (!entry) return reject('unreachable', 'The crossing is blocked.');
    return moveEvents(world, state, actor, entry, undefined);
  },
};
