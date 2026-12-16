import { itemKey, type ItemRef } from '@btb/rules';
import { keyHoldersOf } from './adjudication/consequences';
import { knowledgeOf, type SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * Who has what, read from the one authoritative record (ADR 0023 custody, ADR 0024 R4): an
 * object's `carriedBy` and the key holders in `keys`. Content descriptions say how someone looked
 * when the adventure began; they never decide what anyone holds now. Pure; reads state only.
 */

/** What a creature holds now: the portable objects it carries and the keys it has. */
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
  return items;
}

/** Who holds an item now (several creatures may hold copies of a key). */
export function holdersOfItem(world: SessionWorld, state: SessionState, item: ItemRef): string[] {
  if (item.kind === 'key') return keyHoldersOf(world, state, item.objectId);
  const carrier = state.objects[item.objectId]?.carriedBy ?? null;
  return carrier === null ? [] : [carrier];
}

/** How an item is named to players: "the key to the iron door", "the lantern". */
export function itemLabel(world: SessionWorld, item: ItemRef): string {
  const name = (
    world.adventure.objects.find((object) => object.id === item.objectId)?.name ?? item.objectId
  ).toLowerCase();
  return item.kind === 'key' ? `the key to the ${name}` : `the ${name}`;
}

/**
 * Items the party has seen change hands, by item, with who gave each away last. What the party
 * saw is safe to narrate; what an NPC holds unseen is not.
 */
export function witnessedHandovers(
  state: SessionState,
): Map<string, { readonly item: ItemRef; readonly from: string | null; readonly to: string }> {
  const last = new Map<string, { item: ItemRef; from: string | null; to: string }>();
  for (const handover of knowledgeOf(state, 'party').handovers) {
    last.set(itemKey(handover.item), handover);
  }
  return last;
}

/**
 * What a creature visibly has and has given up, as the party can know it (recipient-safe):
 *
 * - `carrying`: what it holds now that the party has seen (a party character's own items; an
 *   NPC's items the party saw change hands, or that its authored `carrying` describes);
 * - `handedOver`: items the party saw leave it that it no longer holds, with who has them now.
 *
 * An NPC may still remember, resent or want back what it handed over; it never still holds it.
 */
export function visiblePossessions(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
): {
  readonly carrying: { readonly item: ItemRef; readonly label: string }[];
  readonly handedOver: {
    readonly item: ItemRef;
    readonly label: string;
    readonly heldBy: string[];
  }[];
} {
  const creature = state.creatures[creatureId];
  const seen = witnessedHandovers(state);
  const placement = world.adventure.placements.find((p) => p.entityId === creatureId);
  const described = new Map(
    (placement?.npc?.carrying ?? []).map((entry) => [itemKey(entry.item), entry.looks]),
  );
  const carrying = itemsHeldBy(world, state, creatureId)
    .filter(
      (item) =>
        creature?.faction === 'party' || seen.has(itemKey(item)) || described.has(itemKey(item)),
    )
    .map((item) => ({ item, label: described.get(itemKey(item)) ?? itemLabel(world, item) }));
  const handedOver = [...seen.values()]
    .filter(
      (handover) =>
        knowledgeOf(state, 'party').handovers.some(
          (h) => h.from === creatureId && itemKey(h.item) === itemKey(handover.item),
        ) && !holdersOfItem(world, state, handover.item).includes(creatureId),
    )
    .map((handover) => ({
      item: handover.item,
      label: itemLabel(world, handover.item),
      heldBy: holdersOfItem(world, state, handover.item),
    }));
  return { carrying, handedOver };
}
