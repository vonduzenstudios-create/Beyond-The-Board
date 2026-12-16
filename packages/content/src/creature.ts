import { ContentIdSchema } from '@btb/core';
import {
  AbilitySchema,
  AbilityScoresSchema,
  characterLevel,
  characterProficiencyBonus,
  classArmorTraining,
  CoinsSchema,
  load,
  type CarriedEntry,
  type Load,
  ClassIdSchema,
  classSavingThrows,
  CreatureSizeSchema,
  hitPointDice,
  MAX_CHARACTER_LEVEL,
  maximumHitPoints,
  ProvenanceSchema,
  SkillSchema,
  ToolSchema,
  defenses,
  type Contribution,
  type CreatureStatistics,
  type Defenses,
  type WornEquipment,
} from '@btb/rules';
import { z } from 'zod';
import { NonEmptyTextSchema } from './common';
import { FigureSchema } from './figure';
import type { ItemDefinition } from './item';

/**
 * A player character's authored mechanics (C1b, ADR 0028): what the player or author chose, never
 * what follows from it. The proficiency bonus, saving throw proficiencies, Hit Point maximum and Hit
 * Point Dice are derived from these and the template's ability scores, and are never written here.
 */
export const CharacterSchema = z.object({
  /**
   * Levels by class, the initial class first. One class for now; the list leaves room for
   * multiclassing ("Multiclassing", SRD 5.2.1 p. 24) without a change of shape.
   */
  classes: z
    .array(
      z.object({ class: ClassIdSchema, level: z.number().int().min(1).max(MAX_CHARACTER_LEVEL) }),
    )
    .min(1)
    .max(1, { message: 'multiclassing is not supported yet: give one class' }),
  /** Skills with Expertise ("Rules Glossary", Expertise): each must be a skill proficiency. */
  expertise: z.array(SkillSchema).default([]),
  /**
   * Starting equipment (C2a, C2b, ADR 0029): item definition ids with a quantity. Initial
   * conditions only: once the session records runtime equipment, that record is the truth and
   * this list is never read again. `equipped` armour is worn and an `equipped` Shield is held
   * (quantity 1); an item not equipped is only carried and gives no benefit. A pack stands for its
   * contents. Entries are strict: a misspelled key (`qty`) is an error, never silently dropped.
   */
  equipment: z
    .array(
      z.strictObject({
        item: ContentIdSchema,
        quantity: z.number().int().min(1).max(1000).default(1),
        equipped: z.boolean().default(false),
      }),
    )
    .max(100)
    .default([]),
  /** Starting coins (C2b, SRD 5.2.1 p. 89). Initial conditions only, like `equipment`. */
  coins: CoinsSchema.default({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }),
});
export type Character = z.infer<typeof CharacterSchema>;

/** A stat block's proficiency bonus when it names none (as before C1b). */
export const DEFAULT_PROFICIENCY_BONUS = 2;

/**
 * A creature template: what a character or monster is before it is placed in an adventure.
 * Player characters may carry a `character` section, from which their level-based statistics are
 * derived; NPCs and monsters keep stat-block values.
 */
