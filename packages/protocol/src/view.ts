import { OfferViewSchema } from './offers';
import { ContentIdSchema, FigureSchema, PositionSchema, RuntimeIdSchema } from '@btb/core';
import {
  AbilitySchema,
  SurvivalSchema,
  EquipmentRecordSchema,
  AttitudeSchema,
  CampaignSettingOverridesSchema,
  CampaignSettingsSchema,
  CreatureSizeSchema,
  DamageTypeSchema,
  DiceRequestSchema,
  IntentTypeSchema,
  ObjectStateSchema,
  RawDieSchema,
  RollMethodSchema,
  SkillSchema,
  ToolSchema,
  TemporaryEffectSchema,
} from '@btb/rules';
import { MapViewSchema } from '@btb/spatial';
import { z } from 'zod';
import { AdjudicationIdSchema, AdjudicationStatusSchema, QueueIdSchema } from './adjudication';
import {
  AttackOptionSchema,
  CombatSpellSchema,
  CombatDiceSchema,
  CombatSideSchema,
  EncounterOutcomeSchema,
  PendingCombatRollSchema,
} from './combat';
import { CommandSchema } from './commands';
import { EXPENDED_MAX, ExpendedResourcesSchema, GridCellSchema, ResourceRefSchema } from './shared';

/**
 * Everything one player is allowed to know, built by the session's projection. Never contains
 * the RNG state, secret regions, or creatures the party has not seen.
 */
