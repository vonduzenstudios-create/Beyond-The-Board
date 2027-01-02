import { OfferRecordSchema } from './offers';
import { MasteryWeaponsSchema, PreparationSchema, CastingSchema, FamiliarSchema } from './extended';
import { ExpendedResourcesSchema } from './shared';
import { ContentIdSchema, PositionSchema, RngStateSchema, RuntimeIdSchema } from '@btb/core';
import {
  AbilitySchema,
  SurvivalSchema,
  EquipmentRecordSchema,
  AttitudeSchema,
  CampaignSettingOverridesSchema,
  CheckSpecSchema,
  ConsequenceSchema,
  DamageTypeSchema,
  DiceRequestSchema,
  AdventureItemRefSchema as ItemRefSchema,
  IntentTypeSchema,
  ObjectStateSchema,
  PreconditionSchema,
  RawDieSchema,
  RollMethodSchema,
  SkillSchema,
  ToolSchema,
  TemporaryEffectSchema,
} from '@btb/rules';
import { z } from 'zod';
import {
  AdjudicationIdSchema,
  AdjudicationStageSchema,
  AdjudicationStatusSchema,
  BasisSchema,
  HolderSchema,
  QueueIdSchema,
} from './adjudication';
import {
  CombatDiceSchema,
  CombatEffectSchema,
  CombatChoiceSchema,
  CombatSideSchema,
  EncounterOutcomeSchema,
  PendingCombatRollSchema,
} from './combat';
import { CommandSchema, RejectionSchema } from './commands';
import { EXPENDED_MAX, GridCellSchema, ResourceRefSchema } from './shared';

/**
 * Events are facts the session has committed. Clients receive only the events their player may
 * know about, already filtered by the host; the renderer animates them and never decides outcomes.
 */
const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({
    seq: z.number().int().positive(),
    type: z.literal(type),
    payload,
    /**
     * The command that caused it. Command ids are scoped to their issuer, so clients only receive
     * it on events caused by their own commands.
     */
    causedBy: RuntimeIdSchema.optional(),
    /** Projection only. The recipient may watch this other player's public virtual roll. */
    watchableRoll: z.literal(true).optional(),
  });

export const GameMasterSelectedEventSchema = event(
  'GameMasterSelected',
  z.object({ gameMasterId: ContentIdSchema, previousGameMasterId: ContentIdSchema.nullable() }),
);

/**
 * A party slot is now played as another eligible character (slice S3). Same entity, same place;
 * anything tracked for the previous character is cleared.
 */
export const CharacterChosenEventSchema = event(
  'CharacterChosen',
  z.object({
    characterId: ContentIdSchema,
    templateId: ContentIdSchema,
    previousTemplateId: ContentIdSchema,
  }),
);

export const SessionPauseChangedEventSchema = event(
  'SessionPauseChanged',
  z.object({ paused: z.boolean() }),
);

export const CampaignSettingsChangedEventSchema = event(
  'CampaignSettingsChanged',
  z.object({ overrides: CampaignSettingOverridesSchema }),
);

export const CreatureMovedEventSchema = event(
  'CreatureMoved',
  z.object({
    entityId: ContentIdSchema,
    locationId: ContentIdSchema,
    /** Only when arriving by a connection from a different map. */
    fromLocationId: ContentIdSchema.optional(),
    from: PositionSchema,
    to: PositionSchema,
    /** Anchor cells passed through, ending at the destination, for presentation. */
    path: z.array(GridCellSchema),
    distanceFeet: z.number().nonnegative(),
    /** The cost counts against the shift only. Ordinary movement is preserved. */
    tacticalShift: z.literal(true).optional(),
    athleteMove: z.literal(true).optional(),
    withdrawMove: z.literal(true).optional(),
    /** Regions occupied before and after, for presence revisions. */
    fromRegions: z.array(ContentIdSchema).default([]),
    toRegions: z.array(ContentIdSchema).default([]),
  }),
);

export const RegionsRevealedEventSchema = event(
  'RegionsRevealed',
  z.object({
    locationId: ContentIdSchema,
    regionIds: z.array(ContentIdSchema).min(1),
    holder: HolderSchema.default({ kind: 'party' }),
  }),
);

