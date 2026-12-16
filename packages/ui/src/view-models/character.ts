import {
  characterArmorTraining,
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterLoad,
  characterWeaponAttacks,
  characterWeaponProficiencies,
  creatureStatistics,
  type Automation,
  type CharacterCatalog,
  type CreatureTemplate,
  type KnownSpell,
  type OriginCatalog,
} from '@btb/content';
import {
  ABILITY_NAMES,
  abilitySummary,
  AbilitySchema,
  COIN_DENOMINATIONS,
  languageName,
  passivePerception,
  savingThrowProficiency,
  savingThrowTotals,
  SKILL_ABILITIES,
  skillName,
  skillProficiency,
  skillTotals,
  toolName,
  totalOf,
  type Ability,
  type DamageDice,
  type Provenance,
  type RollModifier,
  type Skill,
  type WeaponProficiency,
} from '@btb/rules';

/**
 * A read-only character sheet (C5a). The top-level fields are the card every creature has had
 * since phase 3: ability scores and skill totals. A character with a `character` section, read
 * with the content catalog, also has `details`: everything the existing derivations give, each
 * total with its labelled parts, every feature with its automation status. Nothing is computed
 * here that the derivations (`content/src/creature.ts`, `content/src/build.ts`, `packages/rules`)
 * do not already compute; this only arranges their results for display. Plain data, so a later VR
 * panel can read the same model. Current Hit Points, spent slots and spent uses are not tracked
 * yet: every number here is a maximum or a definition.
 */
export interface CharacterSheet {
  readonly entityId: string;
  readonly name: string;
  readonly description: string;
  readonly proficiencyBonus: number;
  readonly abilities: readonly {
    readonly ability: Ability;
    readonly name: string;
    readonly score: number;
    readonly modifier: number;
  }[];
  readonly skills: readonly {
    readonly skill: Skill;
    readonly name: string;
    readonly ability: string;
    readonly total: number;
    readonly proficient: boolean;
  }[];
  /** A player character's full sheet; absent for a stat block or without the catalog. */
  readonly details?: CharacterDetails;
}

/** A total with the labelled, provenance-tagged parts that make it up. */
export interface SheetTotal {
  readonly total: number;
  readonly parts: readonly RollModifier[];
}

/** How far a feature is automated, in words for the sheet (ADR 0031 §5). */
export interface SheetAutomation {
  readonly status: Automation['status'];
  /** "In play", "Calculated", "GM rules on it", "Not yet". */
  readonly label: string;
  /** For `unavailable`: the systems it waits for, such as "combat". */
  readonly needs: readonly string[];
}

export interface SheetFeature {
  readonly name: string;
  /** The class, subclass, species or feat it comes from. */
  readonly source: string;
  /** The character level it is gained at, where the definition gives one. */
  readonly level?: number;
  readonly summary: string;
  readonly provenance: Provenance;
  readonly automation: SheetAutomation;
}

export interface SheetSpell {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly school: string;
  readonly alwaysPrepared: boolean;
}

