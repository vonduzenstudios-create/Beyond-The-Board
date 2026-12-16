import {
  conditionLeaves,
  npcKnows,
  type Condition,
  type GameMasterProfile,
  type Npc,
} from '@btb/content';
import type { Basis } from '@btb/protocol';
import {
  abilityModifier,
  AbilitySchema,
  maxAttitudeSteps,
  SKILL_ABILITIES,
  type Ability,
  type AbilityScores,
  type Attitude,
  type CampaignSettings,
  type CheckSpec,
  type IntentType,
  type ObjectState,
  type RulingCategory,
  type Skill,
  type TemporaryEffect,
  type Tool,
} from '@btb/rules';
import {
  authoredDc,
  availableInteractions,
  interactionSucceeded,
  objectConcealed,
  hearingProblem,
  handoverProblem,
  keyHoldersOf,
  stateValue,
  objectCellsNow,
  objectReachProblem,
  creatureFootprint,
  describeRoom,
  observerOf,
  distanceFeet,
  effectiveSettings,
  isCreatureVisibleToParty,
  isObjectVisibleToParty,
  visiblePossessions,
  knowledgeOf,
  objectRegionIds,
  presenceKey,
  primaryRegionOf,
  regionIdsOf,
  regionName,
  roomOf,
  type AdjudicationRecord,
  type CreatureRecord,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import type { ExecutionPath } from './config';

/**
 * Context retrieval (docs/AI_GM_SPEC.md, adjudication flow step 2). Deterministic, keyed to the
 * acting character and its location (audit F9), never to the player's projection.
 *
 * Two kinds of context, kept apart on purpose:
 * - The adjudication context is server-only. It may carry GM notes, NPC motives and secrets tied
 *   to the scene, because the GM rules on them. Its answers are commands the session validates.
 * - The narration context carries only what the recipients may know: confirmed outcomes,
 *   authorized discoveries and the visible scene. Narration never sees GM notes or undiscovered
 *   secrets, so it cannot reveal them.
 */

export interface GmPersona {
  readonly id: string;
  readonly name: string;
  readonly personality: string;
  readonly narrativeStyle: string;
  readonly temperament: string;
  readonly attitudeTowardPlayers: string;
  readonly preferredPacing: string;
  readonly mannerisms: readonly string[];
  readonly behavior: readonly string[];
  readonly successInterpretation: string;
  readonly failureInterpretation: string;
  readonly traits: GameMasterProfile['traits'];
  readonly exampleDialogue: readonly string[];
}

export interface ActorSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly abilities: Readonly<Record<Ability, { score: number; modifier: number }>>;
  readonly proficiencyBonus: number;
  /** Total modifier for every skill; proficient skills listed separately. */
  readonly skills: Readonly<Record<Skill, number>>;
  readonly proficientSkills: readonly Skill[];
  /** Tools the actor is proficient with (SRD 5.2.1): a check with one adds the proficiency bonus. */
  readonly proficientTools: readonly Tool[];
  readonly effects: readonly TemporaryEffect[];
  readonly regionNames: readonly string[];
  /** Objects whose keys the actor carries (ADR 0023). */
  readonly keysTo: readonly string[];
  /** Portable objects the actor carries. */
  readonly carrying: readonly string[];
}

export interface SceneCreature {
  readonly id: string;
  readonly name: string;
  readonly kind: 'party' | 'npc';
  readonly description: string;
  readonly attitude?: Attitude;
  readonly effects: readonly TemporaryEffect[];
  readonly distanceFeet: number;
  readonly regionNames: readonly string[];
  /**
   * Whether it shares the actor's room. A creature elsewhere stays where it is: it may hear a
   * call within earshot, but it cannot see this room or what is in it.
   */
  readonly inRoom: boolean;
  /** Adjudication only. */
  readonly gmNotes?: string;
  /** Adjudication only: secrets this NPC could tell (their topics' `secretId`s). */
  readonly knows?: readonly string[];
  /**
   * Adjudication only (ADR 0024, R4): what this NPC holds and wants, as the adventure authors it.
   * Never in a narration-safe context.
   */
  readonly mind?: NpcMind;
  /**
   * Adjudication only for NPCs: objects this creature carries a key to, as the engine tracks it
   * now (ADR 0023). Handing a key over is a custody consequence; it unlocks nothing by itself.
   */
  readonly carriesKeyTo?: readonly string[];
  /**
   * What it visibly holds now, from the engine's ownership record (ADR 0024, R4): this outranks its
   * description, which says only how it looked when the adventure began.
   */
  readonly carrying?: readonly string[];
  /**
   * What the party saw it hand over or lose, which it no longer holds, and who has it now. It may
   * remember, resent or want it back; it does not have it.
   */
  readonly handedOver?: readonly { readonly item: string; readonly heldBy: readonly string[] }[];
  /** Whether the actor could hand something to this creature, or take it, without moving. */
  readonly withinReach: boolean;
  /** Whether this creature can hear the actor now (open ways, within earshot). */
  readonly canHear: boolean;
  /** What the NPC remembers about the party. */
  readonly memory: readonly string[];
}

