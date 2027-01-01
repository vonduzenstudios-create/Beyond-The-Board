import { familiarProfile } from './familiar-forms';
import { characterResourceLimits, type ResourceLimits } from '@btb/content';
import type { ExpendedResources, ResourceRef } from '@btb/protocol';
import type { CreatureRecord } from './state';
import { requireTemplate, type SessionWorld } from './world';

/**
 * Tracked resources of party characters (C5b, ADR 0032): what each has spent of its derived
 * limits. Players record and correct it themselves (honor system); nothing else writes it yet.
 */

/**
 * The derived limits of a creature's tracked resources: a party character's from its character
 * section; any other creature's Hit Points from its character section or its stat block's combat
 * numbers (ADR 0035), which combat damage records the same way. Undefined when it has none.
 */
export function resourceLimitsOf(
  world: SessionWorld,
  creature: CreatureRecord,
): ResourceLimits | undefined {
  const template = requireTemplate(world, creature.templateId);
  const spirit = creature.familiarOf && familiarProfile(creature.templateId);
  if (spirit)
    return {
      hitPointMaximum: spirit.hitPointMaximum + (creature.aid ?? 0),
      spellSlots: [],
      uses: [],
    };
  const limits = characterResourceLimits(template, world.content);
  if (limits) {
    // A party character tracks everything; anyone else built as a character (a foe or an NPC
    // with a class) only the Hit Points combat damage records (ADR 0035).
    return creature.faction === 'party'
      ? creature.aid
        ? { ...limits, hitPointMaximum: limits.hitPointMaximum + creature.aid }
        : limits
      : { hitPointMaximum: limits.hitPointMaximum + (creature.aid ?? 0), spellSlots: [], uses: [] };
  }
  if (template.combat)
    return {
      hitPointMaximum: template.combat.hitPoints + (creature.aid ?? 0),
      spellSlots: [],
      uses: [],
    };
  return undefined;
}

/** SRD 5.2.1 pp. 32, 66. An exchange is not a spell cast. Offer only
 * current slot levels and only if there is a missing use or point. */
function exchangeSlots(
  world: SessionWorld,
  actor: CreatureRecord,
  resourceId: 'bardic-inspiration' | 'sorcery-points',
) {
  const pool = { kind: 'uses', resourceId } as const;
  const spent = expendedOf(actor.expended, pool);
  if (!spent || actor.shortRest || actor.resting) return;
  const limits = resourceLimitsOf(world, actor);
  if (!limits || !limitOf(limits, pool)) return;
  const levels = limits.spellSlots
    .slice(0, 5)
    .flatMap((max, i) =>
      expendedOf(actor.expended, { kind: 'spell-slot', level: i + 1 }) < max ? [i + 1] : [],
    );
  return levels.length ? { levels, spent } : undefined;
}

export function fontSlots(world: SessionWorld, actor: CreatureRecord, enabled: boolean) {
  return enabled ? exchangeSlots(world, actor, 'bardic-inspiration')?.levels : undefined;
}

export function magicSlots(world: SessionWorld, actor: CreatureRecord, enabled: boolean) {
  if (!enabled) return;
  const offer = exchangeSlots(world, actor, 'sorcery-points');
  return offer?.levels.map((level) => ({ level, gain: Math.min(level, offer.spent) }));
}

/** The limit of one resource, or undefined when the character does not have it. */
export function limitOf(limits: ResourceLimits, resource: ResourceRef): number | undefined {
  switch (resource.kind) {
    case 'hit-points':
      return limits.hitPointMaximum;
    case 'spell-slot': {
      const count = limits.spellSlots[resource.level - 1] ?? 0;
      return count > 0 ? count : undefined;
    }
    case 'uses':
      return limits.uses.find((entry) => entry.id === resource.resourceId)?.uses;
  }
}

export function emptyExpended(): ExpendedResources {
  return { hitPointsLost: 0, spellSlots: {}, uses: {} };
}

