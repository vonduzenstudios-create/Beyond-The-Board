import { itemKey, type ConsequenceBound } from '@btb/rules';
import { holdersOfItem } from '../possessions';
import type { SessionState } from '../state';
import type { SessionWorld } from '../world';

/**
 * What a check is about, as the world stands: one `aspect=value` line for each thing its bounds
 * let the result change (an NPC's attitude, an object's state, who holds an item, who knows a
 * secret or was told a topic, whether a creature has each effect the bound names, a name, a declared state value, whom an NPC goes with). Recorded when
 * the check is committed, it tells a later check whether the circumstances that check was about
 * have changed since (ADR 0023, repeated checks). Revisions are not used: a creature's revision
 * also moves when it walks or picks something up, which does not make a failed request new.
 * Fact bounds name no subject, so they contribute nothing.
 */
export function checkStakes(
  world: SessionWorld,
  state: SessionState,
  bounds: readonly ConsequenceBound[],
): string[] {
  const lines = new Set<string>();
  const holdersKnowing = (knows: (key: string) => boolean): string =>
    Object.keys(state.knowledge)
      .filter((key) => knows(key))
      .sort()
      .join(',');
  for (const bound of bounds) {
    switch (bound.category) {
      case 'npc-attitude':
        lines.add(`attitude:${bound.npcId}=${state.creatures[bound.npcId]?.attitude ?? ''}`);
        break;
      case 'environment':
        lines.add(`object:${bound.objectId}=${state.objects[bound.objectId]?.state ?? ''}`);
        break;
      case 'custody':
        for (const item of bound.items) {
          lines.add(
            `holder:${itemKey(item)}=${[...holdersOfItem(world, state, item)].sort().join(',')}`,
          );
        }
        break;
      case 'discovery':
        for (const id of bound.secretIds) {
          lines.add(
            `secret:${id}=${holdersKnowing((key) => state.knowledge[key]!.discoveredSecrets.includes(id))}`,
          );
        }
        break;
      case 'tell':
        for (const topic of bound.topics) {
          lines.add(
            `told:${bound.npcId}:${topic}=${holdersKnowing((key) =>
              state.knowledge[key]!.told.some(
                (entry) => entry.npcId === bound.npcId && entry.topic === topic,
              ),
            )}`,
          );
        }
        break;
      case 'temporary-effect':
        // Only the effects the bound names, present or not: another effect on the same target
        // coming or going is not what the check is about.
        for (const id of bound.targetIds) {
          const effects = state.creatures[id]?.effects ?? [];
          for (const effect of bound.effects) {
            lines.add(`effect:${id}:${effect}=${effects.includes(effect) ? 'on' : 'off'}`);
          }
        }
        break;
      case 'rename-entity':
        for (const id of bound.entityIds)
          lines.add(`name:${id}=${state.creatures[id]?.name ?? ''}`);
        break;
      case 'set-state':
        lines.add(`state:${bound.id}=${state.adventureState[bound.id]?.value ?? ''}`);
        break;
      case 'escort':
      case 'end-escort':
        lines.add(`escort:${bound.npcId}=${state.creatures[bound.npcId]?.escortedBy ?? ''}`);
        break;
      default:
        break;
    }
  }
  return [...lines].sort();
}
