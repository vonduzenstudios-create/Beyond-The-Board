import type { Disguise } from '@btb/content';
import { knowledgeOf, type CreatureRecord, type HolderKey, type SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * Disguised creatures (ADR 0024 §2, R5). A creature with an authored disguise passes for something
 * else until a knowledge holder knows the secret that reveals it. The disguise is about how it
 * looks and what it is taken for: its name, description, kind of creature and allegiance. Where it
 * stands, its size and what it does stay engine facts, the same for everyone.
 *
 * Who is fooled is a question of knowledge, so every check names the holders whose knowledge
 * counts: the party for what the whole table sees and hears, plus a character for what that
 * character's player alone sees. Provenance: `implementation`.
 */

/** The disguise authored for a creature, if any. */
export function disguiseOf(world: SessionWorld, entityId: string): Disguise | undefined {
  return world.adventure.placements.find((placement) => placement.entityId === entityId)?.disguise;
}

/** Whether the disguise still fools every one of these holders (none of them knows the secret). */
export function disguiseHolds(
  world: SessionWorld,
  state: SessionState,
  entityId: string,
  holders: readonly HolderKey[] = ['party'],
): boolean {
  const disguise = disguiseOf(world, entityId);
  if (!disguise) return false;
  return !holders.some((key) =>
    knowledgeOf(state, key).discoveredSecrets.includes(disguise.revealedBy),
  );
}

/** What it really is called: a name given in play, else its template's. */
export function trueName(world: SessionWorld, creature: CreatureRecord): string {
  return (
    creature.name ?? world.content.creatures.get(creature.templateId)?.name ?? creature.entityId
  );
}

/** What it really looks like: its NPC description, else its template's. */
export function trueDescription(world: SessionWorld, creature: CreatureRecord): string {
  return (
    world.adventure.placements.find((placement) => placement.entityId === creature.entityId)?.npc
      ?.description ??
    world.content.creatures.get(creature.templateId)?.description ??
    ''
  );
}

/** What these holders call it: the disguise while it fools them, else its true name. */
export function shownName(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  holders: readonly HolderKey[] = ['party'],
): string {
  return disguiseHolds(world, state, creature.entityId, holders)
    ? disguiseOf(world, creature.entityId)!.name
    : trueName(world, creature);
}

/** What these holders see of it: the disguise while it fools them, else its description. */
export function shownDescription(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  holders: readonly HolderKey[] = ['party'],
): string {
  return disguiseHolds(world, state, creature.entityId, holders)
    ? disguiseOf(world, creature.entityId)!.description
    : trueDescription(world, creature);
}

/** The name of a creature or an object, as the party knows it: for messages the table reads. */
export function shownNameOf(world: SessionWorld, state: SessionState, id: string): string {
  const creature = state.creatures[id] ?? state.departed?.[id];
  if (creature) return shownName(world, state, creature);
  return world.adventure.objects.find((object) => object.id === id)?.name ?? id;
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The creature whose true identity a piece of prose names while its disguise still fools these
 * holders, if any: its true name or its template's name, as whole words. A word the disguise
 * itself uses never counts ("the old woman" may be both what it seems and part of what it is).
 * Generic: it reads only the adventure's own names, never a word list.
 */
export function proseUnmasks(
  world: SessionWorld,
  state: SessionState,
  text: string,
  holders: readonly HolderKey[] = ['party'],
): string | undefined {
  const prose = text.toLowerCase().replace(/[’']/g, "'");
  for (const creature of Object.values(state.creatures)) {
    if (!disguiseHolds(world, state, creature.entityId, holders)) continue;
    const disguise = disguiseOf(world, creature.entityId)!;
    const cover = `${disguise.name} ${disguise.description}`.toLowerCase();
    const names = [
      trueName(world, creature),
      world.content.creatures.get(creature.templateId)?.name,
    ]
      .filter((name): name is string => name !== undefined)
      .map((name) => name.toLowerCase().replace(/[’']/g, "'"))
      .filter((name) => name.length >= 3 && !new RegExp(`\\b${escape(name)}\\b`).test(cover));
    if (names.some((name) => new RegExp(`\\b${escape(name)}\\b`).test(prose))) {
      return creature.entityId;
    }
  }
  return undefined;
}