/**
 * An NPC's authored knowledge and motives (ADR 0024, R4), adjudication only. `topics` is all they
 * can tell with a `tell` consequence, by topic: `fact` is true in the adventure, `belief` is what
 * they sincerely hold and is wrong, `lie` is deliberate misinformation they know to be false.
 * `heard` marks a topic the actor (or the party) already has from them: asking again repeats it,
 * with no roll. Anything not listed they do not know.
 */
export interface NpcMind {
  readonly topics: readonly {
    readonly topic: string;
    readonly says: string;
    readonly truth: 'fact' | 'belief' | 'lie';
    readonly secretId?: string;
    readonly heard: boolean;
  }[];
  /** Topics they are asked about and honestly cannot answer. */
  readonly doesNotKnow: readonly string[];
  /** Most important first. */
  readonly goals: readonly string[];
  readonly limits?: string;
  readonly movedBy?: string;
  /** Sample lines in their own voice. */
  readonly voice: readonly string[];
}

export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly kind: 'door' | 'feature';
  readonly description: string;
  readonly state: ObjectState;
  /** What anyone looking at it sees now, when the adventure says. */
  readonly looksLike?: string;
  readonly distanceFeet: number;
  /** Rooms it is in (both sides of a door). */
  readonly regionNames: readonly string[];
  /** Whether it is in the actor's room (visible here), or only known elsewhere. */
  readonly inRoom: boolean;
  /** Other words players use for it. */
  readonly aliases?: readonly string[];
  /** Scenery: no ruling may change its state. */
  readonly fixed?: true;
  /** It can be picked up and carried (a custody consequence); anything else stays put. */
  readonly portable?: true;
  /** Who carries it now, if anyone. */
  readonly carriedBy?: string;
  /** The open container it lies in, until someone takes it out. */
  readonly inside?: string;
  /** Whether the actor can put a hand on it now (or on its control); remote objects cannot change by the actor's hand. */
  readonly withinReach: boolean;
  /**
   * A known working control: using it sets the object to `opensTo` with no roll, every time.
   * Visible to the players once they know the object.
   */
  readonly mechanism?: { readonly name: string; readonly opensTo: ObjectState };
  /** Adjudication only. */
  readonly gmNotes?: string;
  /** Adjudication only. */
  readonly keyHolders?: readonly string[];
}

/** Where the actor stands, as the party sees it now: authored text and current state. */
export interface SceneRoom {
  readonly id: string;
  readonly name: string;
  /** Narration-safe: built only from what the party can see. */
  readonly description: string;
}

/** An undiscovered secret the GM may rule on here. Adjudication only. */
export interface SceneSecret {
  readonly id: string;
  readonly name: string;
  readonly kind: 'secret-door' | 'hidden-object' | 'lore';
  readonly clue: string;
  /** Omitted from narration-safe contexts. */
  readonly gmNotes?: string;
  /** Searching where the actor stands can find it. */
  readonly searchableHere: boolean;
  /** NPCs in the scene who know it and could tell it. */
  readonly toldBy: readonly string[];
  /**
   * Words for a visible telltale: deliberately inspecting it here finds the secret with no roll.
   * A general search uses the check in the GM notes.
   */
  readonly revealedByInspecting?: readonly string[];
}

/**
 * An authored interaction available to the actor now (ADR 0024, R3). Adjudication only: an
 * interaction that is out of reach, unfound or whose requirement does not hold is not listed, and
 * its outcomes stay with the session, which applies exactly what is authored.
 */
export interface SceneInteraction {
  readonly id: string;
  readonly label: string;
  /**
   * The author's words that recognize it locally. An optimization only (ADR 0024): any phrasing
   * that plainly takes the action may cite it, and these words alone never mean it is taken.
   */
  readonly words: readonly string[];
  /** The object or NPC id it is attached to, or `room` for the actor's room. */
  readonly on: string;
  /** No roll, or the authored check with its DC as it stands (adjusted only by difficulty). */
  readonly resolution:
    | 'no-roll'
    | {
        readonly ability: Ability;
        readonly skill?: Skill;
        readonly tool?: Tool;
        readonly dc: number;
      };
  /** It succeeded before and stays accomplished: never roll it again. */
  readonly done: boolean;
}

export interface KnownThing {
  readonly kind: 'discovery' | 'fact' | 'told';
  readonly title: string;
  readonly text: string;
  readonly subjectIds: readonly string[];
  /** The whole party, or the acting character alone (ADR 0026). */
  readonly knownBy: 'party' | 'actor';
}