// Adjudication (ADR 0016). Host times are milliseconds since the epoch, stamped by the host.

const HostTime = z.number().int().nonnegative();

export const IntentDeclaredEventSchema = event(
  'IntentDeclared',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    declaredBy: RuntimeIdSchema,
    combatChoice: CombatChoiceSchema.optional(),
    intentType: IntentTypeSchema,
    targetIds: z.array(ContentIdSchema),
    text: z.string(),
    locationId: ContentIdSchema,
    createdAt: HostTime,
    /** Overall cap on how long this adjudication may hold the GM's attention. */
    capAt: HostTime,
    /** Deadline for the GM to start working on it. */
    deadlineAt: HostTime,
  }),
);

/** Server-only: an AI attempt began, with the revisions it read. */
export const AdjudicationAttemptStartedEventSchema = event(
  'AdjudicationAttemptStarted',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    stage: AdjudicationStageSchema,
    attempt: z.number().int().positive(),
    basis: BasisSchema,
    deadlineAt: HostTime,
  }),
);

export const ClarificationRequestedEventSchema = event(
  'ClarificationRequested',
  z.object({ adjudicationId: AdjudicationIdSchema, question: z.string(), deadlineAt: HostTime }),
);

export const ClarificationAnsweredEventSchema = event(
  'ClarificationAnswered',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    text: z.string(),
    deadlineAt: HostTime,
    /** What the player picked on the board with the answer (task #86). */
    targetIds: z.array(ContentIdSchema).max(3).optional(),
  }),
);

export const ParticipantJoinedEventSchema = event(
  'ParticipantJoined',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    characterId: ContentIdSchema,
    kind: z.enum(['assist', 'cooperate', 'requested']),
    text: z.string(),
  }),
);

/** The GM has ruled on a requested participant's answer; a participant is ruled on once. */
export const ParticipationResolvedEventSchema = event(
  'ParticipationResolved',
  z.object({ adjudicationId: AdjudicationIdSchema, characterId: ContentIdSchema }),
);

export const ParticipationRequestedEventSchema = event(
  'ParticipationRequested',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    characterIds: z.array(ContentIdSchema),
    prompt: z.string(),
    deadlineAt: HostTime,
  }),
);

/** Server-only: the full committed check, its bounds, default outcomes and preconditions. */
export const CheckCommittedEventSchema = event(
  'CheckCommitted',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    check: CheckSpecSchema,
    preconditions: z.array(PreconditionSchema),
    request: DiceRequestSchema,
    rollDeadlineAt: HostTime.nullable(),
    /** The authored interaction the check is (ADR 0024, R3). */
    interactionId: ContentIdSchema.optional(),
    /**
     * What the check is about as the world stood when it was committed (ADR 0023, repeated
     * checks). Absent in journals written before it existed.
     */
    stakes: z.array(z.string()).optional(),
  }),
);

/** The roll prompt, for everyone at the table. The DC is included only when it may be shown. */
export const RollRequestedEventSchema = event(
  'RollRequested',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    ability: AbilitySchema,
    skill: SkillSchema.optional(),
    tool: ToolSchema.optional(),
    dc: z.number().int().optional(),
    request: DiceRequestSchema,
    rollDeadlineAt: HostTime.nullable(),
  }),
);

export const CheckRolledEventSchema = event(
  'CheckRolled',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    method: RollMethodSchema,
    /** Who made the roll happen: the player, or the system on timeout, disconnect or cancel. */
    initiatedBy: z.enum(['player', 'system']),
    systemReason: z.enum(['timeout', 'disconnect', 'cancelled']).optional(),
    tacticalMindDie: z.number().int().min(1).max(10).optional(),
    rawDice: z.array(RawDieSchema),
    kept: z.array(z.number().int()),
    modifierTotal: z.number().int(),
    total: z.number().int(),
    dc: z.number().int().optional(),
    success: z.boolean(),
    /** When interpretation must have started. */
    deadlineAt: HostTime,
  }),
);

