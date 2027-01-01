import { ContentIdSchema } from '@btb/core';
import {
  abilityMethodProblems,
  armorTestEdges,
  AbilityMethodSchema,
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
  classWeaponProficiencies,
  weaponAttack,
  weaponProficient,
  type WeaponAttack,
  CreatureSizeSchema,
  hitPointDice,
  initiativeModifiers,
  MAX_CHARACTER_LEVEL,
  maximumHitPoints,
  ProvenanceSchema,
  SkillSchema,
  ToolProficiencySchema,
  defenses,
  type Contribution,
  type CreatureStatistics,
  type Defenses,
  type WornEquipment,
  type ArmorTraining,
  type WeaponProficiency,
  NO_ARMOR_TRAINING,
} from '@btb/rules';
import { z } from 'zod';
import { characterBuild, hasOrigins, type CharacterBuild, type OriginCatalog } from './build';
import { NonEmptyTextSchema } from './common';
import { FigureSchema } from './figure';
import { CombatStatBlockSchema } from './stat-block';
import type { ItemDefinition } from './item';

/**
 * The definitions a character's derivations read: item definitions (C2) and, for a character
 * built from origins, backgrounds and feats (C3a). The content bundle is one.
 */
export interface CharacterCatalog extends OriginCatalog {
  readonly items: ReadonlyMap<string, ItemDefinition>;
}

/**
 * The key of an answer in a character's `choices`: where the definition is taken, then the
 * choice's id, such as `background.ability-scores` (ADR 0031).
 */
export const ChoiceKeySchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'choice keys look like "background.ability-scores"');

