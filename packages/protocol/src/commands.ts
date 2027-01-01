import { MasteryWeaponsSchema, PreparationSchema, ExtendedChoiceSchema } from './extended';
import { ContentIdSchema, RuntimeIdSchema, PositionSchema } from '@btb/core';
import {
  ActionPurposeSchema,
  CampaignSettingOverridesSchema,
  CheckSpecSchema,
  ConsequenceSchema,
  IntentTypeSchema,
  ItemInstanceRefSchema,
  RawDieSchema,
} from '@btb/rules';
import { z } from 'zod';
import {
  AdjudicationIdSchema,
  AdjudicationStageSchema,
  AdjudicationStatusSchema,
  BasisSchema,
  QueueIdSchema,
  StageRefSchema,
} from './adjudication';
import { CombatRollIdSchema } from './combat';
import { EXPENDED_MAX, GridCellSchema, ResourceRefSchema } from './shared';

/**
 * Commands are requests. The session validates each one and either emits events or rejects it.
 * The issuing player is never part of the payload: the host attaches it from the connection, so a
 * client cannot act as someone else.
 */
const command = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ id: RuntimeIdSchema, type: z.literal(type), payload });

export const SelectGameMasterCommandSchema = command(
  'SelectGameMaster',
  z.object({ gameMasterId: ContentIdSchema }),
);

/**
 * A player chooses which of the adventure's eligible characters plays their party slot (slice S3).
 * Only before play begins (before the first GM is chosen); the session checks the template against
 * the adventure's options.
 */
export const ChooseCharacterCommandSchema = command(
  'ChooseCharacter',
  z.object({ characterId: ContentIdSchema, templateId: ContentIdSchema }),
);

export const SetSessionPausedCommandSchema = command(
  'SetSessionPaused',
  z.strictObject({ paused: z.boolean(), revision: z.number().int().nonnegative() }),
);

export const ChangeCampaignSettingsCommandSchema = command(
  'ChangeCampaignSettings',
  /** Replaces the host's overrides; omitted settings fall back to the GM's defaults. */
  z.object({ overrides: CampaignSettingOverridesSchema }),
);

/** Short, unqueued exploration step. The source binds a delayed request to the correct board and position. */
export const StepCharacterCommandSchema = command(
  'StepCharacter',
  z.strictObject({
    characterId: ContentIdSchema,
    locationId: ContentIdSchema,
    from: PositionSchema,
    destination: PositionSchema,
  }),
);

/** The host owns both the destination and landing. Only a visible local connector can be named. */
export const TravelCommandSchema = command(
  'Travel',
  z.strictObject({
    characterId: ContentIdSchema,
    locationId: ContentIdSchema,
    via: ContentIdSchema,
  }),
);
export const MoveCharacterCommandSchema = command(
  'MoveCharacter',
  z.object({
    characterId: ContentIdSchema,
    /** Face the final committed path segment when moving a miniature. */
    faceTravel: z.boolean().optional(),
    /** Destination anchor cell for tabletop and tactical moves. */
    destination: GridCellSchema,
    /**
     * In a fight, the turn the move is for (`turn.turnId` in the encounter view, ADR 0035): sent
     * late, after that turn or fight, it is refused. Absent for ordinary movement.
     */
    immediateOnly: z.boolean().optional(),
    turnId: z.number().int().positive().optional(),
  }),
);

/**
 * Moves a character into a room by name, on the same path rules as MoveCharacter: "enter the
 * vault" in chat and a click on the board reach the same place. Without a region, the one room the
 * character is plainly heading for (a single unvisited neighbour), or a question back.
 */
export const EnterRegionCommandSchema = command(
  'EnterRegion',
  z.object({
    characterId: ContentIdSchema,
    regionId: ContentIdSchema.optional(),
    /** In a fight, the turn the move is for, as for MoveCharacter. */
    turnId: z.number().int().positive().optional(),
  }),
);