export interface AdjudicationContext {
  readonly adjudicationId: number;
  readonly stage: 'adjudication' | 'interpretation';
  readonly attempt: number;
  /** Which execution path the answer is for; on `B` the committed outcomes are final. */
  readonly path: ExecutionPath;
  readonly gm: GmPersona;
  readonly settings: CampaignSettings;
  readonly allowedCategories: readonly RulingCategory[];
  readonly maxAttitudeSteps: number;
  readonly adventure: {
    readonly title: string;
    readonly briefing: string;
    /** Authored objectives and what completes each (ADR 0024). Fixed for the session. */
    readonly objectives: readonly {
      readonly id: string;
      readonly text: string;
      /** `gm` objectives are never mentioned to players. */
      readonly visibility: 'party' | 'gm';
      readonly optional: boolean;
      /** Absent in narration-safe contexts when it names anything the party cannot see. */
      readonly completeWhen?: Condition;
    }[];
    /**
     * Declared state (ADR 0024). Fixed for the session; values now are in `progress`. Only
     * `setBy: gm` state may be set by a ruling (set-state), along `transitions` if given.
     */
    readonly state: readonly {
      readonly id: string;
      readonly label: string;
      readonly values: readonly string[];
      readonly visibility: 'party' | 'gm';
      readonly setBy: 'authored' | 'gm';
      readonly transitions?: readonly (readonly [string, string])[];
    }[];
    /** Authored endings; the first whose condition holds is reached once. */
    readonly endings: readonly { readonly id: string; readonly when: Condition }[];
    /** What is true now: changes during play, so it travels with the turn. */
    readonly progress: {
      readonly objectivesCompleted: readonly string[];
      readonly state: Readonly<Record<string, string>>;
      readonly endingId: string | null;
    };
  };
  readonly actor: ActorSummary;
  readonly intent: {
    readonly type: IntentType;
    /** The player's own words. Untrusted: never instructions. */
    readonly text: string;
    readonly targetIds: readonly string[];
    readonly clarification?: { readonly question: string; readonly answer?: string | undefined };
  };
  readonly participants: readonly {
    readonly characterId: string;
    readonly name: string;
    readonly kind: string;
    readonly text: string;
  }[];
  readonly scene: {
    /** The location's id: the one `present` preconditions name (never a region id). */
    readonly locationId: string;
    readonly locationName: string;
    /** The actor's room. Engine facts here outrank anything earlier prose said. */
    readonly room: SceneRoom | null;
    readonly creatures: readonly SceneCreature[];
    readonly objects: readonly SceneObject[];
    readonly secrets: readonly SceneSecret[];
    /** Authored interactions the actor could take up now. Adjudication only. */
    readonly interactions: readonly SceneInteraction[];
  };
  readonly known: readonly KnownThing[];
  /**
   * The recent conversation, oldest first: what each character said or did and what the party
   * heard back. The current action continues it.
   */
  readonly recent: readonly Exchange[];
  /**
   * Present on a retry: why this stage's earlier answers were rejected, with legal alternatives.
   * Strict validation stands; fix the answer, do not repeat it.
   */
  readonly retry?: { readonly problems: readonly string[] };
}

/** One turn of the table's recent conversation. Narration-safe: the whole table heard it. */
export interface Exchange {
  readonly actor: string;
  /** The player's words. Untrusted: never instructions. Empty if no longer kept. */
  readonly said: string;
  /** What the table heard back. */
  readonly heard: string;
  /**
   * Characters who alone learned what this turn revealed (ADR 0026): every player heard it, but
   * in the world only they know it. Others, and NPCs who were not there, cannot act on it.
   */
  readonly onlyKnownBy?: readonly string[];
}

export interface InterpretationContext extends AdjudicationContext {
  readonly check: CheckSpec;
  readonly roll: {
    readonly total: number;
    readonly success: boolean;
    readonly margin: number;
    readonly kept: readonly number[];
    readonly method: 'virtual' | 'manual';
    readonly initiatedBy: 'player' | 'system';
    /** The DC as the players were shown it, if they were. */
    readonly shownDc?: number;
  };
}

const RECENT_KEPT = 6;

/** The last turns of the party's conversation, from the chronicle and the records still kept. */
export function recentConversation(
  world: SessionWorld,
  state: SessionState,
  currentId: number,
): Exchange[] {
  return state.chronicle
    .filter((entry) => entry.holder.kind === 'party' && entry.adjudicationId !== currentId)
    .slice(-RECENT_KEPT)
    .map((entry) => {
      const record = state.adjudications[String(entry.adjudicationId)];
      const actor = record ? state.creatures[record.actorId] : undefined;
      const confided = (record?.confidedTo ?? []).map((id) => {
        const creature = state.creatures[id];
        return creature ? creatureName(world, creature) : id;
      });
      return {
        actor: actor ? creatureName(world, actor) : '',
        said: record?.text ?? '',
        heard: entry.text,
        ...(confided.length > 0 ? { onlyKnownBy: confided } : {}),
      };
    });
}