/** How much of one resource is spent; 0 when nothing is recorded. */
export function expendedOf(expended: ExpendedResources | undefined, resource: ResourceRef): number {
  if (!expended) return 0;
  switch (resource.kind) {
    case 'hit-points':
      return expended.hitPointsLost;
    case 'spell-slot':
      return expended.spellSlots[String(resource.level)] ?? 0;
    case 'uses':
      return expended.uses[resource.resourceId] ?? 0;
  }
}

/** The record with one resource set to `amount` spent; zero entries are left out. */
export function withExpended(
  expended: ExpendedResources | undefined,
  resource: ResourceRef,
  amount: number,
): ExpendedResources {
  const current = expended ?? emptyExpended();
  const set = (record: Record<string, number>, key: string): Record<string, number> => {
    const { [key]: _old, ...rest } = record;
    return amount > 0 ? { ...rest, [key]: amount } : rest;
  };
  switch (resource.kind) {
    case 'hit-points':
      return { ...current, hitPointsLost: amount };
    case 'spell-slot':
      return { ...current, spellSlots: set(current.spellSlots, String(resource.level)) };
    case 'uses':
      return { ...current, uses: set(current.uses, resource.resourceId) };
  }
}

/** Whether a record holds nothing spent. */
export function isEmptyExpended(expended: ExpendedResources): boolean {
  return (
    expended.hitPointsLost === 0 &&
    Object.keys(expended.spellSlots).length === 0 &&
    Object.keys(expended.uses).length === 0
  );
}

/** How a resource is named in messages: "Hit Points", "level 2 spell slots", "Second Wind". */
export function resourceName(limits: ResourceLimits, resource: ResourceRef): string {
  switch (resource.kind) {
    case 'hit-points':
      return 'Hit Points';
    case 'spell-slot':
      return `level ${resource.level} spell slots`;
    case 'uses':
      return (
        limits.uses.find((entry) => entry.id === resource.resourceId)?.name ?? resource.resourceId
      );
  }
}

/** How the table's record names a resource: "Hit Points", "Level 2 spell slots", "Second Wind". */
export function resourceLabel(limits: ResourceLimits, resource: ResourceRef): string {
  return resource.kind === 'spell-slot'
    ? `Level ${resource.level} spell slots`
    : resourceName(limits, resource);
}

/**
 * Where a creature's record spends more than its current limits allow, or names a resource it
 * does not have (for example after a content edit lowered a maximum). Used by `checkInvariants`,
 * so a save that no longer fits the content is refused rather than silently changed.
 */
export function expendedProblems(world: SessionWorld, creature: CreatureRecord): string[] {
  if (
    creature.temporaryHp &&
    (creature.faction !== 'party' || creature.familiarOf || !resourceLimitsOf(world, creature))
  )
    return [`${creature.entityId} has temporary HP without a tracked party character`];
  const expended = creature.expended;
  if (!expended) return [];
  const id = creature.entityId;
  const limits = resourceLimitsOf(world, creature);
  if (!limits) return [`${id} has spent resources but has none tracked`];
  const problems: string[] = [];
  const check = (resource: ResourceRef, amount: number) => {
    const limit = limitOf(limits, resource);
    if (limit === undefined)
      problems.push(`${id} has spent ${resourceName(limits, resource)} it does not have`);
    else if (amount > limit)
      problems.push(`${id} has spent ${amount} ${resourceName(limits, resource)} of ${limit}`);
  };
  if (expended.hitPointsLost > 0) check({ kind: 'hit-points' }, expended.hitPointsLost);
  for (const [level, amount] of Object.entries(expended.spellSlots))
    check({ kind: 'spell-slot', level: Number(level) }, amount);
  for (const [resourceId, amount] of Object.entries(expended.uses))
    check({ kind: 'uses', resourceId }, amount);
  return problems;
}
