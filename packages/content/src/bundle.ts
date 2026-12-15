import {
  buildGridMap,
  footprintAt,
  isFloor,
  positionForAnchor,
  validateMapDefinition,
} from '@btb/spatial';
import { footprintCells } from '@btb/rules';
import type { z } from 'zod';
import { AdventureSchema, adventureObjectives, type Adventure } from './adventure';
import { conditionLeaves, type Condition } from './conditions';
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
  checkAdventureExtras(adventure, entityIds, maps, problems);
  checkDeclaredState(adventure, entityIds, problems);
}

/**
 * Version 2 fields (ADR 0024): declared state, objectives and endings, and every condition naming
 * only things the adventure declares.
 */
function checkDeclaredState(
  adventure: Adventure,
  entityIds: ReadonlySet<string>,
  problems: ContentProblem[],
): void {
  const path = `adventures/${adventure.id}`;
  const usesV2 =
    adventure.state.length > 0 || adventure.objectives.length > 0 || adventure.endings.length > 0;
  if (usesV2 && adventure.schemaVersion < 2) {
    problems.push({ path, message: 'state, objectives and endings need schemaVersion 2' });
  }
  if (adventure.objective && adventure.objectives.length > 0) {
    problems.push({ path, message: 'use either "objective" or "objectives", not both' });
  }
  const duplicates = (kind: string, ids: readonly string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push({ path, message: `${kind} id "${id}" is used twice` });
      seen.add(id);
    }
  };
  const objectives = adventureObjectives(adventure);
  duplicates(
    'state',
    adventure.state.map((variable) => variable.id),
  );
  duplicates(
    'objective',
    objectives.map((objective) => objective.id),
  );
  duplicates(
    'ending',
    adventure.endings.map((ending) => ending.id),
  );

  const state = new Map(adventure.state.map((variable) => [variable.id, variable]));
  const objectIds = new Set(adventure.objects.map((object) => object.id));
  const secretIds = new Set(adventure.secrets.map((secret) => secret.id));
  const npcIds = new Set(
    adventure.placements
      .filter((placement) => placement.npc)
      .map((placement) => placement.entityId),
  );
  const objectiveIds = new Set(objectives.map((objective) => objective.id));
  const regions = new Set(
    adventure.locations.flatMap((location) =>
      Object.values(location.map.regions).map((region) => `${location.id}/${region.id}`),
    ),
  );
  const check = (where: string, condition: Condition, selfObjective?: string) => {
    const problem = (message: string) => problems.push({ path, message: `${where}: ${message}` });
    for (const leaf of conditionLeaves(condition)) {
      if ('state-is' in leaf) {
        const [id, value] = leaf['state-is'];
        const variable = state.get(id);
        if (!variable) problem(`unknown state "${id}"`);
        else if (!variable.values.includes(value)) problem(`state "${id}" has no value "${value}"`);
      } else if ('object-state' in leaf) {
        if (!objectIds.has(leaf['object-state'][0]))
          problem(`unknown object "${leaf['object-state'][0]}"`);
      } else if ('holds-item' in leaf) {
        const { holder, item } = leaf['holds-item'];
        if (holder !== 'party' && !entityIds.has(holder)) problem(`unknown holder "${holder}"`);
        const object = adventure.objects.find((candidate) => candidate.id === item.objectId);
        if (!object) problem(`unknown object "${item.objectId}"`);
        else if (item.kind === 'object' && !object.portable)
          problem(`"${item.objectId}" is not portable, so nobody can hold it`);
      } else if ('knows-secret' in leaf) {
        if (!secretIds.has(leaf['knows-secret']))
          problem(`unknown secret "${leaf['knows-secret']}"`);
      } else if ('attitude-at-least' in leaf) {
        if (!npcIds.has(leaf['attitude-at-least'][0]))
          problem(`"${leaf['attitude-at-least'][0]}" is not an NPC`);
      } else if ('present-in-region' in leaf) {
        const { who, locationId, regionId } = leaf['present-in-region'];
        if (who !== 'party' && !entityIds.has(who)) problem(`unknown creature "${who}"`);
        if (!regions.has(`${locationId}/${regionId}`))
          problem(`unknown region "${locationId}/${regionId}"`);
      } else if ('objective-done' in leaf) {
        const id = leaf['objective-done'];
        if (!objectiveIds.has(id)) problem(`unknown objective "${id}"`);
        else if (id === selfObjective) problem('an objective cannot wait on itself');
      }
    }
  };
  for (const objective of adventure.objectives) {
    check(`objective "${objective.id}"`, objective.completeWhen, objective.id);
  }
  for (const ending of adventure.endings) check(`ending "${ending.id}"`, ending.when);
}