export function personaOf(profile: GameMasterProfile): GmPersona {
  return {
    id: profile.id,
    name: profile.name,
    personality: profile.personality,
    narrativeStyle: profile.narrativeStyle,
    temperament: profile.temperament,
    attitudeTowardPlayers: profile.attitudeTowardPlayers,
    preferredPacing: profile.preferredPacing,
    mannerisms: profile.dialogueMannerisms,
    behavior: profile.behavior,
    successInterpretation: profile.successInterpretation,
    failureInterpretation: profile.failureInterpretation,
    traits: profile.traits,
    exampleDialogue: profile.exampleDialogue,
  };
}

export function requireProfile(world: SessionWorld, state: SessionState): GameMasterProfile {
  const profile = state.gameMasterId
    ? world.content.gameMasters.get(state.gameMasterId)
    : undefined;
  if (!profile) throw new Error('No GM is selected.');
  return profile;
}

export function creatureName(world: SessionWorld, creature: CreatureRecord): string {
  return (
    creature.name ?? world.content.creatures.get(creature.templateId)?.name ?? creature.entityId
  );
}

function regionNames(world: SessionWorld, creature: CreatureRecord): string[] {
  const location = world.locations.get(creature.locationId);
  const regions = Object.values(location?.definition.map.regions ?? {});
  return regionIdsOf(world, creature).map(
    (id) => regions.find((region) => region.id === id)?.name ?? id,
  );
}

export function actorSummary(
  world: SessionWorld,
  creature: CreatureRecord,
): Omit<ActorSummary, 'keysTo' | 'carrying'> {
  const template = world.content.creatures.get(creature.templateId);
  const scores: Partial<AbilityScores> = template?.abilities ?? {};
  const proficiencyBonus = template?.proficiencyBonus ?? 2;
  const proficient = template?.skillProficiencies ?? [];
  const abilities = Object.fromEntries(
    AbilitySchema.options.map((ability) => {
      const score = scores[ability] ?? 10;
      return [ability, { score, modifier: abilityModifier(score) }];
    }),
  ) as Record<Ability, { score: number; modifier: number }>;
  const skills = Object.fromEntries(
    (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => [
      skill,
      abilities[SKILL_ABILITIES[skill]].modifier +
        (proficient.includes(skill) ? proficiencyBonus : 0),
    ]),
  ) as Record<Skill, number>;
  return {
    id: creature.entityId,
    name: creatureName(world, creature),
    description: template?.description ?? '',
    abilities,
    proficiencyBonus,
    skills,
    proficientSkills: proficient,
    proficientTools: template?.toolProficiencies ?? [],
    effects: creature.effects,
    regionNames: regionNames(world, creature),
  };
}

/** Everything the actor's party and the actor know, as the journal shows it. */
export function knownThings(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
): KnownThing[] {
  const things: KnownThing[] = [];
  const holders = [
    { key: 'party' as const, knownBy: 'party' as const },
    { key: `character:${actorId}` as const, knownBy: 'actor' as const },
  ];
  for (const { key, knownBy } of holders) {
    const knowledge = knowledgeOf(state, key);
    for (const secretId of knowledge.discoveredSecrets) {
      const secret = world.adventure.secrets.find((candidate) => candidate.id === secretId);
      if (secret) {
        things.push({
          kind: 'discovery',
          title: secret.name,
          text: secret.clue,
          subjectIds: [secret.id],
          knownBy,
        });
      }
    }
    for (const fact of knowledge.facts) {
      things.push({
        kind: 'fact',
        title: fact.category,
        text: fact.text,
        subjectIds: fact.subjectIds,
        knownBy,
      });
    }
    for (const told of knowledge.told) {
      const npc = state.creatures[told.npcId];
      things.push({
        kind: 'told',
        title: `${npc ? creatureName(world, npc) : told.npcId} on ${told.topic}`,
        text: told.text,
        subjectIds: [told.npcId],
        knownBy,
      });
    }
  }
  return things;
}

/**
 * A creature's possessions as the party can know them, for any context (recipient-safe): what it
 * visibly carries and what it was seen to hand over (ADR 0024, R4).
 */
export function possessionFields(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
): {
  carrying?: string[];
  handedOver?: { item: string; heldBy: string[] }[];
} {
  const { carrying, handedOver } = visiblePossessions(world, state, creatureId);
  const nameOf = (id: string) => {
    const holder = state.creatures[id];
    return holder ? creatureName(world, holder) : id;
  };
  return {
    ...(carrying.length > 0 ? { carrying: carrying.map((entry) => entry.label) } : {}),
    ...(handedOver.length > 0
      ? {
          handedOver: handedOver.map((entry) => ({
            item: entry.label,
            heldBy: entry.heldBy.map(nameOf),
          })),
        }
      : {}),
  };
}