export const CreatureTemplateSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: ContentIdSchema,
    name: NonEmptyTextSchema,
    kind: z.enum(['character', 'monster', 'npc']),
    provenance: ProvenanceSchema,
    size: CreatureSizeSchema,
    speedFeet: z.number().int().positive().multipleOf(5),
    description: NonEmptyTextSchema,
    miniature: FigureSchema,
    /**
     * SRD 5.2.1 ability scores. Omitted scores count as 10, except for a creature with a
     * `character` section, which needs all six.
     */
    abilities: AbilityScoresSchema.optional(),
    /**
     * A stat block's proficiency bonus; omitted, it is 2. A creature with a `character` section
     * takes its bonus from its level and must not give one.
     */
    proficiencyBonus: z.number().int().min(2).max(9).optional(),
    skillProficiencies: z.array(SkillSchema).default([]),
    /** Tools the creature is proficient with (SRD 5.2.1, "Tools"). */
    toolProficiencies: z.array(ToolSchema).default([]),
    /** A player character's level, class and Expertise (C1b). */
    character: CharacterSchema.optional(),
  })
  .superRefine((template, context) => {
    const character = template.character;
    if (!character) return;
    const problem = (message: string, path: (string | number)[]) =>
      context.addIssue({ code: 'custom', message, path });
    if (template.kind !== 'character') {
      problem(
        `only a player character can have a character section, not a ${template.kind} template`,
        ['character'],
      );
    }
    if (characterLevel(character.classes) > MAX_CHARACTER_LEVEL) {
      problem(`character level is at most ${MAX_CHARACTER_LEVEL}`, ['character', 'classes']);
    }
    if (template.proficiencyBonus !== undefined) {
      problem('a character takes its proficiency bonus from its level: remove proficiencyBonus', [
        'proficiencyBonus',
      ]);
    }
    if (!template.abilities) {
      problem('a character needs all six ability scores', ['abilities']);
    } else {
      // "20 is the highest an adventurer's score can go unless a feature says otherwise" (p. 5).
      for (const ability of AbilitySchema.options) {
        if (template.abilities[ability] > 20) {
          problem(`a character's ${ability} is at most 20`, ['abilities', ability]);
        }
      }
    }
    const seen = new Set<string>();
    character.expertise.forEach((skill, index) => {
      if (seen.has(skill))
        problem(`Expertise in ${skill} is given twice`, ['character', 'expertise', index]);
      seen.add(skill);
      if (!template.skillProficiencies.includes(skill)) {
        problem(`Expertise in ${skill} needs proficiency in ${skill}`, [
          'character',
          'expertise',
          index,
        ]);
      }
    });
  });
export type CreatureTemplate = z.infer<typeof CreatureTemplateSchema>;

/**
 * What the shared statistics (`rules/src/statistics.ts`) read for a template: a character's
 * proficiency bonus from its level and its saving throws from its initial class; a stat block's
 * values as written. The only way templates reach the derivations, so there is one source for each
 * number.
 */
export function creatureStatistics(template: CreatureTemplate): CreatureStatistics {
  const character = template.character;
  return {
    abilities: template.abilities,
    proficiencyBonus: character
      ? characterProficiencyBonus(character.classes)
      : (template.proficiencyBonus ?? DEFAULT_PROFICIENCY_BONUS),
    skillProficiencies: template.skillProficiencies,
    expertise: character?.expertise ?? [],
    toolProficiencies: template.toolProficiencies,
    savingThrowProficiencies: character ? classSavingThrows(character.classes) : [],
  };
}

/**
 * A character's Hit Point maximum (fixed Hit Points) and Hit Point Dice, derived; undefined for a
 * template without a character section. Runtime Hit Points arrive with C5.
 */
export function characterHitPoints(template: CreatureTemplate) {
  const character = template.character;
  if (!character || !template.abilities) return undefined;
  return {
    maximum: maximumHitPoints(character.classes, template.abilities.constitution),
    hitPointDice: hitPointDice(character.classes),
  };
}

/**
 * Problems with a character's starting equipment against the item definitions (C2a, C2b): unknown
 * items, an equipped item that is neither armour nor a Shield or whose quantity is not 1, more
 * than one equipped suit of armour or Shield ("One at a Time", SRD 5.2.1 p. 92), and a load over
 * the character's carrying capacity (p. 178).
 */
export function startingEquipmentProblems(
  template: CreatureTemplate,
  items: ReadonlyMap<string, ItemDefinition>,
): string[] {
  const problems: string[] = [];
  const counts = { armor: 0, shield: 0 };
  template.character?.equipment.forEach((entry, index) => {
    const where = `character.equipment.${index}`;
    const definition = items.get(entry.item);
    if (!definition) {
      problems.push(`${where}: unknown item "${entry.item}"`);
      return;
    }
    if (!entry.equipped) return;
    if (definition.kind !== 'armor' && definition.kind !== 'shield') {
      problems.push(`${where}: only armor or a Shield can be equipped, not "${entry.item}"`);
      return;
    }
    if (entry.quantity !== 1) {
      problems.push(`${where}: an equipped item has quantity 1; list spares separately`);
    }
    counts[definition.kind] += 1;
  });
  if (counts.armor > 1) problems.push('only one suit of armor can be equipped at a time');
  if (counts.shield > 1) problems.push('only one Shield can be equipped at a time');
  if (problems.length === 0) {
    const carried = characterLoad(template, items);
    if (carried && !carried.withinCapacity) {
      problems.push(
        `starting equipment weighs ${carried.carried.totalLb} lb, more than the ${carried.capacity.carryLb} lb this character can carry`,
      );
    }
  }
  return problems;
}