/** Asks what the character can see where they stand. Free: no GM attention, no roll. */
export const LookAroundCommandSchema = command(
  'LookAround',
  z.object({ characterId: ContentIdSchema }),
);

const PlayerText = z.string().trim().min(1).max(500);
const GmText = z.string().trim().min(1).max(4000);

// Player commands for adjudication (ADR 0016, ADR 0019).

/** A creative action for the GM. Takes the GM's attention, or waits in the shared queue. */
export const DeclareIntentCommandSchema = command(
  'DeclareIntent',
  z.object({
    actorId: ContentIdSchema,
    intentType: IntentTypeSchema,
    /** Creatures or objects the action is aimed at. */
    targetIds: z.array(ContentIdSchema).max(3).default([]),
    /** The player's own words. Untrusted: shown to the GM wrapped and labelled. */
    text: PlayerText,
  }),
);

export const CancelIntentCommandSchema = command(
  'CancelIntent',
  z.object({ adjudicationId: AdjudicationIdSchema }),
);

export const AnswerClarificationCommandSchema = command(
  'AnswerClarification',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    text: PlayerText,
    /**
     * What the player picked on the board while answering ("this one"), task #86. Optional and
     * additive: an answer without it is read from the words alone.
     */
    targetIds: z.array(ContentIdSchema).max(3).optional(),
  }),
);

export const RollInputSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('virtual') }),
  /** Real dice rolled at the table, entered in slot order. An honor-system feature. */
  z.object({ method: z.literal('manual'), dice: z.array(RawDieSchema).min(1).max(40) }),
]);
export type RollInput = z.infer<typeof RollInputSchema>;

export const RollCheckCommandSchema = command(
  'RollCheck',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    input: RollInputSchema,
    /** Conditional bonus. Real dice must include the face, virtual dice never can. */
    tacticalMind: z.union([z.literal('virtual'), z.number().int().min(1).max(10)]).optional(),
  }),
);

/** Help or join in before a check is committed (participation window). */
export const AssistCommandSchema = command(
  'Assist',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    characterId: ContentIdSchema,
    kind: z.enum(['assist', 'cooperate']),
    text: PlayerText,
  }),
);

/** Answer a GM request for participation. */
export const ParticipateCommandSchema = command(
  'Participate',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    characterId: ContentIdSchema,
    text: PlayerText,
  }),
);

/**
 * A player's own record of what their character has spent (C5b, ADR 0032): an honor-system
 * correction, like manual dice. It states the new amount spent, not a change, so a resend or a
 * double click changes nothing more. Free: no GM attention, no queue, no roll. Restoring a slot
 * after a misplay is a correction to a smaller amount. Hit Points spent are Hit Points lost.
 */
export const CorrectCharacterResourceCommandSchema = command(
  'CorrectCharacterResource',
  z.object({
    characterId: ContentIdSchema,
    resource: ResourceRefSchema,
    expended: z.number().int().min(0).max(EXPENDED_MAX),
  }),
);

export const CancelQueuedActionCommandSchema = command(
  'CancelQueuedAction',
  z.object({ queueId: QueueIdSchema }),
);

/** The host ends the GM's narration early; the text stays available. */
export const SkipPresentationCommandSchema = command('SkipPresentation', z.object({}));

/** The host (or the system) ends an adjudication. After a committed check it rolls first. */
export const CancelAdjudicationCommandSchema = command(
  'CancelAdjudication',
  z.object({ adjudicationId: AdjudicationIdSchema }),
);

// GM commands. Ids derive from the stage and attempt: adj:<id>:<stage>:<attempt>:<step>.

export const StartAdjudicationAttemptCommandSchema = command(
  'StartAdjudicationAttempt',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    stage: AdjudicationStageSchema,
    attempt: z.number().int().positive(),
    basis: BasisSchema,
  }),
);

export const RequestClarificationCommandSchema = command(
  'RequestClarification',
  z.object({ ref: StageRefSchema, question: z.string().trim().min(1).max(500) }),
);