/** Server-only: the session's random state after a draw. Never sent to any client. */
export const RngAdvancedEventSchema = event('RngAdvanced', z.object({ state: RngStateSchema }));

export const NpcAttitudeChangedEventSchema = event(
  'NpcAttitudeChanged',
  z.object({ entityId: ContentIdSchema, from: AttitudeSchema, to: AttitudeSchema }),
);

export const SecretDiscoveredEventSchema = event(
  'SecretDiscovered',
  z.object({
    secretId: ContentIdSchema,
    name: z.string(),
    clue: z.string(),
    locationId: ContentIdSchema,
    holder: HolderSchema,
    /** Narrated to the holder's player alone (ADR 0027); otherwise the table hears it. */
    private: z.boolean().default(false),
  }),
);

export const ObjectStateChangedEventSchema = event(
  'ObjectStateChanged',
  z.object({
    objectId: ContentIdSchema,
    locationId: ContentIdSchema,
    from: ObjectStateSchema,
    to: ObjectStateSchema,
  }),
);

export const TemporaryEffectChangedEventSchema = event(
  'TemporaryEffectChanged',
  z.object({ entityId: ContentIdSchema, effect: TemporaryEffectSchema, applied: z.boolean() }),
);

export const EntityRenamedEventSchema = event(
  'EntityRenamed',
  z.object({ entityId: ContentIdSchema, name: z.string() }),
);

export const FactRecordedEventSchema = event(
  'FactRecorded',
  z.object({
    category: z.string(),
    subjectIds: z.array(ContentIdSchema),
    text: z.string(),
    holder: HolderSchema,
    /** Narrated to the holder's player alone (ADR 0027); otherwise the table hears it. */
    private: z.boolean().default(false),
    /**
     * NPC subjects who remember it: those who could perceive the action (ADR 0023). Absent in
     * events from before it was recorded: then every NPC subject remembers it.
     */
    rememberedBy: z.array(ContentIdSchema).optional(),
  }),
);

/** A portable object or a key changed hands (ADR 0023). `from` null: picked up from where it lay. */
export const ItemTransferredEventSchema = event(
  'ItemTransferred',
  z.object({
    item: ItemRefSchema,
    from: ContentIdSchema.nullable(),
    to: ContentIdSchema,
  }),
);

/**
 * One of the adventure's objectives became true. Recorded once; it stays complete (ADR 0023,
 * ADR 0024). Only party-visible objectives reach clients.
 */
export const ObjectiveCompletedEventSchema = event(
  'ObjectiveCompleted',
  z.object({
    /** Absent in events from before several objectives (ADR 0024): the single `objective`. */
    objectiveId: ContentIdSchema.optional(),
    text: z.string(),
  }),
);

/**
 * A declared state value of the adventure changed (ADR 0024). Values the adventure marks `gm`
 * are server-only events.
 */
export const AdventureStateChangedEventSchema = event(
  'AdventureStateChanged',
  z.object({ id: ContentIdSchema, from: ContentIdSchema, to: ContentIdSchema }),
);

/** The first authored ending whose condition holds; recorded once, and play goes on (ADR 0024). */
export const EndingReachedEventSchema = event(
  'EndingReached',
  z.object({ endingId: ContentIdSchema, text: z.string() }),
);

/**
 * Server-only: an authored interaction resolved, and with which result (ADR 0024, R3). A success
 * is recorded once and stays accomplished.
 */
export const InteractionResolvedEventSchema = event(
  'InteractionResolved',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    interactionId: ContentIdSchema,
    offer: OfferRecordSchema.optional(),
    result: z.enum(['success', 'failure']),
  }),
);

/**
 * An NPC told what they know or believe on an authored topic (ADR 0024, R4). `text` is the
 * authored text, never the GM's; the holder keeps it. Whether it is true stays on the server.
 */
export const TopicToldEventSchema = event(
  'TopicTold',
  z.object({
    npcId: ContentIdSchema,
    topic: z.string(),
    text: z.string(),
    holder: HolderSchema,
    /** Narrated to the holder's player alone (ADR 0027); otherwise the table hears it. */
    private: z.boolean().default(false),
  }),
);

