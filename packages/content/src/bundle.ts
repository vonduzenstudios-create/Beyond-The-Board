import { separateFloors } from './separate-floors';
import {
  buildGridMap,
  footprintAt,
  isFloor,
  positionForAnchor,
  validateMapDefinition,
} from '@btb/spatial';
import { footprintCells } from '@btb/rules';
import type { z } from 'zod';
import {
  ACTOR_PLACEHOLDER,
  AdventureSchema,
  adventureObjectives,
  npcKnows,
  npcTopic,
  npcUsesV2,
  PRIMER_MAX_CHARS,
  roomUsesV2,
  type Adventure,
} from './adventure';
import { conditionLeaves, type Condition } from './conditions';
import {
  characterBuildProblems,
  CreatureTemplateSchema,
  startingEquipmentProblems,
  type CreatureTemplate,
} from './creature';
import { subclassLevelProblems } from './build';
import { itemDefinitionProblems, ItemDefinitionSchema, type ItemDefinition } from './item';
import { SpellDefinitionSchema, type SpellDefinition } from './spell';
import {
  BackgroundDefinitionSchema,
  backgroundProblems,
  choiceLevel,
  ClassDefinitionSchema,
  FeatDefinitionSchema,
  SpeciesDefinitionSchema,
  SubclassDefinitionSchema,
  type BackgroundDefinition,
  type Benefit,
  type ChoicePoint,
  type ClassDefinition,
  type FeatDefinition,
  type SpeciesDefinition,
  type SubclassDefinition,
} from './origins';
import { assembleAdventures, parseHandout, type Handout } from './module';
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
  /** Item definitions (C2a). */
  readonly items: ReadonlyMap<string, ItemDefinition>;
  /** Backgrounds (C3a). */
  readonly backgrounds: ReadonlyMap<string, BackgroundDefinition>;
  /** Feats (C3a). */
  readonly feats: ReadonlyMap<string, FeatDefinition>;
  /** Species (C3b). */
  readonly species: ReadonlyMap<string, SpeciesDefinition>;
  /** Class features (C3d); a class without a file has only its core traits. */
  readonly classes: ReadonlyMap<string, ClassDefinition>;
  /** Subclasses (C3d). */
  readonly subclasses: ReadonlyMap<string, SubclassDefinition>;
  /** Spells (C3g). */
  readonly spells: ReadonlyMap<string, SpellDefinition>;
  /** Handouts by adventure id (ADR 0024, R7). Omitted: none. */
  readonly handouts?: ReadonlyMap<string, readonly Handout[]>;
  /**
   * Adventures read from the private content root (ADR 0024 §6): played only through the game
   * server, never bundled into a client. Omitted: none.
   */
  readonly privateAdventures?: ReadonlySet<string>;
}

/**
 * Raw files as loaded from disk or bundled by Vite: a source path and its parsed JSON (a handout's
 * Markdown text as a string).
 */
export interface RawContentFile {
  readonly path: string;
  readonly data: unknown;
  /**
   * `private`: read from the private content root (ADR 0024 §6), which holds adventures and the
   * creatures they place, and which only the game server reads. Omitted: public.
   */
  readonly origin?: 'public' | 'private';
}

export interface RawContent {
  readonly gameMasters: readonly RawContentFile[];
  readonly comparisonScenarios: readonly RawContentFile[];
  readonly creatures: readonly RawContentFile[];
  readonly adventures: readonly RawContentFile[];
  /** `items/*.json` (C2a). Omitted: none. */
  readonly items?: readonly RawContentFile[];
  /** `backgrounds/*.json` (C3a). Omitted: none. */
  readonly backgrounds?: readonly RawContentFile[];
  /** `feats/*.json` (C3a). Omitted: none. */
  readonly feats?: readonly RawContentFile[];
  /** `species/*.json` (C3b). Omitted: none. */
  readonly species?: readonly RawContentFile[];
  /** `classes/*.json` (C3d). Omitted: none. */
  readonly classes?: readonly RawContentFile[];
  /** `subclasses/*.json` (C3d). Omitted: none. */
  readonly subclasses?: readonly RawContentFile[];
  /** `spells/*.json` (C3g). Omitted: none. */
  readonly spells?: readonly RawContentFile[];
}

