import { canDeliver, spiritOf } from './familiar-link';
import { startingCarriedEntries, startingWornEquipment } from '@btb/content';
import type { CombatSpell } from '@btb/protocol';
import { anchorCellAt, isFloor, positionForAnchor, findPath, type GridCell } from '@btb/spatial';
import { footprintCells } from '@btb/rules';
import {
  currentMap,
  creatureFootprint,
  distanceFeet,
  isCellVisibleToParty,
  isCreatureVisibleToParty,
  partyKnownMap,
} from './knowledge';
import {
  clearLine,
  clearPath,
  publiclyVisibleTo,
  coverBlockers,
  coverGroups,
  coverOnLine,
} from './combat';
import { effectOn } from './combat-tools';
import { isConscious, hitPointsOf } from './vitality';
import { survivalOf } from './survival';
import type { CreatureRecord, SessionState } from './state';
import { requireTemplate, type SessionWorld } from './world';
import { equippedTemplate, spellSupplies } from './gear';

/** SRD 5.2.1 pp. 53–54. Lay On Hands is a touch, including self.
 * Only offer known party members on the same board in this combat. */
export function layOnHandsChoices(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  pool: number,
) {
  const blocked = (unavailable: string) => ({ pool, unavailable, targets: [] });
  if (!pool) return blocked('Finish a Long Rest to recover Lay On Hands.');
  if (state.encounter!.turn!.bonusUsed) return blocked('Bonus Action spent.');
  const targets = state.encounter!.combatants.flatMap((c) => {
    if (c.fled || c.side !== 'party') return [];
    const target = state.creatures[c.creatureId];
    if (
      !target ||
      target.vanished ||
      target.exhaustion === 6 ||
      target.survival?.status === 'dead' ||
      !isCreatureVisibleToParty(world, state, target) ||
      !clearPath(world, state, actor, target, 'effect', 5)
    )
      return [];
    const hp = hitPointsOf(world, target);
    if (!hp) return [];
    const poisoned = !!effectOn(state, target.entityId, 'poisoned');
    const limit = Math.min(pool, hp.lost);
    if (!limit && (!poisoned || pool < 5)) return [];
    return [{ targetId: target.entityId, limit, poisoned }];
  });
  return targets.length
    ? { pool, targets, unavailable: undefined }
    : blocked('No eligible party member within touch.');
}

function channelProblem(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  uses: number,
) {
  const turn = state.encounter!.turn!;
  if (!uses) return 'Finish a rest to recover Channel Divinity.';
  if (turn.actionUsed || turn.surged) return 'Channel Divinity requires your Magic action.';
  const carried = startingCarriedEntries(equippedTemplate(world, actor), world.content.items);
  if (
    !carried?.some((e) => {
      if (e.itemId === undefined) return false;
      const item = world.content.items.get(e.itemId);
      return item?.kind === 'focus' && item.focus.type === 'holy-symbol';
    })
  )
    return 'Channel Divinity requires a Holy Symbol.';
  return undefined;
}

/** SRD 5.2.1 pp. 37, 40. Public party combatants only. This is a Magic
 * action without casting a spell. No sight requirement or Disciple of Life. */
export function preserveLifeChoices(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  feature: { level: number; uses: number },
) {
  const base = { uses: feature.uses, pool: feature.level * 5 };
  const blocked = (unavailable: string) => ({ ...base, unavailable, targets: [] });
  const problem = channelProblem(world, state, actor, feature.uses);
  if (problem) return blocked(problem);
  const targets = state.encounter!.combatants.flatMap((c) => {
    if (c.fled || c.side !== 'party') return [];
    const target = state.creatures[c.creatureId];
    if (
      !target ||
      target.vanished ||
      target.exhaustion === 6 ||
      target.survival?.status === 'dead' ||
      !isCreatureVisibleToParty(world, state, target)
    )
      return [];
    const hp = hitPointsOf(world, target);
    if (!hp) return [];
    const limit = Math.floor(hp.maximum / 2) - (hp.maximum - hp.lost);
    if (limit <= 0 || !clearPath(world, state, actor, target, 'effect', 30)) return [];
    return [{ targetId: target.entityId, limit }];
  });
  return targets.length
    ? { ...base, targets, unavailable: undefined }
    : blocked('No party member below half HP within 30 ft.');
}