/**
 * Escort (ADR 0024 §2, R6): a willing NPC goes with a party character, its leader, and the session
 * walks it after the leader whenever the leader changes room. Party events: everyone at the table
 * sees who is following whom.
 */
export const EscortStartedEventSchema = event(
  'EscortStarted',
  z.object({ npcId: ContentIdSchema, leaderId: ContentIdSchema }),
);

/**
 * The escort is over and the NPC stays where it is: released by a ruling or an authored outcome,
 * or because it can no longer go along (no longer willing, restrained, knocked out), or because
 * the adventure reached its ending.
 */
export const EscortEndedEventSchema = event(
  'EscortEnded',
  z.object({
    npcId: ContentIdSchema,
    leaderId: ContentIdSchema,
    reason: z.enum([
      'released',
      'unwilling',
      'restrained',
      'unconscious',
      'adventure-ended',
      'departed',
    ]),
  }),
);

/**
 * The leader changed room within the escorted NPC's hearing, but the NPC could not follow: no way
 * the party knows and can use leads to free space by the leader. The escort goes on; the NPC stays
 * where it is until the leader next changes room within its hearing and a way is open.
 */
export const EscortLeftBehindEventSchema = event(
  'EscortLeftBehind',
  z.object({ npcId: ContentIdSchema, leaderId: ContentIdSchema }),
);

/**
 * An NPC has left the scene for good (R8 engine fixes): the adventure's `departsWhen` for it holds.
 * It is taken off the board with whatever it carries and is out of every view, context and action
 * from now on. A party event: the table sees whoever was in view go.
 */
export const NpcDepartedEventSchema = event(
  'NpcDeparted',
  z.object({ npcId: ContentIdSchema, locationId: ContentIdSchema }),
);

/** Server-only: a consequence that could not be applied, and why. */
export const ConsequenceNotAppliedEventSchema = event(
  'ConsequenceNotApplied',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    consequence: ConsequenceSchema,
    reason: z.string(),
  }),
);

export const AdjudicationEndedEventSchema = event(
  'AdjudicationEnded',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    status: AdjudicationStatusSchema,
    /** Why: resolved, no-roll, declined, default-outcome, stale, timed-out, cancelled. */
    reason: z.enum([
      'resolved',
      'no-roll',
      'committed-outcome',
      'declined',
      'default-outcome',
      'stale',
      'timed-out',
      'cancelled',
    ]),
    /** A recipient-safe line for the table; never names facts the party does not know. */
    notice: z.string(),
    /** Entities that changed since the answer's basis, so narration uses current state. */
    changedSinceBasis: z.array(ContentIdSchema),
    presentationDeadlineAt: HostTime,
  }),
);

/**
 * The engine describes a room from authored text and what is true now: on first entry, on return
 * when something there changed, or when a player asks. No model call, no roll.
 */
export const RoomDescribedEventSchema = event(
  'RoomDescribed',
  z.object({
    locationId: ContentIdSchema,
    regionId: ContentIdSchema,
    regionName: z.string(),
    mode: z.enum(['first', 'changed', 'requested']),
    spoken: z.string().optional(),
    text: z.string(),
    /** States of the objects described, so a return visit reports only what changed. */
    objects: z.record(ContentIdSchema, ObjectStateSchema),
    /** Which conditional room lines held (ADR 0024, R4b); absent in events from before them. */
    lines: z.array(z.number().int().nonnegative()).default([]),
    holder: HolderSchema,
  }),
);

export const NarrationDeliveredEventSchema = event(
  'NarrationDelivered',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    text: z.string(),
    holder: HolderSchema,
    // Internal, for deterministic replay of addressed introductions.
    listenerName: z.string().optional(),
  }),
);

export const PresentationEndedEventSchema = event(
  'PresentationEnded',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    reason: z.enum(['complete', 'skipped', 'expired']),
  }),
);

/**
 * A player corrected what their character has spent (C5b, ADR 0032). `maximum` is the derived
 * limit when it was made, for the table's record; the state keeps only what is spent.
 */
