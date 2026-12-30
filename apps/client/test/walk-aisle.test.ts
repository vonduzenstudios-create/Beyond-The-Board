import { WorldPackManifestSchema } from '@btb/content';
import { METERS_PER_CELL as cell } from '@btb/core';
import { fitStandingPoint, mapFixtures, WALK_RADIUS } from '@btb/rendering';
import { buildGridMap, canStep, MapDefinitionSchema } from '@btb/spatial';
import { describe, expect, it } from 'vitest';
import location from '../../../content-private/adventures/ratcatcher/locations/copper-hen.json';
import pack from '../../../content-private/worlds/copper-hen/pack/world.json';
import { Walker } from '../src/walk/walker';

const map = buildGridMap(MapDefinitionSchema.parse(location.map));
const scene = WorldPackManifestSchema.parse(pack).scenes.find((s) => s.id === 'surface')!;
const boxes = mapFixtures(scene, new Set(['common-room']));
const origin = 7 * cell,
  middle = 26 * cell;
const north = { forward: 1, strafe: 0, run: false };

describe('Published inn aisle', () => {
  it.each([15, 30, 60, 120])(
    'walks both ways from the centre and both shoulders at %i fps',
    (fps) => {
      for (const side of [-1, 1]) {
        for (const offset of [-1.72, -1.56, -1.508, -1.23, -0.87]) {
          const eye = new Walker();
          eye.placeAt(origin + offset, middle + side * 3.7);
          let previous = eye.cell;
          const rows = new Set<number>();
          for (let n = 0; n < 4.65 * fps; n++) {
            eye.step(map, { ...north, forward: side }, 1 / fps, undefined, boxes);
            const { col, row } = eye.cell;
            if (col !== previous.col || row !== previous.row) {
              expect(canStep(map, previous, eye.cell)).toBe(true);
              previous = eye.cell;
            }
            if (row >= 24 && row <= 26) {
              rows.add(row);
              expect(col).toBe(6);
            }
            // Check the original rectangular faces and rounded ends independently
            // of the pack. The grid rows extend past both ends of the tables.
            for (const x of [-2.518, -0.498]) {
              const dx = Math.max(0, Math.abs(eye.x - origin - x) - 0.59);
              const dz = Math.max(0, Math.abs(eye.z - middle + 0.731) - 1.66);
              expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(WALK_RADIUS + 0.016 - 1e-6);
            }
          }
          expect([...rows].sort()).toEqual([24, 25, 26]);
          expect(eye.cell.row).toBe(side === 1 ? 23 : 28);
        }
      }
    },
  );
  it('fits every snapped stop inside its own cell, with both tables still solid', () => {
    for (const row of [24, 25, 26]) {
      expect(canStep(map, { col: 6, row }, { col: 7, row })).toBe(false);
      expect(canStep(map, { col: 6, row }, { col: 5, row })).toBe(false);
      for (const strafe of [-1, 1]) {
        const eye = new Walker();
        eye.placeAt(6.5 * cell, (row + 0.5) * cell);
        fitStandingPoint(eye, boxes);
        expect(eye.x - origin).toBeLessThan(-1.4);
        for (let i = 0; i < 20; i++)
          eye.step(map, { forward: 0, strafe, run: true }, 0.1, undefined, boxes);
        expect(eye.cell).toEqual({ col: 6, row });
        expect(eye.x - origin).toBeLessThan(-1.4);
      }
    }
  });
  it('backs clear of the timber at eye height and slides along the south wall', () => {
    const eye = new Walker();
    eye.placeAt(origin - 1.424, middle + 3.7);
    for (let i = 0; i < 10; i++) eye.step(map, { ...north, forward: -1 }, 0.1, undefined, boxes);
    expect(eye.z - middle).toBeCloseTo(4.184 - 0.008 - WALK_RADIUS);
    for (let i = 0; i < 13; i++)
      eye.step(map, { ...north, forward: -1, strafe: -1 }, 0.1, undefined, boxes);
    expect(eye.x - origin).toBeLessThan(-2.95);
    expect(eye.cell.row).toBe(28);
  });
  it('stops for an occupied square in the aisle', () => {
    const eye = new Walker();
    eye.placeAt(origin - 1.508, middle + 3.7);
    for (let i = 0; i < 40; i++)
      eye.step(map, north, 0.1, (c) => c.col === 6 && c.row === 25, boxes);
    expect(eye.cell).toEqual({ col: 6, row: 26 });
  });
});