/**
 * Commits a check. With `interactionId`, the check is the authored interaction's (ADR 0024, R3):
 * the session substitutes its ability, skill, tool, DC and outcomes, and rejects a `check` that
 * differs from them; `check` may then be left out.
 */
export const CommitCheckCommandSchema = command(
  'CommitCheck',
  z
    .object({
      ref: StageRefSchema,
      check: CheckSpecSchema.optional(),
      interactionId: ContentIdSchema.optional(),
    })
    .refine((payload) => payload.check !== undefined || payload.interactionId !== undefined, {
      message: 'A check, an interaction or both.',
    }),
);

export const ResolveWithoutRollCommandSchema = command(
  'ResolveWithoutRoll',
  z.object({
    ref: StageRefSchema,
    consequences: z.array(ConsequenceSchema).max(6),
    /** What the actor is doing (ADR 0023); every consequence must follow from it. */
    purpose: ActionPurposeSchema.default('other'),
    /**
     * An authored no-roll interaction (ADR 0024, R3): its outcomes apply, and `consequences` must
     * be empty or exactly them.
     */
    interactionId: ContentIdSchema.optional(),
  }),
);

export const DeclineIntentCommandSchema = command(
  'DeclineIntent',
  z.object({ ref: StageRefSchema, reason: z.string().trim().min(1).max(500) }),
);

export const ResolveAdjudicationCommandSchema = command(
  'ResolveAdjudication',
  z.object({ ref: StageRefSchema, consequences: z.array(ConsequenceSchema).max(6) }),
);

export const RequestParticipationCommandSchema = command(
  'RequestParticipation',
  z.object({
    ref: StageRefSchema,
    characterIds: z.array(ContentIdSchema).min(1).max(6),
    prompt: z.string().trim().min(1).max(500),
  }),
);

/** Applies what a participant's answer does, validated like any ruling. */
export const ResolveParticipationCommandSchema = command(
  'ResolveParticipation',
  z.object({
    /** The attempt that asked for participation; checked like every other GM answer. */
    ref: StageRefSchema,
    characterId: ContentIdSchema,
    consequences: z.array(ConsequenceSchema).max(4),
  }),
);

export const DeliverNarrationCommandSchema = command(
  'DeliverNarration',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    text: GmText,
    /** Only the actor's controller receives it (audit F8). */
    private: z.boolean().default(false),
  }),
);

export const CompletePresentationCommandSchema = command(
  'CompletePresentation',
  z.object({ adjudicationId: AdjudicationIdSchema }),
);

// System commands: timers and disconnects (ADR 0016 section 10). Ids derive from what expired.

export const ExpireAdjudicationCommandSchema = command(
  'ExpireAdjudication',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    status: AdjudicationStatusSchema,
    attempt: z.number().int().nonnegative(),
  }),
);

export const AutoRollCommandSchema = command(
  'AutoRoll',
  z.object({
    adjudicationId: AdjudicationIdSchema,
    reason: z.enum(['timeout', 'disconnect', 'cancelled']),
  }),
);

export const ExpirePresentationCommandSchema = command(
  'ExpirePresentation',
  z.object({ adjudicationId: AdjudicationIdSchema }),
);

/** A player stayed disconnected past the grace period. */
export const HandleDisconnectCommandSchema = command(
  'HandleDisconnect',
  z.object({ playerId: RuntimeIdSchema }),
);

// Combat (ADR 0035).

/**
 * Starts an authored encounter. A player names the character who starts it (aggression) and may
 * name the encounter; the GM names the encounter. Everyone rolls Initiative.
 */
export const StartEncounterCommandSchema = command(
  'StartEncounter',
  z.object({
    characterId: ContentIdSchema.optional(),
    encounterId: ContentIdSchema.optional(),
  }),
);

/**
 * The turn a combat choice is for: `turn.turnId` in the encounter view, unique to one turn of one
 * fight. A choice sent for an earlier turn, or an earlier fight, is refused (ADR 0035).
 */