/** An answer: one id, several ids, or ability increases such as { "strength": 2 }. */
export const ChoiceAnswerSchema = z.union([
  z.string().min(1).max(64),
  z.array(z.string().min(1).max(64)).max(20),
  z.partialRecord(AbilitySchema, z.number().int().min(1).max(2)),
]);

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
  /**
   * The character's background (C3a, ADR 0031). With it, the template's ability scores are the
   * base scores before any increase, and every proficiency comes from a source: the template's
   * flat proficiency lists and `expertise` must be empty.
   */
  background: ContentIdSchema.optional(),
  /**
   * The character's species (C3b, ADR 0031). Needs a background. The template's `size` and
   * `speedFeet` stay authored, for the board, and must be what the species gives: a size it
   * allows (Human and Tiefling choose Small or Medium) and its Speed after traits (Wood Elf: 35).
   */
  species: ContentIdSchema.optional(),
  /** How the base ability scores were generated (SRD 5.2.1 p. 21); checked when given. */
  abilityMethod: AbilityMethodSchema.optional(),
  /**
   * Answers to the choice points of the definitions the character takes, keyed by
   * `ChoiceKeySchema` (C3a). Initial conditions only: choices that can change in play (prepared
   * spells, Weapon Mastery) will be session state once play can change them.
   */
  choices: z.record(ChoiceKeySchema, ChoiceAnswerSchema).default({}),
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
    /** Explicit SRD type for effects such as Protection from Evil and Good. Never inferred from a name. */
    creatureType: z
      .enum([
        'aberration',
        'beast',
        'celestial',
        'construct',
        'dragon',
        'elemental',
        'fey',
        'fiend',
        'giant',
        'humanoid',
        'monstrosity',
        'ooze',
        'plant',
        'undead',
      ])
      .optional(),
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
    /**
     * Tools the creature is proficient with (SRD 5.2.1, "Tools"); a stat block may name a tool
     * with variants (Gaming Set), a variant (Dice Set) is one kind of it (C3a).
     */
    toolProficiencies: z.array(ToolProficiencySchema).default([]),
    /** A player character's level, class and Expertise (C1b). */
    character: CharacterSchema.optional(),
    /**
     * A stat block's combat numbers (ADR 0035): Armor Class, Hit Points, Initiative and attacks.
     * Only for a template without a `character` section, which derives them.
     */
    combat: CombatStatBlockSchema.optional(),
  })
  .superRefine((template, context) => {
    const character = template.character;
    const problem = (message: string, path: (string | number)[]) =>
      context.addIssue({ code: 'custom', message, path });
    if (character && template.combat) {
      problem('a character derives its combat numbers from its character section: remove combat', [
        'combat',
      ]);
    }
    if (!character) return;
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
    if (character.background !== undefined) {
      // One source for each proficiency (ADR 0031): a built character's come from its options.
      if (template.skillProficiencies.length > 0) {
        problem(
          'a character with a background takes its skills from its options: remove skillProficiencies',
          ['skillProficiencies'],
        );
      }
      if (template.toolProficiencies.length > 0) {
        problem(
          'a character with a background takes its tools from its options: remove toolProficiencies',
          ['toolProficiencies'],
        );
      }
      if (character.expertise.length > 0) {
        problem(
          'a character with a background gains Expertise from class features (C3d): remove expertise and answer the Expertise choice',
          ['character', 'expertise'],
        );
      }
    } else {
      if (Object.keys(character.choices).length > 0) {
        problem('choices need a background to answer (C3a)', ['character', 'choices']);
      }
      if (character.species !== undefined) {
        problem('a species is part of a character built from origins: give a background too', [
          'character',
          'species',
        ]);
      }
    }
    if (character.abilityMethod && template.abilities) {
      // A declared method is checked whether or not the character has origins.
      for (const message of abilityMethodProblems(character.abilityMethod, template.abilities)) {
        problem(message, ['character', 'abilityMethod']);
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
 * The build of a character with a background, or undefined. Throws when the template has origins
 * but the catalog lacks backgrounds or feats, or when the build has any problem (a missing
 * definition, an invalid answer): a partial build would silently use base scores or drop
 * proficiencies and bonuses. `characterBuild` still collects every problem for content checks.
 */
export function templateBuild(
  template: CreatureTemplate,
  catalog: OriginCatalog | undefined,
): CharacterBuild | undefined {
  if (!hasOrigins(template)) return undefined;
  if (!catalog?.backgrounds || !catalog.feats) {
    throw new Error(
      `${template.id} is built from origins: its statistics need the backgrounds and feats (pass the content bundle)`,
    );
  }
  const build = characterBuild(template, catalog);
  if (build && build.problems.length > 0) {
    // A partial build would silently drop increases, proficiencies or bonuses.
    throw new Error(`${template.id} has an invalid character build: ${build.problems.join('; ')}`);
  }
  return build;
}

/**
 * What the shared statistics (`rules/src/statistics.ts`) read for a template: a character's
 * proficiency bonus from its level and its saving throws from its initial class; a stat block's
 * values as written. A character with a background (C3a) has its final ability scores (base plus
 * increases) and its sourced proficiencies, so every caller sees the same final numbers. The only
 * way templates reach the derivations, so there is one source for each number.
 */
export function creatureStatistics(
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): CreatureStatistics {
  const character = template.character;
  const build = templateBuild(template, catalog);
  return {
    abilities: build ? build.abilities.scores : template.abilities,
    proficiencyBonus: character
      ? characterProficiencyBonus(character.classes)
      : (template.proficiencyBonus ?? DEFAULT_PROFICIENCY_BONUS),
    skillProficiencies: build ? [...build.skills.keys()] : template.skillProficiencies,
    ...(build?.jackOfAllTrades ? { jackOfAllTrades: true as const } : {}),
    expertise: build ? [...build.expertise.keys()] : (character?.expertise ?? []),
    toolProficiencies: build ? [...build.tools.keys()] : template.toolProficiencies,
    savingThrowProficiencies: character ? classSavingThrows(character.classes) : [],
  };
}

/**
 * Each final ability score with its parts (C3a): the base, then every increase with its source.
 * Undefined for a template without origins, whose scores are as written.
 */
export function characterAbilityScores(template: CreatureTemplate, catalog: OriginCatalog) {
  return templateBuild(template, catalog)?.abilities;
}

/**
 * A character's Initiative modifier parts: Dexterity plus any contributions, such as the Alert
 * feat's Proficiency Bonus (C3a). Calculated only: there is no Initiative in play yet.
 */
export function characterInitiative(template: CreatureTemplate, catalog?: OriginCatalog) {
  return initiativeModifiers(
    creatureStatistics(template, catalog),
    templateBuild(template, catalog)?.contributions ?? [],
  );
}

/**
 * A character's Hit Point maximum (fixed Hit Points) and Hit Point Dice, derived from its final
 * Constitution, plus increases such as Dwarven Toughness (C3b); undefined for a template without
 * a character section. Runtime Hit Points arrive with C5.
 */
export function characterHitPoints(template: CreatureTemplate, catalog?: OriginCatalog) {
  const character = template.character;
  if (!character || !template.abilities) return undefined;
  const constitution = creatureStatistics(template, catalog).abilities?.constitution ?? 10;
  const bonuses = (templateBuild(template, catalog)?.contributions ?? []).flatMap((c) =>
    c.target === 'hit-point-maximum'
      ? [{ value: c.value, label: c.label, provenance: c.provenance }]
      : [],
  );
  return {
    maximum: maximumHitPoints(character.classes, constitution, bonuses),
    hitPointDice: hitPointDice(character.classes),
  };
}

/**
 * The limits a party character's tracked resources are checked against (C5b, ADR 0032), all
 * derived, never stored: the Hit Point maximum, spell slots by spell level (index 0 = level 1)
 * summed over the build's spellcasting sources, and the uses of each limited-use resource at the
 * character's level. Undefined for a template without a character section (a stat block such as
 * Wren or an NPC), which has nothing tracked. The session validates corrections against these and
 * the sheet shows them, so both read one derivation.
 */
export interface ResourceLimits {
  readonly hitPointMaximum: number;
  readonly spellSlots: readonly number[];
  readonly uses: readonly { readonly id: string; readonly name: string; readonly uses: number }[];
}

export function characterResourceLimits(
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): ResourceLimits | undefined {
  const hitPoints = characterHitPoints(template, catalog);
  if (!hitPoints) return undefined;
  const build = templateBuild(template, catalog);
  const spellSlots: number[] = [];
  for (const source of build?.spellcasting ?? []) {
    source.slots.forEach((count, index) => {
      spellSlots[index] = (spellSlots[index] ?? 0) + count;
    });
  }
  return {
    hitPointMaximum: hitPoints.maximum.total,
    spellSlots: Array.from(spellSlots, (count) => count ?? 0),
    uses: (build?.resources ?? []).map(({ resource, uses }) => ({
      id: resource.id,
      name: resource.name,
      uses,
    })),
  };
}

/** Problems with a character's origins and answers (C3a); none for a template without origins. */
export function characterBuildProblems(
  template: CreatureTemplate,
  catalog: OriginCatalog,
): readonly string[] {
  if (!hasOrigins(template)) return [];
  return characterBuild(template, catalog)?.problems ?? [];
}

/**
 * Problems with a character's starting equipment against the item definitions (C2a, C2b): unknown
 * items, an equipped item that is neither armour nor a Shield or whose quantity is not 1, more
 * than one equipped suit of armour or Shield ("One at a Time", SRD 5.2.1 p. 92), and a load over
 * the character's carrying capacity (p. 178).
 */
export function startingEquipmentProblems(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
): string[] {
  const items = catalog.items;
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
    const carried = characterLoad(template, catalog);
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
  catalog: CharacterCatalog,
  options: { readonly other?: readonly Contribution[]; readonly choose?: string } = {},
): Defenses | undefined {
  const character = template.character;
  if (!character) return undefined;
  // A species names the source of its Speed (C3b); its value equals the authored `speedFeet`.
  const build = templateBuild(template, catalog);
  const species = build?.species;
  return defenses(
    creatureStatistics(template, catalog),
    species ? species.speed : template.speedFeet,
    startingWornEquipment(template, catalog.items),
    characterArmorTraining(template, catalog),
    // Features and feats (Defense, Second-Story Work: C3d) before any further contributions.
    [...(build?.contributions ?? []), ...(options.other ?? [])],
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
  return carriedEntries(character.equipment, items);
}

/** Only loose ammunition is spent. Collect partial stacks by item definition
 * before rounding to hundredths so splitting a stack cannot alter its weight. */
function carriedEntries(
  equipment: NonNullable<CreatureTemplate['character']>['equipment'],
  items: ReadonlyMap<string, ItemDefinition>,
  spentAmmo?: readonly number[],
): CarriedEntry[] {
  const entries: CarriedEntry[] = [];
  const partial = new Map<
    string,
    { label: string; remaining: number; bundle: number; hundredths: number }
  >();
  for (const [index, entry] of equipment.entries()) {
    const definition = items.get(entry.item);
    if (!definition) continue;
    const spent = spentAmmo?.[index] ?? 0;
    if (definition.kind === 'ammunition' && spent > 0) {
      const stack = partial.get(entry.item) ?? {
        label: definition.name,
        remaining: 0,
        bundle: definition.ammunition.count,
        hundredths: Math.round(definition.weightLb * 100),
      };
      stack.remaining += Math.max(0, entry.quantity * stack.bundle - spent);
      partial.set(entry.item, stack);
      continue;
    }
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
  for (const [itemId, stack] of partial) {
    if (!stack.remaining) continue;
    entries.push({
      label: stack.label + ' (' + stack.remaining + ' remaining in opened bundles)',
      itemId,
      quantity: 1,
      unitLb: Math.round((stack.remaining * stack.hundredths) / stack.bundle) / 100,
      provenance: 'implementation',
    });
  }
  return entries;
}

/**
 * A character's load: carried weight with its lines, against the carrying capacity from
 * Strength and size (SRD 5.2.1 p. 178). Undefined for a stat block.
 */
export function characterLoad(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
  spentAmmo?: readonly number[],
  supplies?: readonly { item: 'holy-water' | 'incense'; remaining: number }[],
): Load | undefined {
  if (!template.character) return undefined;
  const entries = carriedEntries(template.character.equipment, catalog.items, spentAmmo);
  // These balances already include loose items, pack contents and separately
  // acquired components. Replace the matching starting lines exactly once.
  if (supplies?.length) {
    const balances = new Map<string, number>();
    for (const s of supplies) balances.set(s.item, (balances.get(s.item) ?? 0) + s.remaining);
    for (let i = entries.length - 1; i >= 0; i--) {
      const id = entries[i]!.itemId;
      if (id && balances.has(id)) entries.splice(i, 1);
    }
    for (const [itemId, quantity] of balances) {
      const item = catalog.items.get(itemId);
      if (item && quantity)
        entries.push({
          itemId,
          label: item.name,
          quantity,
          unitLb: item.weightLb,
          provenance: item.provenance,
        });
    }
  }
  // The final Strength: an increase from the character's origins raises its capacity (C3a).
  const strength = creatureStatistics(template, catalog).abilities?.strength ?? 10;
  // Powerful Build counts the character as larger (C3b).
  const adjustments = (templateBuild(template, catalog)?.contributions ?? []).flatMap((c) =>
    c.target === 'carrying-size'
      ? [{ steps: c.steps, label: c.label, provenance: c.provenance }]
      : [],
  );
  return load(entries, template.character.coins, strength, template.size, adjustments);
}

/**
 * Attack bonus and damage with each weapon in a character's starting equipment (C3c), in list
 * order with packs expanded into their contents: a weapon, or a focus that is also one (an Arcane
 * Focus staff is a Quarterstaff). Weapon
 * proficiency comes from class and feature grants. Worn armor can affect the attack roll.
 * Undefined for a stat block, whose attacks arrive with monster statistics.
 */
export function characterWeaponAttacks(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
  currentDefenses?: Defenses,
): WeaponAttack[] | undefined {
  const character = template.character;
  if (!character) return undefined;
  const stats = creatureStatistics(template, catalog);
  const proficiencies = characterWeaponProficiencies(template, catalog);
  // Bonuses such as Archery's +2 with Ranged weapons (C3d).
  const contributions = templateBuild(template, catalog)?.contributions ?? [];
  const attacks: WeaponAttack[] = [];
  const wearingShield = !!startingWornEquipment(template, catalog.items).shield;
  const penalties = (currentDefenses ?? characterDefenses(template, catalog))?.penalties ?? [];
  // A pack stands for its contents (ADR 0029): read the same expanded entries as carried weight.
  for (const entry of startingCarriedEntries(template, catalog.items) ?? []) {
    const definition = entry.itemId === undefined ? undefined : catalog.items.get(entry.itemId);
    const weapon =
      definition?.kind === 'focus' && definition.focus.weapon !== undefined
        ? catalog.items.get(definition.focus.weapon)
        : definition;
    if (!definition || weapon?.kind !== 'weapon') continue;
    const ref = {
      id: weapon.id,
      name: definition.name,
      provenance: weapon.provenance,
      spec: weapon.weapon,
    };
    const attack = weaponAttack(
      stats,
      ref,
      weaponProficient(proficiencies, ref),
      contributions,
      wearingShield,
    );
    attacks.push({
      ...attack,
      edges: [...attack.edges, ...armorTestEdges(penalties, attack.ability)],
    });
  }
  return attacks;
}

/** Long Rest practice (SRD pp. 29, 48, 54, 58–59, 62). Keep the base choice
 * and the level-four pick in the same order as the original class keys.
 * Supplying a list never adds a grant the build did not already have. */
function masterySlots(template: CreatureTemplate) {
  const character = template.character;
  if (!character || character.classes.length !== 1) return;
  const name = character.classes[0]!.class;
  if (!['fighter', 'rogue', 'barbarian', 'ranger', 'paladin'].includes(name)) return;
  const first = name + '.weapon-mastery',
    later = name + '.weapon-mastery-4';
  const baseCount = name === 'fighter' ? 3 : 2;
  const drills = name === 'fighter' || name === 'barbarian';
  const keys = [first];
  if (drills && character.classes[0]!.level >= 4) keys.push(later);
  const ids: string[] = [];
  for (const key of keys) {
    const group = character.choices[key];
    const size = key === later ? 1 : baseCount;
    if (!Array.isArray(group) || group.length !== size) return;
    for (const weapon of group) {
      if (typeof weapon !== 'string') return;
      ids.push(weapon);
    }
  }
  return {
    key: first,
    later,
    baseCount,
    meleeOnly: name === 'barbarian',
    ids,
    proficientOnly: name === 'rogue',
    limit: drills ? 1 : 2,
  };
}

export function masteryPractice(template: CreatureTemplate, catalog: CharacterCatalog) {
  const slots = masterySlots(template);
  if (!slots) return;
  const proficiencies = characterWeaponProficiencies(template, catalog);
  const choices = [...catalog.items.values()]
    .flatMap((item) => {
      if (item.kind !== 'weapon' || (slots.meleeOnly && item.weapon.type !== 'melee')) return [];
      if (
        slots.proficientOnly &&
        !weaponProficient(proficiencies, { id: item.id, spec: item.weapon })
      )
        return [];
      return [{ id: item.id, name: item.name, mastery: item.weapon.mastery }];
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { ids: slots.ids, limit: slots.limit, choices };
}

export function validPractice(
  plan: ReturnType<typeof masteryPractice>,
  ids: readonly string[],
): boolean {
  return (
    !!plan &&
    ids.length === plan.ids.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => plan.choices.some((c) => c.id === id))
  );
}

/** Only use a validated player list. Never change the content definition. */
export function trainedTemplate(
  source: CreatureTemplate,
  ids?: readonly string[],
): CreatureTemplate {
  if (!ids || !source.character) return source;
  const slots = masterySlots(source);
  if (!slots || slots.ids.length !== ids.length) return source;
  const choices = { ...source.character.choices, [slots.key]: ids.slice(0, slots.baseCount) };
  if (ids.length > slots.baseCount) choices[slots.later] = ids.slice(slots.baseCount);
  return { ...source, character: { ...source.character, choices } };
}

/**
 * A character's weapon proficiencies: the initial class's core traits plus those features grant
 * (Protector Divine Order: Martial weapons, C3e).
 */
export function characterWeaponProficiencies(
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): readonly WeaponProficiency[] {
  const character = template.character;
  if (!character) return [];
  const build = templateBuild(template, catalog);
  return [
    ...classWeaponProficiencies(character.classes),
    ...(build?.weaponProficiencies ?? []).map((p) => p.proficiency),
  ];
}

/**
 * A character's armour and Shield training: the initial class's plus what features grant
 * (Protector Divine Order: Heavy armor, C3e). Read by Armor Class and by the armour penalties the
 * session applies to checks.
 */
export function characterArmorTraining(
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): ArmorTraining {
  const character = template.character;
  const base = character ? classArmorTraining(character.classes) : NO_ARMOR_TRAINING;
  const training = { ...base };
  for (const { armor } of templateBuild(template, catalog)?.armorTraining ?? []) {
    training[armor] = true;
  }
  return training;
}
