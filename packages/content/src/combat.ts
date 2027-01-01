import { characterBuild } from './build';
import {
  initiativeModifiers,
  abilityModifier,
  armorCheckEdges,
  boundedLabel,
  type RollEdge,
  type CombatAttack,
  type DamageDefenses,
  type RollModifier,
  type WeaponAttack,
} from '@btb/rules';
import {
  characterDefenses,
  characterHitPoints,
  characterInitiative,
  characterWeaponAttacks,
  creatureStatistics,
  type CharacterCatalog,
  type CreatureTemplate,
} from './creature';

/**
 * Everything combat reads about a creature (ADR 0035), from one place: a character's derived
 * numbers (Armor Class from what it wears, Hit Points from its class and Constitution, Initiative
 * with its feats, an attack for each weapon it starts with) or a stat block's numbers as written.
 * Undefined for a template with neither, which cannot fight yet.
 */
export interface CombatProfile {
  readonly armorClass: number;
  readonly hitPointMaximum: number;
  readonly damageDefenses?: DamageDefenses;
  readonly initiative: readonly RollModifier[];
  readonly initiativeEdges?: readonly RollEdge[];
  /** Speed in feet on its turn. */
  readonly speedFeet: number;
  /** For ties in Initiative (an implementation order, `INITIATIVE_TIE_PROVENANCE`). */
  readonly dexterity: number;
  readonly attacks: readonly CombatAttack[];
}

function fromWeapon(
  attack: WeaponAttack,
  mastered: boolean,
  modifier: number,
  proficiency: number,
): CombatAttack | undefined {
  const { weapon, damage } = attack;
  // A Melee weapon is used in melee; throwing it is not supported yet.
  const type = weapon.spec.type;
  if (type === 'ranged' && !attack.range) return undefined;
  return {
    id: weapon.id,
    ...(attack.blockedByShield ? { blockedByShield: true as const } : {}),
    vex: mastered && weapon.spec.mastery === 'vex',
    sap: mastered && weapon.spec.mastery === 'sap',
    slow: mastered && weapon.spec.mastery === 'slow',
    ...(mastered && weapon.spec.mastery === 'push' ? { push: true as const } : {}),
    ...(mastered && weapon.spec.mastery === 'cleave' ? { cleave: true as const } : {}),
    ...(mastered && weapon.spec.mastery === 'topple'
      ? { toppleDc: 8 + proficiency + modifier }
      : {}),
    ...(mastered && weapon.spec.mastery === 'graze' && modifier > 0
      ? { grazeDamage: modifier }
      : {}),
    nick: mastered && weapon.spec.mastery === 'nick',
    finesse: weapon.spec.properties.finesse,
    light: weapon.spec.properties.light,
    ...(type === 'melee' && weapon.spec.properties.twoHanded ? { requiresTwoHands: true } : {}),
    name: weapon.name,
    attackAbility: attack.ability === 'strength' ? 'strength' : 'dexterity',
    ...(type === 'melee' && damage.versatileDice ? { versatileDice: damage.versatileDice } : {}),
    type,
    provenance: weapon.provenance,
    attackBonus: attack.attackBonus,
    damage: damage.dice
      ? { kind: 'dice', dice: damage.dice, modifier: damage.modifier.parts, type: damage.type }
      : { kind: 'average', amount: damage.flat ?? 0, type: damage.type },
    ...(type === 'melee' ? { reachFeet: attack.reachFeet ?? 5 } : { range: attack.range }),
    edges: attack.edges,
  };
}

export function combatProfile(
  template: CreatureTemplate,
  catalog: CharacterCatalog,
): CombatProfile | undefined {
  const stats = creatureStatistics(template, catalog);
  const dexterity = stats.abilities?.dexterity ?? 10;
  if (template.character) {
    const defenses = characterDefenses(template, catalog);
    const hitPoints = characterHitPoints(template, catalog);
    if (!defenses || !hitPoints) return undefined;
    const build = characterBuild(template, catalog);
    const masteries = build?.weaponMasteries;
    const resistances = (build?.contributions ?? []).flatMap((c) =>
      c.target === 'damage-resistance' ? [c.damageType] : [],
    );
    // Initiative is a Dexterity check without a skill. Stealth-only penalties stay out.
    const initiativeEdges = armorCheckEdges(defenses.penalties, { ability: 'dexterity' });
    for (const effect of build?.contributions ?? []) {
      if (effect.target === 'advantage' && effect.on.roll === 'initiative') {
        initiativeEdges.push({
          effect: 'advantage',
          label: boundedLabel(effect.label),
          provenance: effect.provenance,
        });
      }
    }
    const attacks: CombatAttack[] = [];
    for (const weaponAttack of characterWeaponAttacks(template, catalog, defenses) ?? []) {
      const attack = fromWeapon(
        weaponAttack,
        !!masteries?.has(weaponAttack.weapon.id),
        abilityModifier(stats.abilities?.[weaponAttack.ability] ?? 10),
        stats.proficiencyBonus,
      );
      // Two daggers are one way to attack.
      if (attack && !attacks.some((known) => known.id === attack.id))
        attacks.push(
          attack.light && build?.combatFeatures.has('two-weapon-fighting')
            ? { ...attack, twoWeaponFighting: true }
            : attack,
        );
    }
    return {
      armorClass: defenses.armorClass.total,
      ...(resistances.length ? { damageDefenses: { resistances } } : {}),
      hitPointMaximum: hitPoints.maximum.total,
      initiative: characterInitiative(template, catalog),
      ...(initiativeEdges.length ? { initiativeEdges } : {}),
      speedFeet: defenses.speed.total,
      dexterity,
      attacks,
    };
  }
  const block = template.combat;
  if (!block) return undefined;
  const initiative: RollModifier[] =
    block.initiative !== undefined
      ? [{ value: block.initiative, label: 'Initiative', provenance: template.provenance }]
      : initiativeModifiers(stats);
  return {
    armorClass: block.armorClass,
    ...(block.damageDefenses ? { damageDefenses: block.damageDefenses } : {}),
    hitPointMaximum: block.hitPoints,
    initiative,
    speedFeet: template.speedFeet,
    dexterity,
    attacks: block.attacks.map((attack): CombatAttack => ({
      id: attack.id,
      name: attack.name,
      type: attack.type,
      provenance: template.provenance,
      attackBonus: {
        total: attack.bonus,
        parts: [{ value: attack.bonus, label: attack.name, provenance: template.provenance }],
      },
      damage: { kind: 'average', amount: attack.damage.average, type: attack.damage.type },
      ...(attack.type === 'melee' ? { reachFeet: attack.reachFeet ?? 5 } : { range: attack.range }),
      edges: [],
      allyAdjacentAdvantage: attack.allyAdjacentAdvantage,
    })),
  };
}