export interface CharacterDetails {
  /** "Fighter 5 (Champion)". */
  readonly classLine: string;
  readonly level: number;
  readonly species?: string;
  readonly background?: string;
  readonly savingThrows: readonly {
    readonly ability: Ability;
    readonly name: string;
    readonly total: number;
    readonly proficient: boolean;
  }[];
  /** Skills with Expertise, by display name. */
  readonly expertise: readonly string[];
  readonly passivePerception: number;
  readonly initiative: SheetTotal;
  /** The Hit Point maximum (fixed Hit Points); current Hit Points are not tracked yet. */
  readonly hitPointMaximum: SheetTotal;
  /** "5d10". */
  readonly hitPointDice: string;
  readonly armorClass: SheetTotal & { readonly base: string };
  readonly speedFeet: number;
  readonly climbSpeedFeet?: number;
  /** Armour penalties in words, such as "Disadvantage on Dexterity (Stealth) checks (Chain Mail)". */
  readonly penalties: readonly string[];
  readonly armorTraining: readonly string[];
  readonly weaponProficiencies: readonly string[];
  readonly tools: readonly { readonly name: string; readonly sources: readonly string[] }[];
  readonly languages: readonly { readonly name: string; readonly sources: readonly string[] }[];
  readonly attacks: readonly {
    readonly name: string;
    readonly attackBonus: SheetTotal;
    /** "2d6 + 4 Slashing". */
    readonly damage: string;
    /** "1d8 + 4 two-handed", for a Versatile weapon. */
    readonly versatile?: string;
    /** The weapon's mastery property, when the character has chosen it. */
    readonly mastery?: string;
    readonly proficient: boolean;
    /** Advantage or Disadvantage that always applies, such as a Heavy weapon below Strength 13. */
    readonly edges: readonly string[];
  }[];
  readonly equipment: readonly {
    readonly name: string;
    readonly quantity: number;
    readonly equipped: boolean;
  }[];
  /** "518 GP". */
  readonly coins: string;
  readonly load?: {
    readonly carriedLb: number;
    readonly capacityLb: number;
    readonly withinCapacity: boolean;
  };
  readonly features: readonly SheetFeature[];
  /** Limited-use resources at the character's level: definitions only, no counters. */
  readonly resources: readonly {
    readonly name: string;
    readonly uses: number;
    /** "Short Rest: one use; Long Rest: all". */
    readonly recovery: string;
    /** Arcane Recovery's amount, in words. */
    readonly amount?: string;
  }[];
  readonly spellcasting: readonly {
    readonly label: string;
    readonly ability: string;
    readonly saveDc: SheetTotal;
    readonly attackBonus: SheetTotal;
    /** Slots per spell level, level 1 first: maxima only. */
    readonly slots: readonly number[];
    readonly cantrips: readonly SheetSpell[];
    readonly prepared: readonly SheetSpell[];
    readonly spellbook?: readonly SheetSpell[];
  }[];
  /** Levels or classes whose features are not defined yet (levels 1 to 20 stay valid). */
  readonly coverage: readonly string[];
}

export function characterSheet(
  entityId: string,
  template: CreatureTemplate,
  catalog?: OriginCatalog,
): CharacterSheet {
  // Final scores and sourced proficiencies for a character built from origins (C3a).
  const stats = creatureStatistics(template, catalog);
  const abilities = abilitySummary(stats);
  const totals = skillTotals(stats);
  const details = isCharacterCatalog(catalog) ? characterDetails(template, catalog) : undefined;
  return {
    entityId,
    name: template.name,
    description: template.description,
    proficiencyBonus: stats.proficiencyBonus,
    abilities: AbilitySchema.options.map((ability) => ({
      ability,
      name: ABILITY_NAMES[ability],
      ...abilities[ability],
    })),
    skills: (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => ({
      skill,
      name: skillName(skill),
      ability: ABILITY_NAMES[SKILL_ABILITIES[skill]].slice(0, 3),
      total: totals[skill],
      proficient: skillProficiency(stats, skill) !== 'none',
    })),
    // Absent, not undefined, so a stat block's card stays exactly as it was.
    ...(details ? { details } : {}),
  };
}

function isCharacterCatalog(catalog: OriginCatalog | undefined): catalog is CharacterCatalog {
  return catalog?.items !== undefined;
}

/** Display words for each automation status (ADR 0031 §5). */
export const AUTOMATION_LABELS: Readonly<Record<Automation['status'], string>> = {
  applied: 'In play',
  calculated: 'Calculated',
  described: 'GM rules on it',
  unavailable: 'Not yet',
};

function automation(value: Automation): SheetAutomation {
  return {
    status: value.status,
    label: AUTOMATION_LABELS[value.status],
    needs: value.status === 'unavailable' ? value.needs.map((need) => need.replace(/-/g, ' ')) : [],
  };
}