const CombatTurnIdSchema = z.number().int().positive();
export const CombatActionCommandSchema = command(
  'CombatAction',
  z.object({
    characterId: ContentIdSchema,
    turnId: CombatTurnIdSchema,
    action: z.enum([
      'cast',
      'dodge',
      'help',
      'disengage',
      'dash',
      'shove',
      'trip',
      'grapple',
      'release',
      'drop-prone',
      'stand',
      'hide',
      'ready',
      'cancel-ready',
      'drop-concentration',
      'shield-auto',
      'uncanny-auto',
      'aim',
      'rage',
      'extend-rage',
      'innate-sorcery',
      'font-of-inspiration',
      'font-of-magic',
      'second-wind',
      'remarkable-athlete',
      'withdraw',
      'divine-spark',
      'preserve-life',
      'lay-on-hands',
      'action-surge',
      'search',
      'study',
      'utilize',
      'influence',
      'escape',
      'ready-counter',
    ]),
    /** Prevent a stale repeat exchange on the same turn. */
    fontSeq: z.number().int().nonnegative().optional(),
    /** Choose Strength on Hide or an Acrobatics grapple escape during Rage. */
    primalKnowledge: z.literal(true).optional(),
    /** A new critical hit on the same turn cannot reuse an earlier selection. */
    criticalMoveId: z.number().int().positive().optional(),
    withdrawId: z.number().int().positive().optional(),
    hands: z
      .object({
        heal: z.number().int().nonnegative().max(100),
        curePoison: z.literal(true).optional(),
      })
      .optional(),
    allocations: z
      .array(z.object({ targetId: ContentIdSchema, amount: z.number().int().positive() }))
      .min(1)
      .max(100)
      .optional(),
    targets: z.array(ContentIdSchema).max(12).optional(),
    detail: z.string().max(120).optional(),
    destination: z.object({ col: z.number().int(), row: z.number().int() }).optional(),
    viaFamiliar: z.boolean().optional(),
    repeat: z.boolean().optional(),
    targetId: ContentIdSchema.optional(),
    bonus: z.boolean().optional(),
    spellId: ContentIdSchema.optional(),
    source: z.string().max(256).optional(),
    level: z.number().int().min(0).max(9).optional(),
  }),
);

/**
 * The Attack action on your turn (`turnId` = the current turn), or outside a fight an attack on a
 * foe that starts its encounter (no `turnId`; one that names a turn is a late choice, refused).
 */
export const CombatAttackCommandSchema = command(
  'CombatAttack',
  z.object({
    characterId: ContentIdSchema,
    targetId: ContentIdSchema,
    attackId: ContentIdSchema,
    turnId: CombatTurnIdSchema.optional(),
    sneak: z.boolean().optional(),
    cunningTrip: z.literal(true).optional(),
    cunningPoison: z.literal(true).optional(),
    cunningWithdraw: z.literal(true).optional(),
    bonusAttack: z.boolean().optional(),
    nonlethal: z.boolean().optional(),
    slow: z.literal(true).optional(),
    graze: z.literal(true).optional(),
    topple: z.literal(true).optional(),
    pushFeet: z.union([z.literal(5), z.literal(10)]).optional(),
    cleaveTargetId: ContentIdSchema.optional(),
    reckless: z.literal(true).optional(),
    twoHanded: z.literal(true).optional(),
    savageAttacker: z.literal(true).optional(),
    greatWeaponFighting: z.literal(true).optional(),
  }),
);

/** The Dash action: extra movement equal to the character's Speed for the rest of the turn. */
export const CombatDashCommandSchema = command(
  'CombatDash',
  z.object({ characterId: ContentIdSchema, turnId: CombatTurnIdSchema }),
);