export const CreatureViewSchema = z.object({
  entityId: ContentIdSchema,
  /**
   * Absent while the creature is disguised from this player (ADR 0024, R5): the template would
   * tell what it is. Its name and description are then the disguise, and its faction is neutral.
   */
  templateId: ContentIdSchema.optional(),
  name: z.string(),
  /**
   * Its miniature, sent by the host so a client needs no adventure content to draw it (ADR 0024
   * §6, R7). Absent while disguised, like `templateId`.
   */
  miniature: FigureSchema.optional(),
  faction: z.enum(['party', 'hostile', 'neutral']),
  size: CreatureSizeSchema,
  /** Absent while disguised, like `templateId`. */
  speedFeet: z.number().int().nonnegative().optional(),
  position: PositionSchema,
  /** Player controlling this creature, if any. */
  controlledBy: RuntimeIdSchema.nullable(),
  /** For NPCs: how they feel about the party, and what anyone can see of them. */
  attitude: AttitudeSchema.optional(),
  description: z.string().optional(),
  effects: z.array(TemporaryEffectSchema),
  /** Party characters only: objects whose keys they carry (ADR 0023). */
  keys: z.array(ContentIdSchema).optional(),
  /** NPCs only: the party character this NPC is going with (escort, ADR 0024 R6). */
  escortedBy: ContentIdSchema.optional(),
  /**
   * Party characters with tracked resources only (C5b, ADR 0032): what they have spent. The whole
   * table sees it (shared storytelling); the limits come from content.
   */
  preparation: PreparationSchema.optional(),
  masteryWeapons: MasteryWeaponsSchema.optional(),
  expended: ExpendedResourcesSchema.optional(),
  temporaryHp: z.number().int().positive().max(EXPENDED_MAX).optional(),
  /** Aid raises the current maximum independently of temporary HP. */
  hitPointBonus: z.number().int().positive().optional(),
  /** At 0 Hit Points (combat, ADR 0035): dead for a monster, Unconscious for anyone else. */
  down: z.boolean().optional(),
  gear: z
    .array(EquipmentRecordSchema.extend({ cost: z.string().optional() }))
    .max(100)
    .optional(),
  /** Owner-only spell supplies. No stack index for separately acquired incense. */
  spellSupplies: z
    .array(
      z.object({
        item: z.enum(['holy-water', 'incense']),
        index: z.number().int().nonnegative().optional(),
        remaining: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  canEquip: z.literal(true).optional(),
  recoverableAmmo: z.number().int().positive().optional(),
  survival: SurvivalSchema.optional(),
  /** Characters controlled by the recipient who can help this ally right now. */
  rescuers: z.array(ContentIdSchema).optional(),
  /** Only requests this recipient could make from First aid. */
  medicineChecks: z
    .array(z.object({ rescuerId: ContentIdSchema, request: DiceRequestSchema }))
    .optional(),
  deathSave: DiceRequestSchema.optional(),
  fastKitRescuers: z.array(ContentIdSchema).optional(),
  spareRescuers: z.array(ContentIdSchema).optional(),
  /** Controller-only healing choices outside initiative. */
  healingTouch: z
    .object({
      pool: z.number().int().positive(),
      targets: z
        .array(z.object({ targetId: ContentIdSchema, limit: z.number().int().positive() }))
        .min(1),
    })
    .optional(),
  canResolveSurvival: z.literal(true).optional(),
  hitDiceUsed: z.array(z.number().int()).optional(),
  exhaustion: z.number().int().min(0).max(6).optional(),
});
export type CreatureView = z.infer<typeof CreatureViewSchema>;

export const PlayerSummarySchema = z.object({
  playerId: RuntimeIdSchema,
  displayName: z.string(),
  isHost: z.boolean(),
  characterIds: z.array(ContentIdSchema),
});
export type PlayerSummary = z.infer<typeof PlayerSummarySchema>;

export const ObjectViewSchema = z.object({
  id: ContentIdSchema,
  name: z.string(),
  description: z.string(),
  state: ObjectStateSchema,
  /** A door sits between two cells; a feature in one. */
  cells: z.array(GridCellSchema).min(1).max(2),
  kind: z.enum(['door', 'feature']),
  use: z.enum(['read', 'passage']).optional(),
  /** Who carries it, when someone does (ADR 0023); `cells` are then where they stand. */
  carriedBy: ContentIdSchema.optional(),
});
export type ObjectView = z.infer<typeof ObjectViewSchema>;

/** The adjudication holding the GM's attention, as the table sees it. */
export const AdjudicationViewSchema = z.object({
  adjudicationId: AdjudicationIdSchema,
  actorId: ContentIdSchema,
  intentType: IntentTypeSchema,
  text: z.string(),
  status: AdjudicationStatusSchema,
  clarification: z.object({ question: z.string(), deadlineAt: z.number() }).optional(),
  participation: z
    .object({ characterIds: z.array(ContentIdSchema), prompt: z.string(), deadlineAt: z.number() })
    .optional(),
  /** Whether other characters may still assist (before a check is committed). */
  assistOpen: z.boolean(),
  participants: z.array(z.object({ characterId: ContentIdSchema, kind: z.string() })),
  roll: z
    .object({
      ability: AbilitySchema,
      skill: SkillSchema.optional(),
      tool: ToolSchema.optional(),
      dc: z.number().int().optional(),
      request: DiceRequestSchema,
      deadlineAt: z.number().nullable(),
      /** True for the player who must roll. */
      yours: z.boolean(),
      tacticalMind: z.literal(true).optional(),
    })
    .optional(),
  result: z
    .object({
      method: RollMethodSchema,
      initiatedBy: z.enum(['player', 'system']),
      tacticalMindDie: z.number().int().min(1).max(10).optional(),
      rawDice: z.array(RawDieSchema),
      kept: z.array(z.number().int()),
      modifierTotal: z.number().int(),
      total: z.number().int(),
      dc: z.number().int().optional(),
      success: z.boolean(),
    })
    .optional(),
});
export type AdjudicationView = z.infer<typeof AdjudicationViewSchema>;

/**
 * One line of the table's record that the engine writes itself, with no model call: a declared
 * action, a roll result, or a room description. GM narration is in the chronicle.
 */
export const TranscriptItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('action'),
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    text: z.string(),
  }),
  z.object({
    kind: z.literal('roll'),
    adjudicationId: AdjudicationIdSchema,
    actorId: ContentIdSchema,
    ability: AbilitySchema,
    skill: SkillSchema.optional(),
    tool: ToolSchema.optional(),
    method: RollMethodSchema,
    initiatedBy: z.enum(['player', 'system']),
    tacticalMindDie: z.number().int().min(1).max(10).optional(),
    rawDice: z.array(RawDieSchema),
    kept: z.array(z.number().int()),
    modifiers: z.array(z.object({ label: z.string(), value: z.number().int() })),
    modifierTotal: z.number().int(),
    total: z.number().int(),
    /** Only when the players were shown the DC. */
    dc: z.number().int().optional(),
    success: z.boolean(),
    /**
     * Information gathering (a search or a question): the result is what was learned, so the
     * table shows the total without a success or failure label (ADR 0023).
     */
    openEnded: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('room'),
    locationId: ContentIdSchema,
    regionId: ContentIdSchema,
    regionName: z.string(),
    /** First entry, a changed room on return, or a description the player asked for. */
    mode: z.enum(['first', 'changed', 'requested']),
    spoken: z.string().optional(),
    text: z.string(),
  }),
  /**
   * An escort began, ended or was left behind (ADR 0024, R6). Ids only: the table names the
   * creatures as it knows them.
   */
  z.object({
    kind: z.literal('escort'),
    npcId: ContentIdSchema,
    leaderId: ContentIdSchema,
    change: z.enum(['started', 'ended', 'left-behind']),
    /** Why an escort ended. */
    reason: z
      .enum(['released', 'unwilling', 'restrained', 'unconscious', 'adventure-ended', 'departed'])
      .optional(),
  }),
  /** A player corrected what their character has spent (C5b, ADR 0032). */
  z.object({
    kind: z.literal('resource'),
    characterId: ContentIdSchema,
    resource: ResourceRefSchema,
    /** How the table names it: "Hit Points", "Level 2 spell slots", "Second Wind". */
    label: z.string().min(1).max(80),
    from: z.number().int().min(0).max(EXPENDED_MAX),
    to: z.number().int().min(0).max(EXPENDED_MAX),
    maximum: z.number().int().min(0).max(EXPENDED_MAX),
  }),
  /** An encounter started or ended (ADR 0035). */
  z.object({
    kind: z.literal('encounter'),
    encounterId: ContentIdSchema,
    name: z.string(),
    change: z.enum(['started', 'ended']),
    outcome: EncounterOutcomeSchema.optional(),
  }),
  z.object({
    kind: z.literal('initiative'),
    creatureId: ContentIdSchema,
    dice: CombatDiceSchema,
  }),
  z.object({
    kind: z.literal('attack'),
    attackerId: ContentIdSchema,
    targetId: ContentIdSchema,
    attackName: z.string(),
    dice: CombatDiceSchema,
    edge: z.enum(['advantage', 'disadvantage', 'none']),
    armorClass: z.number().int().optional(),
    halfCover: z.literal(true).optional(),
    threeQuartersCover: z.literal(true).optional(),
    hit: z.boolean(),
    critical: z.boolean(),
  }),
  z.object({
    kind: z.literal('combat-action'),
    /** Untagged dice describe a healing throw. Tagged entries have
     * their own summary and can include a separate roll total. */
    rollKind: z.enum(['hit-die', 'death-save', 'medicine', 'save', 'check']).optional(),
    dice: CombatDiceSchema.optional(),
    saveSource: ContentIdSchema.optional(),
    creatureId: ContentIdSchema,
    label: z.string(),
    targetId: ContentIdSchema.optional(),
  }),
  z.object({
    kind: z.literal('damage'),
    attackerId: ContentIdSchema,
    targetId: ContentIdSchema,
    amount: z.number().int().nonnegative(),
    damageType: DamageTypeSchema,
    absorbed: z.number().int().positive().max(EXPENDED_MAX).optional(),
    slow: z.literal(true).optional(),
    dice: CombatDiceSchema.optional(),
    critical: z.boolean(),
    down: z.boolean(),
  }),
  z.object({ kind: z.literal('fled'), creatureId: ContentIdSchema }),
]);
export type TranscriptItem = z.infer<typeof TranscriptItemSchema>;