function characterDetails(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
): CharacterDetails | undefined {
  const character = template.character;
  if (!character) return undefined;
  const stats = creatureStatistics(template, catalog);
  const build = characterBuild(template, catalog);
  const hitPoints = characterHitPoints(template, catalog);
  const defenses = characterDefenses(template, catalog);
  if (!hitPoints || !defenses) return undefined;
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const saves = savingThrowTotals(stats);
  const load = characterLoad(template, catalog);
  const masteries = new Set(build?.weaponMasteries.keys() ?? []);
  const initiative = characterInitiative(template, catalog);

  const classLine = character.classes
    .map((entry) => {
      const definition = catalog.classes?.get(entry.class);
      const name = definition?.name ?? capitalize(entry.class);
      const subclassId = character.choices[`${entry.class}.subclass`];
      const subclass =
        typeof subclassId === 'string' ? catalog.subclasses?.get(subclassId)?.name : undefined;
      return `${name} ${entry.level}${subclass ? ` (${subclass})` : ''}`;
    })
    .join(' / ');

  const features: SheetFeature[] = [
    ...(build?.features ?? []).map(({ feature, source, provenance }) => ({
      name: feature.name,
      source,
      ...(feature.level !== undefined ? { level: feature.level } : {}),
      summary: feature.summary,
      provenance,
      automation: automation(feature.automation),
    })),
    ...(build?.species
      ? build.species.traits.map((trait) => ({
          name: trait.name,
          source: `${build.species!.definition.name} species`,
          ...(trait.level !== undefined ? { level: trait.level } : {}),
          summary: trait.summary,
          provenance: build.species!.definition.provenance,
          automation: automation(trait.automation),
        }))
      : []),
    ...(build?.feats ?? []).flatMap(({ feat, source, answers }) =>
      feat.benefits
        .filter((benefit) => !benefit.when || answers[benefit.when.choice] === benefit.when.option)
        .map((benefit) => ({
          name: benefit.name === feat.name ? feat.name : `${feat.name}: ${benefit.name}`,
          source: `${feat.name} feat (${source})`,
          summary: benefit.summary,
          provenance: feat.provenance,
          automation: automation(benefit.automation),
        })),
    ),
  ];

  const training = characterArmorTraining(template, catalog);

  return {
    classLine,
    level,
    ...(character.species
      ? { species: catalog.species?.get(character.species)?.name ?? character.species }
      : {}),
    ...(character.background
      ? {
          background: catalog.backgrounds?.get(character.background)?.name ?? character.background,
        }
      : {}),
    savingThrows: AbilitySchema.options.map((ability) => ({
      ability,
      name: ABILITY_NAMES[ability],
      total: saves[ability],
      proficient: savingThrowProficiency(stats, ability) !== 'none',
    })),
    expertise: (stats.expertise ?? []).map(skillName),
    passivePerception: passivePerception(stats).total,
    initiative: { total: totalOf(initiative), parts: initiative },
    hitPointMaximum: hitPoints.maximum,
    hitPointDice: hitPoints.hitPointDice.map((pool) => `${pool.count}d${pool.die}`).join(' + '),
    armorClass: {
      total: defenses.armorClass.total,
      parts: defenses.armorClass.parts,
      base: defenses.armorClass.base,
    },
    speedFeet: defenses.speed.total,
    ...(defenses.climbSpeed ? { climbSpeedFeet: defenses.climbSpeed.total } : {}),
    penalties: defenses.penalties.map(penaltyText),
    armorTraining: (['light', 'medium', 'heavy', 'shield'] as const)
      .filter((kind) => training[kind])
      .map((kind) => (kind === 'shield' ? 'Shields' : `${capitalize(kind)} armor`)),
    weaponProficiencies: unique(
      characterWeaponProficiencies(template, catalog).map((p) => weaponProficiencyText(p, catalog)),
    ),
    tools: [...(build?.tools ?? [])].map(([tool, sources]) => ({
      name: toolName(tool),
      sources: unique(sources.map((source) => source.label)),
    })),
    languages: [...(build?.languages ?? [])].map(([language, sources]) => ({
      name: languageName(language),
      sources: unique(sources.map((source) => source.label)),
    })),
    attacks: (characterWeaponAttacks(template, catalog) ?? []).map((attack) => {
      const type = capitalize(attack.damage.type);
      const modifier = attack.damage.modifier.total;
      const damage = attack.damage.dice
        ? `${diceText(attack.damage.dice)}${modifierText(modifier)} ${type}`
        : `${attack.damage.flat ?? 0} ${type}`;
      return {
        name: attack.weapon.name,
        attackBonus: attack.attackBonus,
        damage,
        ...(attack.damage.versatileDice
          ? {
              versatile: `${diceText(attack.damage.versatileDice)}${modifierText(modifier)} two-handed`,
            }
          : {}),
        ...(masteries.has(attack.weapon.id) ? { mastery: capitalize(attack.mastery) } : {}),
        proficient: attack.proficient,
        edges: attack.edges.map((edge) => `${capitalize(edge.effect)} (${edge.label})`),
      };
    }),
    equipment: character.equipment.map((entry) => ({
      name: catalog.items.get(entry.item)?.name ?? entry.item,
      quantity: entry.quantity,
      equipped: entry.equipped,
    })),
    coins: coinsText(character.coins),
    ...(load
      ? {
          load: {
            carriedLb: load.carried.totalLb,
            capacityLb: load.capacity.carryLb,
            withinCapacity: load.withinCapacity,
          },
        }
      : {}),
    features,
    resources: (build?.resources ?? []).map(({ resource, uses, amount }) => ({
      name: resource.name,
      uses,
      recovery: recoveryText(resource.recovery),
      ...(amount !== undefined && resource.amount
        ? { amount: `${resource.amount.label}: ${amount}` }
        : {}),
    })),
    spellcasting: (build?.spellcasting ?? []).map((source) => ({
      label: source.label,
      ability: ABILITY_NAMES[source.numbers.ability],
      saveDc: source.numbers.saveDc,
      attackBonus: source.numbers.attackBonus,
      slots: source.slots,
      cantrips: source.cantrips.map(sheetSpell),
      prepared: source.prepared.map(sheetSpell),
      ...(source.spellbook ? { spellbook: source.spellbook.map(sheetSpell) } : {}),
    })),
    coverage: build?.coverage ?? [],
  };
}

