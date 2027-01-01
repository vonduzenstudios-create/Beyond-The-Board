import { type CreatureTemplate, startingEquipmentProblems, trainedTemplate } from '@btb/content';
import { armorChangeCost, healerKitUses, type EquipmentRecord } from '@btb/rules';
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

/** Spell consumption predates equipment instances. Read those counters once
 * in the same order as the sheet. Loose supplies and contents of packs
 * retain their original stack index, even after the last piece is spent. */
export function spellSupplies(world: SessionWorld, actor: CreatureRecord) {
  const spent = { 'holy-water': actor.holyWaterSpent ?? 0, incense: actor.incenseSpent ?? 0 };
  type Supply = { item: keyof typeof spent; index?: number; remaining: number };
  const supplies: Supply[] = [];
  const collect = (item: string, count: number, index?: number) => {
    if (item !== 'holy-water' && item !== 'incense') return;
    const consumed = Math.min(count, spent[item]);
    spent[item] -= consumed;
    supplies.push({ item, remaining: count - consumed, ...(index !== undefined ? { index } : {}) });
  };
  for (const [index, g] of gearOf(world, actor).entries()) {
    const item = world.content.items.get(g.item);
    if (item?.kind === 'pack')
      for (const inner of item.contents) collect(inner.item, inner.quantity * g.quantity, index);
    else if (item) collect(g.item, g.quantity, index);
  }
  if (actor.incenseAcquired) collect('incense', actor.incenseAcquired);
  return supplies;
}

/** Apply session-owned equipment without altering the bundled definition. */
export function equippedTemplate(world: SessionWorld, actor: CreatureRecord): CreatureTemplate {
  const source = trainedTemplate(requireTemplate(world, actor.templateId), actor.masteryWeapons);
  if (!actor.gear || !source.character) return source;
  return {
    ...source,
    character: {
      ...source.character,
      equipment: actor.gear.map(({ item, quantity, equipped }) => ({ item, quantity, equipped })),
    },
  };
}

/** Only worn flags and ammunition or kit counters can change. Do not let restores inject items,
 * edit quantities, or use another creature's identifiers. */
export function gearProblems(world: SessionWorld, actor: CreatureRecord): string[] {
  const gear = actor.gear;
  if (!gear) return actor.searchLocation ? ['No ammunition record for search.'] : [];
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
  for (const stack of gear) {
    if (stack.kitSpent !== undefined && (healerKitUses(stack) ?? -1) < 0)
      return ['Invalid Healer’s Kit count.'];
    if (stack.spent === undefined && stack.fired === undefined) continue;
    const definition = world.content.items.get(stack.item);
    if (
      definition?.kind !== 'ammunition' ||
      (stack.spent ?? 0) > definition.ammunition.count * stack.quantity ||
      (stack.fired ?? 0) > (stack.spent ?? 0)
    )
      return ['Invalid ammunition count.'];
  }
  if (
    !!actor.searchLocation !== gear.some((g) => g.fired) ||
    (actor.searchLocation && !world.locations.has(actor.searchLocation))
  )
    return ['Invalid ammunition search location.'];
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