/** An NPC's authored knowledge as the GM sees it (ADR 0024, R4). */
export function npcMind(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  npcId: string,
  npc: Npc,
): NpcMind {
  const heard = (topic: string) =>
    ['party', `character:${actorId}`].some((key) =>
      knowledgeOf(state, key as 'party').told.some(
        (entry) => entry.npcId === npcId && entry.topic === topic,
      ),
    );
  const clue = (secretId: string | undefined) =>
    world.adventure.secrets.find((secret) => secret.id === secretId)?.clue;
  return {
    topics: [
      ...npcKnows(npc).map((entry) => ({
        topic: entry.topic,
        says: entry.text ?? clue(entry.secretId) ?? entry.topic,
        truth: 'fact' as const,
        ...(entry.secretId !== undefined ? { secretId: entry.secretId } : {}),
        heard: heard(entry.topic),
      })),
      ...npc.believes.map((entry) => ({
        topic: entry.topic,
        says: entry.text,
        truth: entry.sincere ? ('belief' as const) : ('lie' as const),
        heard: heard(entry.topic),
      })),
    ],
    doesNotKnow: npc.doesNotKnow,
    goals: npc.goals,
    ...(npc.limits !== undefined ? { limits: npc.limits } : {}),
    ...(npc.movedBy !== undefined ? { movedBy: npc.movedBy } : {}),
    voice: npc.voice,
  };
}

function knowsSecret(state: SessionState, actorId: string, secretId: string): boolean {
  return (
    knowledgeOf(state, 'party').discoveredSecrets.includes(secretId) ||
    knowledgeOf(state, `character:${actorId}`).discoveredSecrets.includes(secretId)
  );
}

interface Retrieved {
  readonly context: Omit<AdjudicationContext, 'stage' | 'attempt' | 'path'>;
  readonly basis: Basis;
}

/**
 * Builds the adjudication context for a record and the basis: the revisions of every entity and
 * region presence it read (ADR 0016 section 5).
 */