/**
 * The fight under way, as one player sees it (ADR 0035). Foes show how hurt they look, never
 * their Hit Points; the party's side shows exact Hit Points.
 */
export const EncounterViewSchema = z.object({
  encounterId: ContentIdSchema,
  name: z.string(),
  /** 0 while Initiative is being rolled. */
  round: z.number().int().nonnegative(),
  /** In Initiative order once it is set; until then, as they joined. */
  combatants: z.array(
    z.object({
      creatureId: ContentIdSchema,
      side: CombatSideSchema,
      initiative: z.number().int().optional(),
      status: z.enum(['fighting', 'down', 'fled']),
      incapacitated: z.literal(true).optional(),
      /** Acting controller only. Nearest footprint distance, ignoring walls,
       * when either participant covers several grid squares. */
      footprintDistanceFeet: z.number().int().nonnegative().optional(),
      /** Only the controller sees their own spent Reaction, including off turn. */
      reactionSpent: z.literal(true).optional(),
      /** Controller only, including between turns. Zero means the
       * spell ends at the caster's upcoming position this round. */
      concentrationDetail: z
        .object({ name: z.string(), rounds: z.number().int().nonnegative() })
        .optional(),
      /** Acting controller only. This visible die remains even after
       * replacing the actor's concentration. No source or count. */
      retainedRollEffect: z.enum(['bless', 'bane']).optional(),
      conditions: z.array(z.string()).optional(),
      health: z.enum(['unhurt', 'hurt', 'bloodied', 'down']),
      hitPoints: z
        .object({
          current: z.number().int(),
          maximum: z.number().int(),
          temporary: z.number().int().positive().max(EXPENDED_MAX).optional(),
        })
        .optional(),
      armorClass: z.number().int().optional(),
    }),
  ),
  turn: z
    .object({
      /** Names this turn of this fight; combat choices and moves made in it carry it. */
      turnId: z.number().int().positive(),
      creatureId: ContentIdSchema,
      movementLeftFeet: z.number().int().nonnegative(),
      /** Actual cost of a grid step in units of five feet, for the acting player. */
      movementCostFactor: z.number().int().min(1).max(3).optional(),
      halflingNimbleness: z.literal(true).optional(),
      /** First steps out of a visible foe's reach, for the current controller only. */
      departureRisks: z.array(GridCellSchema).min(1).max(8).optional(),
      /** Anonymous edges after step one. At most 23 × 23 departure squares. */
      routeRisks: z
        .array(z.object({ from: GridCellSchema, to: z.array(GridCellSchema).min(1).max(8) }))
        .min(1)
        .max(528)
        .optional(),
      actionUsed: z.boolean(),
      extraAttacks: z.number().int().min(1).max(2).optional(),
      bonusUsed: z.boolean().optional(),
      slotUsed: z.boolean().optional(),
      disengaged: z.boolean().optional(),
      cunningAction: z.boolean().optional(),
      concentration: z.string().optional(),
      /** Caster only. Includes the current round, subject to losing concentration. */
      concentrationDetail: z
        .object({ name: z.string(), rounds: z.number().int().positive() })
        .optional(),
      shieldAuto: z.boolean().optional(),
      /** Present only for an eligible controller. */
      uncannyAuto: z.boolean().optional(),
      grappling: z.boolean().optional(),
      speedFeet: z.number().int().nonnegative().optional(),
      paralyzed: z.boolean().optional(),
      hasAttackAlly: z.boolean().optional(),
      blockedAdjacentTargets: z.array(ContentIdSchema).optional(),
      canEscape: z.boolean().optional(),
      /** Controller only. A preview never asserts that foes can or cannot see you. */
      hideChecks: z
        .object({
          stealth: DiceRequestSchema,
          primalStealth: DiceRequestSchema.optional(),
        })
        .optional(),
      /** The acting controller's available escape rolls. These requests contain no DC or results. */
      escapeChecks: z
        .object({
          athletics: DiceRequestSchema,
          acrobatics: DiceRequestSchema,
          primalAcrobatics: DiceRequestSchema.optional(),
        })
        .optional(),
      primalKnowledge: z.literal(true).optional(),
      canAim: z.boolean().optional(),
      canReckless: z.literal(true).optional(),
      innateSorcery: z.number().int().positive().optional(),
      fontSlots: z.array(z.number().int().min(1).max(5)).min(1).max(5).optional(),
      magicSlots: MagicSlotsSchema.optional(),
      rage: z
        .strictObject({
          action: z.enum(['rage', 'extend-rage']),
          left: z.number().int().nonnegative(),
        })
        .optional(),
      layOnHands: z
        .object({
          pool: z.number().int().nonnegative(),
          unavailable: z.string().optional(),
          targets: z.array(
            z.object({
              targetId: ContentIdSchema,
              limit: z.number().int().nonnegative(),
              poisoned: z.boolean(),
            }),
          ),
        })
        .optional(),
      preserveLife: z
        .object({
          uses: z.number().int().nonnegative(),
          pool: z.number().int().positive(),
          unavailable: z.string().optional(),
          targets: z.array(
            z.object({ targetId: ContentIdSchema, limit: z.number().int().positive() }),
          ),
        })
        .optional(),
      divineSpark: z
        .object({
          uses: z.number().int().nonnegative(),
          unavailable: z.string().optional(),
          healing: z.array(ContentIdSchema),
          foes: z.array(ContentIdSchema),
          modifier: z.number().int(),
          dc: z.number().int(),
          count: z.number().int().positive(),
        })
        .optional(),
      secondWind: z.number().int().optional(),
      /** Optional movement budget with Second Wind. Controller only. */
      tacticalShiftFeet: z.number().int().positive().optional(),
      withdraw: z
        .object({ id: z.number().int().positive(), feet: z.number().int().positive() })
        .optional(),
      criticalMove: z
        .object({ id: z.number().int().positive(), feet: z.number().int().positive() })
        .optional(),
      actionSurge: z.number().int().optional(),
      surged: z.boolean().optional(),
      aimed: z.boolean().optional(),
      prone: z.boolean().optional(),
      hidden: z.boolean().optional(),
      ready: z.boolean().optional(),
      /** True when you control the creature whose turn it is. */
      yours: z.boolean(),
    })
    .nullable(),
  roll: PendingCombatRollSchema.extend({ yours: z.boolean() }).nullable(),
  /** The attacks of the character whose turn it is, when it is yours. */
  attacks: z.array(AttackOptionSchema),
  spells: z.array(CombatSpellSchema).optional(),
});
export type EncounterView = z.infer<typeof EncounterViewSchema>;