function sheetSpell(known: KnownSpell): SheetSpell {
  return {
    id: known.spell.id,
    name: known.spell.name,
    level: known.spell.level,
    school: capitalize(known.spell.school),
    alwaysPrepared: known.alwaysPrepared,
  };
}

function penaltyText(penalty: {
  readonly target: string;
  readonly label: string;
  readonly effect?: string;
  readonly ability?: Ability;
  readonly skill?: Skill;
}): string {
  if (penalty.target === 'ability-check' && penalty.ability && penalty.skill) {
    return `${capitalize(penalty.effect ?? '')} on ${ABILITY_NAMES[penalty.ability]} (${skillName(penalty.skill)}) checks (${penalty.label})`;
  }
  if (penalty.target === 'spellcasting') return `Cannot cast spells (${penalty.label})`;
  return `${capitalize(penalty.effect ?? 'Disadvantage')} on Strength and Dexterity tests (${penalty.label})`;
}

function weaponProficiencyText(proficiency: WeaponProficiency, catalog: CharacterCatalog): string {
  if ('weapon' in proficiency) {
    return catalog.items.get(proficiency.weapon)?.name ?? proficiency.weapon;
  }
  const base = `${capitalize(proficiency.category)} weapons`;
  const properties = proficiency.withAnyOf;
  return properties && properties.length > 0
    ? `${capitalize(proficiency.category)} weapons with ${properties.map(capitalize).join(' or ')}`
    : base;
}

function recoveryText(recovery: {
  readonly shortRest: 'none' | 'one' | 'all';
  readonly longRest: 'all';
}): string {
  const short = { none: 'none', one: 'one use', all: 'all' }[recovery.shortRest];
  return `Short Rest: ${short}; Long Rest: all`;
}

function diceText(dice: DamageDice): string {
  return `${dice.count}d${dice.die}`;
}

function modifierText(value: number): string {
  if (value === 0) return '';
  return value > 0 ? ` + ${value}` : ` − ${Math.abs(value)}`;
}

function coinsText(coins: Readonly<Record<(typeof COIN_DENOMINATIONS)[number], number>>): string {
  const parts = [...COIN_DENOMINATIONS]
    .reverse()
    .filter((denomination) => coins[denomination] > 0)
    .map((denomination) => `${coins[denomination]} ${denomination.toUpperCase()}`);
  return parts.length > 0 ? parts.join(', ') : 'None';
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1).replace(/-/g, ' ');
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** "+2", "−1", "+0". */
export function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
}
