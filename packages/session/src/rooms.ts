import { adventureAt } from './world';
import type { InteractiveObject, Room } from '@btb/content';
import type { ObjectState } from '@btb/rules';
import { edgeKey, NO_REGION, regionIndexAt, type EdgeKey, type GridCell } from '@btb/spatial';
import type { PendingEvent } from './handlers/types';
import {
  creatureFootprint,
  currentMap,
  edgeOf,
  isCreatureVisibleToParty,
  isObjectVisibleToParty,
  objectRegionIds,
  regionIdsOf,
  revealedRegionIndices,
} from './knowledge';
import { conditionHolds } from './adventure-state';
import { shownName } from './disguise';
import { knowledgeOf, type SessionState } from './state';
import { requireLocation, type SessionWorld } from './world';

/**
 * Room descriptions (docs/AI_GM_SPEC.md, "Authored beats"): played locally from adventure data and
 * the world as it is, with no roll and no model call. A significant room (one the adventure
 * describes) is introduced on first entry; a return reports only what changed; a player can ask
 * for a fresh description at any time. Everything here is built from what the party can see, so
 * it is safe to show: concealed doors, unrevealed regions and unseen creatures are never named.
 */

export type RoomMode = 'first' | 'changed' | 'requested';

export function roomOf(
  world: SessionWorld,
  locationId: string,
  regionId: string,
): Room | undefined {
  return world.adventure.rooms.find(
    (room) => room.locationId === locationId && room.regionId === regionId,
  );
}

export function regionName(world: SessionWorld, locationId: string, regionId: string): string {
  const { map } = requireLocation(world, locationId);
  return map.regions.find((region) => region.id === regionId)?.name ?? regionId;
}

/** The objects a description covers: visible, in the room, and with something to say. */
function describedObjects(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  regionId: string,
): InteractiveObject[] {
  return adventureAt(world, locationId).objects.filter(
    (object) =>
      object.locationId === locationId &&
      Object.keys(object.stateDescriptions).length > 0 &&
      objectRegionIds(world, object).includes(regionId) &&
      isObjectVisibleToParty(world, state, object) &&
      // A carried object is with its carrier, not where it was authored (ADR 0023).
      (state.objects[object.id]?.carriedBy ?? null) === null,
  );
}

function stateOf(state: SessionState, object: InteractiveObject): ObjectState {
  return state.objects[object.id]?.state ?? object.state;
}

/** Who a description is for: where they stand, and the rooms they just came from. */
export interface Observer {
  readonly cells: readonly GridCell[];
  readonly cameFrom?: readonly string[];
}

/** An observer for a creature: its footprint, and optionally where it just came from. */
export function observerOf(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
  cameFrom: readonly string[] = [],
): Observer | undefined {
  const creature = state.creatures[creatureId];
  return creature ? { cells: creatureFootprint(world, creature), cameFrom } : undefined;
}

const COMPASS = [
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
];

function centre(cells: readonly { col: number; row: number }[]): { x: number; y: number } {
  const n = Math.max(1, cells.length);
  return {
    x: cells.reduce((sum, cell) => sum + cell.col + 0.5, 0) / n,
    y: cells.reduce((sum, cell) => sum + cell.row + 0.5, 0) / n,
  };
}

/** The compass heading from one point to another (rows grow southwards), or none if very close. */
function heading(from: { x: number; y: number }, to: { x: number; y: number }): string | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) < 1) return undefined;
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return COMPASS[(octant + 8) % 8];
}

/**
 * Open ways out the party knows, other than doors (each door describes itself), one plain
 * sentence each (task #87). Each is placed by where its opening actually is: from the observer
 * when there is one ("The Hall lies west of you."), otherwise from the middle of the room ("The
 * Hall lies to the west."). A way back to where the observer just came from says so ("The way
 * back to the Hall is west of you."). Only the region's name and a direction are said, so nothing
 * about the terrain is invented. Directions never come from a fixed heading, so they stay right
 * on the way back (playtest log 02, run 2, events 50 to 61).
 */
function exitsOf(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  regionId: string,
  observer?: Observer,
): string[] {
  const map = currentMap(world, state, locationId);
  const here = map.regions.findIndex((region) => region.id === regionId);
  if (here < 0) return [];
  const known = revealedRegionIndices(world, state, locationId);
  const doors = new Set<EdgeKey>(
    adventureAt(world, locationId)
      .objects.filter((object) => object.locationId === locationId && object.place.kind === 'door')
      .map((object) =>
        edgeOf((object.place as Extract<InteractiveObject['place'], { kind: 'door' }>).between),
      ),
  );
  const roomCells: GridCell[] = [];
  const openings = new Map<number, { col: number; row: number }[]>();
  for (let row = 0; row < map.height; row += 1) {
    for (let col = map.minCol; col < map.minCol + map.width; col += 1) {
      const cell: GridCell = { col, row };
      if (regionIndexAt(map, cell) !== here) continue;
      roomCells.push(cell);
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next: GridCell = { col: col + dc, row: row + dr };
        const there = regionIndexAt(map, next);
        if (there === NO_REGION || there === here || !known.has(there)) continue;
        const edge = edgeKey(cell, next);
        if (map.walls.has(edge) || doors.has(edge)) continue;
        // The midpoint of the opening, in cell units.
        const list = openings.get(there) ?? [];
        list.push({ col: col + dc / 2, row: row + dr / 2 });
        openings.set(there, list);
      }
    }
  }
  const from = centre(observer && observer.cells.length > 0 ? observer.cells : roomCells);
  return [...openings.entries()].map(([index, cells]) => {
    const region = map.regions[index]!;
    const back = observer?.cameFrom?.includes(region.id) ?? false;
    const way = heading(from, centre(cells));
    const where = !way ? 'right beside you' : observer ? `${way} of you` : `to the ${way}`;
    // A name the author already gave its article ("The Old Mill") keeps it, said once.
    const name = /^the\s/i.test(region.name) ? region.name.replace(/^the\s+/i, '') : region.name;
    return back
      ? `The way back to the ${name} is ${where}.`
      : `The ${name} ${way ? 'lies' : 'is'} ${where}.`;
  });
}