export const RecoverAmmunitionCommandSchema = command(
  'RecoverAmmunition',
  z.strictObject({ characterId: ContentIdSchema, seq: z.number().int().nonnegative() }),
);
export const EquipItemCommandSchema = command(
  'EquipItem',
  z.strictObject({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    item: ItemInstanceRefSchema,
    equipped: z.boolean(),
  }),
);
export const SurvivalActionCommandSchema = command(
  'SurvivalAction',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    action: z.enum([
      'death-save',
      'stabilize',
      'use-kit',
      'fast-kit',
      'wake',
      'lay-on-hands',
      'spare-the-dying',
    ]),
    heal: z.number().int().positive().optional(),
    targetId: ContentIdSchema.optional(),
  }),
);

export const RecoverCommandSchema = command(
  'Recover',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    action: z.enum([
      'begin',
      'finish',
      'cancel',
      'spend',
      'done',
      'arcane',
      'cunning',
      'restore-sorcery',
      'font-of-inspiration',
      'font-of-magic',
    ]),
    /** Slots to recover together, or a single slot level to exchange for uses or points. */
    slots: z.array(z.number().int().min(1).max(5)).min(1).max(10).optional(),
    die: z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]).optional(),
    manual: z.number().int().positive().max(12).optional(),
    /** One optional Wizard spell swap when closing Short Rest recovery. */
    memorize: z.object({ from: ContentIdSchema, to: ContentIdSchema }).strict().optional(),
  }),
);
export const SetExhaustionCommandSchema = command(
  'SetExhaustion',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    level: z.number().int().min(0).max(6),
    confirmDeath: z.boolean().optional(),
  }),
);
export const LongRestCommandSchema = command(
  'LongRest',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    action: z.enum(['begin', 'finish', 'cancel', 'extend']),
    elapsed16: z.boolean().optional(),
    restedHour: z.boolean().optional(),
    restId: z.number().int().positive().optional(),
    preparation: PreparationSchema.optional(),
    masteryWeapons: MasteryWeaponsSchema.optional(),
  }),
);
export const FamiliarOrderCommandSchema = command(
  'FamiliarOrder',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    action: z.enum([
      'incense',
      'senses',
      'release-senses',
      'move',
      'dismiss',
      'return',
      'end',
      'dodge',
      'disengage',
      'dash',
      'help',
    ]),
    targetId: ContentIdSchema.optional(),
    direction: z
      .enum(['north', 'south', 'east', 'west', 'northwest', 'northeast', 'southwest', 'southeast'])
      .optional(),
    feet: z.number().int().positive().max(100).multipleOf(5).optional(),
  }),
);
export const BeginCastingCommandSchema = command(
  'BeginCasting',
  z.object({
    characterId: ContentIdSchema,
    seq: z.number().int().nonnegative(),
    choice: ExtendedChoiceSchema,
  }),
);
export const FinishCastingCommandSchema = command(
  'FinishCasting',
  z.object({
    characterId: ContentIdSchema,
    castingId: z.number().int().positive(),
    complete: z.boolean(),
  }),
);
export const SetCombatConditionCommandSchema = command(
  'SetCombatCondition',
  z.object({
    turnId: CombatTurnIdSchema,
    targetId: ContentIdSchema,
    condition: z.enum(['blinded', 'deafened', 'paralyzed', 'poisoned', 'restrained']),
    active: z.boolean(),
  }),
);

export const EndTurnCommandSchema = command(
  'EndTurn',
  z.object({ characterId: ContentIdSchema, turnId: CombatTurnIdSchema }),
);

/** Rolls the combat roll waiting for this character (Initiative, attack or damage). */
export const RollCombatCommandSchema = command(
  'RollCombat',
  /** `rollId`: the prompt answered, so a late or repeated answer cannot settle a later roll. */
  z.object({ characterId: ContentIdSchema, rollId: CombatRollIdSchema, input: RollInputSchema }),
);

/** The GM or the host stops the fight. */
export const EndEncounterCommandSchema = command(
  'EndEncounter',
  z.object({ encounterId: ContentIdSchema }),
);