export const CharacterResourceCorrectedEventSchema = event(
  'CharacterResourceCorrected',
  z.object({
    characterId: ContentIdSchema,
    resource: ResourceRefSchema,
    /** How the table names it: "Hit Points", "Level 2 spell slots", "Second Wind". */
    label: z.string().min(1).max(80),
    from: z.number().int().min(0).max(EXPENDED_MAX),
    to: z.number().int().min(0).max(EXPENDED_MAX),
    maximum: z.number().int().min(0).max(EXPENDED_MAX),
  }),
);

// The shared action queue (ADR 0016 section 3).

/** The command is server data; clients other than the issuer receive only who is waiting. */
export const ActionQueuedEventSchema = event(
  'ActionQueued',
  z.object({
    queueId: QueueIdSchema,
    characterId: ContentIdSchema,
    playerId: RuntimeIdSchema,
    enqueuedAt: HostTime,
    command: CommandSchema.optional(),
  }),
);

export const QueuedActionCancelledEventSchema = event(
  'QueuedActionCancelled',
  z.object({
    queueId: QueueIdSchema,
    characterId: ContentIdSchema,
    reason: z.enum(['cancelled', 'replaced', 'disconnected']),
  }),
);

export const QueuedActionReleasedEventSchema = event(
  'QueuedActionReleased',
  z.object({
    queueId: QueueIdSchema,
    characterId: ContentIdSchema,
    /** Present when revalidation rejected it; only its issuer receives the reason. */
    rejection: RejectionSchema.optional(),
  }),
);

// Combat (ADR 0035).

export const EncounterStartedEventSchema = event(
  'EncounterStarted',
  z.object({
    encounterId: ContentIdSchema,
    name: z.string(),
    locationId: ContentIdSchema,
    combatants: z.array(z.object({ creatureId: ContentIdSchema, side: CombatSideSchema })).min(2),
    /** The character whose aggression started it; absent when the GM called for Initiative. */
    startedBy: ContentIdSchema.optional(),
  }),
);

/** The session assigns the cost of each part of an Attack action at declaration.
 * Shove and grapple pay the same cost without a pending attack roll. */
const AttackActionSchema = z.object({
  actionUsed: z.boolean(),
  extraAttacks: z.array(ContentIdSchema).max(2),
});

/** A roll waits for a player (Initiative, attack or damage); `rollId` is this event's seq. */
export const CombatRollRequestedEventSchema = event(
  'CombatRollRequested',
  PendingCombatRollSchema.omit({ rollId: true }).extend({
    encounterId: ContentIdSchema,
    attackAction: AttackActionSchema.optional(),
  }),
);

export const InitiativeRolledEventSchema = event(
  'InitiativeRolled',
  CombatDiceSchema.extend({ encounterId: ContentIdSchema, creatureId: ContentIdSchema }),
);

/** Highest Initiative first; ties by Dexterity score, then the party, then id (ADR 0035). */
export const InitiativeOrderSetEventSchema = event(
  'InitiativeOrderSet',
  z.object({ encounterId: ContentIdSchema, order: z.array(ContentIdSchema).min(2) }),
);

/**
 * Set on a combat event that involves a foe the party cannot see at the time: the event is
 * server-only and adds nothing to the table's transcript (ADR 0035).
 */
const UnseenSchema = z.literal(true).optional();

export const CombatTurnStartedEventSchema = event(
  'CombatTurnStarted',
  z.object({
    encounterId: ContentIdSchema,
    creatureId: ContentIdSchema,
    round: z.number().int().positive(),
    movementFeet: z.number().int().nonnegative(),
  }),
);

