import { UNITS_PER_CELL as CELL_UNITS } from '@btb/core';
import type { PlayerView } from '@btb/protocol';

export const compass = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
] as const;
export type LocalPoint = { readonly col: number; readonly row: number };
export const localCell = (position: { x: number; z: number }) => ({
  col: Math.floor(position.x / CELL_UNITS),
  row: Math.floor(position.z / CELL_UNITS),
});

export function compassIndex(dx: number, dy: number) {
  return (Math.round((Math.atan2(dx, -dy) * 4) / Math.PI) + 8) % 8;
}

/** Read only projected ground and distance. Use the same octants as Face preview. */
export function landingLabels(view: PlayerView, actor: string) {
  const caster = view.creatures.find((c) => c.entityId === actor);
  const origin = caster && localCell(caster.position);
  const difficult = new Set(
    view.location.map?.difficultTerrain?.map(([col, row]) => col + ',' + row),
  );
  return ({ col, row, feet }: LocalPoint & { readonly feet: number }) => {
    const heading =
      origin && (col !== origin.col || row !== origin.row)
        ? compass[compassIndex(col - origin.col, row - origin.row)]
        : undefined;
    return (
      col +
      ', ' +
      row +
      ' · ' +
      feet +
      ' ft' +
      (heading ? ' · ' + heading : '') +
      (difficult.has(col + ',' + row) ? ' · Difficult terrain' : '')
    );
  };
}
