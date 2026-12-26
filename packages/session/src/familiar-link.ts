import { creatureFootprint, distanceFeet } from './knowledge';
import { effectOn } from './combat-tools';
import { isConscious } from './vitality';
import type { CreatureRecord, SessionState } from './state';
import type { SessionWorld } from './world';

export function spiritOf(state: SessionState, owner: CreatureRecord) {
  return Object.values(state.creatures).find(
    (c) => c.familiarOf === owner.entityId && !c.vanished && c.locationId === owner.locationId,
  );
}

// SRD 5.2.1 p. 130, Find Familiar. The caster need not be adjacent to the recipient.
export function canDeliver(
  world: SessionWorld,
  state: SessionState,
  owner: CreatureRecord,
  spirit: CreatureRecord,
) {
  return (
    isConscious(world, spirit) &&
    !spirit.vanished &&
    spirit.locationId === owner.locationId &&
    distanceFeet(creatureFootprint(world, owner), creatureFootprint(world, spirit)) <= 100 &&
    !effectOn(state, spirit.entityId, 'paralyzed') &&
    !effectOn(state, spirit.entityId, 'reaction') &&
    (!state.encounter ||
      state.encounter.combatants.some((c) => c.creatureId === spirit.entityId && !c.fled))
  );
}