export const AmmunitionSpentEventSchema = event(
  'AmmunitionSpent',
  z.object({
    characterId: ContentIdSchema,
    locationId: ContentIdSchema,
    gear: z.array(EquipmentRecordSchema).max(100),
  }),
);
export const EquipmentChangedEventSchema = event(
  'EquipmentChanged',
  z.object({
    characterId: ContentIdSchema,
    gear: z.array(EquipmentRecordSchema).max(100),
    endsSpell: z.boolean(),
    searched: z.literal(true).optional(),
    label: z.string().min(1),
  }),
);
export const LayOnHandsUsedEventSchema = event(
  'LayOnHandsUsed',
  z.object({
    characterId: ContentIdSchema,
    targetId: ContentIdSchema,
    points: z.number().int().positive(),
  }),
);
export const SurvivalResolvedEventSchema = event(
  'SurvivalResolved',
  z.object({
    characterId: ContentIdSchema,
    result: z.union([SurvivalSchema, z.literal('recover')]),
    /** Only the d20 test. Recovery time is a separate result. */
    roll: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('death-save'), dice: CombatDiceSchema }),
        z.object({
          kind: z.literal('medicine'),
          rescuerId: ContentIdSchema,
          dice: CombatDiceSchema,
        }),
      ])
      .optional(),
    label: z.string().min(1),
  }),
);
export const RecoveryChangedEventSchema = event(
  'RecoveryChanged',
  z.object({
    characterId: ContentIdSchema,
    label: z.string(),
    action: z.enum([
      'begin',
      'finish',
      'cancel',
      'spend',
      'done',
      'exhaustion',
      'arcane',
      'cunning',
      'restore-sorcery',
      'font-of-inspiration',
      'font-of-magic',
    ]),
    die: z.number().int().positive().optional(),
    roll: z.number().int().positive().optional(),
    /** A spent Hit Die before the minimum and missing HP limit. */
    dice: CombatDiceSchema.optional(),
    expended: ExpendedResourcesSchema.optional(),
    level: z.number().int().min(0).max(6).optional(),
    preparation: PreparationSchema.optional(),
  }),
);
export const RestChangedEventSchema = event(
  'RestChanged',
  z.object({
    characterId: ContentIdSchema,
    action: z.enum(['begin', 'finish', 'cancel', 'extend']),
    hours: z.number().int().positive(),
    label: z.string(),
    restedHour: z.boolean().optional(),
    preparation: PreparationSchema.optional(),
    masteryWeapons: MasteryWeaponsSchema.optional(),
    expended: ExpendedResourcesSchema.optional(),
  }),
);
export const CompanionChangedEventSchema = event(
  'CompanionChanged',
  z.object({
    characterId: ContentIdSchema,
    action: z.enum(['incense', 'dismiss', 'appear', 'senses', 'release-senses']),
    label: z.string(),
    entityId: ContentIdSchema.optional(),
    position: PositionSchema.optional(),
  }),
);
export const CastingStartedEventSchema = event('CastingStarted', CastingSchema);
export const CastingEndedEventSchema = event(
  'CastingEnded',
  z.object({
    characterId: ContentIdSchema,
    label: z.string(),
    recoveries: z
      .array(z.object({ targetId: ContentIdSchema, expended: ExpendedResourcesSchema }))
      .optional(),
    slot: z.number().int().positive().optional(),
    initiateSource: z.string().optional(),
    familiar: FamiliarSchema.optional(),
  }),
);
export const CombatActionTakenEventSchema = event(
  'CombatActionTaken',
  z.object({
    encounterId: ContentIdSchema,
    creatureId: ContentIdSchema,
    /** Visibility at commit time, including for replay of the party log. */
    unseen: UnseenSchema,
    targetId: ContentIdSchema.optional(),
    label: z.string(),
    cost: z.enum(['action', 'bonus', 'reaction', 'free']),
    offerCriticalMove: z.literal(true).optional(),
    offerWithdraw: z.literal(true).optional(),
    /** Replace a lower temporary HP balance without healing (SRD p. 76). */
    blessingHp: z.number().int().positive().max(EXPENDED_MAX).optional(),
    attackAction: AttackActionSchema.optional(),
    effects: z.array(CombatEffectSchema).optional(),
    remove: z.array(CombatEffectSchema.shape.kind).optional(),
    breakConcentration: z.boolean().optional(),
    casting: z.boolean().optional(),
    aid: z.number().int().optional(),
    use: z
      .enum(['second-wind', 'action-surge', 'channel-divinity', 'rage', 'innate-sorcery'])
      .optional(),
    /** Total pool cost, including any points used to end Poisoned. */
    handsSpent: z.number().int().positive().max(100).optional(),
    /** Fixed healing by a feature. Does not create a dice result. */
    restoredHP: z.number().int().positive().optional(),
    mageArmor: z.boolean().optional(),
    consumeHolyWater: z.boolean().optional(),
    initiateSource: z.string().optional(),
    escaped: z.boolean().optional(),
    saveSource: ContentIdSchema.optional(),
    /** Immediate combat saves and checks only when dice were rolled. */
    roll: z.object({ kind: z.enum(['save', 'check']), dice: CombatDiceSchema }).optional(),
    cure: z.enum(['blinded', 'deafened', 'paralyzed', 'poisoned', 'restrained']).optional(),
    slot: z.number().int().positive().optional(),
    movementFeet: z.number().int().optional(),
    disengaged: z.boolean().optional(),
    effect: CombatEffectSchema.optional(),
  }),
);
export const CombatHealingEventSchema = event(
  'CombatHealing',
  CombatDiceSchema.extend({
    encounterId: ContentIdSchema,
    creatureId: ContentIdSchema,
    targetId: ContentIdSchema,
    amount: z.number().int().nonnegative(),
    hitPointsLost: z.number().int().nonnegative(),
  }),
);
export const CombatDashedEventSchema = event(
  'CombatDashed',
  z.object({
    encounterId: ContentIdSchema,
    creatureId: ContentIdSchema,
    movementFeet: z.number().int().nonnegative(),
  }),
);