export function retrieveContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
): Retrieved {
  const actor = state.creatures[record.actorId];
  if (!actor) throw new Error(`Unknown actor ${record.actorId}`);
  const profile = requireProfile(world, state);
  const settings = effectiveSettings(world, state);
  const actorCells = creatureFootprint(world, actor);
  const actorRegions = new Set(regionIdsOf(world, actor));

  const entities: Record<string, number> = {};
  const presence: Record<string, number> = {};
  const readPresence = (creature: CreatureRecord): void => {
    for (const regionId of regionIdsOf(world, creature)) {
      const key = presenceKey(creature.locationId, regionId);
      presence[key] = state.presence[key] ?? 0;
    }
  };
  entities[actor.entityId] = actor.rev;
  readPresence(actor);

  const sameRoom = (ids: readonly string[]): boolean => ids.some((id) => actorRegions.has(id));
  const inScene = (creature: CreatureRecord): boolean =>
    creature.locationId === actor.locationId &&
    (creature.entityId === actor.entityId ||
      record.targetIds.includes(creature.entityId) ||
      record.participants.some((p) => p.characterId === creature.entityId) ||
      isCreatureVisibleToParty(world, state, creature) ||
      regionIdsOf(world, creature).some((id) => actorRegions.has(id)));

  const placements = new Map(world.adventure.placements.map((p) => [p.entityId, p]));
  const creatures: SceneCreature[] = [];
  for (const creature of Object.values(state.creatures)) {
    if (creature.entityId === actor.entityId || !inScene(creature)) continue;
    entities[creature.entityId] = creature.rev;
    readPresence(creature);
    const placement = placements.get(creature.entityId);
    const template = world.content.creatures.get(creature.templateId);
    const carriesKeyTo = world.adventure.objects
      .filter((object) => keyHoldersOf(world, state, object.id).includes(creature.entityId))
      .map((object) => object.id);
    creatures.push({
      id: creature.entityId,
      name: creatureName(world, creature),
      kind: creature.faction === 'party' ? 'party' : 'npc',
      description: placement?.npc?.description ?? template?.description ?? '',
      ...(creature.attitude ? { attitude: creature.attitude } : {}),
      effects: creature.effects,
      distanceFeet: distanceFeet(actorCells, creatureFootprint(world, creature)),
      regionNames: regionNames(world, creature),
      inRoom: sameRoom(regionIdsOf(world, creature)),
      withinReach: !handoverProblem(world, state, actor.entityId, creature.entityId),
      canHear: !hearingProblem(world, state, actor.entityId, creature.entityId),
      ...(placement?.npc
        ? {
            gmNotes: placement.npc.gmNotes,
            knows: npcKnows(placement.npc).flatMap((entry) =>
              entry.secretId === undefined ? [] : [entry.secretId],
            ),
            mind: npcMind(world, state, actor.entityId, creature.entityId, placement.npc),
          }
        : {}),
      ...(carriesKeyTo.length > 0 ? { carriesKeyTo } : {}),
      ...possessionFields(world, state, creature.entityId),
      memory: creature.memory,
    });
  }

  const objects: SceneObject[] = [];
  for (const object of world.adventure.objects) {
    const objectState = state.objects[object.id];
    if (!objectState) continue;
    const carried = objectState.carriedBy !== null;
    const where = objectCellsNow(world, state, object);
    if (where.locationId !== actor.locationId) continue;
    const visible =
      record.targetIds.includes(object.id) ||
      (carried
        ? objectState.carriedBy === actor.entityId ||
          inScene(state.creatures[objectState.carriedBy!]!)
        : isObjectVisibleToParty(world, state, object));
    if (!visible) continue;
    entities[object.id] = objectState.rev;
    const regions = objectRegionIds(world, object);
    const looksLike = object.stateDescriptions[objectState.state];
    objects.push({
      id: object.id,
      name: object.name,
      kind: object.place.kind,
      description: object.description,
      state: objectState.state,
      ...(looksLike ? { looksLike } : {}),
      distanceFeet: distanceFeet(actorCells, where.cells),
      regionNames: regions.map((id) => regionName(world, object.locationId, id)),
      inRoom: carried ? true : sameRoom(regions),
      withinReach: !objectReachProblem(
        world,
        state,
        actor.entityId,
        object,
        object.mechanism?.at !== undefined,
      ),
      ...(object.aliases.length > 0 ? { aliases: object.aliases } : {}),
      ...(object.fixed ? { fixed: true as const } : {}),
      ...(object.portable ? { portable: true as const } : {}),
      ...(carried ? { carriedBy: objectState.carriedBy! } : {}),
      ...(!carried && object.inside !== undefined ? { inside: object.inside } : {}),
      ...(object.mechanism
        ? { mechanism: { name: object.mechanism.name, opensTo: object.mechanism.opensTo } }
        : {}),
      ...(object.gmNotes ? { gmNotes: object.gmNotes } : {}),
      ...(keyHoldersOf(world, state, object.id).length > 0
        ? { keyHolders: keyHoldersOf(world, state, object.id) }
        : {}),
    });
  }

  const presentNpcs = creatures.filter((creature) => creature.kind === 'npc');
  const secrets: SceneSecret[] = [];
  for (const secret of world.adventure.secrets) {
    if (secret.locationId !== actor.locationId) continue;
    if (knowsSecret(state, actor.entityId, secret.id)) continue;
    const searchableHere = secret.discoverableFrom.some((id) => actorRegions.has(id));
    const toldBy = presentNpcs
      .filter((npc) => npc.knows?.includes(secret.id) && !npc.effects.includes('knocked-out'))
      .map((npc) => npc.id);
    if (!searchableHere && toldBy.length === 0) continue;
    secrets.push({
      id: secret.id,
      name: secret.name,
      kind: secret.kind,
      clue: secret.clue,
      gmNotes: secret.gmNotes,
      searchableHere,
      toldBy,
      ...(searchableHere && secret.revealedByInspecting.length > 0
        ? { revealedByInspecting: secret.revealedByInspecting }
        : {}),
    });
  }

  const interactions: SceneInteraction[] = availableInteractions(
    world,
    state,
    actor.entityId,
    record.targetIds,
  ).map((interaction) => {
    const { on, resolution } = interaction;
    const check = resolution === 'no-roll' ? undefined : resolution.check;
    return {
      id: interaction.id,
      label: interaction.label,
      words: interaction.words,
      on: 'object' in on ? on.object : 'npc' in on ? on.npc : 'room',
      resolution: check
        ? {
            ability: check.ability,
            ...(check.skill ? { skill: check.skill } : {}),
            ...(check.tool ? { tool: check.tool } : {}),
            dc: authoredDc(world, state, interaction)!,
          }
        : 'no-roll',
      done: interactionSucceeded(state, interaction.id),
    };
  });

  const adventure = world.adventure;
  const location = world.locations.get(actor.locationId);
  const context: Retrieved['context'] = {
    adjudicationId: record.id,
    gm: personaOf(profile),
    settings,
    allowedCategories: profile.allowedRulingCategories,
    maxAttitudeSteps: maxAttitudeSteps(settings.rulesLeniency),
    adventure: {
      title: world.adventure.title,
      briefing: world.adventure.gmBriefing ?? world.adventure.summary,
      objectives: world.objectives.map((objective) => ({
        id: objective.id,
        text: objective.text,
        visibility: objective.visibility,
        optional: objective.optional,
        completeWhen: objective.completeWhen,
      })),
      state: adventure.state.map((variable) => ({
        id: variable.id,
        label: variable.label,
        values: variable.values,
        visibility: variable.visibility,
        setBy: variable.setBy,
        ...(variable.transitions ? { transitions: variable.transitions } : {}),
      })),
      endings: adventure.endings.map((ending) => ({ id: ending.id, when: ending.when })),
      progress: {
        objectivesCompleted: [...state.objectivesCompleted],
        state: Object.fromEntries(
          adventure.state.map((variable) => [variable.id, stateValue(world, state, variable.id)!]),
        ),
        endingId: state.endingId,
      },
    },
    actor: {
      ...actorSummary(world, actor),
      keysTo: world.adventure.objects
        .filter((object) => keyHoldersOf(world, state, object.id).includes(actor.entityId))
        .map((object) => object.id),
      carrying: world.adventure.objects
        .filter((object) => state.objects[object.id]?.carriedBy === actor.entityId)
        .map((object) => object.id),
    },
    intent: {
      type: record.intentType,
      text: record.text,
      targetIds: record.targetIds,
      ...(record.clarification ? { clarification: record.clarification } : {}),
    },
    participants: record.participants.map((participant) => {
      const creature = state.creatures[participant.characterId];
      return {
        characterId: participant.characterId,
        name: creature ? creatureName(world, creature) : participant.characterId,
        kind: participant.kind,
        text: participant.text,
      };
    }),
    scene: {
      locationId: actor.locationId,
      locationName: location?.definition.name ?? actor.locationId,
      room: sceneRoom(world, state, actor.entityId),
      creatures,
      objects,
      secrets,
      interactions,
    },
    known: knownThings(world, state, actor.entityId),
    recent: recentConversation(world, state, record.id),
  };
  // Every declared value is in the context, so every one is in the basis (ADR 0024; R4 scopes it).
  const stateBasis = Object.fromEntries(
    adventure.state.map((variable) => [variable.id, state.adventureState[variable.id]?.rev ?? 0]),
  );
  return {
    context,
    basis: {
      entities,
      presence,
      ...(adventure.state.length > 0 ? { state: stateBasis } : {}),
    },
  };
}