function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)!}`;
}

/** Creatures the party can see in the room, other than its own characters. */
function occupantsOf(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  regionId: string,
): string[] {
  return Object.values(state.creatures)
    .filter(
      (creature) =>
        creature.faction !== 'party' &&
        creature.locationId === locationId &&
        regionIdsOf(world, creature).includes(regionId) &&
        isCreatureVisibleToParty(world, state, creature),
    )
    .sort((a, b) => a.entityId.localeCompare(b.entityId))
    .map((creature) => shownName(world, state, creature));
}

export interface RoomDescription {
  readonly text: string;
  readonly spoken?: string;
  readonly objects: Record<string, ObjectState>;
  /** Which of the room's conditional lines held (ADR 0024, R4b). */
  readonly lines: number[];
}

/** The indices of a room's conditional lines that hold now (ADR 0024, R4b). */
export function roomLinesNow(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  regionId: string,
): number[] {
  const room = roomOf(world, locationId, regionId);
  return (room?.lines ?? []).flatMap((line, index) =>
    conditionHolds(world, state, line.when) ? [index] : [],
  );
}

/**
 * The description of a room as the party sees it now. `changed` describes only the objects whose
 * state differs from `previous`, and nothing if none does.
 */
export function describeRoom(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  regionId: string,
  mode: RoomMode,
  previous?: Readonly<Record<string, ObjectState>>,
  observer?: Observer,
  previousLines?: readonly number[],
): RoomDescription | undefined {
  const objects = describedObjects(world, state, locationId, regionId);
  const states = Object.fromEntries(objects.map((object) => [object.id, stateOf(state, object)]));
  const line = (object: InteractiveObject) => object.stateDescriptions[stateOf(state, object)];
  const room = roomOf(world, locationId, regionId);
  const held = roomLinesNow(world, state, locationId, regionId);
  const heldText = (indices: readonly number[]) => indices.map((index) => room!.lines[index]!.text);
  if (mode === 'changed') {
    // A return reports what is new since the party last had the room described: lines that hold
    // now and did not then, and objects whose state changed.
    const lines = [
      ...heldText(held.filter((index) => !previousLines?.includes(index))),
      ...objects
        .filter((object) => previous?.[object.id] !== stateOf(state, object))
        .map(line)
        .filter((text): text is string => text !== undefined),
    ];
    return lines.length > 0 ? { text: lines.join(' '), objects: states, lines: held } : undefined;
  }
  // The lasting description, then the lines that hold now: never what the room looked like once.
  const parts: string[] = [
    room?.description ?? `${regionName(world, locationId, regionId)}.`,
    ...heldText(held),
  ];
  const spoken = parts.join(' ');
  for (const object of objects) {
    const text = line(object);
    if (text) parts.push(text);
  }
  const exits = exitsOf(world, state, locationId, regionId, observer);
  parts.push(...exits);
  const occupants = occupantsOf(world, state, locationId, regionId);
  if (occupants.length > 0) {
    parts.push(`${listed(occupants)} ${occupants.length === 1 ? 'is' : 'are'} here.`);
  }
  return { text: parts.join(' '), spoken, objects: states, lines: held };
}

export function roomDescribedEvent(
  world: SessionWorld,
  locationId: string,
  regionId: string,
  mode: RoomMode,
  description: RoomDescription,
): PendingEvent {
  return {
    type: 'RoomDescribed',
    payload: {
      locationId,
      regionId,
      regionName: regionName(world, locationId, regionId),
      mode,
      text: description.text,
      ...(description.spoken ? { spoken: description.spoken } : {}),
      objects: description.objects,
      lines: description.lines,
      holder: { kind: 'party' },
    },
    audience: { kind: 'party' },
  };
}

/**
 * What a party character entering rooms is told: the first time, the room's introduction; on a
 * return, only what changed since the party last had it described; otherwise nothing.
 */
export function roomEntryEvents(
  world: SessionWorld,
  state: SessionState,
  characterId: string,
  fromRegions: readonly string[],
): PendingEvent[] {
  const creature = state.creatures[characterId];
  if (!creature || creature.faction !== 'party') return [];
  const described = knowledgeOf(state, 'party').describedRooms;
  const events: PendingEvent[] = [];
  for (const regionId of regionIdsOf(world, creature)) {
    if (fromRegions.includes(regionId)) continue;
    if (!roomOf(world, creature.locationId, regionId)) continue;
    const key = `${creature.locationId}/${regionId}`;
    const previous = described[key];
    const mode: RoomMode = previous ? 'changed' : 'first';
    const description = describeRoom(
      world,
      state,
      creature.locationId,
      regionId,
      mode,
      previous,
      observerOf(world, state, characterId, fromRegions),
      knowledgeOf(state, 'party').describedLines[key] ?? [],
    );
    if (description) {
      events.push(roomDescribedEvent(world, creature.locationId, regionId, mode, description));
    }
  }
  return events;
}

/** The region a creature's anchor stands in: where "here" is for a description. */
export function primaryRegionOf(
  world: SessionWorld,
  state: SessionState,
  characterId: string,
): string | undefined {
  const creature = state.creatures[characterId];
  if (!creature) return undefined;
  return regionIdsOf(world, creature)[0];
}