/** SRD 5.2.1 p. 37. Use the Cleric's own sight. No self targeting. */
export function divineSparkChoices(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  feature: { uses: number; dc: number; modifier: number; count: number },
) {
  const healing: string[] = [],
    foes: string[] = [];
  let unavailable = channelProblem(world, state, actor, feature.uses);
  if (!unavailable) {
    for (const c of state.encounter!.combatants) {
      if (c.fled || actor.entityId === c.creatureId) continue;
      const target = state.creatures[c.creatureId];
      if (
        !target ||
        target.exhaustion === 6 ||
        target.survival?.status === 'dead' ||
        !publiclyVisibleTo(world, state, actor, target, 30)
      )
        continue;
      if (c.side === 'party' && hitPointsOf(world, target)?.lost) healing.push(target.entityId);
      if (c.side === 'foes' && isConscious(world, target)) foes.push(target.entityId);
    }
    if (!healing.length && !foes.length)
      unavailable = 'No wounded ally or foe in sight within 30 ft.';
  }
  return { ...feature, healing, foes, unavailable };
}

export function teleportSpaces(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  path: 'sight' | 'effect' = 'effect',
) {
  const map = currentMap(world, state, actor.locationId),
    size = footprintCells(requireTemplate(world, actor.templateId).size);
  const here = anchorCellAt(actor.position, size);
  const occupied = Object.values(state.creatures)
    .filter((c) => c.locationId === actor.locationId && isCreatureVisibleToParty(world, state, c))
    .flatMap((c) => creatureFootprint(world, c));
  const spaces = [];
  for (let row = here.row - 6; row <= here.row + 6; row++)
    for (let col = here.col - 6; col <= here.col + 6; col++) {
      const to = { col, row };
      const moved = { ...actor, position: positionForAnchor(to, size, actor.position.y) };
      const feet = distanceFeet([here], [to]);
      if (
        !feet ||
        feet > 30 ||
        !creatureFootprint(world, moved).every(
          (c) =>
            isFloor(map, c) &&
            isCellVisibleToParty(world, state, actor.locationId, c) &&
            !occupied.some((o) => o.col === c.col && o.row === c.row),
        )
      )
        continue;
      if (clearPath(world, state, actor, moved, path)) spaces.push({ ...to, feet });
    }
  return spaces.sort((a, b) => a.feet - b.feet);
}

/** Resolve a footprint once per creature. The preview and the pending
 * damage roll use the exact same target and cover lists. */
function areaAt(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  map: ReturnType<typeof partyKnownMap>,
  origin: GridCell,
  cells: GridCell[],
  direction: string,
  blocks: ReturnType<typeof coverBlockers>,
  includeCaster = false,
) {
  const targets = state.encounter!.combatants.flatMap((c) => {
    const target = state.creatures[c.creatureId];
    if (
      c.fled ||
      !target ||
      target.locationId !== actor.locationId ||
      (!includeCaster && target.entityId === actor.entityId) ||
      !isCreatureVisibleToParty(world, state, target)
    )
      return [];
    if (!isConscious(world, target)) {
      const survival = survivalOf(world, target);
      if (!survival || survival.status === 'dead') return [];
    }
    return creatureFootprint(world, target).some((t) =>
      cells.some((c) => c.col === t.col && c.row === t.row),
    )
      ? [target.entityId]
      : [];
  });
  // A large target needs only one clear line to an affected part of its footprint.
  const groups = coverGroups();
  if (blocks)
    for (const id of targets) {
      const parts = creatureFootprint(world, state.creatures[id]!).filter((cell) =>
        cells.some((c) => c.col === cell.col && c.row === cell.row),
      );
      let best: ReturnType<typeof coverOnLine>;
      for (const cell of parts) {
        const value = coverOnLine(map, origin, cell, id, blocks);
        if (value !== undefined && (best === undefined || value < best)) best = value;
        if (best === 0) break;
      }
      groups.add(id, best);
    }
  return { direction, cells, targets, ...groups.result() };
}

/** SRD pp. 131, 161 and 188. On this board a sphere includes cell centers
 * inside the radius. Aim at the anchor of a known combatant. This keeps
 * the view bounded by the encounter rather than the size of the map. */
