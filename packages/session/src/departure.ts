import { conditionHolds } from './adventure-state';
import type { PendingEvent } from './handlers/types';
import { isCreatureVisibleToParty } from './knowledge';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * Departure (R8 engine fixes): an NPC whose adventure `departsWhen` holds leaves the scene for
 * good. Checked after every accepted command, after objectives, the ending and escort lapses, so
 * whatever made it true (an authored outcome, a ruling, a move) takes the NPC off the board in the
 * same batch. An escort under way ends first. The record moves to `departed` with whatever the NPC
 * carries and the keys it holds; nothing brings it back. A combatant of the fight under way stays
 * until the fight is over (ADR 0035): it leaves in the batch that ends it. Provenance
 * `implementation`. Pure.
 */
export function departureEvents(world: SessionWorld, state: SessionState): PendingEvent[] {
  const events: PendingEvent[] = [];
  const leaving = world.adventure.placements
    .filter((placement) => placement.departsWhen !== undefined)
    .sort((a, b) => a.entityId.localeCompare(b.entityId));
  for (const placement of leaving) {
    const npc = state.creatures[placement.entityId];
    if (!npc || !conditionHolds(world, state, placement.departsWhen!)) continue;
    if (state.encounter?.combatants.some((c) => c.creatureId === npc.entityId)) continue;
    if (npc.escortedBy !== undefined) {
      events.push({
        type: 'EscortEnded',
        payload: { npcId: npc.entityId, leaderId: npc.escortedBy, reason: 'departed' },
        audience: { kind: 'party' },
      });
    }
    events.push({
      type: 'NpcDeparted',
      payload: { npcId: npc.entityId, locationId: npc.locationId },
      // Nobody hears of a departure they could not have seen.
      audience: isCreatureVisibleToParty(world, state, npc)
        ? { kind: 'party' }
        : { kind: 'server' },
    });
  }
  return events;
}

/** Whether any NPC in the adventure can depart: most adventures need no check at all. */
export function departuresAuthored(world: SessionWorld): boolean {
  return world.adventure.placements.some((placement) => placement.departsWhen !== undefined);
}
