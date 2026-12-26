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