function sphereAreas(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  rangeFeet: number,
  shatter: boolean,
) {
  const radius = shatter ? 2 : 4;
  const from = creatureFootprint(world, actor);
  const map = partyKnownMap(world, state, actor.locationId);
  // Shatter uses a Constitution save. Cover improves Dexterity saves only.
  const blocks = shatter ? null : coverBlockers(world, state, actor, map, true);
  const centers = new Set<string>();
  return state.encounter!.combatants.flatMap((c) => {
    const target = state.creatures[c.creatureId];
    if (
      c.fled ||
      !target ||
      target.locationId !== actor.locationId ||
      !isCreatureVisibleToParty(world, state, target)
    )
      return [];
    const center = creatureFootprint(world, target)[0]!;
    const direction = 'at ' + center.col + ', ' + center.row;
    if (
      centers.has(direction) ||
      !isFloor(map, center) ||
      !from.some(
        (cell) => distanceFeet([cell], [center]) <= rangeFeet && clearLine(map, cell, center),
      )
    )
      return [];
    centers.add(direction);
    const cells: GridCell[] = [];
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        if (x * x + y * y > radius * radius) continue;
        const cell = { col: center.col + x, row: center.row + y };
        if (isFloor(map, cell) && clearLine(map, center, cell)) cells.push(cell);
      }
    }
    return [areaAt(world, state, actor, map, center, cells, direction, blocks, true)];
  });
}

export function waveAreas(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  shape: 'cube' | 'cone' | 'line' = 'cube',
) {
  const origin = creatureFootprint(world, actor)[0]!;
  // The same projected floor the player can see. Even the ray to a revealed
  // square cannot probe a wall or an intervening room the party hasn't seen.
  const map = partyKnownMap(world, state, actor.locationId);
  const blocks = shape !== 'cube' ? coverBlockers(world, state, actor, map) : null;
  const axes = [
    ['north', 0, -1],
    ['east', 1, 0],
    ['south', 0, 1],
    ['west', -1, 0],
  ] as const;
  const diagonals = [
    ['northeast', 1, -1],
    ['southeast', 1, 1],
    ['southwest', -1, 1],
    ['northwest', -1, -1],
  ] as const;
  // SRD pp. 144, 184. A 5 ft wide line uses exactly one square per
  // step, with the board's usual five feet for a diagonal step too.
  const line = shape === 'line';
  const directions = line ? [...axes, ...diagonals] : [...axes];
  const reach = line ? 20 : 3;
  const width = line ? 0 : 1;
  return directions.map(([direction, dx, dy]) => {
    const cells: GridCell[] = [];
    for (let forward = 1; forward <= reach; forward++)
      for (let side = -width; side <= width; side++) {
        // SRD 5.2.1 p. 179. Include a square if its center is inside or on the
        // boundary. The cone is as wide as it is long at this distance.
        if (shape === 'cone' && Math.abs(side) * 2 > forward) continue;
        const cell = {
          col: origin.col + forward * dx - side * dy,
          row: origin.row + forward * dy + side * dx,
        };
        if (isFloor(map, cell) && clearLine(map, origin, cell)) cells.push(cell);
      }
    return areaAt(world, state, actor, map, origin, cells, direction, blocks);
  });
}

/** Move the force by at most 20 ft, stopping within reach of the chosen target. */
export function weaponPosition(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
  repeat: boolean,
): GridCell | undefined {
  const goal = creatureFootprint(world, target)[0]!;
  if (!repeat) return goal;
  const marker = effectOn(state, actor.entityId, 'spiritual-weapon');
  if (marker?.col === undefined || marker.row === undefined) return;
  const map = currentMap(world, state, actor.locationId),
    from = { col: marker.col, row: marker.row };
  const path = findPath(map, from, goal, { maxCostFeet: 25 });
  if (!path) return;
  return path.cells.length > 4 ? path.cells[3] : goal;
}

