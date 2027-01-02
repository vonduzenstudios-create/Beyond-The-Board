import { ContentIdSchema } from '@btb/core';
import {
  AmmunitionTypeSchema,
  DamageTypeSchema,
  DiceRequestSchema,
  RawDieSchema,
  RollMethodSchema,
} from '@btb/rules';
import { z } from 'zod';

/**
 * Shapes shared by combat commands, events and views (ADR 0035). An encounter is one authored
 * fight; a roll is identified by the sequence number of the event that requested it.
 */
export const CombatSideSchema = z.enum(['party', 'foes']);
export type CombatSide = z.infer<typeof CombatSideSchema>;

export const CombatRollIdSchema = z.number().int().positive();

export const CombatRollKindSchema = z.enum(['initiative', 'attack', 'damage', 'healing']);

export const CombatChoiceSchema = z.enum([
  'search',
  'study',
  'utilize',
  'influence',
  'light',
  'minor-illusion',
  'mage-hand',
  'thaumaturgy',
]);
export type CombatChoice = z.infer<typeof CombatChoiceSchema>;
/** Largest current area is the 49 cell centers within a 20 ft radius. */
export const MAX_SPELL_AREA_CELLS = 49;
export const CombatSpellSchema = z.object({
  kind: z
    .enum([
      'party',
      'teleport',
      'cube',
      'cone',
      'line',
      'sphere',
      'shield',
      'condition',
      'command',
      'weapon',
      'resistance',
      'ruling',
      'lengthy',
    ])
    .optional(),
  unavailable: z.string().optional(),
  freeInitiate: z.boolean().optional(),
  ritualOnly: z.literal(true).optional(),
  cures: z.record(ContentIdSchema, z.array(z.string())).optional(),
  concentration: z.boolean().optional(),
  familiarTargets: z.array(ContentIdSchema).optional(),
  directTargets: z.array(ContentIdSchema).optional(),
  repeat: z.boolean().optional(),
  destinations: z
    .array(z.object({ col: z.number().int(), row: z.number().int(), feet: z.number().int() }))
    .optional(),
  areas: z
    .array(
      z.object({
        direction: z.string(),
        halfCoverTargets: z.array(ContentIdSchema).optional(),
        threeQuartersCoverTargets: z.array(ContentIdSchema).optional(),
        targets: z.array(ContentIdSchema),
        cells: z
          .array(z.object({ col: z.number().int(), row: z.number().int() }))
          .max(MAX_SPELL_AREA_CELLS)
          .optional(),
      }),
    )
    .optional(),
  limit: z.number().int().optional(),
  id: ContentIdSchema,
  name: z.string(),
  source: z.string(),
  level: z.number().int(),
  slots: z.array(z.number().int()),
  rangeFeet: z.number().int(),
  bonus: z.boolean(),
  healing: z.boolean(),
  summary: z.string(),
  /** Controller's own spell DC, only for spells with an initial save. */
  saveDc: z.number().int().optional(),
  enemyClose: z.literal(true).optional(),
  halfCoverTargets: z.array(ContentIdSchema).optional(),
  threeQuartersCoverTargets: z.array(ContentIdSchema).optional(),
  targets: z.array(ContentIdSchema).optional(),
});
export type CombatSpell = z.infer<typeof CombatSpellSchema>;

export const CombatEffectSchema = z.object({
  kind: z.enum([
    'dodge',
    'help',
    'guiding-bolt',
    'ray-of-frost',
    'shocking-grasp',
    'reaction',
    'familiar-senses',
    'bless',
    'bane',
    'sanctuary',
    'longstrider',
    'mirror-image',
    'shield-of-faith',
    'protection-from-energy',
    'protection-from-poison',
    'shield',
    'shield-auto',
    'uncanny-auto',
    'spiritual-weapon',
    'resistance',
    'command',
    'grapple',
    'prone',
    'hidden',
    'ready',
    'aim',
    'reckless',
    'rage',
    'innate-sorcery',
    'vex',
    'sap',
    'slow',
    'guidance',
    'protection-from-evil-and-good',
    'blinded',
    'deafened',
    'paralyzed',
    'restrained',
    'poisoned',
  ]),
  dc: z.number().int().optional(),
  value: z.number().int().optional(),
  detail: z.string().optional(),
  source: z.string().optional(),
  col: z.number().int().optional(),
  row: z.number().int().optional(),
  duration: z.number().int().positive().optional(),
  concentration: z.boolean().optional(),
  turnId: z.number().int().optional(),
  creatureId: ContentIdSchema,
  targetId: ContentIdSchema,
  round: z.number().int(),
});
export type CombatEffect = z.infer<typeof CombatEffectSchema>;
export type CombatRollKind = z.infer<typeof CombatRollKindSchema>;

export const EncounterOutcomeSchema = z.enum([
  /** Every foe is down or gone, at least one down. */
  'victory',
  /** Every foe that was still standing fled. */
  'foes-fled',
  /** Every combatant on the party's side is down. */
  'defeat',
  /** The GM or the host stopped the fight. */
  'stopped',
]);
export type EncounterOutcome = z.infer<typeof EncounterOutcomeSchema>;

/** A rolled d20 or damage roll as the table sees it. */
export const CombatDiceSchema = z.object({
  method: RollMethodSchema,
  initiatedBy: z.enum(['player', 'system']),
  rawDice: z.array(RawDieSchema),
  kept: z.array(z.number().int()),
  /** The last kept face is the Bane d4. Keep the physical value positive. */
  bane: z.literal(true).optional(),
  /** Each of the two Savage Attacker weapon sets uses this many raw dice. */
  savageSetSize: z.number().int().min(1).max(20).optional(),
  greatWeaponFighting: z.literal(true).optional(),
  modifierTotal: z.number().int(),
  total: z.number().int(),
});
export type CombatDice = z.infer<typeof CombatDiceSchema>;