/** Interactive objects, secrets, NPC data and the objective must all point at real things. */
function checkAdventureExtras(
  adventure: Adventure,
  entityIds: ReadonlySet<string>,
  maps: ReadonlyMap<string, ReturnType<typeof buildGridMap>>,
  problems: ContentProblem[],
): void {
  const path = `adventures/${adventure.id}`;
  const locations = new Map(adventure.locations.map((location) => [location.id, location]));
  const edgeKind = (locationId: string, between: readonly (readonly [number, number])[]) => {
    const location = locations.get(locationId);
    const [[a1, b1], [a2, b2]] = between as [[number, number], [number, number]];
    return location?.map.edges.find((edge) => {
      const [[c1, r1], [c2, r2]] = edge.between;
      return (
        (c1 === a1 && r1 === b1 && c2 === a2 && r2 === b2) ||
        (c1 === a2 && r1 === b2 && c2 === a1 && r2 === b1)
      );
    })?.kind;
  };
  const regionIds = (locationId: string): Set<string> =>
    new Set(Object.values(locations.get(locationId)?.map.regions ?? {}).map((region) => region.id));

  const objectIds = new Set<string>();
  for (const object of adventure.objects) {
    if (objectIds.has(object.id) || entityIds.has(object.id)) {
      problems.push({ path, message: `object id "${object.id}" is used twice` });
    }
    objectIds.add(object.id);
    const map = maps.get(object.locationId);
    if (!map) {
      problems.push({
        path,
        message: `object "${object.id}" uses unknown location "${object.locationId}"`,
      });
      continue;
    }
    if (object.place.kind === 'door') {
      const kind = edgeKind(object.locationId, object.place.between);
      if (object.concealedBy) {
        const secret = adventure.secrets.find((candidate) => candidate.id === object.concealedBy);
        if (!secret || secret.kind !== 'secret-door') {
          problems.push({
            path,
            message: `door "${object.id}" is concealed by "${object.concealedBy}", which is not a secret door`,
          });
        } else if (
          kind !== 'secret-door' ||
          !secret.between ||
          edgeKind(object.locationId, secret.between) !== 'secret-door' ||
          JSON.stringify([...secret.between].map(String).sort()) !==
            JSON.stringify([...object.place.between].map(String).sort())
        ) {
          problems.push({
            path,
            message: `door "${object.id}" must sit on the secret-door edge of "${secret.id}"`,
          });
        }
      } else if (kind !== 'doorway') {
        problems.push({ path, message: `door "${object.id}" is not on a doorway edge` });
      }
    } else {
      if (object.concealedBy) {
        problems.push({ path, message: `only doors can be concealed ("${object.id}")` });
      }
      const [col, row] = object.place.cell;
      if (!isFloor(map, { col, row })) {
        problems.push({ path, message: `object "${object.id}" is not on a floor cell` });
      }
    }
    if (object.portable && (object.place.kind !== 'feature' || object.fixed)) {
      problems.push({ path, message: `only movable features can be portable ("${object.id}")` });
    }
    const control = object.mechanism?.at;
    if (control && !isFloor(map, { col: control[0], row: control[1] })) {
      problems.push({ path, message: `the control of "${object.id}" is not on a floor cell` });
    }
    for (const holder of object.keyHolders) {
      if (!entityIds.has(holder)) {
        problems.push({
          path,
          message: `object "${object.id}" names unknown key holder "${holder}"`,
        });
      }
    }
  }

  const secretIds = new Set<string>();
  for (const secret of adventure.secrets) {
    if (secretIds.has(secret.id))
      problems.push({ path, message: `secret id "${secret.id}" is used twice` });
    secretIds.add(secret.id);
    if (!locations.has(secret.locationId)) {
      problems.push({
        path,
        message: `secret "${secret.id}" uses unknown location "${secret.locationId}"`,
      });
      continue;
    }
    if (secret.kind === 'secret-door') {
      if (!secret.between || edgeKind(secret.locationId, secret.between) !== 'secret-door') {
        problems.push({ path, message: `secret door "${secret.id}" is not on a secret-door edge` });
      }
    }
    const known = regionIds(secret.locationId);
    for (const id of [...secret.revealsRegions, ...secret.discoverableFrom]) {
      if (!known.has(id))
        problems.push({ path, message: `secret "${secret.id}" names unknown region "${id}"` });
    }
  }

  for (const placement of adventure.placements) {
    if (!placement.npc) continue;
    if (placement.faction === 'party') {
      problems.push({
        path,
        message: `party character "${placement.entityId}" cannot have NPC data`,
      });
    }
    for (const id of placement.npc.knows) {
      if (!secretIds.has(id)) {
        problems.push({
          path,
          message: `NPC "${placement.entityId}" knows unknown secret "${id}"`,
        });
      }
    }
  }

  const roomKeys = new Set<string>();
  for (const room of adventure.rooms) {
    const key = `${room.locationId}/${room.regionId}`;
    if (roomKeys.has(key)) problems.push({ path, message: `room "${key}" is described twice` });
    roomKeys.add(key);
    if (!locations.has(room.locationId) || !regionIds(room.locationId).has(room.regionId)) {
      problems.push({ path, message: `room "${key}" names an unknown location or region` });
    }
  }

  if (adventure.objective && !objectIds.has(adventure.objective.completeWhen.objectId)) {
    problems.push({
      path,
      message: `objective names unknown object "${adventure.objective.completeWhen.objectId}"`,
    });
  }
  const goal = adventure.objective?.completeWhen;
  if (goal?.carriedByParty) {
    const object = adventure.objects.find((candidate) => candidate.id === goal.objectId);
    if (object && !object.portable) {
      problems.push({
        path,
        message: `the objective asks the party to carry "${goal.objectId}", which is not portable`,
      });
    }
  }
}
