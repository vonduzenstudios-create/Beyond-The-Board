import { ContentIdSchema, PositionSchema, RngStateSchema, RuntimeIdSchema } from '@btb/core';
import {
  OfferRecordSchema,
  RestSchema,
  MasteryWeaponsSchema,
  PreparationSchema,
  FamiliarSchema,
  PendingCastingSchema,
  AdjudicationIdSchema,
  AdjudicationStageSchema,
  AdjudicationStatusSchema,
  BasisSchema,
  CombatSideSchema,
  CombatEffectSchema,
  CombatChoiceSchema,
  CommandSchema,
  EncounterOutcomeSchema,
  EXPENDED_MAX,
  ExpendedResourcesSchema,
  HolderSchema,
  PendingCombatRollSchema,
  QueueIdSchema,
  TranscriptItemSchema,
  type Holder,
} from '@btb/protocol';
import {
  AttitudeSchema,
  SurvivalSchema,
  EquipmentRecordSchema,
  CampaignSettingOverridesSchema,
  CheckSpecSchema,
  DiceRequestSchema,
  IntentTypeSchema,
  AdventureItemRefSchema as ItemRefSchema,
  ObjectStateSchema,
  PreconditionSchema,
  RawDieSchema,
  RollMethodSchema,
  TemporaryEffectSchema,
} from '@btb/rules';
import { FactionSchema } from '@btb/content';
import { z } from 'zod';

/**
 * Authoritative session state: plain, JSON-serializable data. Content (maps, templates, GM
 * profiles) is referenced by id and never copied in, so state stays small and saves stay valid
 * when presentation content changes. Everything here is server-only; clients receive projections.
 */
export const SESSION_STATE_VERSION = 2;

export const PlayerRecordSchema = z.object({
  playerId: RuntimeIdSchema,
  displayName: z.string().min(1),
  isHost: z.boolean(),
  characterIds: z.array(ContentIdSchema),
});
export type PlayerRecord = z.infer<typeof PlayerRecordSchema>;

export const CreatureRecordSchema = z.object({
  entityId: ContentIdSchema,
  templateId: ContentIdSchema,
  faction: FactionSchema,
  locationId: ContentIdSchema,
  position: PositionSchema,
  controlledBy: RuntimeIdSchema.nullable(),
  /** Revision, incremented by every event that changes this creature (ADR 0016 section 5). */
  rev: z.number().int().nonnegative(),
  /** NPCs only. */
  attitude: AttitudeSchema.optional(),
  /** A name given in play (rename-entity), shown instead of the template's. */
  name: z.string().optional(),
  effects: z.array(TemporaryEffectSchema),
  /** What this creature remembers about the party: recorded facts it is a subject of. */
  memory: z.array(z.string()),
  /**
   * NPCs only: the party character this NPC is going with (escort, ADR 0024 R6). Absent when it
   * goes with no one, and in saves from before escort.
   */
  escortedBy: ContentIdSchema.optional(),
  /**
   * Party characters only: what they have spent of their derived limits (C5b, ADR 0032). Absent
   * when nothing is spent, and in saves from before tracking.
   */
  expended: ExpendedResourcesSchema.optional(),
  temporaryHp: z.number().int().positive().max(EXPENDED_MAX).optional(),
  gear: z.array(EquipmentRecordSchema).max(100).optional(),
  searchLocation: ContentIdSchema.optional(),
  survival: SurvivalSchema.optional(),
  aid: z.number().int().positive().optional(),
  mageArmor: z.boolean().optional(),
  familiarOf: ContentIdSchema.optional(),
  sensing: z.boolean().optional(),
  // Keep only the initiative reference until encounter cleanup.
  vanished: z.literal(true).optional(),
  pocket: z
    .object({
      expended: ExpendedResourcesSchema.optional(),
      aid: z.number().optional(),
      mageArmor: z.boolean().optional(),
      prayerReceived: z.boolean().optional(),
    })
    .optional(),
  incenseAcquired: z.number().int().nonnegative().optional(),
  resting: RestSchema.optional(),
  shortRest: z.enum(['resting', 'spending']).optional(),
  hitDiceUsed: z.array(z.number().int().positive()).max(20).optional(),
  exhaustion: z.number().int().min(0).max(6).optional(),
  rested: z.boolean().optional(),
  preparation: PreparationSchema.optional(),
  masteryWeapons: MasteryWeaponsSchema.optional(),
  incenseSpent: z.number().int().nonnegative().optional(),
  familiar: FamiliarSchema.optional(),
  prayerReceived: z.boolean().optional(),
  holyWaterSpent: z.number().int().nonnegative().optional(),
  spentInitiate: z.array(z.string()).optional(),
});
export type CreatureRecord = z.infer<typeof CreatureRecordSchema>;