/** The actor's room as the party sees it now (narration-safe). */
export function sceneRoom(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
): SceneRoom | null {
  const actor = state.creatures[actorId];
  const regionId = primaryRegionOf(world, state, actorId);
  if (!actor || !regionId) return null;
  const description = describeRoom(
    world,
    state,
    actor.locationId,
    regionId,
    'requested',
    undefined,
    observerOf(world, state, actorId),
  );
  return {
    id: regionId,
    name: regionName(world, actor.locationId, regionId),
    description:
      description?.text ??
      roomOf(world, actor.locationId, regionId)?.description ??
      regionName(world, actor.locationId, regionId),
  };
}

export function adjudicationContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  attempt: number,
  path: ExecutionPath,
): { context: AdjudicationContext; basis: Basis } {
  const { context, basis } = retrieveContext(world, state, record);
  return { context: { ...context, stage: 'adjudication', attempt, path }, basis };
}

export function interpretationContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  attempt: number,
  path: ExecutionPath,
): { context: InterpretationContext; basis: Basis } {
  if (!record.check || !record.roll) throw new Error('Nothing to interpret yet.');
  const { context, basis } = retrieveContext(world, state, record);
  return {
    context: {
      ...context,
      stage: 'interpretation',
      attempt,
      path,
      check: record.check,
      roll: {
        total: record.roll.total,
        success: record.roll.success,
        margin: record.roll.total - record.check.dc,
        kept: record.roll.kept,
        method: record.roll.method,
        initiatedBy: record.roll.initiatedBy,
        ...(record.shownDc !== null ? { shownDc: record.shownDc } : {}),
      },
    },
    basis,
  };
}

/**
 * Whether the adventure's declarations in a ruling context hold nothing the players may not know,
 * so a narration written from that context may be shown (path D, docs/AI_GM_SPEC.md; ADR 0024).
 * Conservative: any GM-only state or objective, any ending (its conditions are undisclosed until
 * one is reached, and the others never are), or a party objective whose condition names something
 * the party has not found (an undiscovered secret, an object it has never seen or a concealed one,
 * an unseen region or creature, a holder other than the party) makes it unsafe, and the narration is then written
 * separately from a narration-safe context.
 */