/** The armour and Shield a character starts with equipped; carried items are left out. */
export function startingWornEquipment(
  template: CreatureTemplate,
  items: ReadonlyMap<string, ItemDefinition>,
): WornEquipment {
  let worn: WornEquipment = {};
  for (const entry of template.character?.equipment ?? []) {
    const definition = items.get(entry.item);
    if (!entry.equipped || !definition) continue;
    worn =
      definition.kind === 'armor'
        ? {
            ...worn,
            armor: {
              id: definition.id,
              name: definition.name,
              provenance: definition.provenance,
              spec: definition.armor,
            },
          }
        : definition.kind === 'shield'
          ? {
              ...worn,
              shield: {
                id: definition.id,
                name: definition.name,
                provenance: definition.provenance,
                spec: definition.shield,
              },
            }
          : worn;
  }
  return worn;
}

/**
 * A character's Armor Class, Speed and armour penalties from its starting equipment and class
 * training (C2a), with any further contributions (class features, spells: later). `choose` picks
 * another eligible Armor Class calculation than the highest. Undefined for a stat block, whose AC
 * arrives with monster statistics.
 */
export function characterDefenses(
  template: CreatureTemplate,
  items: ReadonlyMap<string, ItemDefinition>,
  options: { readonly other?: readonly Contribution[]; readonly choose?: string } = {},
): Defenses | undefined {
  const character = template.character;
  if (!character) return undefined;
  return defenses(
    creatureStatistics(template),
    template.speedFeet,
    startingWornEquipment(template, items),
    classArmorTraining(character.classes),
    options.other,
    options.choose,
  );
}

/**
 * What a character's starting equipment and coins add up to, line by line (C2b). A pack expands
 * into its contents, each line with its own item's provenance, so a pack's weight is never counted
 * besides its contents. Worn armour counts: it is carried too. Unknown items are skipped (the
 * bundle reports them). Undefined for a stat block.
 */
export function startingCarriedEntries(
  template: CreatureTemplate,
  items: ReadonlyMap<string, ItemDefinition>,
): CarriedEntry[] | undefined {
  const character = template.character;
  if (!character) return undefined;
  const entries: CarriedEntry[] = [];
  for (const entry of character.equipment) {
    const definition = items.get(entry.item);
    if (!definition) continue;
    if (definition.kind !== 'pack') {
      entries.push({
        label: definition.name,
        itemId: definition.id,
        quantity: entry.quantity,
        unitLb: definition.weightLb,
        provenance: definition.provenance,
      });
      continue;
    }
    for (const content of definition.contents) {
      const inner = items.get(content.item);
      if (!inner || inner.kind === 'pack') continue;
      entries.push({
        label: `${inner.name} (${definition.name})`,
        itemId: inner.id,
        quantity: content.quantity * entry.quantity,
        unitLb: inner.weightLb,
        provenance: inner.provenance,
      });
    }
  }
  return entries;
}

/**
 * A character's starting load: carried weight with its lines, against the carrying capacity from
 * Strength and size (SRD 5.2.1 p. 178). Undefined for a stat block.
 */
export function characterLoad(
  template: CreatureTemplate,
  items: ReadonlyMap<string, ItemDefinition>,
): Load | undefined {
  const entries = startingCarriedEntries(template, items);
  if (!entries || !template.character) return undefined;
  const strength = template.abilities?.strength ?? 10;
  return load(entries, template.character.coins, strength, template.size);
}
