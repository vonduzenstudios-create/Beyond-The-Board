import { TERMS } from '@btb/core';
import type { CreatureView } from '@btb/protocol';
import {
  characterAbilityScores,
  characterArmorTraining,
  characterBuild,
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterLoad,
  characterWeaponAttacks,
  characterWeaponProficiencies,
  creatureStatistics,
  templateBuild,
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
  armorCheckEdges,
  healerKitUses,
  checkAdvantageEdges,
  checkBonusModifiers,
  COIN_DENOMINATIONS,
  languageName,
  passivePerception,
  savingThrowModifiers,
  savingThrowProficiency,
  SKILL_ABILITIES,
  skillModifiers,
  skillName,
  skillProficiency,
  skillTotals,
  toolName,
  totalOf,
  type Ability,
  type Contribution,
  type DamageDice,
  type Provenance,
  type RollModifier,
  type Skill,
  type WeaponMastery,
  type WeaponProficiency,
} from '@btb/rules';

/**
 * A read-only character sheet (C5a). The top-level fields are the card every creature has had
 * since phase 3: ability scores and skill totals. A character with a `character` section, read
 * with the content catalog, also has `details`: everything the existing derivations give, each
 * total with its labelled parts, every feature with its automation status. Nothing is computed
 * here that the derivations (`content/src/creature.ts`, `content/src/build.ts`, `packages/rules`)
 * do not already compute; this only arranges their results for display. Plain data, so a later VR
 * panel can read the same model. The live tracker supplies current HP and remaining uses.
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
  /** The source definition's reference, "SRD 5.2.1 p. 49", where the definition gives one. */
  readonly reference?: string;
  /** "SRD 5.2.1", "Homebrew". */
  readonly provenanceLabel: string;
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
  /** Each final ability score with its parts: the base, then each increase with its source. */
  readonly abilityScores: readonly {
    readonly ability: Ability;
    readonly name: string;
    readonly score: SheetTotal;
  }[];
  readonly savingThrows: readonly {
    readonly ability: Ability;
    readonly name: string;
    readonly total: number;
    readonly parts: readonly RollModifier[];
    readonly proficient: boolean;
  }[];
  /**
   * Each skill check with its usual ability, as check resolution adds it up (ability, proficiency
   * or Expertise, and feature bonuses such as the Thaumaturge's), and the Advantage or
   * Disadvantage that always applies to it (Remarkable Athlete, armour). The same numbers as
   * `skills` above, with their parts.
   */
  readonly skillChecks: readonly {
    readonly skill: Skill;
    readonly name: string;
    readonly ability: string;
    readonly total: number;
    readonly parts: readonly RollModifier[];
    readonly proficiency: 'none' | 'proficient' | 'expertise';
    /** "Advantage (Remarkable Athlete)". */
    readonly edges: readonly string[];
  }[];
  /** Skills with Expertise, by display name. */
  readonly expertise: readonly string[];
  readonly passivePerception: SheetTotal;
  readonly darkvision?: SheetTotal;
  readonly initiative: SheetTotal;
  /** The Hit Point maximum before temporary effects. */
  readonly hitPointMaximum: SheetTotal;
  /** "5d10". */
  readonly hitPointDice: string;
  readonly exhaustion?: number;
  readonly armorClass: SheetTotal & { readonly base: string };
  readonly speedFeet: number;
  /** The Speed with its parts (the species, an armour reduction, the floor). */
  readonly speed: SheetTotal;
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
    readonly masteryNote?: string;
    readonly proficient: boolean;
    /** Advantage or Disadvantage that always applies, such as a Heavy weapon below Strength 13. */
    readonly edges: readonly string[];
  }[];
  readonly equipment: readonly {
    readonly name: string;
    /** As authored: for ammunition, the number of bundles. */
    readonly quantity: number;
    readonly equipped: boolean;
    /** Ammunition is sold and listed in bundles: pieces per bundle (Arrows: 20, p. 96). */
    readonly bundleOf?: number;
    readonly remaining?: number;
    readonly contents?: string;
    readonly packed?: readonly { name: string; quantity: number }[];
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
  recovery?: {
    spentAmmo?: readonly number[] | undefined;
    carriedGear?: CreatureView['gear'];
    spellSupplies?: CreatureView['spellSupplies'];
    exhaustion?: number | undefined;
    dice?: readonly { die: number; left: number; count: number }[] | undefined;
  },
): CharacterSheet {
  // Final scores and sourced proficiencies for a character built from origins (C3a).
  const stats = creatureStatistics(template, catalog);
  const abilities = abilitySummary(stats);
  const printed = isCharacterCatalog(catalog)
    ? characterDetails(template, catalog, recovery?.spentAmmo, recovery?.spellSupplies)
    : undefined;
  const base =
    printed && (recovery?.spentAmmo || recovery?.carriedGear)
      ? {
          ...printed,
          equipment: printed.equipment.map((e, i) => {
            const stack = recovery.carriedGear?.[i];
            const uses = stack && healerKitUses(stack);
            if (uses !== undefined) return { ...e, contents: uses + ' kit uses remaining' };
            return e.bundleOf
              ? { ...e, remaining: e.quantity * e.bundleOf - (recovery.spentAmmo?.[i] ?? 0) }
              : e;
          }),
        }
      : printed;
  const details =
    base && recovery ? recoveredDetails(base, recovery.exhaustion ?? 0, recovery.dice) : base;
  // A built character's skill totals include feature bonuses (Thaumaturge), as checks resolve them;
  // a stat block's are the plain totals, exactly as before.
  const totals: Record<Skill, number> = details
    ? (Object.fromEntries(details.skillChecks.map((c) => [c.skill, c.total])) as Record<
        Skill,
        number
      >)
    : skillTotals(stats);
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

function recoveredDetails(
  base: CharacterDetails,
  level: number,
  dice?: readonly { die: number; left: number; count: number }[],
): CharacterDetails {
  const hitPointDice = dice?.length
    ? dice.map((d) => d.left + '/' + d.count + ' d' + d.die).join(' + ')
    : base.hitPointDice;
  if (!level) return { ...base, hitPointDice };
  const adjust = <T extends SheetTotal>(n: T, by = -level * 2): T => ({
    ...n,
    total: n.total + by,
    parts: [...n.parts, { value: by, label: 'Exhaustion ' + level, provenance: 'srd-5.2.1' }],
  });
  const speed = adjust(base.speed, -Math.min(base.speed.total, 5 * level));
  return {
    ...base,
    hitPointDice,
    exhaustion: level,
    speed,
    speedFeet: speed.total,
    ...(base.climbSpeedFeet !== undefined
      ? { climbSpeedFeet: Math.max(0, base.climbSpeedFeet - level * 5) }
      : {}),
    initiative: adjust(base.initiative),
    savingThrows: base.savingThrows.map((s) => adjust(s)),
    skillChecks: base.skillChecks.map((s) => adjust(s)),
    attacks: base.attacks.map((a) => ({ ...a, attackBonus: adjust(a.attackBonus) })),
    spellcasting: base.spellcasting.map((s) => ({ ...s, attackBonus: adjust(s.attackBonus) })),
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

/** Describe only the properties resolved by the session. SRD 5.2.1 p. 90. */
export function masteryNote(property: WeaponMastery): string {
  switch (property) {
    case 'nick':
      return 'The extra Light attack uses your Attack action and leaves your Bonus Action free.';
    case 'cleave':
      return 'Before a direct attack, choose a second foe in reach within 5 ft of the first. On a hit, swing at the second foe once per turn without a positive ability bonus to damage.';
    case 'push':
      return 'Choose 5 or 10 ft before a hit to push a Large or smaller foe straight away along a row, column or diagonal. Obstacles can shorten the push.';
    case 'topple':
      return 'Choose Topple before a hit to force a Constitution save. On a failure the target falls Prone.';
    case 'graze':
      return 'Choose Graze in Spellbook or beside your selected weapon to deal your positive attack ability modifier in damage on a miss.';
    case 'slow':
      return 'Choose Slow in Spellbook or beside your selected weapon to reduce Speed by 10 ft on a damaging hit until your next turn.';
    case 'sap':
      return 'A hit gives the target Disadvantage on its next attack before your next turn.';
    case 'vex':
      return 'Deal damage on a hit to gain Advantage on your next attack against that target through the end of your next turn.';
    default:
      return 'Sheet only. The game does not resolve this property yet.';
  }
}

function characterDetails(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
  spentAmmo?: readonly number[],
  supplies?: CreatureView['spellSupplies'],
): CharacterDetails | undefined {
  const character = template.character;
  if (!character) return undefined;
  const stats = creatureStatistics(template, catalog);
  const build = characterBuild(template, catalog);
  const hitPoints = characterHitPoints(template, catalog);
  const defenses = characterDefenses(template, catalog);
  if (!hitPoints || !defenses) return undefined;
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const contributions: readonly Contribution[] =
    templateBuild(template, catalog)?.contributions ?? [];
  const scoreParts = characterAbilityScores(template, catalog)?.parts;
  const load = characterLoad(template, catalog, spentAmmo, supplies);
  const equipment: CharacterDetails['equipment'][number][] = character.equipment.map(
    (entry, index) => {
      const definition = catalog.items.get(entry.item);
      const stock = supplies?.filter((s) => s.index === index);
      const direct = stock?.find((s) => s.item === entry.item);
      const packed =
        definition?.kind === 'pack' && stock?.length
          ? stock
              .map((s) => (catalog.items.get(s.item)?.name ?? s.item) + ' × ' + s.remaining)
              .join(' · ')
          : undefined;
      return {
        name: definition?.name ?? entry.item,
        quantity: entry.quantity,
        equipped: entry.equipped,
        ...(definition?.kind === 'ammunition' ? { bundleOf: definition.ammunition.count } : {}),
        ...(direct ? { remaining: direct.remaining } : {}),
        ...(packed ? { contents: 'In pack · ' + packed } : {}),
        ...(definition?.kind === 'pack'
          ? {
              packed: definition.contents.map((part) => ({
                name: catalog.items.get(part.item)?.name ?? part.item,
                quantity:
                  stock?.find((s) => s.item === part.item)?.remaining ??
                  part.quantity * entry.quantity,
              })),
            }
          : {}),
      };
    },
  );
  for (const s of supplies ?? []) {
    if (s.index === undefined)
      equipment.push({
        name: catalog.items.get(s.item)?.name ?? s.item,
        quantity: 1,
        equipped: false,
        remaining: s.remaining,
      });
  }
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
      ...referenceOf(classReference(catalog, feature)),
      provenanceLabel: provenanceLabel(provenance),
      ...(feature.level !== undefined ? { level: feature.level } : {}),
      summary: feature.summary,
      provenance,
      automation: automation(feature.automation),
    })),
    ...(build?.species
      ? build.species.traits.map((trait) => ({
          name: trait.name,
          source: `${build.species!.definition.name} species`,
          ...referenceOf(build.species!.definition.reference),
          provenanceLabel: provenanceLabel(build.species!.definition.provenance),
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
          ...referenceOf(feat.reference),
          provenanceLabel: provenanceLabel(feat.provenance),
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
    abilityScores: AbilitySchema.options.map((ability) => {
      const parts = scoreParts?.[ability] ?? [
        {
          value: stats.abilities?.[ability] ?? 10,
          label: 'Score',
          provenance: template.provenance,
        },
      ];
      return { ability, name: ABILITY_NAMES[ability], score: { total: totalOf(parts), parts } };
    }),
    savingThrows: AbilitySchema.options.map((ability) => {
      const parts = savingThrowModifiers(stats, ability);
      return {
        ability,
        name: ABILITY_NAMES[ability],
        total: totalOf(parts),
        parts,
        proficient: savingThrowProficiency(stats, ability) !== 'none',
      };
    }),
    skillChecks: (Object.keys(SKILL_ABILITIES) as Skill[]).map((skill) => {
      // The same parts as check resolution (session/src/adjudication/resolution.ts).
      const check = { ability: SKILL_ABILITIES[skill], skill };
      const parts = [...skillModifiers(stats, skill), ...checkBonusModifiers(contributions, check)];
      const edges = [
        ...checkAdvantageEdges(contributions, check),
        ...armorCheckEdges(defenses.penalties, check),
      ];
      return {
        skill,
        name: skillName(skill),
        ability: ABILITY_NAMES[SKILL_ABILITIES[skill]].slice(0, 3),
        total: totalOf(parts),
        parts,
        proficiency: skillProficiency(stats, skill),
        edges: edges.map((edge) => `${capitalize(edge.effect)} (${edge.label})`),
      };
    }),
    expertise: (stats.expertise ?? []).map(skillName),
    passivePerception: passivePerception(stats),
    ...(build?.darkvision
      ? { darkvision: { total: build.darkvision.value, parts: [build.darkvision] } }
      : {}),
    initiative: { total: totalOf(initiative), parts: initiative },
    hitPointMaximum: hitPoints.maximum,
    hitPointDice: hitPoints.hitPointDice.map((pool) => `${pool.count}d${pool.die}`).join(' + '),
    armorClass: {
      total: defenses.armorClass.total,
      parts: defenses.armorClass.parts,
      base: defenses.armorClass.base,
    },
    speedFeet: defenses.speed.total,
    speed: defenses.speed,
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
    attacks: (characterWeaponAttacks(template, catalog, defenses) ?? []).map((attack) => {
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
        ...(masteries.has(attack.weapon.id)
          ? { mastery: capitalize(attack.mastery), masteryNote: masteryNote(attack.mastery) }
          : {}),
        proficient: attack.proficient,
        edges: attack.blockedByShield
          ? ['Stow your shield between encounters to use this weapon.']
          : attack.edges.map((edge) => `${capitalize(edge.effect)} (${edge.label})`),
      };
    }),
    equipment,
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

/** Display names of provenance tags (PROJECT_VISION.md §5). */
export const PROVENANCE_LABELS: Readonly<Record<Provenance, string>> = {
  'srd-5.2.1': 'SRD 5.2.1',
  'srd-optional': 'SRD optional rule',
  campaign: 'Campaign setting',
  'gm-ruling': `${TERMS.gameMasterShort} ruling`,
  homebrew: 'Homebrew',
  'rule-of-cool': TERMS.ruleOfCool,
  implementation: 'Implementation',
};

export function provenanceLabel(provenance: Provenance): string {
  return PROVENANCE_LABELS[provenance];
}

/** The reference of the class or subclass that defines this feature object, if any. */
function classReference(
  catalog: CharacterCatalog,
  feature: unknown,
): { readonly document: 'srd-5.2.1'; readonly page: number } | undefined {
  for (const definition of [
    ...(catalog.classes?.values() ?? []),
    ...(catalog.subclasses?.values() ?? []),
  ]) {
    if ((definition.features as readonly unknown[]).includes(feature)) return definition.reference;
  }
  return undefined;
}

function referenceOf(
  reference: { readonly document: 'srd-5.2.1'; readonly page: number } | undefined,
): { reference?: string } {
  return reference
    ? { reference: `${provenanceLabel(reference.document)} p. ${reference.page}` }
    : {};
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
