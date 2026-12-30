import { adventureAt } from '../world';
import type { LocationDefinition } from '@btb/content';
import { footprintCells, objectBlocksPassage } from '@btb/rules';
import {
  anchorCellAt,
  canStep,
  cellKey,
  findPath,
  footprintAt,
  isFloor,
  NEIGHBOR_OFFSETS,
  occupantOf,
  occupancyFor,
  positionForAnchor,
  regionIndexAt,
  type GridCell,
} from '@btb/spatial';
import { applyPending } from '../adjudication/consequences';
import {
  creatureFootprint,
  currentMap,
  isObjectVisibleToParty,
  newlyRevealedRegionIds,
  partyKnownMap,
  regionIdsOf,
} from '../knowledge';
import { roomEntryEvents } from '../rooms';
import type { CreatureRecord, SessionState } from '../state';
import { requireTemplate, type SessionWorld } from '../world';
import { accept, reject, type HandlerOutcome, type PendingEvent } from './types';

type Flight = NonNullable<LocationDefinition['stairs']>[number];

/** A route marked by a concealed object cannot even be named until the object is known. */
export function knownGate(
  world: SessionWorld,
  state: SessionState,
  route: Flight,
  locationId: string,
) {
  if (!route.doorId) return true;
  const door = adventureAt(world, locationId).objects.find((o) => o.id === route.doorId);
  return !!door && isObjectVisibleToParty(world, state, door);
}

/** The source approach has already passed ordinary movement validation. A blocked
 * landing rejects the entire batch, including the approach, discovery and followers. */
export function arrive(
  world: SessionWorld,
  state: SessionState,
  leaderId: string,
  route: Flight,
): HandlerOutcome {
  const actor = state.creatures[leaderId]!;
  const target = route.toLocationId;
  if (!target || !world.locations.has(target) || !knownGate(world, state, route, actor.locationId))
    return reject('not-visible', 'You do not know a way there.');
  if (state.encounter) return reject('not-now', 'Finish the encounter before travelling.');
  if (route.doorId) {
    const door = world.adventure.objects.find((o) => o.id === route.doorId)!;
    if (objectBlocksPassage(state.objects[door.id]?.state ?? door.state))
      return reject('unreachable', 'The way is closed.');
  }
  const source = partyKnownMap(world, state, actor.locationId);
  const map = currentMap(world, state, target);
  const [col, row] = route.landing;
  const landing = { col, row };
  const companions = Object.values(state.creatures)
    .filter((c) => !c.vanished && (c.escortedBy === leaderId || c.familiarOf === leaderId))
    .sort((a, b) => a.entityId.localeCompare(b.entityId));
  const party = [actor, ...companions];
  const occupied = new Set<string>();
  const obstacles = Object.values(state.creatures)
    .filter((c) => !party.includes(c) && c.locationId === actor.locationId)
    .map((c) => occupantOf(c, creatureFootprint(world, c)));
  for (const other of Object.values(state.creatures)) {
    if (party.includes(other)) continue;
    if (other.locationId === target)
      for (const c of creatureFootprint(world, other)) occupied.add(cellKey(c));
  }
  const events: PendingEvent[] = [];
  const reached: GridCell[] = [];
  // Leave a route for the group even at a one-cell-wide exit. Extend only
  // through clear steps in the landing room, never through another occupant.
  const neighbours: GridCell[] = [];
  const visited = new Set([cellKey(landing)]);
  let frontier = [landing];
  for (let ring = 0; ring < companions.length && frontier.length; ring++) {
    const next: GridCell[] = [];
    for (const from of frontier)
      for (const [dc, dr] of NEIGHBOR_OFFSETS) {
        const cell = { col: from.col + dc, row: from.row + dr };
        const key = cellKey(cell);
        if (
          visited.has(key) ||
          occupied.has(key) ||
          !canStep(map, from, cell) ||
          regionIndexAt(map, cell) !== regionIndexAt(map, landing)
        )
          continue;
        visited.add(key);
        next.push(cell);
      }
    // At equal distance prefer an orthogonal, then a lateral square.
    const distance = (c: GridCell) => Math.abs(c.col - col) + Math.abs(c.row - row);
    next.sort(
      (a, b) =>
        distance(a) - distance(b) ||
        Math.abs(a.row - row) - Math.abs(b.row - row) ||
        a.col - b.col ||
        b.row - a.row,
    );
    neighbours.push(...next);
    frontier = next;
  }
  const sizeOf = (c: CreatureRecord) => footprintCells(requireTemplate(world, c.templateId).size);
  const entrance = anchorCellAt(actor.position, sizeOf(actor));
  for (const creature of party) {
    const size = sizeOf(creature);
    if (
      creature !== actor &&
      (creature.locationId !== actor.locationId ||
        !findPath(source, anchorCellAt(creature.position, size), entrance, {
          footprint: size,
          impassable: occupancyFor(occupantOf(creature, []), obstacles).impassable,
        }))
    )
      return reject('unreachable', 'Your companion cannot reach the crossing.');
    const fits = (cell: GridCell) =>
      footprintAt(positionForAnchor(cell, size), size).every(
        (c) =>
          isFloor(map, c) &&
          !map.regions[regionIndexAt(map, c)]?.secret &&
          !occupied.has(cellKey(c)) &&
          regionIndexAt(map, c) === regionIndexAt(map, landing),
      );
    const destination = (creature === actor ? [landing] : neighbours).find(fits);
    if (!destination) return reject('unreachable', 'There is no safe space to arrive together.');
    const to = positionForAnchor(destination, size);
    if (creature.position.heading !== undefined) to.heading = creature.position.heading;
    for (const c of footprintAt(to, size)) {
      occupied.add(cellKey(c));
      reached.push(c);
    }
    events.push({
      type: 'CreatureMoved',
      payload: {
        entityId: creature.entityId,
        fromLocationId: creature.locationId,
        locationId: target,
        from: creature.position,
        to,
        path: [destination],
        distanceFeet: 0,
        fromRegions: regionIdsOf(world, creature),
        toRegions: regionIdsOf(world, { ...creature, locationId: target, position: to }),
      },
      audience: { kind: 'party' },
    });
  }
  const regionIds = newlyRevealedRegionIds(world, state, target, reached);
  if (regionIds.length)
    events.push({
      type: 'RegionsRevealed',
      payload: { locationId: target, regionIds, holder: { kind: 'party' } },
      audience: { kind: 'party' },
    });
  events.push(...roomEntryEvents(world, applyPending(state, events), leaderId, []));
  return accept(...events);
}