export const ObjectRecordSchema = z.object({
  /** Server-only memory of exposed contents when the container was closed. */
  seenContents: z.array(ContentIdSchema).optional(),
  id: ContentIdSchema,
  state: ObjectStateSchema,
  rev: z.number().int().nonnegative(),
  /** A portable object carried by this creature; null where it lies (ADR 0023). */
  carriedBy: ContentIdSchema.nullable().default(null),
});
export type ObjectRecord = z.infer<typeof ObjectRecordSchema>;

export const FactRecordSchema = z.object({
  seq: z.number().int().positive(),
  category: z.string(),
  subjectIds: z.array(ContentIdSchema),
  text: z.string(),
});

/** What one holder knows (audit F8). The party record also holds the explored map. */
export const KnowledgeRecordSchema = z.object({
  /** Region ids per location. */
  revealedRegions: z.record(ContentIdSchema, z.array(ContentIdSchema)),
  discoveredSecrets: z.array(ContentIdSchema),
  facts: z.array(FactRecordSchema),
  /**
   * What NPCs told this holder (ADR 0024, R4): the authored text by NPC and topic, kept for good.
   * True or not is never recorded here; content knows.
   */
  /**
   * Handovers this holder saw (ADR 0024, R4): who gave what to whom. Knowledge of events, not an
   * inventory: who holds an item now is always read from objects and keys.
   */
  handovers: z
    .array(
      z.object({
        seq: z.number().int().nonnegative(),
        item: ItemRefSchema,
        from: ContentIdSchema.nullable(),
        to: ContentIdSchema,
      }),
    )
    .default([]),
  told: z
    .array(
      z.object({
        seq: z.number().int().nonnegative(),
        npcId: ContentIdSchema,
        topic: z.string(),
        text: z.string(),
        /** Narrated to the holder's player alone (ADR 0027). */
        private: z.boolean().default(false),
      }),
    )
    .default([]),
  /**
   * Rooms described to this holder (`location/region`), with the states of the objects described
   * then: a room is introduced once, and a return visit reports only what changed.
   */
  describedRooms: z.record(z.string(), z.record(ContentIdSchema, ObjectStateSchema)).default({}),
  /** Which conditional lines held when each room was last described (ADR 0024, R4b). */
  describedLines: z.record(z.string(), z.array(z.number().int().nonnegative())).default({}),
  /**
   * Creatures the table has already dealt with in a narrated turn: their appearance is
   * established, so later narration lets them speak and act without describing them again.
   */
  introduced: z.array(ContentIdSchema).default([]),
});
export type KnowledgeRecord = z.infer<typeof KnowledgeRecordSchema>;

/** `party`, or `character:<id>` for a character's private knowledge. */
export type HolderKey = 'party' | `character:${string}`;

export function holderKey(holder: Holder): HolderKey {
  return holder.kind === 'party' ? 'party' : `character:${holder.characterId}`;
}

export const QueueEntrySchema = z.object({
  queueId: QueueIdSchema,
  playerId: RuntimeIdSchema,
  characterId: ContentIdSchema,
  commandId: RuntimeIdSchema,
  command: CommandSchema,
  enqueuedAt: z.number().int().nonnegative(),
});
export type QueueEntry = z.infer<typeof QueueEntrySchema>;

export const RollRecordSchema = z.object({
  method: RollMethodSchema,
  initiatedBy: z.enum(['player', 'system']),
  tacticalMindDie: z.number().int().min(1).max(10).optional(),
  rawDice: z.array(RawDieSchema),
  kept: z.array(z.number().int()),
  modifierTotal: z.number().int(),
  total: z.number().int(),
  success: z.boolean(),
});
export type RollRecord = z.infer<typeof RollRecordSchema>;

