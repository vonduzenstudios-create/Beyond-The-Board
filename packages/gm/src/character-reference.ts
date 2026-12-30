import { isSheetQuestion } from '@btb/core';
import { creatureStatistics, type KnownSpell } from '@btb/content';
import {
  AbilitySchema,
  abilitySummary,
  characterLevel,
  passivePerception,
  savingThrowModifiers,
  skillTotals,
  totalOf,
} from '@btb/rules';
import {
  combatLoadout,
  exhaustionPenalty,
  extendedBook,
  preparedBuild,
  profileOf,
  resourceLimitsOf,
  type AdjudicationRecord,
  type CreatureRecord,
  type SessionState,
  type SessionWorld,
} from '@btb/session';

/** Whole requests only. Never turn an action, an NPC question, or an existing check into advice. */
export function asksForSheetAdvice(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
) {
  const actor = state.creatures[record.actorId];
  if (
    state.gameMasterId !== 'aldric' ||
    !actor?.controlledBy ||
    !world.content.creatures.get(actor.templateId)?.character?.background ||
    state.encounter ||
    record.combatChoice ||
    record.clarification ||
    record.check ||
    record.roll ||
    record.interactionId ||
    record.targetIds.length ||
    record.participants.length ||
    (record.intentType !== 'improvise' && record.intentType !== 'talk')
  )
    return false;
  return isSheetQuestion(record.text);
}

export type CharacterReference = ReturnType<typeof characterReference>;

/** A read-only reference. Current preparation and supported casting come from the same session
 * derivations as the player's controls. No private biography, raw choices, or other party sheet. */
export function characterReference(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
) {
  const catalog = world.content;
  const template = catalog.creatures.get(actor.templateId)!;
  const character = template.character!;
  const build = preparedBuild(world, actor)!;
  const stats = creatureStatistics(template, catalog);
  const profile = profileOf(world, actor);
  const penalty = totalOf(exhaustionPenalty(actor));
  const limits = resourceLimitsOf(world, actor);
  const loadout = combatLoadout(world, actor);
  const extended = build.spellcasting.length ? extendedBook(world, state, actor) : undefined;
  const features = [
    ...build.features.map(({ feature }) => feature),
    ...(build.species?.traits ?? []),
    ...build.feats.flatMap(({ feat, answers }) =>
      feat.benefits.filter((b) => !b.when || answers[b.when.choice] === b.when.option),
    ),
  ];
  const spells = build.spellcasting.map((source) => {
    const prepared = new Set(source.prepared.map((s) => s.spell.id));
    function option({ spell, alwaysPrepared }: KnownSpell) {
      const cast = loadout.spells.find(
        (s) => s.option.id === spell.id && s.option.source === source.key,
      )?.option;
      const outside = extended?.spells.find((s) => s.id === spell.id && s.source === source.key);
      return {
        name: spell.name,
        level: spell.level,
        ...(alwaysPrepared ? { alwaysPrepared: true } : {}),
        ...(cast
          ? {
              mode: cast.kind === 'lengthy' ? 'extended' : 'combat',
              ...(cast.freeInitiate ? { freeCast: true } : {}),
              ...(cast.level ? { castLevels: cast.slots } : {}),
              ...(cast.kind === 'lengthy' && spell.ritual ? { ritual: true } : {}),
              ...(spell.components.material ? { material: spell.components.material } : {}),
              ...(outside?.unavailable ? { blocked: outside.unavailable } : {}),
              summary: cast.summary,
            }
          : { mode: 'unavailable' }),
      };
    }
    return {
      source: source.label,
      ability: source.numbers.ability,
      dc: source.numbers.saveDc.total,
      attack: source.numbers.attackBonus.total + penalty,
      cantrips: source.cantrips.map(option),
      prepared: source.prepared.map(option),
      ...(source.spellbook
        ? {
            bookOnly: source.spellbook
              .filter((s) => !prepared.has(s.spell.id))
              .map((s) => s.spell.name),
          }
        : {}),
    };
  });
  return {
    classes: character.classes.map((c) => {
      const choice = character.choices[c.class + '.subclass'];
      return {
        name: catalog.classes.get(c.class)?.name ?? c.class,
        level: c.level,
        ...(typeof choice === 'string' ? { subclass: catalog.subclasses.get(choice)?.name } : {}),
      };
    }),
    level: characterLevel(character.classes),
    background: catalog.backgrounds.get(character.background!)?.name,
    species: build.species?.definition.name,
    languages: [...build.languages.keys()],
    abilities: abilitySummary(stats),
    skills: Object.fromEntries(
      Object.entries(skillTotals(stats)).map(([skill, value]) => [skill, value + penalty]),
    ),
    tools: stats.toolProficiencies,
    passivePerception: passivePerception(stats).total,
    saves: Object.fromEntries(
      AbilitySchema.options.map((a) => [a, totalOf(savingThrowModifiers(stats, a)) + penalty]),
    ),
    armorClass: profile?.armorClass,
    speedFeet: profile?.speedFeet,
    initiative: profile && totalOf(profile.initiative),
    ...(penalty ? { exhaustionIncludedInSavesSkillsAttacksAndInitiative: penalty } : {}),
    features: features.map((f) => ({
      name: f.name,
      status: f.automation.status,
      ...(f.automation.status === 'described' ? { summary: f.summary } : {}),
    })),
    ...(build.coverage.length ? { coverage: build.coverage } : {}),
    ...(spells.length ? { spells } : {}),
    ...(limits
      ? {
          tracked: {
            hitPoints: limits.hitPointMaximum - (actor.expended?.hitPointsLost ?? 0),
            slotBalances: limits.spellSlots.map((n, i) => ({
              level: i + 1,
              left: n - (actor.expended?.spellSlots[String(i + 1)] ?? 0),
            })),
            uses: limits.uses.map((u) => ({
              name: u.name,
              left: u.uses - (actor.expended?.uses[u.id] ?? 0),
            })),
          },
        }
      : {}),
  };
}