import {
  MasteryWeaponsSchema,
  PreparationSchema,
  CampSchema,
  MagicSlotsSchema,
  CompanionSchema,
  ExtendedBookSchema,
} from './extended';
/** Only what the player may see on one occupied board (ADR 0036). */
export const LocationViewSchema = z.object({
  camps: z.array(CampSchema).optional(),
  companions: z.array(CompanionSchema).optional(),
  extendedBooks: z.array(ExtendedBookSchema).optional(),
  location: z.object({
    id: ContentIdSchema,
    name: z.string(),
    map: MapViewSchema,
    /** Available floor changes, only after both the approach and stairs are visible. */
    stairs: z
      .array(
        z.object({
          from: ContentIdSchema,
          via: ContentIdSchema,
          label: z.string(),
          acrossMaps: z.boolean().optional(),
        }),
      )
      .optional(),
  }),
  offers: z.array(OfferViewSchema).optional(),
  creatures: z.array(CreatureViewSchema),
  objects: z.array(ObjectViewSchema),
  /** The fight under way (ADR 0035); absent or null outside combat. */
  encounter: EncounterViewSchema.nullable().optional(),
});
export type LocationView = z.infer<typeof LocationViewSchema>;

const PlayerProjectionSchema = z.object({
  locations: z.array(LocationViewSchema).min(1),
  /** Sequence number of the last event reflected in this view. */
  seq: z.number().int().nonnegative(),
  sessionId: RuntimeIdSchema,
  adventureId: ContentIdSchema,
  you: PlayerSummarySchema,
  players: z.array(PlayerSummarySchema),
  gameMasterId: ContentIdSchema.nullable(),
  pausedByHost: z.literal(true).optional(),
  /** Last publicly recorded pause or resume, independent of private deliveries. */
  pauseRevision: z.number().int().positive().optional(),
  /**
   * Your own party characters that can still be played as someone else (slice S3), with the
   * eligible templates (the authored default first). Public templates only; empty once play begins.
   */
  characterChoices: z.array(
    z.object({
      characterId: ContentIdSchema,
      templateId: ContentIdSchema,
      options: z.array(ContentIdSchema).min(2),
    }),
  ),
  campaignSettings: z.object({
    effective: CampaignSettingsSchema,
    overrides: CampaignSettingOverridesSchema,
  }),
  /** The party's objectives, in authored order (ADR 0024). GM-only objectives are left out. */
  objectives: z.array(
    z.object({
      id: ContentIdSchema,
      text: z.string(),
      optional: z.boolean(),
      complete: z.boolean(),
    }),
  ),
  /** The adventure's declared state the party can see; values marked `gm` are left out. */
  adventureState: z.array(z.object({ id: ContentIdSchema, label: z.string(), value: z.string() })),
  /** The authored ending reached, once one has been. */
  ending: z.object({ id: ContentIdSchema, text: z.string() }).nullable(),
  /** Who has the GM's attention, or null during free exploration (ADR 0016). */
  attention: z
    .object({
      adjudicationId: AdjudicationIdSchema,
      characterId: ContentIdSchema,
      phase: z.enum(['adjudicating', 'presenting']),
    })
    .nullable(),
  adjudication: AdjudicationViewSchema.nullable(),
  /** Characters waiting for the GM, in order. Your own entries carry their id and command. */
  queue: z.array(
    z.object({
      characterId: ContentIdSchema,
      queueId: QueueIdSchema.optional(),
      command: CommandSchema.optional(),
    }),
  ),
  /**
   * What your characters know: discoveries, recorded facts and what NPCs told them (audit F8, ADR
   * 0024 R4). A `told` entry's title is the NPC's name.
   */
  journal: z.array(
    z.object({
      kind: z.enum(['discovery', 'fact', 'told']),
      title: z.string(),
      text: z.string(),
      private: z.boolean(),
    }),
  ),
  /**
   * Handouts your characters hold (ADR 0024, R7): one appears once a holder whose knowledge reaches
   * you knows the secret that reveals it. `private` when only one of your characters knows it.
   */
  handouts: z.array(
    z.object({ id: ContentIdSchema, title: z.string(), text: z.string(), private: z.boolean() }),
  ),
  /** Recent GM narration you received, oldest first. `seq` orders it among the transcript. */
  chronicle: z.array(
    z.object({
      adjudicationId: AdjudicationIdSchema,
      text: z.string(),
      private: z.boolean(),
      seq: z.number().int().positive().optional(),
    }),
  ),
  /** Actions, rolls and room descriptions you received, oldest first, by event sequence. */
  transcript: z.array(
    z.object({
      seq: z.number().int().positive(),
      private: z.boolean(),
      item: TranscriptItemSchema,
    }),
  ),
});
export type PlayerProjection = z.infer<typeof PlayerProjectionSchema>;

/** Local convenience fields for the board in focus. Never send a second copy of that board. */
export const PlayerViewSchema = PlayerProjectionSchema.transform((view) => ({
  ...view,
  ...view.locations[0]!,
}));
export type PlayerView = z.infer<typeof PlayerViewSchema>;

/** Drop even the optional fields of the previous board before switching or encoding. */
export function playerProjection(view: PlayerView): PlayerProjection {
  const {
    location: _location,
    creatures: _creatures,
    objects: _objects,
    offers: _offers,
    companions: _companions,
    camps: _camps,
    extendedBooks: _books,
    encounter: _encounter,
    ...shared
  } = view;
  return shared;
}
