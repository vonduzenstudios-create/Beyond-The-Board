import type { AmmunitionType, EquipmentRecord } from '@btb/rules';
import { gearOf } from './gear';
import type { CreatureRecord } from './state';
import type { PendingEvent } from './handlers/types';
import type { SessionWorld } from './world';

function pieces(world: SessionWorld, entry: EquipmentRecord) {
  const definition = world.content.items.get(entry.item);
  if (definition?.kind !== 'ammunition') return;
  return {
    type: definition.ammunition.type,
    count: entry.quantity * definition.ammunition.count - (entry.spent ?? 0),
  };
}

/** Only character inventory has tracked pieces. A monster's stat block describes its own attack. */
export function ammunitionFor(world: SessionWorld, actor: CreatureRecord, attackId: string) {
  const item = world.content.items.get(attackId);
  if (item?.kind !== 'weapon' || !world.content.creatures.get(actor.templateId)?.character) return;
  const ammo = item.weapon.properties.ammunition;
  if (!ammo) return;
  let left = 0,
    instanceId: string | undefined;
  for (const entry of gearOf(world, actor)) {
    const stack = pieces(world, entry);
    if (!stack || stack.type !== ammo.type) continue;
    left += stack.count;
    if (stack.count && !instanceId) instanceId = entry.instanceId;
  }
  return { left, type: ammo.type, instanceId };
}

/** On the actual attack roll, never the preview, damage roll or target selection. */
export function ammunitionSpent(
  world: SessionWorld,
  actor: CreatureRecord,
  attackId: string,
): PendingEvent | undefined {
  const ammo = ammunitionFor(world, actor, attackId);
  if (!ammo?.instanceId) return;
  const gear = gearOf(world, actor).map((g) =>
    g.instanceId === ammo.instanceId
      ? { ...g, spent: (g.spent ?? 0) + 1, fired: (g.fired ?? 0) + 1 }
      : g,
  );
  return {
    type: 'AmmunitionSpent',
    audience: { kind: 'server' },
    payload: { characterId: actor.entityId, gear, locationId: actor.locationId },
  };
}

/** One search for the encounter. Round down once per type, even across stacks. */
export function recoverable(world: SessionWorld, actor: CreatureRecord) {
  const shots = new Map<AmmunitionType, number>();
  const gear = gearOf(world, actor);
  for (const g of gear) {
    const stack = pieces(world, g);
    if (stack && g.fired) shots.set(stack.type, (shots.get(stack.type) ?? 0) + g.fired);
  }
  let count = 0;
  for (const [type, used] of shots) {
    const half = Math.floor(used / 2);
    count += half;
    shots.set(type, half);
  }
  const recovered = gear.map((g) => {
    if (!g.fired) return g;
    const stack = pieces(world, g)!;
    const left = shots.get(stack.type) ?? 0;
    const amount = Math.min(g.fired, left);
    shots.set(stack.type, left - amount);
    const { spent, fired: _fired, ...rest } = g;
    return { ...rest, spent: (spent ?? 0) - amount };
  });
  return { count, gear: recovered };
}