/** One creative action with the GM (ADR 0016 section 5). Server-only. */
export const AdjudicationRecordSchema = z.object({
  id: AdjudicationIdSchema,
  actorId: ContentIdSchema,
  declaredBy: RuntimeIdSchema,
  intentType: IntentTypeSchema,
  combatChoice: CombatChoiceSchema.optional(),
  combatBinding: z
    .object({ encounterId: ContentIdSchema, turnId: z.number().int().positive() })
    .optional(),
  targetIds: z.array(ContentIdSchema),
  text: z.string(),
  locationId: ContentIdSchema,
  status: AdjudicationStatusSchema,
  stage: AdjudicationStageSchema,
  /** 0 until the first attempt of the current stage starts. */
  attempt: z.number().int().nonnegative(),
  basis: BasisSchema.nullable(),
  /** Engine preconditions, plus the narrower ones committed with the check. */
  preconditions: z.array(PreconditionSchema),
  participants: z.array(
    z.object({
      characterId: ContentIdSchema,
      kind: z.enum(['assist', 'cooperate', 'requested']),
      text: z.string(),
      /** For requested participants: whether the GM has ruled on the answer (once only). */
      resolved: z.boolean().default(false),
    }),
  ),
  participation: z
    .object({
      characterIds: z.array(ContentIdSchema),
      prompt: z.string(),
      deadlineAt: z.number().int(),
    })
    .nullable(),
  clarification: z
    .object({
      question: z.string(),
      answer: z.string().optional(),
      /** Picked on the board with the answer (task #86). */
      answerTargetIds: z.array(z.string()).optional(),
    })
    .nullable(),
  check: CheckSpecSchema.nullable(),
  /** The authored interaction the ruling applies (ADR 0024, R3), if any. */
  interactionId: ContentIdSchema.nullable().default(null),
  /** Only the committed resolution supplies a result. Older saves may lack it. */
  interactionResult: z.enum(['success', 'failure']).optional(),
  /**
   * What the committed check is about, as the world stood then (`checkStakes`). Null before a
   * check, and in saves from before it existed.
   */
  stakes: z.array(z.string()).nullable().default(null),
  request: DiceRequestSchema.nullable(),
  /** What the roll prompt showed of the DC, if anything. */
  shownDc: z.number().int().nullable(),
  rollDeadlineAt: z.number().int().nullable(),
  roll: RollRecordSchema.nullable(),
  createdAt: z.number().int().nonnegative(),
  /** Deadline of the current waiting state (start, stage attempt, clarification, interpretation). */
  deadlineAt: z.number().int().nonnegative(),
  /** Overall cap on how long this adjudication may hold attention. */
  capAt: z.number().int().nonnegative(),
  terminal: z.object({ reason: z.string() }).nullable(),
  narrated: z.boolean(),
  /**
   * Characters who alone learned something in this adjudication (ADR 0027). The table may have
   * heard its narration; only they know it in the world.
   */
  confidedTo: z.array(ContentIdSchema).default([]),
});
export type AdjudicationRecord = z.infer<typeof AdjudicationRecordSchema>;

/**
 * How long each waiting state may last, in milliseconds (ADR 0016 section 10). Server
 * configuration, saved with the session so deadlines replay identically. The automatic roll
 * timeout is a campaign setting instead.
 */
export const AdjudicationTimingSchema = z.object({
  /** From declaring (or answering a clarification, or rolling) until the GM starts an attempt. */
  startMs: z.number().int().positive(),
  /** One AI stage attempt. */
  stageMs: z.number().int().positive(),
  clarificationMs: z.number().int().positive(),
  participationMs: z.number().int().positive(),
  /** Hard limit on presentation; pacing normally ends it much sooner. */
  presentationMs: z.number().int().positive(),
  /** Overall cap on one adjudication holding attention, whatever happens inside it. */
  capMs: z.number().int().positive(),
});
export type AdjudicationTiming = z.infer<typeof AdjudicationTimingSchema>;

