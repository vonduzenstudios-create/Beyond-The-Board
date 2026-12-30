import { anchorCellAt, regionIndexAt } from '@btb/spatial';
import { footprintCells } from '@btb/rules';
import { formerRegion } from './restore-floor';
import { newlyVisibleFromParty } from './knowledge';
import type { SessionWorld } from './world';
import type { SessionState } from './state';

/** Read the historical board as a whole. Replaying old journal moves before
 * committing the split preserves both the log and its original coordinates. */
export function separateMaps(world: SessionWorld, state: SessionState): SessionState {
  for (const { map, definition } of world.locations.values()) {
    const { id, splitFrom: source } = definition;
    if (!source || state.separatedMaps?.includes(id)) continue;
    // The small stubs at either end of a new connector are new cells.
    // A figure on the old threshold stays on the original side.
    const moved = new Set(
      map.regions.filter((r) => !definition.stairs?.some((s) => s.via === r.id)).map((r) => r.id),
    );
    const remap = <T>(record: Record<string, T>) =>
      Object.fromEntries(
        Object.entries(record).map(([key, value]) => {
          const [place, region] = key.split('/');
          return [place === source && region && moved.has(region) ? id + '/' + region : key, value];
        }),
      ) as Record<string, T>;
    const creatures = { ...state.creatures };
    for (const c of Object.values(creatures)) {
      const template = world.content.creatures.get(c.templateId);
      if (c.locationId !== source || !template) continue;
      const cell = anchorCellAt(c.position, footprintCells(template.size));
      const region = map.regions[regionIndexAt(map, cell)];
      if ((region && moved.has(region.id)) || formerRegion(definition.map, cell))
        creatures[c.entityId] = { ...c, locationId: id };
    }
    const knowledge = { ...state.knowledge };
    for (const [key, record] of Object.entries(knowledge)) {
      const revealedRegions = { ...record.revealedRegions };
      const original = revealedRegions[source] ?? [];
      const migrated = original.filter((r) => moved.has(r));
      if (migrated.length) {
        revealedRegions[source] = original.filter((r) => !moved.has(r));
        revealedRegions[id] = [...new Set([...(revealedRegions[id] ?? []), ...migrated])].sort();
      }
      knowledge[key] = {
        ...record,
        revealedRegions,
        describedRooms: remap(record.describedRooms),
        describedLines: remap(record.describedLines),
      };
    }
    const encounter = state.encounter;
    const relocated =
      encounter?.locationId === source &&
      world.adventure.encounters.some((e) => e.id === encounter.encounterId && e.locationId === id);
    const adjudications = { ...state.adjudications };
    for (const [key, a] of Object.entries(adjudications)) {
      if (a.locationId !== source || creatures[a.actorId]?.locationId !== id) continue;
      adjudications[key] = {
        ...a,
        locationId: id,
        preconditions: a.preconditions.map((p) =>
          p.kind === 'present' &&
          p.locationId === source &&
          creatures[p.entityId]?.locationId === id
            ? { ...p, locationId: id }
            : p,
        ),
      };
    }
    state = {
      ...state,
      creatures,
      knowledge,
      adjudications,
      encounter: relocated ? { ...encounter, locationId: id } : encounter,
      presence: remap(state.presence),
      separatedMaps: [...(state.separatedMaps ?? []), id],
    };
    // Only the newly visible ends are new knowledge, never the far board.
    const party = knowledge.party;
    if (party && Object.values(creatures).every((c) => world.content.creatures.has(c.templateId))) {
      for (const place of [source, id]) {
        if (!world.locations.has(place)) continue;
        const stubs = new Set(world.locations.get(place)?.definition.stairs?.map((s) => s.via));
        const extra = newlyVisibleFromParty(world, state, place).filter((r) => stubs.has(r));
        if (extra.length)
          party.revealedRegions[place] = [...(party.revealedRegions[place] ?? []), ...extra].sort();
      }
    }
  }
  return state;
}
