import {
  buildGridMap,
  footprintAt,
  isFloor,
  positionForAnchor,
  validateMapDefinition,
} from '@btb/spatial';
import { footprintCells } from '@btb/rules';
import type { z } from 'zod';
import { AdventureSchema, type Adventure } from './adventure';
import { CreatureTemplateSchema, type CreatureTemplate } from './creature';
import {
  ComparisonScenarioSchema,
  GameMasterProfileSchema,
  type ComparisonScenario,
  type GameMasterProfile,
} from './game-master';

/** All validated content the game needs, keyed by id. */
export interface ContentBundle {
  readonly gameMasters: ReadonlyMap<string, GameMasterProfile>;
  readonly comparisonScenarios: ReadonlyMap<string, ComparisonScenario>;
  readonly creatures: ReadonlyMap<string, CreatureTemplate>;
  readonly adventures: ReadonlyMap<string, Adventure>;
}

/** Raw files as loaded from disk or bundled by Vite: a source path and its parsed JSON. */
export interface RawContentFile {
  readonly path: string;
  readonly data: unknown;
}

export interface RawContent {
  readonly gameMasters: readonly RawContentFile[];
  readonly comparisonScenarios: readonly RawContentFile[];
  readonly creatures: readonly RawContentFile[];
  readonly adventures: readonly RawContentFile[];
}

export interface ContentProblem {
  readonly path: string;
  readonly message: string;
}

export type ContentLoadResult =
  | { readonly ok: true; readonly bundle: ContentBundle }
  | { readonly ok: false; readonly problems: readonly ContentProblem[] };

function parseAll<T extends { id: string }>(
  files: readonly RawContentFile[],
  schema: z.ZodType<T>,
  problems: ContentProblem[],
): Map<string, T> {
  const records = new Map<string, T>();
  for (const file of files) {
    const parsed = schema.safeParse(file.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        problems.push({
          path: file.path,
          message: `${issue.path.join('.') || '(root)'}: ${issue.message}`,
        });
      }
      continue;
    }
    if (records.has(parsed.data.id)) {
      problems.push({ path: file.path, message: `duplicate id "${parsed.data.id}"` });
      continue;
    }
    records.set(parsed.data.id, parsed.data);
  }
  return records;
}

/** Validates every content file and every cross-reference between them. */
export function loadContent(raw: RawContent): ContentLoadResult {
  const problems: ContentProblem[] = [];
  const gameMasters = parseAll(raw.gameMasters, GameMasterProfileSchema, problems);
  const comparisonScenarios = parseAll(raw.comparisonScenarios, ComparisonScenarioSchema, problems);
  const creatures = parseAll(raw.creatures, CreatureTemplateSchema, problems);
  const adventures = parseAll(raw.adventures, AdventureSchema, problems);

  const defaults = [...gameMasters.values()].filter((gm) => gm.isDefault);
  if (gameMasters.size > 0 && defaults.length !== 1) {
    problems.push({
      path: 'content/game-masters',
      message: `exactly one GM must be the default, found ${defaults.length}`,
    });
  }
  for (const gm of gameMasters.values()) {
    for (const example of gm.exampleRulings) {
      if (!comparisonScenarios.has(example.scenarioId)) {
        problems.push({
          path: `game-masters/${gm.id}`,
          message: `unknown comparison scenario "${example.scenarioId}"`,
        });
      }
    }
  }
  for (const adventure of adventures.values()) {
    checkAdventure(adventure, creatures, problems);
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, bundle: { gameMasters, comparisonScenarios, creatures, adventures } };
}

function checkAdventure(
  adventure: Adventure,
  creatures: ReadonlyMap<string, CreatureTemplate>,
  problems: ContentProblem[],
): void {
  const path = `adventures/${adventure.id}`;
  const locations = new Map(adventure.locations.map((location) => [location.id, location]));
  if (!locations.has(adventure.startLocationId)) {
    problems.push({
      path,
      message: `start location "${adventure.startLocationId}" does not exist`,
    });
  }
  const maps = new Map<string, ReturnType<typeof buildGridMap>>();
  for (const location of adventure.locations) {
    const mapProblems = validateMapDefinition(location.map);
    for (const message of mapProblems) problems.push({ path: `${path}/${location.id}`, message });
    if (mapProblems.length === 0) maps.set(location.id, buildGridMap(location.map));
  }
  const entityIds = new Set<string>();
  const occupied = new Map<string, string>();
  for (const placement of adventure.placements) {
    if (entityIds.has(placement.entityId)) {
      problems.push({ path, message: `entity id "${placement.entityId}" is placed twice` });
    }
    entityIds.add(placement.entityId);
    const template = creatures.get(placement.templateId);
    if (!template) {
      problems.push({
        path,
        message: `placement "${placement.entityId}" uses unknown template "${placement.templateId}"`,
      });
      continue;
    }
    const map = maps.get(placement.locationId);
    if (!map) {
      if (!locations.has(placement.locationId)) {
        problems.push({
          path,
          message: `placement "${placement.entityId}" uses unknown location "${placement.locationId}"`,
        });
      }
      continue;
    }
    const size = footprintCells(template.size);
    const [col, row] = placement.cell;
    for (const cell of footprintAt(positionForAnchor({ col, row }, size), size)) {
      const key = `${placement.locationId}:${cell.col},${cell.row}`;
      if (!isFloor(map, cell)) {
        problems.push({
          path,
          message: `placement "${placement.entityId}" covers a non-floor cell ${cell.col},${cell.row}`,
        });
      }
      const other = occupied.get(key);
      if (other)
        problems.push({
          path,
          message: `placements "${other}" and "${placement.entityId}" overlap`,
        });
      occupied.set(key, placement.entityId);
    }
  }
}