export const DEFAULT_TIMING: AdjudicationTiming = {
  startMs: 15_000,
  stageMs: 30_000,
  clarificationMs: 180_000,
  participationMs: 60_000,
  presentationMs: 90_000,
  capMs: 15 * 60_000,
};

export const ChronicleEntrySchema = z.object({
  adjudicationId: AdjudicationIdSchema,
  text: z.string(),
  holder: HolderSchema,
  /** Server-only attribution for ordinary dialogue after the action record expires.
   * Older saves have only the narration. Never infer the listener from display names. */
  conversation: z
    .object({ actorId: ContentIdSchema, listenerId: ContentIdSchema, said: z.string() })
    .optional(),
  /** The NarrationDelivered event's sequence number; absent in saves from before it was kept. */
  seq: z.number().int().positive().optional(),
});

/** What the engine itself wrote to the table: actions, rolls and room descriptions. */
export const TranscriptEntrySchema = z.object({
  seq: z.number().int().positive(),
  holder: HolderSchema,
  item: TranscriptItemSchema,
});
export type TranscriptEntry = z.infer<typeof TranscriptEntrySchema>;

/**
 * The fight under way (ADR 0035). Hit Points live on the creatures (`expended`, C5b); whether a
 * combatant is down is always derived from them, so a correction that heals someone brings them
 * back into the fight.
 */
export const EncounterRecordSchema = z.object({
  encounterId: ContentIdSchema,
  name: z.string(),
  locationId: ContentIdSchema,
  /** 0 while Initiative is rolled. */
  round: z.number().int().nonnegative(),
  combatants: z.array(
    z.object({
      creatureId: ContentIdSchema,
      side: CombatSideSchema,
      initiative: z.number().int().nullable(),
      fled: z.boolean(),
      witnessedFlight: z.literal(true).optional(),
    }),
  ),
  /** Initiative order, set once every combatant has rolled. */
  order: z.array(ContentIdSchema),
  turn: z
    .object({
      /** The CombatTurnStarted event's sequence number: unique to this turn of this fight. */
      turnId: z.number().int().positive(),
      creatureId: ContentIdSchema,
      movementLeftFeet: z.number().int().nonnegative(),
      /** Turn began at zero and has not yet received a positive allowance. */
      movementPending: z.boolean().optional(),
      actionUsed: z.boolean(),
      /** Opening weapon of each Attack action with one strike left. Includes Action Surge. */
      extraAttacks: z.array(ContentIdSchema).max(2).optional(),
      moved: z.boolean().optional(),
      surged: z.boolean().optional(),
      aimed: z.boolean().optional(),
      lightWeapon: z.string().optional(),
      differentLightWeapons: z.boolean().optional(),
      lightAttackUsed: z.boolean().optional(),
      sneakUsed: z.array(ContentIdSchema).optional(),
      /** An attack roll by the active creature on this turn, hit or miss. */
      attacked: z.literal(true).optional(),
      savageUsed: z.literal(true).optional(),
      frenzyUsed: z.literal(true).optional(),
      cleaveUsed: z.literal(true).optional(),
      /** Sequence of the latest unspent Remarkable Athlete offer on this turn. */
      criticalMoveId: z.number().int().positive().optional(),
      withdrawId: z.number().int().positive().optional(),
      bonusUsed: z.boolean().optional(),
      slotUsed: z.boolean().optional(),
      disengaged: z.boolean().optional(),
    })
    .nullable(),
  /** The roll waiting for a player, if any. Nothing else happens in the fight until it is made. */
  roll: PendingCombatRollSchema.nullable(),
  effects: z.array(CombatEffectSchema).optional(),
});
export type EncounterRecord = z.infer<typeof EncounterRecordSchema>;

/** Resolve expiry against initiative positions, including slots skipped while down.
 * Use the same boundary before computing movement and when replaying the turn. */
