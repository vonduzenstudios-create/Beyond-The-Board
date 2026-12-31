import { type CreatureTemplate, startingEquipmentProblems } from '@btb/content';
import { armorChangeCost, type EquipmentRecord } from '@btb/rules';
import type { CreatureRecord, SessionState } from './state';
import { requireTemplate, type SessionWorld } from './world';

/** Lazy defaults keep old snapshots readable. The source and position disambiguate duplicates. */
function startingGear(actor: CreatureRecord, template: CreatureTemplate): EquipmentRecord[] {
  return (template.character?.equipment ?? []).map((entry, index) => ({
    ...entry,
    instanceId: [actor.entityId, actor.templateId, index, entry.item].join(':'),
  }));
}
export function gearOf(world: SessionWorld, actor: CreatureRecord): EquipmentRecord[] {
  if (actor.familiarOf) return [];
  return actor.gear ?? startingGear(actor, requireTemplate(world, actor.templateId));
}

/** Apply session-owned equipment without altering the bundled definition. */
export function equippedTemplate(world: SessionWorld, actor: CreatureRecord): CreatureTemplate {
  const source = requireTemplate(world, actor.templateId);
  if (!actor.gear || !source.character) return source;
  return {
    ...source,
    character: {
      ...source.character,
      equipment: actor.gear.map(({ item, quantity, equipped }) => ({ item, quantity, equipped })),
    },
  };
}

/** This operation changes only worn flags. Do not let restores inject items,
 * edit quantities, or use another creature's identifiers. */
export function gearProblems(world: SessionWorld, actor: CreatureRecord): string[] {
  const gear = actor.gear;
  if (!gear) return [];
  const template = requireTemplate(world, actor.templateId);
  const initial = startingGear(actor, template);
  if (
    !template.character ||
    gear.length !== initial.length ||
    initial.some((entry, i) => {
      const current = gear[i];
      return (
        current?.instanceId !== entry.instanceId ||
        current.item !== entry.item ||
        current.quantity !== entry.quantity
      );
    })
  )
    return ['Equipment differs from the character’s original items.'];
  return startingEquipmentProblems(equippedTemplate(world, actor), world.content);
}

export function changeCost(world: SessionWorld, entry: EquipmentRecord) {
  const definition = world.content.items.get(entry.item);
  if (
    entry.quantity !== 1 ||
    !definition ||
    (definition.kind !== 'armor' && definition.kind !== 'shield')
  )
    return undefined;
  return armorChangeCost(
    definition.kind === 'shield' ? 'shield' : definition.armor.category,
    !entry.equipped,
  );
}

export function gearBusy(state: SessionState, actor: CreatureRecord) {
  return !!(
    state.encounter ||
    state.attention ||
    state.casting ||
    actor.resting ||
    actor.shortRest ||
    !state.gameMasterId
  );
}
