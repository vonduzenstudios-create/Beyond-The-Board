import {
  adventureObjectives,
  type Adventure,
  type ContentBundle,
  type Objective,
  type CreatureTemplate,
  type GameMasterProfile,
  type Handout,
  type LocationDefinition,
} from '@btb/content';
import { familiarTemplates } from './familiar-forms';
import { buildGridMap, type GridMap } from '@btb/spatial';

/**
 * Immutable content the session runs against: the adventure plus prebuilt maps. Built once per
 * session; never serialized (saves reference content by id).
 */
export interface SessionWorld {
  readonly content: ContentBundle;
  readonly adventure: Adventure;
  /** The adventure's objectives, the single `objective` shorthand included (ADR 0024). */
  readonly objectives: readonly Objective[];
  /** The adventure's handouts (R7). Player-facing text, shown once their secret is known. */
  readonly handouts: readonly Handout[];
  readonly locations: ReadonlyMap<
    string,
    { readonly definition: LocationDefinition; readonly map: GridMap }
  >;
}

export function createWorld(content: ContentBundle, adventureId: string): SessionWorld {
  const adventure = content.adventures.get(adventureId);
  if (!adventure) throw new Error(`Unknown adventure "${adventureId}"`);
  const locations = new Map(
    adventure.locations.map((definition) => [
      definition.id,
      { definition, map: buildGridMap(definition.map) },
    ]),
  );
  return {
    content: { ...content, creatures: new Map([...familiarTemplates, ...content.creatures]) },
    adventure,
    objectives: adventureObjectives(adventure),
    handouts: content.handouts?.get(adventure.id) ?? [],
    locations,
  };
}

export function requireLocation(
  world: SessionWorld,
  locationId: string,
): { definition: LocationDefinition; map: GridMap } {
  const location = world.locations.get(locationId);
  if (!location) throw new Error(`Unknown location "${locationId}"`);
  return location;
}

export function requireTemplate(world: SessionWorld, templateId: string): CreatureTemplate {
  const template = world.content.creatures.get(templateId);
  if (!template) throw new Error(`Unknown creature template "${templateId}"`);
  return template;
}

export function findGameMaster(
  world: SessionWorld,
  gameMasterId: string | null,
): GameMasterProfile | undefined {
  return gameMasterId === null ? undefined : world.content.gameMasters.get(gameMasterId);
}

const gateViews = new WeakMap<SessionWorld, Map<string, Adventure>>();

/** A shared gate has one identity, revision, concealment and state. Only its
 * geometry and the approach that can discover it change with the board.
 * Keep carried objects in the list, regardless of where they were authored. */
export function adventureAt(world: SessionWorld, locationId: string): Adventure {
  const { adventure } = world;
  const routes = world.locations.get(locationId)?.definition.stairs;
  if (!routes?.some((s) => s.gateEdge)) return adventure;
  const local = gateViews.get(world) ?? new Map<string, Adventure>();
  const cached = local.get(locationId);
  if (cached) return cached;
  const objects = adventure.objects.map((object) => {
    const route = routes.find((s) => s.gateEdge && s.doorId === object.id);
    if (!route?.gateEdge || object.place.kind !== 'door') return object;
    return { ...object, locationId, place: { ...object.place, between: route.gateEdge } };
  });
  const secrets = adventure.secrets.map((secret) => {
    const route = routes.find(
      (s) => s.gateEdge && objects.some((o) => o.id === s.doorId && o.concealedBy === secret.id),
    );
    if (!route?.gateEdge) return secret;
    return {
      ...secret,
      locationId,
      between: route.gateEdge,
      discoverableFrom: [route.from],
      revealsRegions: [route.via],
    };
  });
  const view = { ...adventure, objects, secrets };
  local.set(locationId, view);
  gateViews.set(world, local);
  return view;
}