/** Content from two roots, public first: the private root is merged in on the server only. */
export function mergeRawContent(first: RawContent, second: RawContent): RawContent {
  const both = (a?: readonly RawContentFile[], b?: readonly RawContentFile[]) => [
    ...(a ?? []),
    ...(b ?? []),
  ];
  return {
    gameMasters: both(first.gameMasters, second.gameMasters),
    comparisonScenarios: both(first.comparisonScenarios, second.comparisonScenarios),
    creatures: both(first.creatures, second.creatures),
    adventures: both(first.adventures, second.adventures),
    items: both(first.items, second.items),
    backgrounds: both(first.backgrounds, second.backgrounds),
    feats: both(first.feats, second.feats),
    species: both(first.species, second.species),
    classes: both(first.classes, second.classes),
    subclasses: both(first.subclasses, second.subclasses),
    spells: both(first.spells, second.spells),
  };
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
  privateIds?: Set<string>,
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
    if (file.origin === 'private') privateIds?.add(parsed.data.id);
  }
  return records;
}

/** Validates every content file and every cross-reference between them. */
export function loadContent(raw: RawContent): ContentLoadResult {
  const problems: ContentProblem[] = [];
  const gameMasters = parseAll(raw.gameMasters, GameMasterProfileSchema, problems);
  const comparisonScenarios = parseAll(raw.comparisonScenarios, ComparisonScenarioSchema, problems);
  // The private root holds adventures and the creatures they place, nothing a client needs to
  // bundle (GM profiles, the SRD catalog).
  const shared = {
    'game-masters': raw.gameMasters,
    'comparison scenarios': raw.comparisonScenarios,
    items: raw.items ?? [],
    backgrounds: raw.backgrounds ?? [],
    feats: raw.feats ?? [],
    species: raw.species ?? [],
    classes: raw.classes ?? [],
    subclasses: raw.subclasses ?? [],
  };
  for (const [kind, files] of Object.entries(shared)) {
    for (const file of files) {
      if (file.origin === 'private') {
        problems.push({
          path: file.path,
          message: `the private content root holds adventures and creatures only, not ${kind}`,
        });
      }
    }
  }
  const privateCreatures = new Set<string>();
  const creatures = parseAll(raw.creatures, CreatureTemplateSchema, problems, privateCreatures);
  const privateAdventures = new Set<string>();
  const assembled = assembleAdventures(raw.adventures, problems);
  const adventureFiles = assembled.map(({ path, data, origin }) => ({
    path,
    data,
    ...(origin ? { origin } : {}),
  }));
  const adventures = parseAll(adventureFiles, AdventureSchema, problems, privateAdventures);
  const handouts = new Map<string, Handout[]>();
  for (const entry of assembled) {
    const id = (entry.data as { id?: unknown }).id;
    const adventure = typeof id === 'string' ? adventures.get(id) : undefined;
    if (!adventure) continue;
    for (const plan of entry.floorPlans ?? []) separateFloors(adventure, plan, problems);
    if (!entry.handouts.length) continue;
    handouts.set(adventure.id, checkHandouts(adventure, entry.handouts, problems));
  }
  const items = parseAll(raw.items ?? [], ItemDefinitionSchema, problems);
  const backgrounds = parseAll(raw.backgrounds ?? [], BackgroundDefinitionSchema, problems);
  const feats = parseAll(raw.feats ?? [], FeatDefinitionSchema, problems);
  const species = parseAll(raw.species ?? [], SpeciesDefinitionSchema, problems);
  const classes = parseAll(raw.classes ?? [], ClassDefinitionSchema, problems);
  const subclasses = parseAll(raw.subclasses ?? [], SubclassDefinitionSchema, problems);
  const spells = parseAll(raw.spells ?? [], SpellDefinitionSchema, problems);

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
    for (const offer of adventure.offers ?? []) {
      if (offer.itemId && !items.has(offer.itemId))
        problems.push({
          path: 'adventures/' + adventure.id,
          message: 'Unknown offer item "' + offer.itemId + '"',
        });
    }
    checkTemplateOrigins(adventure, privateAdventures, privateCreatures, problems);
  }
  for (const { id, message } of itemDefinitionProblems(items)) {
    problems.push({ path: `items/${id}`, message });
  }
  for (const { id, message } of backgroundProblems(backgrounds, feats)) {
    problems.push({ path: `backgrounds/${id}`, message });
  }
  for (const subclass of subclasses.values()) {
    const owner = classes.get(subclass.class);
    if (!owner) {
      problems.push({
        path: `subclasses/${subclass.id}`,
        message: `class "${subclass.class}" has no definition`,
      });
      continue;
    }
    // Every subclass choice of the class is the level the subclass is gained at.
    for (const choice of owner.choices) {
      if (choice.kind !== 'subclass') continue;
      for (const message of subclassLevelProblems(subclass, choiceLevel(choice, owner.features))) {
        problems.push({ path: `subclasses/${subclass.id}`, message });
      }
    }
  }
  // Spells named by definitions exist; a spellbook choice belongs to a class with a spellbook.
  const spellReferences = (
    path: string,
    choices: readonly ChoicePoint[],
    benefits: readonly Benefit[],
    owner?: ClassDefinition,
  ) => {
    for (const benefit of benefits) {
      for (const grant of benefit.grants) {
        if (grant.kind !== 'always-prepared') continue;
        for (const id of grant.spells) {
          if (!spells.has(id)) problems.push({ path, message: `unknown spell "${id}"` });
        }
      }
    }
    for (const choice of choices) {
      if (
        choice.kind === 'spell' &&
        choice.into === 'spellbook' &&
        !owner?.spellcasting?.spellbook
      ) {
        problems.push({
          path,
          message: `choice "${choice.id}" adds to a spellbook, which ${owner?.name ?? 'this'} does not have`,
        });
      }
    }
  };
  for (const definition of classes.values()) {
    spellReferences(
      `classes/${definition.id}`,
      definition.choices,
      definition.features,
      definition,
    );
  }
  for (const subclass of subclasses.values()) {
    spellReferences(
      `subclasses/${subclass.id}`,
      subclass.choices,
      subclass.features,
      classes.get(subclass.class),
    );
  }
  const catalog = { items, backgrounds, feats, species, classes, subclasses, spells };
  for (const template of creatures.values()) {
    const origins = characterBuildProblems(template, catalog);
    for (const message of origins) {
      problems.push({ path: `creatures/${template.id}`, message });
    }
    // Equipment checks read final scores (capacity), which need a valid build.
    if (origins.length > 0) continue;
    for (const message of startingEquipmentProblems(template, catalog)) {
      problems.push({ path: `creatures/${template.id}`, message });
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    bundle: {
      gameMasters,
      comparisonScenarios,
      creatures,
      adventures,
      items,
      backgrounds,
      feats,
      species,
      classes,
      subclasses,
      spells,
      handouts,
      privateAdventures,
    },
  };
}