export function effectsAtTurn(encounter: EncounterRecord, id: string, round: number) {
  const order = encounter.order;
  const next = order.indexOf(id);
  const previous = encounter.turn ? order.indexOf(encounter.turn.creatureId) : -1;
  return encounter.effects?.filter((effect) => {
    // SRD p. 162. Shocking Grasp expires at the target's next
    // initiative position, even if it passes in the current round.
    const source = order.indexOf(
      effect.kind === 'shocking-grasp' ? effect.targetId : effect.creatureId,
    );
    if (source < 0) return false;
    if (
      ['shield-auto', 'uncanny-auto', 'grapple', 'prone', 'hidden'].includes(effect.kind) ||
      (effect.source !== 'ray-of-sickness' &&
        !effect.duration &&
        ['blinded', 'deafened', 'paralyzed', 'poisoned', 'restrained'].includes(effect.kind))
    )
      return true;
    // Rage remains active through the end of the next turn. Its first
    // round never moves, so renewal cannot reset the ten-minute cap.
    if (
      effect.kind === 'rage' &&
      encounter.turn?.creatureId === effect.creatureId &&
      encounter.round > (effect.value ?? effect.round)
    )
      return false;
    if (effect.kind === 'aim') return false;
    if (
      effect.kind === 'reaction' ||
      effect.kind === 'shocking-grasp' ||
      effect.kind === 'shield' ||
      effect.kind === 'command' ||
      effect.kind === 'sap' ||
      effect.kind === 'slow'
    ) {
      // Unlike an action, a reaction may have been spent before its owner's
      // turn in this very round. Refresh as soon as that position passes.
      const passed =
        round === encounter.round
          ? previous < source && source <= next
          : source > previous || source <= next;
      return !passed;
    }
    if (effect.duration)
      return (
        round < effect.round + effect.duration ||
        (round === effect.round + effect.duration && next < source)
      );
    if (round === effect.round) return true;
    if (round !== effect.round + 1) return false;
    // Guiding Bolt lasts through that turn. Other effects end at its start.
    return effect.kind === 'guiding-bolt' ||
      effect.kind === 'vex' ||
      effect.source === 'ray-of-sickness'
      ? next <= source
      : next < source;
  });
}

/** Terminal adjudication records kept after presentation ends; older ones are pruned. */
export const TERMINAL_RECORDS_KEPT = 16;
/** Narration entries kept in state for views; the event log keeps all of them. */
export const CHRONICLE_KEPT = 40;
/** Transcript entries kept in state for views (and reconnects); the event log keeps all. */
export const TRANSCRIPT_KEPT = 80;
/** Facts an NPC remembers about the party; the oldest are forgotten first. */
export const MEMORY_KEPT = 12;