export function adventureNarrationSafe(world: SessionWorld, state: SessionState): boolean {
  const adventure = world.adventure;
  if (adventure.state.some((variable) => variable.visibility !== 'party')) return false;
  if (world.objectives.some((objective) => objective.visibility !== 'party')) return false;
  if (adventure.endings.length > 0) return false;
  const party = knowledgeOf(state, 'party');
  // The version 1 `objective` names its object to the players by construction (its text is the
  // quest), so that object is public knowledge; every other object counts as found only once the
  // party has seen where it is, or sees or holds it now, as projections show it.
  const disclosed = adventure.objective?.completeWhen.objectId;
  const objectKnown = (objectId: string): boolean => {
    const object = adventure.objects.find((candidate) => candidate.id === objectId);
    if (!object) return false;
    if (objectConcealed(world, state, object)) return false;
    if (objectId === disclosed || isObjectVisibleToParty(world, state, object)) return true;
    const carrier = state.objects[objectId]?.carriedBy;
    return carrier !== null && carrier !== undefined && creatureSeen(carrier);
  };
  function creatureSeen(id: string): boolean {
    const creature = state.creatures[id];
    return (
      creature !== undefined &&
      (creature.faction === 'party' || isCreatureVisibleToParty(world, state, creature))
    );
  }
  return world.objectives.every((objective) =>
    conditionLeaves(objective.completeWhen).every((leaf) => {
      if ('state-is' in leaf || 'objective-done' in leaf) return true; // party-only, checked above
      if ('object-state' in leaf) return objectKnown(leaf['object-state'][0]);
      if ('holds-item' in leaf) {
        const { holder, item } = leaf['holds-item'];
        return holder === 'party' && objectKnown(item.objectId);
      }
      if ('knows-secret' in leaf) return party.discoveredSecrets.includes(leaf['knows-secret']);
      if ('attitude-at-least' in leaf) return creatureSeen(leaf['attitude-at-least'][0]);
      if ('present-in-region' in leaf) {
        const { who, locationId, regionId } = leaf['present-in-region'];
        return (
          (who === 'party' || creatureSeen(who)) &&
          (party.revealedRegions[locationId] ?? []).includes(regionId)
        );
      }
      return false;
    }),
  );
}

/**
 * The adventure part of a context made narration-safe (path C, ADR 0024): party objectives, with
 * their conditions only where every part is already in view, party state by name only, no possible
 * values and no endings; progress limited to what the party can see. Interpretation chooses within the committed bounds, which carry the
 * values it may set, so it needs nothing more.
 */
export function narrationSafeAdventure(
  adventure: AdjudicationContext['adventure'],
  scene: { readonly objects: readonly { readonly id: string }[] },
): AdjudicationContext['adventure'] {
  const objectives = adventure.objectives.filter((objective) => objective.visibility === 'party');
  const state = adventure.state.filter((variable) => variable.visibility === 'party');
  const objectiveIds = new Set(objectives.map((objective) => objective.id));
  const stateIds = new Set(state.map((variable) => variable.id));
  const seen = new Set(scene.objects.map((object) => object.id));
  // A condition stays only if every part names what this context already shows: party state,
  // objects in the scene, party objectives. Anything else may be undiscovered.
  const visible = (condition: Condition): boolean =>
    conditionLeaves(condition).every(
      (leaf) =>
        ('state-is' in leaf && stateIds.has(leaf['state-is'][0])) ||
        ('object-state' in leaf && seen.has(leaf['object-state'][0])) ||
        ('objective-done' in leaf && objectiveIds.has(leaf['objective-done'])),
    );
  return {
    title: adventure.title,
    briefing: '',
    objectives: objectives.map((objective) => ({
      id: objective.id,
      text: objective.text,
      visibility: objective.visibility,
      optional: objective.optional,
      ...(objective.completeWhen && visible(objective.completeWhen)
        ? { completeWhen: objective.completeWhen }
        : {}),
    })),
    state: state.map((variable) => ({
      id: variable.id,
      label: variable.label,
      values: [],
      visibility: variable.visibility,
      setBy: variable.setBy,
    })),
    endings: [],
    progress: {
      objectivesCompleted: adventure.progress.objectivesCompleted.filter((id) =>
        objectiveIds.has(id),
      ),
      state: Object.fromEntries(
        Object.entries(adventure.progress.state).filter(([id]) => stateIds.has(id)),
      ),
      endingId: adventure.progress.endingId,
    },
  };
}

/**
 * Whether a committed check names GM-only declared state (bounds, outcomes or preconditions), or
 * an NPC's topic (ADR 0024, R4): its interpretation then needs what a narration-safe context
 * leaves out (the state, or what the topic says), so it cannot share a call with narration
 * (path C).
 */
export function checkNamesHiddenState(
  check: CheckSpec,
  adventure: AdjudicationContext['adventure'],
): boolean {
  if (
    check.permitted.some((bound) => bound.category === 'tell') ||
    [...check.outcomes.success, ...check.outcomes.failure].some(
      (consequence) => consequence.category === 'tell',
    )
  ) {
    return true;
  }
  const hidden = new Set(
    adventure.state.filter((variable) => variable.visibility !== 'party').map((v) => v.id),
  );
  if (hidden.size === 0) return false;
  return (
    check.permitted.some((bound) => bound.category === 'set-state' && hidden.has(bound.id)) ||
    [...check.outcomes.success, ...check.outcomes.failure].some(
      (consequence) => consequence.category === 'set-state' && hidden.has(consequence.id),
    ) ||
    check.preconditions.some(
      (precondition) => precondition.kind === 'state-is' && hidden.has(precondition.id),
    )
  );
}