/** System: rolls a combat roll virtually when its deadline passes. */
export const AutoRollCombatCommandSchema = command(
  'AutoRollCombat',
  z.object({ rollId: CombatRollIdSchema }),
);

export const CommandSchema = z.discriminatedUnion('type', [
  SelectGameMasterCommandSchema,
  ChooseCharacterCommandSchema,
  SetSessionPausedCommandSchema,
  ChangeCampaignSettingsCommandSchema,
  MoveCharacterCommandSchema,
  StepCharacterCommandSchema,
  TravelCommandSchema,
  EnterRegionCommandSchema,
  LookAroundCommandSchema,
  DeclareIntentCommandSchema,
  CancelIntentCommandSchema,
  AnswerClarificationCommandSchema,
  RollCheckCommandSchema,
  AssistCommandSchema,
  ParticipateCommandSchema,
  CancelQueuedActionCommandSchema,
  SkipPresentationCommandSchema,
  CancelAdjudicationCommandSchema,
  StartAdjudicationAttemptCommandSchema,
  RequestClarificationCommandSchema,
  CommitCheckCommandSchema,
  ResolveWithoutRollCommandSchema,
  DeclineIntentCommandSchema,
  ResolveAdjudicationCommandSchema,
  RequestParticipationCommandSchema,
  ResolveParticipationCommandSchema,
  DeliverNarrationCommandSchema,
  CompletePresentationCommandSchema,
  ExpireAdjudicationCommandSchema,
  AutoRollCommandSchema,
  ExpirePresentationCommandSchema,
  HandleDisconnectCommandSchema,
  CorrectCharacterResourceCommandSchema,
  StartEncounterCommandSchema,
  CombatAttackCommandSchema,
  CombatDashCommandSchema,
  CombatActionCommandSchema,
  LongRestCommandSchema,
  RecoverAmmunitionCommandSchema,
  EquipItemCommandSchema,
  SurvivalActionCommandSchema,
  RecoverCommandSchema,
  SetExhaustionCommandSchema,
  FamiliarOrderCommandSchema,
  BeginCastingCommandSchema,
  FinishCastingCommandSchema,
  SetCombatConditionCommandSchema,
  EndTurnCommandSchema,
  RollCombatCommandSchema,
  EndEncounterCommandSchema,
  AutoRollCombatCommandSchema,
]);
/** What a sender writes; defaults (for example an empty target list) are filled in on parse. */
export type CommandInput = z.input<typeof CommandSchema>;

export type Command = z.infer<typeof CommandSchema>;
export type CommandType = Command['type'];
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

export const RejectionCodeSchema = z.enum([
  'invalid-message',
  'protocol-mismatch',
  'not-authorized',
  'unknown-target',
  'not-visible',
  'occupied',
  'unreachable',
  'no-change',
  /** The issuer already used this command id for a different command. */
  'command-id-conflict',
  /** The session failed while handling the command. Nothing was committed. */
  'internal-error',
  /** The command does not fit the adjudication's current state, stage or attempt. */
  'not-now',
  'movement-frozen',
  'step-rate',
  /** A roll for an adjudication that is not awaiting one (already rolled, or no check). */
  'not-awaiting-roll',
  /** Manual dice that do not match the request; nothing was recorded. */
  'invalid-dice-entry',
  /** A participation answer after its window closed, or for a character not invited. */
  'window-closed',
  /** A ruling outside the committed bounds, the GM's categories or the engine's limits. */
  'out-of-bounds',
  /** The action's preconditions do not hold (target gone, out of range, ...). */
  'precondition-failed',
  /** The session is shutting down or read-only. */
  'unavailable',
  /** The command could mean more than one thing; the message asks which. */
  'ambiguous',
  /** Combat: it is not this creature's turn, or its action or movement is spent. */
  'not-your-turn',
]);
export type RejectionCode = z.infer<typeof RejectionCodeSchema>;

export const RejectionSchema = z.object({
  code: RejectionCodeSchema,
  message: z.string(),
});
export type Rejection = z.infer<typeof RejectionSchema>;