export const SessionStateSchema = z.object({
  schemaVersion: z.literal(SESSION_STATE_VERSION),
  sessionId: RuntimeIdSchema,
  adventureId: ContentIdSchema,
  /** Sequence number of the last committed event. */
  casting: PendingCastingSchema.optional(),
  lastSeq: z.number().int().nonnegative(),
  gameMasterId: ContentIdSchema.nullable(),
  /** No GM work or timed roll can start while the host has paused. */
  pausedByHost: z.literal(true).optional(),
  /** Last publicly recorded pause or resume, independent of private deliveries. */
  pauseRevision: z.number().int().positive().optional(),
  campaignOverrides: CampaignSettingOverridesSchema,
  players: z.record(RuntimeIdSchema, PlayerRecordSchema),
  creatures: z.record(ContentIdSchema, CreatureRecordSchema),
  /**
   * NPCs that have left the scene for good (R8 engine fixes), as they were when they went: off the
   * board and out of every view and context, kept only so what they carried and the keys they held
   * stay accounted for. Absent in saves from before departures.
   */
  departed: z.record(ContentIdSchema, CreatureRecordSchema).optional(),
  objects: z.record(ContentIdSchema, ObjectRecordSchema),
  /**
   * Who carries a key to each lockable object, by object id (ADR 0023). Server-only. Absent in
   * saves from before custody was tracked: the adventure's key holders then.
   */
  keys: z.record(ContentIdSchema, z.array(ContentIdSchema)).optional(),
  /**
   * Saves from before several objectives (ADR 0024) only: whether the single objective was
   * complete. Restoring moves it into `objectivesCompleted`; nothing else reads or writes it.
   */
  objectiveComplete: z.boolean().optional(),
  /** Objectives recorded complete, in the order they completed; never undone (ADR 0024). */
  objectivesCompleted: z.array(ContentIdSchema).default([]),
  /**
   * The adventure's declared state (ADR 0024): value and revision per declared id. Server-only;
   * projections carry only values the adventure marks `party`. Missing ids take their initial
   * value on restore.
   */
  adventureState: z
    .record(
      ContentIdSchema,
      z.object({ value: ContentIdSchema, rev: z.number().int().nonnegative() }),
    )
    .default({}),
  /** The authored ending reached, recorded once (ADR 0024). */
  endingId: ContentIdSchema.nullable().default(null),
  /**
   * Authored interactions that have succeeded, in order (ADR 0024, R3). Server-only. A success
   * stays accomplished: its check is never rolled again.
   */
  interactionsSucceeded: z.array(ContentIdSchema).default([]),
  offers: z.array(OfferRecordSchema).optional(),
  /** Knowledge per holder: `party` and `character:<id>` (audit F8). */
  knowledge: z.record(z.string(), KnowledgeRecordSchema),
  /** Location splits already applied to this snapshot. Overlapping coordinates are now unambiguous. */
  separatedMaps: z.array(ContentIdSchema).optional(),
  /** Presence revision per `locationId/regionId`, bumped when a creature enters or leaves. */
  presence: z.record(z.string(), z.number().int().nonnegative()),
  /** Who has the GM's attention; null in free exploration (ADR 0016 section 2). */
  attention: z
    .object({
      adjudicationId: AdjudicationIdSchema,
      actorId: ContentIdSchema,
      phase: z.enum(['adjudicating', 'presenting']),
      presentationDeadlineAt: z.number().int().nullable(),
    })
    .nullable(),
  actionQueue: z.array(QueueEntrySchema),
  /** Keyed by adjudication id. */
  adjudications: z.record(z.string(), AdjudicationRecordSchema),
  /** Highest adjudication id whose record was pruned; anything at or below it is over. */
  adjudicationWatermark: z.number().int().nonnegative(),
  chronicle: z.array(ChronicleEntrySchema),
  /** Server-only form of address, independent of the rolling transcript and sheet name. */
  introductions: z
    .array(
      z.object({
        actorId: ContentIdSchema,
        listenerId: ContentIdSchema,
        name: z.string().min(1),
      }),
    )
    .optional(),
  /** Saves from before the transcript existed start with an empty one. */
  transcript: z.array(TranscriptEntrySchema).default([]),
  timing: AdjudicationTimingSchema,
  /** The fight under way (ADR 0035). Absent in saves from before combat. */
  encounter: EncounterRecordSchema.nullable().default(null),
  /** Encounters that have ended, in order; an ended encounter never starts again. */
  encountersEnded: z
    .array(z.object({ encounterId: ContentIdSchema, outcome: EncounterOutcomeSchema }))
    .default([]),
  /**
   * Server-only. Foes that fled each encounter, kept across a fight that ended unfinished so the
   * encounter's outcome counts every authored foe (ADR 0035). Absent in older saves.
   */
  encountersFled: z.record(ContentIdSchema, z.array(ContentIdSchema)).default({}),
  /** Server-only. Never projected to any client. */
  rng: RngStateSchema,
});
export type SessionState = z.infer<typeof SessionStateSchema>;

export function emptyKnowledge(): KnowledgeRecord {
  return {
    revealedRegions: {},
    discoveredSecrets: [],
    facts: [],
    told: [],
    handovers: [],
    describedRooms: {},
    describedLines: {},
    introduced: [],
  };
}

export function knowledgeOf(state: SessionState, key: HolderKey): KnowledgeRecord {
  return state.knowledge[key] ?? emptyKnowledge();
}

/** The adjudication holding attention, if any. */
export function activeAdjudication(state: SessionState): AdjudicationRecord | undefined {
  return state.attention ? state.adjudications[String(state.attention.adjudicationId)] : undefined;
}

export function presenceKey(locationId: string, regionId: string): string {
  return `${locationId}/${regionId}`;
}