export const AttackRolledEventSchema = event(
  'AttackRolled',
  CombatDiceSchema.extend({
    encounterId: ContentIdSchema,
    attackerId: ContentIdSchema,
    targetId: ContentIdSchema,
    attackId: ContentIdSchema,
    attackName: z.string(),
    bonusAttack: z.boolean().optional(),
    sneakDice: z.number().int().positive().optional(),
    /** Frenzy d6s on this hit, including dice added for a Critical Hit. */
    frenzyDice: z.number().int().positive().optional(),
    lightWeapon: z.boolean().optional(),
    reaction: z.boolean().optional(),
    effect: CombatEffectSchema.optional(),
    modifiers: z.array(z.object({ label: z.string(), value: z.number().int() })),
    edge: z.enum(['advantage', 'disadvantage', 'none']),
    /** Only when the target fights on the party's side; a foe's Armor Class stays unknown. */
    armorClass: z.number().int().optional(),
    halfCover: z.literal(true).optional(),
    threeQuartersCover: z.literal(true).optional(),
    /** Mirror Image d6 faces and resulting count. The attack's own dice
     * and success against the intended creature remain separate. */
    mirrorImage: z
      .object({
        faces: z.array(z.number().int().min(1).max(6)).min(1).max(3),
        remaining: z.number().int().min(0).max(3),
      })
      .optional(),
    /** This hit applied Sap. Older attack records do not acquire it on replay. */
    sap: z.literal(true).optional(),
    hit: z.boolean(),
    critical: z.boolean(),
    unseen: UnseenSchema,
  }),
);

/**
 * Damage taken. `hitPointsLost` is the target's total afterwards and `maximum` its maximum: both
 * reach players only for the party's side; a foe's are kept on the server (ADR 0035). A stat
 * block's average damage has no dice.
 */
export const DamageDealtEventSchema = event(
  'DamageDealt',
  z.object({
    encounterId: ContentIdSchema,
    attackerId: ContentIdSchema,
    targetId: ContentIdSchema,
    attackName: z.string(),
    amount: z.number().int().nonnegative(),
    damageType: DamageTypeSchema,
    absorbed: z.number().int().positive().max(EXPENDED_MAX).optional(),
    slow: z.literal(true).optional(),
    dice: CombatDiceSchema.optional(),
    critical: z.boolean(),
    hitPointsLost: z.number().int().min(0).max(EXPENDED_MAX).optional(),
    maximum: z.number().int().positive().optional(),
    down: z.boolean(),
    unseen: UnseenSchema,
  }),
);