/**
 * A client bundles public content only (ADR 0024 §6), so a public adventure (playable in the
 * browser) may place only public creatures, and every adventure's party characters use public
 * templates: the client reads its own character's card from the template.
 */
function checkTemplateOrigins(
  adventure: Adventure,
  privateAdventures: ReadonlySet<string>,
  privateCreatures: ReadonlySet<string>,
  problems: ContentProblem[],
): void {
  const path = `adventures/${adventure.id}`;
  for (const placement of adventure.placements) {
    if (!privateCreatures.has(placement.templateId)) continue;
    if (!privateAdventures.has(adventure.id)) {
      problems.push({
        path,
        message: `public adventure places "${placement.entityId}" from private creature "${placement.templateId}"; clients cannot bundle it`,
      });
    } else if (placement.faction === 'party') {
      problems.push({
        path,
        message: `party character "${placement.entityId}" uses private creature "${placement.templateId}"; party templates must be public so the client can show the character card`,
      });
    }
  }
  for (const placement of adventure.placements) {
    for (const option of placement.characterOptions ?? []) {
      if (privateCreatures.has(option)) {
        problems.push({
          path,
          message: `party character "${placement.entityId}" offers private creature "${option}"; character options must be public so the client can show the character card`,
        });
      }
    }
  }
}

