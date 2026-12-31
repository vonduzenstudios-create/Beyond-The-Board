import { itemKey, type ItemRef, type AdventureItemRef } from '@btb/rules';
import { gearOf } from './gear';
import { keyHoldersOf } from './adjudication/consequences';
import { knowledgeOf, type SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * Who has what, read from the one authoritative record (ADR 0023 custody, ADR 0024 R4): an
 * object's `carriedBy`, key holders in `keys` and character gear. Descriptions say how someone looked
 * when the adventure began; they never decide what anyone holds now. Pure; reads state only.
 */

/** The portable objects, keys and individual equipment stacks held by this creature. */
export function itemsHeldBy(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
): ItemRef[] {
  const items: ItemRef[] = [];
  for (const object of world.adventure.objects) {
    if (state.objects[object.id]?.carriedBy === creatureId) {
      items.push({ kind: 'object', objectId: object.id });
    }
    if (keyHoldersOf(world, state, object.id).includes(creatureId)) {
      items.push({ kind: 'key', objectId: object.id });
    }
  }
  const actor = state.creatures[creatureId];
  if (actor?.faction === 'party') {
    for (const { instanceId } of gearOf(world, actor)) items.push({ kind: 'item', instanceId });
  }
  return items;
}

/** Who holds an item now (several creatures may hold copies of a key). */
export function holdersOfItem(world: SessionWorld, state: SessionState, item: ItemRef): string[] {
  if (item.kind === 'item')
    return Object.values(state.creatures)
      .filter(
        (c) =>
          c.faction === 'party' && gearOf(world, c).some((g) => g.instanceId === item.instanceId),
      )
      .map((c) => c.entityId);
  if (item.kind === 'key') return keyHoldersOf(world, state, item.objectId);
  const carrier = state.objects[item.objectId]?.carriedBy ?? null;
  return carrier === null ? [] : [carrier];
}

/** How an item is named to players: "the key to the iron door", "the lantern". */
export function itemLabel(world: SessionWorld, item: ItemRef): string {
  if (item.kind === 'item')
    return world.content.items.get(item.instanceId.split(':').at(-1)!)?.name ?? 'Equipment';
  const name = (
    world.adventure.objects.find((object) => object.id === item.objectId)?.name ?? item.objectId
  ).toLowerCase();
  return item.kind === 'key' ? `the key to the ${name}` : `the ${name}`;
}

/**
 * The party's witnessed handovers (party knowledge), oldest first. What the party saw is safe to
 * narrate; what an NPC holds unseen is not.
 */
export function witnessedHandovers(
  state: SessionState,
): readonly {
  readonly item: AdventureItemRef;
  readonly from: string | null;
  readonly to: string;
}[] {
  return knowledgeOf(state, 'party').handovers;
}

/**
 * The last handover of this item the party saw this creature take part in, if any. Several
 * creatures may hold copies of one key: seeing one copy change hands says nothing about the others,
 * so what is visible is judged per holder, never per item.
 */
function lastSeenWith(
  state: SessionState,
  creatureId: string,
  item: ItemRef,
): { readonly from: string | null; readonly to: string } | undefined {
  const key = itemKey(item);
  return witnessedHandovers(state).findLast(
    (handover) =>
      itemKey(handover.item) === key &&
      (handover.from === creatureId || handover.to === creatureId),
  );
}

/**
 * Whether the party can know that this creature holds this item now (it does hold it): a party
 * character's own things; what the party last saw it receive; or, with no handover of it seen,
 * what its authored `carrying` shows. An item it was last seen giving away and holds again unseen
 * is not visible.
 */
function holdingVisible(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
  item: ItemRef,
): boolean {
  if (state.creatures[creatureId]?.faction === 'party') return true;
  const seen = lastSeenWith(state, creatureId, item);
  if (seen) return seen.to === creatureId;
  return describedCarrying(world, creatureId).has(itemKey(item));
}

function describedCarrying(world: SessionWorld, creatureId: string): Map<string, string> {
  const placement = world.adventure.placements.find((p) => p.entityId === creatureId);
  return new Map(
    (placement?.npc?.carrying ?? []).map((entry) => [itemKey(entry.item), entry.looks]),
  );
}

/**
 * What a creature visibly has and has given up, as the party can know it (recipient-safe):
 *
 * - `carrying`: what it holds now that the party can know of (see `holdingVisible`);
 * - `handedOver`: items the party last saw it give away and that it no longer holds, with those
 *   of their holders the party can know of. Other holders of a copy stay unnamed.
 *
 * An NPC may still remember, resent or want back what it handed over; it never still holds it.
 */
export function visiblePossessions(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
): {
  readonly carrying: { readonly item: AdventureItemRef; readonly label: string }[];
  readonly handedOver: {
    readonly item: AdventureItemRef;
    readonly label: string;
    /** How its authored `carrying` described it on this creature, if it did. */
    readonly looks?: string;
    readonly heldBy: string[];
  }[];
} {
  const described = describedCarrying(world, creatureId);
  // Runtime equipment is shown on the controller's sheet. This narrative
  // context describes adventure custody and witnessed handovers only.
  const carrying = itemsHeldBy(world, state, creatureId)
    .filter((item): item is AdventureItemRef => item.kind !== 'item')
    .filter((item) => holdingVisible(world, state, creatureId, item))
    .map((item) => ({ item, label: described.get(itemKey(item)) ?? itemLabel(world, item) }));
  const given = new Map<string, AdventureItemRef>();
  for (const handover of witnessedHandovers(state)) {
    if (handover.from === creatureId) given.set(itemKey(handover.item), handover.item);
  }
  const handedOver = [...given.values()]
    .filter(
      (item) =>
        lastSeenWith(state, creatureId, item)?.from === creatureId &&
        !holdersOfItem(world, state, item).includes(creatureId),
    )
    .map((item) => ({
      item,
      label: itemLabel(world, item),
      ...(described.has(itemKey(item)) ? { looks: described.get(itemKey(item))! } : {}),
      heldBy: holdersOfItem(world, state, item).filter((holder) =>
        holdingVisible(world, state, holder, item),
      ),
    }));
  return { carrying, handedOver };
}