/** Use the same list for player choices and authoritative command validation. */
export function spellChoices(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  option: CombatSpell,
): CombatSpell {
  // A shared discovery may include the far side of a stair. The caster
  // still needs a sight line for spells that specify a visible target.
  const needsSight = [
    'blindness-deafness',
    'bane',
    'hold-person',
    'command',
    'healing-word',
    'mass-healing-word',
    'magic-missile',
    'misty-step',
    'sacred-flame',
  ].includes(option.id);
  if (needsSight && effectOn(state, actor.entityId, 'blinded'))
    return { ...option, targets: [], unavailable: 'Blinded. This spell requires sight.' };
  if (option.kind === 'lengthy')
    return {
      ...option,
      unavailable: 'Long casting times cannot be resolved in one turn. Use Spells between fights.',
    };
  if (option.kind === 'ruling') return option;
  if (option.id === 'protection-from-evil-and-good') {
    const water = world.content.items.get('holy-water');
    if (
      (water?.costCp ?? 0) < 2500 ||
      !spellSupplies(world, actor).some((s) => s.item === 'holy-water' && s.remaining > 0)
    )
      return {
        ...option,
        targets: [],
        unavailable: 'Requires a flask of Holy Water worth at least 25 GP. Casting consumes it.',
      };
  }
  if (option.kind === 'sphere')
    return {
      ...option,
      areas: sphereAreas(world, state, actor, option.rangeFeet, option.id === 'shatter'),
    };
  if (option.kind === 'teleport')
    return {
      ...option,
      destinations: teleportSpaces(world, state, actor, needsSight ? 'sight' : 'effect'),
    };
  if (option.kind === 'cube' || option.kind === 'cone' || option.kind === 'line')
    return { ...option, areas: waveAreas(world, state, actor, option.kind) };
  if (option.kind === 'shield') return option;
  if (option.id === 'mirror-image') return { ...option, targets: [actor.entityId] };
  const party = option.healing || option.kind === 'party' || option.kind === 'resistance';
  const marker = option.kind === 'weapon' && effectOn(state, actor.entityId, 'spiritual-weapon');
  const repeat = !!marker && marker.source === option.source;
  const spirit =
    world.content.spells.get(option.id)?.range === 'Touch' ? spiritOf(state, actor) : undefined;
  const through = spirit && canDeliver(world, state, actor, spirit) ? spirit : undefined;
  const directTargets: string[] = [],
    familiarTargets: string[] = [];
  function routes(ids: string[]) {
    const via = familiarTargets.filter((id) => ids.includes(id));
    return via.length
      ? { directTargets: directTargets.filter((id) => ids.includes(id)), familiarTargets: via }
      : {};
  }
  const targets = state.encounter!.combatants.flatMap((c) => {
    if (c.fled || c.side !== (party ? 'party' : 'foes')) return [];
    const target = state.creatures[c.creatureId];
    if (
      !target ||
      target.exhaustion === 6 ||
      target.survival?.status === 'dead' ||
      !isCreatureVisibleToParty(world, state, target) ||
      (!party && !isConscious(world, target))
    )
      return [];
    if (option.id === 'spare-the-dying' && survivalOf(world, target)?.status !== 'dying') return [];
    if (
      option.id === 'mage-armor' &&
      startingWornEquipment(equippedTemplate(world, target), world.content.items).armor
    )
      return [];
    if (
      (option.id === 'guidance' ||
        option.id === 'protection-from-evil-and-good' ||
        option.id === 'protection-from-energy') &&
      !isConscious(world, target)
    )
      return [];
    if (option.id === 'hold-person') {
      const template = requireTemplate(world, target.templateId);
      if ((template.creatureType ?? (template.character ? 'humanoid' : undefined)) !== 'humanoid')
        return [];
    }
    if (repeat) return weaponPosition(world, state, actor, target, true) ? [target.entityId] : [];
    const inReach = (from: CreatureRecord, feet: number) =>
      clearPath(world, state, from, target, needsSight ? 'sight' : 'effect', feet);
    const direct = inReach(actor, option.rangeFeet);
    const via = through && inReach(through, 5);
    if (direct) directTargets.push(target.entityId);
    if (via) familiarTargets.push(target.entityId);
    return direct || via ? [target.entityId] : [];
  });
  if (option.id === 'lesser-restoration') {
    const cures: Record<string, string[]> = {};
    for (const id of targets) {
      const conditions = ['blinded', 'deafened', 'paralyzed', 'poisoned'] as const;
      const eligible = conditions.filter((kind) => effectOn(state, id, kind));
      if (eligible.length) cures[id] = eligible;
    }
    return {
      ...option,
      cures,
      targets: Object.keys(cures),
      ...routes(Object.keys(cures)),
      ...(!Object.keys(cures).length
        ? { unavailable: 'No ally within touch has a condition this spell can end.' }
        : {}),
    };
  }
  return {
    ...option,
    ...(option.id === 'spare-the-dying' && !targets.length
      ? {
          unavailable:
            'Spare the Dying needs a dying ally within ' +
            option.rangeFeet +
            ' ft and a clear path.',
        }
      : {}),
    ...(option.id === 'hold-person' && !targets.length
      ? { unavailable: 'Hold Person needs a visible Humanoid within 60 ft.' }
      : {}),
    ...(repeat && marker
      ? { repeat: true, slots: [marker.value!], summary: 'Move up to 20 ft and strike · no slot' }
      : {}),
    targets,
    ...routes(targets),
  };
}