/** Handouts need schema version 2, a unique id and a secret of their own adventure. */
function checkHandouts(
  adventure: Adventure,
  files: readonly RawContentFile[],
  problems: ContentProblem[],
): Handout[] {
  const path = `adventures/${adventure.id}`;
  if (adventure.schemaVersion < 2) {
    problems.push({ path, message: 'handouts need schemaVersion 2' });
    return [];
  }
  const secrets = new Set(adventure.secrets.map((secret) => secret.id));
  const handouts: Handout[] = [];
  for (const file of files) {
    const handout = parseHandout(file, problems);
    if (!handout) continue;
    if (!secrets.has(handout.revealedBy)) {
      problems.push({
        path: file.path,
        message: `handout "${handout.id}" is revealed by unknown secret "${handout.revealedBy}"`,
      });
      continue;
    }
    if (handouts.some((other) => other.id === handout.id)) {
      problems.push({ path: file.path, message: `handout id "${handout.id}" is used twice` });
      continue;
    }
    handouts.push(handout);
  }
  return handouts;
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
    if (mapProblems.length === 0) {
      const map = buildGridMap(location.map);
      maps.set(location.id, map);
    }
  }
  // Targets may be declared later in the module, so validate after building all maps.
  for (const location of adventure.locations) {
    const map = maps.get(location.id);
    if (!map) continue;
    if (
      location.splitFrom &&
      (!locations.has(location.splitFrom) || location.splitFrom === location.id)
    ) {
      problems.push({ path, message: 'A split map needs a different existing source location.' });
    }
    const routes = new Set<string>();
    for (const stair of location.stairs ?? []) {
      const {
        from,
        via,
        landing: [col, row],
        toLocationId,
        doorId,
      } = stair;
      const target = maps.get(toLocationId ?? location.id);
      const key = from + '/' + via;
      if (
        !target ||
        !isFloor(target, { col, row }) ||
        from === via ||
        ![from, via].every((id) => map.regions.some((r) => r.id === id))
      ) {
        problems.push({
          path,
          message: 'Stairs require two distinct regions and a landing on floor.',
        });
      }
      if (
        routes.has(key) ||
        toLocationId === location.id ||
        (toLocationId && location.stairs?.some((other) => other !== stair && other.via === via))
      )
        problems.push({
          path,
          message:
            'Each stair approach must identify one route. Only specify a target location for a different map.',
        });
      routes.add(key);
      if (stair.gateEdge) {
        const door = adventure.objects.find((o) => o.id === doorId);
        const edge = stair.gateEdge;
        const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
        const boundary = location.map.edges?.find((e) =>
          e.between.every((c) => edge.some((p) => same(p, c))),
        );
        const regions = edge.map(
          ([x, y]) => location.map.regions[location.map.layout[y]?.[x - map.minCol] ?? '']?.id,
        );
        if (
          !door ||
          door.locationId !== toLocationId ||
          !boundary ||
          boundary.kind !== (door.concealedBy ? 'secret-door' : 'doorway') ||
          !regions.includes(from) ||
          !regions.includes(via)
        )
          problems.push({
            path,
            message: 'A mirrored door must join the two stair regions on a matching local edge.',
          });
      }
      if (
        doorId &&
        (!toLocationId ||
          !adventure.objects.some(
            (o) =>
              o.id === doorId &&
              o.place.kind === 'door' &&
              (o.locationId === location.id || o.locationId === toLocationId),
          ))
      )
        problems.push({
          path,
          message: 'A gate between maps must be a door at one of its two locations.',
        });
    }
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
    checkCharacterOptions(placement, template, creatures, path, problems);
  }
  checkAdventureExtras(adventure, entityIds, maps, problems);
  checkDeclaredState(adventure, entityIds, problems);
  checkEncounters(adventure, creatures, maps, problems);
}

/**
 * Encounters (ADR 0035): foes are placed creatures in the encounter's location with combat
 * numbers, each in one encounter at most and never a party character; a retreat names a region
 * of that location.
 */
function checkEncounters(
  adventure: Adventure,
  creatures: ReadonlyMap<string, CreatureTemplate>,
  maps: ReadonlyMap<string, ReturnType<typeof buildGridMap>>,
  problems: ContentProblem[],
): void {
  if (adventure.encounters.length === 0) return;
  const path = `adventures/${adventure.id}`;
  if (adventure.schemaVersion < 2)
    problems.push({ path, message: 'encounters need schemaVersion 2' });
  const placements = new Map(
    adventure.placements.map((placement) => [placement.entityId, placement]),
  );
  const ids = new Set<string>();
  const fighting = new Map<string, string>();
  for (const encounter of adventure.encounters) {
    const at = `${path}/encounters/${encounter.id}`;
    if (ids.has(encounter.id)) problems.push({ path: at, message: 'encounter id is used twice' });
    ids.add(encounter.id);
    const map = maps.get(encounter.locationId);
    if (!adventure.locations.some((location) => location.id === encounter.locationId)) {
      problems.push({ path: at, message: `unknown location "${encounter.locationId}"` });
    }
    if (encounter.approach) {
      const [id, value] = encounter.approach.when;
      if (
        !adventure.state.some((s) => s.id === id && s.values.includes(value)) ||
        (map && encounter.approach.cells.some(([col, row]) => !isFloor(map, { col, row })))
      ) {
        problems.push({
          path: at,
          message: 'Encounter approach requires floor cells and a known state value.',
        });
      }
    }
    for (const foe of encounter.foes) {
      const placement = placements.get(foe);
      if (!placement) {
        problems.push({ path: at, message: `foe "${foe}" is not placed` });
        continue;
      }
      if (placement.locationId !== encounter.locationId) {
        problems.push({ path: at, message: `foe "${foe}" is placed in another location` });
      }
      if (placement.faction === 'party') {
        problems.push({ path: at, message: `foe "${foe}" is a party character` });
      }
      const template = creatures.get(placement.templateId);
      if (template && !template.combat && !template.character) {
        problems.push({
          path: at,
          message: `foe "${foe}" (${template.id}) has no combat numbers: give its template a combat stat block`,
        });
      }
      const other = fighting.get(foe);
      if (other)
        problems.push({ path: at, message: `foe "${foe}" is also in encounter "${other}"` });
      fighting.set(foe, encounter.id);
    }
    for (const end of encounter.onEnd) {
      const [id, value] = end.setState;
      const variable = adventure.state.find((candidate) => candidate.id === id);
      if (!variable?.values.includes(value)) {
        problems.push({ path: at, message: `onEnd sets unknown state "${id}" = "${value}"` });
      }
    }
    if (
      encounter.retreat &&
      map &&
      !map.regions.some((region) => region.id === encounter.retreat!.toRegion)
    ) {
      problems.push({
        path: at,
        message: `retreat region "${encounter.retreat.toRegion}" is not in the location`,
      });
    }
  }
}