/** A foe fled the fight by its authored retreat; it leaves the scene in the same batch. */
export const CombatantFledEventSchema = event(
  'CombatantFled',
  z.object({ encounterId: ContentIdSchema, creatureId: ContentIdSchema, unseen: UnseenSchema }),
);

export const EncounterEndedEventSchema = event(
  'EncounterEnded',
  z.object({
    encounterId: ContentIdSchema,
    name: z.string(),
    outcome: EncounterOutcomeSchema,
    /**
     * Server-only, never sent to a client: an authored foe the party never saw is still there, so
     * the encounter is not over and may start again (ADR 0035).
     */
    unfinished: z.literal(true).optional(),
  }),
);

export const GameEventSchema = z.discriminatedUnion('type', [
  GameMasterSelectedEventSchema,
  CharacterChosenEventSchema,
  SessionPauseChangedEventSchema,
  CampaignSettingsChangedEventSchema,
  CreatureMovedEventSchema,
  RegionsRevealedEventSchema,
  IntentDeclaredEventSchema,
  AdjudicationAttemptStartedEventSchema,
  ClarificationRequestedEventSchema,
  ClarificationAnsweredEventSchema,
  ParticipantJoinedEventSchema,
  ParticipationRequestedEventSchema,
  ParticipationResolvedEventSchema,
  CheckCommittedEventSchema,
  RollRequestedEventSchema,
  CheckRolledEventSchema,
  RngAdvancedEventSchema,
  NpcAttitudeChangedEventSchema,
  SecretDiscoveredEventSchema,
  ObjectStateChangedEventSchema,
  TemporaryEffectChangedEventSchema,
  EntityRenamedEventSchema,
  FactRecordedEventSchema,
  ItemTransferredEventSchema,
  ObjectiveCompletedEventSchema,
  AdventureStateChangedEventSchema,
  EndingReachedEventSchema,
  InteractionResolvedEventSchema,
  TopicToldEventSchema,
  EscortStartedEventSchema,
  EscortEndedEventSchema,
  EscortLeftBehindEventSchema,
  NpcDepartedEventSchema,
  ConsequenceNotAppliedEventSchema,
  AdjudicationEndedEventSchema,
  RoomDescribedEventSchema,
  NarrationDeliveredEventSchema,
  PresentationEndedEventSchema,
  ActionQueuedEventSchema,
  QueuedActionCancelledEventSchema,
  QueuedActionReleasedEventSchema,
  CharacterResourceCorrectedEventSchema,
  EncounterStartedEventSchema,
  CombatRollRequestedEventSchema,
  InitiativeRolledEventSchema,
  InitiativeOrderSetEventSchema,
  CombatTurnStartedEventSchema,
  CombatDashedEventSchema,
  RestChangedEventSchema,
  RecoveryChangedEventSchema,
  EquipmentChangedEventSchema,
  AmmunitionSpentEventSchema,
  LayOnHandsUsedEventSchema,
  SurvivalResolvedEventSchema,
  CompanionChangedEventSchema,
  CastingStartedEventSchema,
  CastingEndedEventSchema,
  CombatActionTakenEventSchema,
  CombatHealingEventSchema,
  AttackRolledEventSchema,
  DamageDealtEventSchema,
  CombatantFledEventSchema,
  EncounterEndedEventSchema,
]);

export type GameEvent = z.infer<typeof GameEventSchema>;
export type GameEventType = GameEvent['type'];
export type GameEventOf<T extends GameEventType> = Extract<GameEvent, { type: T }>;

/** Identify the roller of a recorded recovery result. Medicine is
 * rolled by the rescuer while the event changes the patient's health.
 * Visibility and permission to play are checked separately. */
export function recoveryRoll(event: GameEvent) {
  if (event.type === 'RecoveryChanged' && event.payload.action === 'spend' && event.payload.dice)
    return { actorId: event.payload.characterId, dice: event.payload.dice };
  if (event.type === 'SurvivalResolved' && event.payload.roll) {
    const roll = event.payload.roll;
    return {
      actorId: roll.kind === 'medicine' ? roll.rescuerId : event.payload.characterId,
      dice: roll.dice,
    };
  }
  return;
}