export const PendingCombatRollSchema = z.object({
  rollId: CombatRollIdSchema,
  kind: CombatRollKindSchema,
  creatureId: ContentIdSchema,
  targetId: ContentIdSchema.optional(),
  attackId: ContentIdSchema.optional(),
  attackName: z.string().optional(),
  sneakDice: z.number().int().positive().optional(),
  /** Host-derived Cunning Strike DC, kept across attack and damage rolls. */
  tripDc: z.number().int().positive().optional(),
  poisonDc: z.number().int().positive().optional(),
  cunningWithdraw: z.literal(true).optional(),
  nick: z.boolean().optional(),
  bonusAttack: z.boolean().optional(),
  nonlethal: z.boolean().optional(),
  slow: z.literal(true).optional(),
  graze: z.literal(true).optional(),
  toppleDc: z.number().int().positive().optional(),
  pushFeet: z.union([z.literal(5), z.literal(10)]).optional(),
  /** The optional second foe travels through the first hit's damage roll.
   * Only the host can mark the resulting free attack as a Cleave strike. */
  cleaveTargetId: ContentIdSchema.optional(),
  cleaveStrike: z.literal(true).optional(),
  twoHanded: z.literal(true).optional(),
  greatWeaponFighting: z.literal(true).optional(),
  savageAttacker: z.literal(true).optional(),
  /** Save after rolling damage. This is a class feature, not a spell attack. */
  divineSpark: z.object({ type: z.enum(['radiant', 'necrotic']), dc: z.number().int() }).optional(),
  /** The defender committed a Reaction to this hit before damage. */
  uncannyDodge: z.literal(true).optional(),
  /** Server-selected prepared source, paid level and remaining attacks against this target. */
  spell: z
    .object({
      source: z.string(),
      level: z.number().int(),
      rays: z.number().int(),
      /** Locked at cast time, before resolving any of the simultaneous saves. */
      halfCoverTargets: z.array(ContentIdSchema).optional(),
      threeQuartersCoverTargets: z.array(ContentIdSchema).optional(),
      targets: z.array(ContentIdSchema).optional(),
      potent: z.boolean().optional(),
      half: z.boolean().optional(),
    })
    .optional(),
  critical: z.boolean().optional(),
  request: DiceRequestSchema,
  /** When the system rolls it virtually; null when the campaign sets no roll timeout. */
  deadlineAt: z.number().int().nonnegative().nullable(),
});
export type PendingCombatRoll = z.infer<typeof PendingCombatRollSchema>;

/** One way a character you control can attack, for the combat panel. */
export const AttackOptionSchema = z.object({
  ammunition: z
    .object({ left: z.number().int().nonnegative(), type: AmmunitionTypeSchema })
    .optional(),
  /** Only visible fighting opponents on the party's projected map. */
  targetIssues: z
    .array(z.object({ targetId: ContentIdSchema, reason: z.enum(['blocked', 'distance']) }))
    .optional(),
  /** An adjacent, visible enemy sees the shooter. Do not identify the enemy. */
  enemyClose: z.literal(true).optional(),
  /** The shortest clear shot is beyond normal range. This source can be cancelled. */
  longRangeTargets: z.array(ContentIdSchema).optional(),
  /** Distinct degrees of cover. Never include blockers or Armor Classes. */
  halfCoverTargets: z.array(ContentIdSchema).optional(),
  threeQuartersCoverTargets: z.array(ContentIdSchema).optional(),
  sap: z.literal(true).optional(),
  slow: z.literal(true).optional(),
  grazeDamage: z.number().int().positive().optional(),
  toppleDc: z.number().int().positive().optional(),
  /** Eligible visible targets only. No information about a landing. */
  pushTargets: z.array(ContentIdSchema).optional(),
  /** For each possible second foe, show valid first targets by id. */
  cleaveTargets: z
    .array(z.object({ second: ContentIdSchema, first: z.array(ContentIdSchema) }))
    .optional(),
  twoHandedDamage: z.string().optional(),
  greatWeaponFighting: z.literal(true).optional(),
  savageAttacker: z.literal(true).optional(),
  sneak: z
    .object({
      dice: z.number().int(),
      targets: z.array(ContentIdSchema),
      withdrawFeet: z.number().int().positive().optional(),
      poisonDc: z.number().int().positive().optional(),
      trip: z
        .object({ dc: z.number().int().positive(), targets: z.array(ContentIdSchema) })
        .optional(),
    })
    .optional(),
  afterAim: z.array(ContentIdSchema).optional(),
  nick: z.boolean().optional(),
  offhand: z.boolean().optional(),
  /** A remaining attack of an Attack action can use this weapon. */
  extraAttack: z.boolean().optional(),
  attackId: ContentIdSchema,
  name: z.string(),
  type: z.enum(['melee', 'ranged']),
  attackBonus: z.number().int(),
  /** "1d6 + 3 piercing" or "4 piercing". */
  damage: z.string(),
  damageType: DamageTypeSchema,
  reachFeet: z.number().int().optional(),
  range: z.object({ normal: z.number().int(), long: z.number().int() }).optional(),
});
export type AttackOption = z.infer<typeof AttackOptionSchema>;