/**
 * Character options (slice S3): only on party slots; each a known `character` template, listed
 * once, not the default again, and with the default's footprint so it stands where the slot is
 * authored. Whether it is public is checked with the template origins.
 */
function checkCharacterOptions(
  placement: Adventure['placements'][number],
  template: CreatureTemplate,
  creatures: ReadonlyMap<string, CreatureTemplate>,
  path: string,
  problems: ContentProblem[],
): void {
  const options = placement.characterOptions;
  if (!options) return;
  const where = `character options of "${placement.entityId}"`;
  if (placement.faction !== 'party') {
    problems.push({ path, message: `${where}: only party characters can be chosen` });
    return;
  }
  const seen = new Set<string>([placement.templateId]);
  for (const option of options) {
    if (seen.has(option)) {
      problems.push({ path, message: `${where}: "${option}" is offered twice` });
      continue;
    }
    seen.add(option);
    const optionTemplate = creatures.get(option);
    if (!optionTemplate) {
      problems.push({ path, message: `${where}: unknown template "${option}"` });
    } else if (optionTemplate.kind !== 'character') {
      problems.push({
        path,
        message: `${where}: "${option}" is a ${optionTemplate.kind}, not a character`,
      });
    } else if (footprintCells(optionTemplate.size) !== footprintCells(template.size)) {
      problems.push({
        path,
        message: `${where}: "${option}" is ${optionTemplate.size} and does not fit the slot of a ${template.size} character`,
      });
    }
  }
}

/**
 * A disguise (ADR 0024, R5) needs a secret that can lift it: a `lore` or `hidden-object` secret in
 * the creature's own location (a secret door opens a wall, not a mask). Several creatures may
 * share one secret (a row of statues that are all one kind of thing). Only a creature the party
 * does not play can wear one.
 */
function checkDisguise(
  adventure: Adventure,
  placement: Adventure['placements'][number],
  path: string,
  problems: ContentProblem[],
): void {
  const disguise = placement.disguise;
  if (!disguise) return;
  const where = `disguise of "${placement.entityId}"`;
  if (placement.faction === 'party') {
    problems.push({ path, message: `party character "${placement.entityId}" cannot be disguised` });
  }
  const secret = adventure.secrets.find((candidate) => candidate.id === disguise.revealedBy);
  if (!secret) {
    problems.push({
      path,
      message: `${where} is revealed by unknown secret "${disguise.revealedBy}"`,
    });
    return;
  }
  if (secret.kind === 'secret-door') {
    problems.push({
      path,
      message: `${where} is revealed by secret door "${secret.id}"; use a lore or hidden-object secret`,
    });
  }
  if (secret.locationId !== placement.locationId) {
    problems.push({ path, message: `${where} is revealed by "${secret.id}" in another location` });
  }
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
    !!adventure.offers?.length ||
    adventure.state.length > 0 ||
    adventure.objectives.length > 0 ||
    adventure.endings.length > 0 ||
    adventure.interactions.length > 0 ||
    adventure.primer !== undefined ||
    adventure.rooms.some(roomUsesV2) ||
    adventure.placements.some((placement) => placement.npc && npcUsesV2(placement.npc));
  if (usesV2 && adventure.schemaVersion < 2) {
    problems.push({
      path,
      message:
        'state, objectives, endings, interactions, NPC knowledge, the primer and room lines, notes or finds need schemaVersion 2',
    });
  }
  if (
    adventure.schemaVersion < 2 &&
    adventure.placements.some((placement) => placement.disguise !== undefined)
  ) {
    problems.push({ path, message: 'disguises need schemaVersion 2' });
  }
  if (
    adventure.schemaVersion < 2 &&
    adventure.placements.some((placement) => placement.escort !== undefined)
  ) {
    problems.push({ path, message: 'escort settings need schemaVersion 2' });
  }
  if (
    adventure.schemaVersion < 2 &&
    adventure.placements.some((placement) => placement.departsWhen !== undefined)
  ) {
    problems.push({ path, message: 'departures need schemaVersion 2' });
  }
  if (
    adventure.schemaVersion < 2 &&
    adventure.placements.some((placement) => placement.characterOptions !== undefined)
  ) {
    problems.push({ path, message: 'character options need schemaVersion 2' });
  }
  if (adventure.primer) {
    const { premise, tone, rules, offMap } = adventure.primer;
    const size = [premise, tone ?? '', ...rules, offMap ?? ''].join('').length;
    if (size > PRIMER_MAX_CHARS) {
      problems.push({
        path,
        message: `the primer is ${size} characters; keep it under ${PRIMER_MAX_CHARS} (about 600 tokens) and move detail to rooms, objects and NPCs`,
      });
    }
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
  duplicates(
    'interaction',
    adventure.interactions.map((interaction) => interaction.id),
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
      } else if ('offer-is' in leaf) {
        const [id] = leaf['offer-is'];
        if (!adventure.offers?.some((x) => x.id === id && x.scope === 'party'))
          problem('expected a shared offer "' + id + '"');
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
  for (const placement of adventure.placements) {
    if (!placement.departsWhen) continue;
    if (!placement.npc) {
      problems.push({
        path,
        message: `departure of "${placement.entityId}": only an NPC can depart`,
      });
    }
    check(`departure of "${placement.entityId}" departsWhen`, placement.departsWhen);
  }
  for (const placement of adventure.placements) {
    if (!placement.escort) continue;
    const where = `escort of "${placement.entityId}"`;
    if (!placement.npc) {
      problems.push({ path, message: `${where}: only an NPC can be escorted` });
    }
    if (placement.escort.willingWhen) check(`${where} willingWhen`, placement.escort.willingWhen);
    if (placement.escort.restrainedWhen) {
      check(`${where} restrainedWhen`, placement.escort.restrainedWhen);
    }
  }
  for (const placement of adventure.placements) {
    if (!placement.npc) continue;
    for (const entry of [...npcKnows(placement.npc), ...placement.npc.believes]) {
      if (entry.shareWhen) {
        check(`NPC "${placement.entityId}" topic "${entry.topic}" shareWhen`, entry.shareWhen);
      }
    }
  }
  for (const room of adventure.rooms) {
    room.lines.forEach((line, index) =>
      check(`room "${room.locationId}/${room.regionId}" line ${index + 1}`, line.when),
    );
  }

  if (adventure.offers?.length) {
    duplicates(
      'offer',
      adventure.offers.map((o) => o.id),
    );
    duplicates(
      'offer label per NPC',
      adventure.offers.map(
        (o) => o.npc + ':' + o.label.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' '),
      ),
    );
    for (const offer of adventure.offers) {
      const where = 'offer "' + offer.id + '"';
      if (
        !npcIds.has(offer.npc) ||
        !adventure.placements.some((p) => p.entityId === offer.npc && p.faction === 'neutral')
      )
        problems.push({ path, message: where + ' requires a neutral NPC' });
      if (offer.availableWhen) check(where, offer.availableWhen);
      if (offer.settleWhen) check(where, offer.settleWhen);
    }
    if (adventure.interactions.some((i) => i.id.startsWith('terms-')))
      problems.push({
        path,
        message: 'Interaction IDs starting with terms- are reserved for offers.',
      });
  }
  const usesActor = adventure.interactions.some((interaction) =>
    [...interaction.success, ...interaction.failure].some(
      (consequence) =>
        (consequence.category === 'custody' && consequence.to === ACTOR_PLACEHOLDER) ||
        (consequence.category === 'temporary-effect' &&
          consequence.targetId === ACTOR_PLACEHOLDER) ||
        (consequence.category === 'escort' && consequence.leaderId === ACTOR_PLACEHOLDER),
    ),
  );
  if (usesActor && entityIds.has(ACTOR_PLACEHOLDER)) {
    problems.push({
      path,
      message: `"${ACTOR_PLACEHOLDER}" names the acting character in interactions; no placement may use it`,
    });
  }
  for (const interaction of adventure.interactions) {
    const where = `interaction "${interaction.id}"`;
    const problem = (message: string) => problems.push({ path, message: `${where}: ${message}` });
    const { on } = interaction;
    if ('object' in on && !objectIds.has(on.object)) problem(`unknown object "${on.object}"`);
    if ('npc' in on && !npcIds.has(on.npc)) problem(`"${on.npc}" is not an NPC`);
    if ('room' in on && !regions.has(`${on.room.locationId}/${on.room.regionId}`)) {
      problem(`unknown room "${on.room.locationId}/${on.room.regionId}"`);
    }
    if (interaction.requires) check(where, interaction.requires);
    if (interaction.resolution === 'no-roll' && interaction.failure.length > 0) {
      problem('a no-roll interaction cannot fail, so it has no failure outcomes');
    }
    if (interaction.resolution === 'no-roll' && interaction.text.failure !== undefined) {
      problem('a no-roll interaction cannot fail, so it has no failure text');
    }
    const creature = (id: string) => id === ACTOR_PLACEHOLDER || entityIds.has(id);
    for (const consequence of [...interaction.success, ...interaction.failure]) {
      switch (consequence.category) {
        case 'npc-attitude':
          if (!npcIds.has(consequence.npcId)) problem(`"${consequence.npcId}" is not an NPC`);
          break;
        case 'discovery':
          if (!secretIds.has(consequence.secretId))
            problem(`unknown secret "${consequence.secretId}"`);
          break;
        case 'environment': {
          const object = adventure.objects.find((o) => o.id === consequence.objectId);
          if (!object) problem(`unknown object "${consequence.objectId}"`);
          else if (object.fixed) problem(`"${object.id}" is fixed scenery and never changes`);
          if (consequence.by !== undefined && !entityIds.has(consequence.by))
            problem(`unknown creature "${consequence.by}"`);
          break;
        }
        case 'custody': {
          const object = adventure.objects.find((o) => o.id === consequence.item.objectId);
          if (!object) problem(`unknown object "${consequence.item.objectId}"`);
          else if (consequence.item.kind === 'object' && !object.portable)
            problem(`"${object.id}" is not portable`);
          if (!creature(consequence.to)) problem(`unknown recipient "${consequence.to}"`);
          if (consequence.from !== undefined && !entityIds.has(consequence.from))
            problem(`unknown holder "${consequence.from}"`);
          break;
        }
        case 'temporary-effect':
          if (!creature(consequence.targetId))
            problem(`unknown creature "${consequence.targetId}"`);
          break;
        case 'rename-entity':
          if (!entityIds.has(consequence.entityId))
            problem(`unknown creature "${consequence.entityId}"`);
          break;
        case 'set-state': {
          const variable = state.get(consequence.id);
          if (!variable) problem(`unknown state "${consequence.id}"`);
          else if (!variable.values.includes(consequence.value))
            problem(`state "${consequence.id}" has no value "${consequence.value}"`);
          break;
        }
        case 'tell': {
          const placement = adventure.placements.find((p) => p.entityId === consequence.npcId);
          if (!placement?.npc) problem(`"${consequence.npcId}" is not an NPC`);
          else if (!npcTopic(placement.npc, consequence.topic))
            problem(`"${consequence.npcId}" holds nothing on topic "${consequence.topic}"`);
          break;
        }
        case 'escort': {
          if (!npcIds.has(consequence.npcId)) problem(`"${consequence.npcId}" is not an NPC`);
          const leader = adventure.placements.find((p) => p.entityId === consequence.leaderId);
          if (consequence.leaderId !== ACTOR_PLACEHOLDER && leader?.faction !== 'party')
            problem(`escort leader "${consequence.leaderId}" is not a party character`);
          break;
        }
        case 'end-escort':
          if (!npcIds.has(consequence.npcId)) problem(`"${consequence.npcId}" is not an NPC`);
          break;
        default:
          for (const id of consequence.subjectIds) {
            if (!entityIds.has(id) && !objectIds.has(id)) problem(`unknown subject "${id}"`);
          }
      }
    }
  }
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
        const secret = adventure.secrets.find((candidate) => candidate.id === object.concealedBy);
        if (!secret || secret.kind !== 'hidden-object') {
          problems.push({
            path,
            message: `feature "${object.id}" is concealed by "${object.concealedBy}", which is not a hidden-object secret`,
          });
        } else if (secret.locationId !== object.locationId) {
          problems.push({
            path,
            message: `feature "${object.id}" and the secret concealing it are in different locations`,
          });
        }
      }
      const [col, row] = object.place.cell;
      if (!isFloor(map, { col, row })) {
        problems.push({ path, message: `object "${object.id}" is not on a floor cell` });
      }
    }
    if (object.portable && (object.place.kind !== 'feature' || object.fixed)) {
      problems.push({ path, message: `only movable features can be portable ("${object.id}")` });
    }
    if (object.inside !== undefined) {
      const container = adventure.objects.find((candidate) => candidate.id === object.inside);
      const cell = (o: typeof object) => (o.place.kind === 'feature' ? o.place.cell.join(',') : '');
      if (!container || container.place.kind !== 'feature' || container.portable) {
        problems.push({
          path,
          message: `"${object.id}" lies inside "${object.inside}", which is not a fixed-place feature`,
        });
      } else if (
        container.locationId !== object.locationId ||
        cell(container) !== cell(object) ||
        container.inside !== undefined
      ) {
        problems.push({
          path,
          message: `"${object.id}" must share the cell of its container "${container.id}", which cannot itself lie inside another`,
        });
      }
      if (!object.portable || object.concealedBy !== undefined) {
        problems.push({
          path,
          message: `only portable, unconcealed objects lie inside a container ("${object.id}"); the container hides them`,
        });
      }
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
    if (secret.kind === 'hidden-object') {
      if (secret.between || secret.revealsRegions.length > 0) {
        problems.push({
          path,
          message: `hidden object "${secret.id}" reveals features, not map edges or regions`,
        });
      }
      if (
        !adventure.objects.some((object) => object.concealedBy === secret.id) &&
        !adventure.placements.some((placement) => placement.disguise?.revealedBy === secret.id)
      ) {
        problems.push({ path, message: `hidden object "${secret.id}" conceals nothing` });
      }
    }
    if (secret.foundOn !== undefined) {
      const object = adventure.objects.find((candidate) => candidate.id === secret.foundOn);
      if (secret.kind !== 'lore') {
        problems.push({ path, message: `only lore is found on an object ("${secret.id}")` });
      }
      if (!object) {
        problems.push({
          path,
          message: `secret "${secret.id}" is found on unknown object "${secret.foundOn}"`,
        });
      } else if (object.place.kind !== 'feature' || object.locationId !== secret.locationId) {
        problems.push({
          path,
          message: `secret "${secret.id}" must be found on a feature in its own location`,
        });
      }
      if (secret.discoverableFrom.length > 0) {
        problems.push({
          path,
          message: `secret "${secret.id}" is found on an object, so it has no discoverableFrom regions`,
        });
      }
      if (adventure.schemaVersion < 2) {
        problems.push({ path, message: 'secrets found on objects need schemaVersion 2' });
      }
    }
    const known = regionIds(secret.locationId);
    for (const id of [...secret.revealsRegions, ...secret.discoverableFrom]) {
      if (!known.has(id))
        problems.push({ path, message: `secret "${secret.id}" names unknown region "${id}"` });
    }
  }

  for (const placement of adventure.placements) {
    if (placement.disguise) checkDisguise(adventure, placement, path, problems);
    if (!placement.npc) continue;
    if (placement.faction === 'party') {
      problems.push({
        path,
        message: `party character "${placement.entityId}" cannot have NPC data`,
      });
    }
    const npcPath = `NPC "${placement.entityId}"`;
    for (const carried of placement.npc.carrying) {
      const object = adventure.objects.find((o) => o.id === carried.item.objectId);
      if (!object) {
        problems.push({
          path,
          message: `${npcPath} carries unknown object "${carried.item.objectId}"`,
        });
      } else if (carried.item.kind === 'key' && !object.keyHolders.includes(placement.entityId)) {
        problems.push({
          path,
          message: `${npcPath} is described carrying the key to "${object.id}" but is not one of its keyHolders`,
        });
      } else if (carried.item.kind === 'object') {
        problems.push({
          path,
          message: `${npcPath} cannot start carrying "${object.id}": objects start where they lie`,
        });
      }
    }
    const topics = new Set<string>();
    for (const entry of npcKnows(placement.npc)) {
      if (entry.secretId !== undefined && !secretIds.has(entry.secretId)) {
        problems.push({ path, message: `${npcPath} knows unknown secret "${entry.secretId}"` });
      }
      if (topics.has(entry.topic)) {
        problems.push({ path, message: `${npcPath} has topic "${entry.topic}" twice` });
      }
      topics.add(entry.topic);
    }
    for (const belief of placement.npc.believes) {
      if (topics.has(belief.topic)) {
        problems.push({ path, message: `${npcPath} has topic "${belief.topic}" twice` });
      }
      topics.add(belief.topic);
    }
    for (const topic of placement.npc.doesNotKnow) {
      if (topics.has(topic)) {
        problems.push({
          path,
          message: `${npcPath} both holds and does not know topic "${topic}"`,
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
