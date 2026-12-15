import { describe, expect, it } from 'vitest';
import {
  clampBoardTransform,
  fitToTableScale,
  MAX_ZOOM,
  MIN_ZOOM,
} from '../src/board/board-transform';

const limits = { halfLength: 1.2, halfWidth: 0.6 };

describe('board transform', () => {
  it('fits the limiting dimension inside the table with a margin', () => {
    // 24 x 14 cells of 1.524 m on a 2.96 x 1.46 m surface: width is the limiting side.
    const scale = fitToTableScale(24 * 1.524, 14 * 1.524, 2.96, 1.46);
    expect(14 * 1.524 * scale).toBeCloseTo(1.46 * 0.85, 6);
    expect(24 * 1.524 * scale).toBeLessThan(2.96 * 0.85);
  });

  it('clamps zoom and offsets and wraps rotation', () => {
    const clamped = clampBoardTransform(
      { yaw: -Math.PI / 2, zoom: 100, offsetX: 5, offsetZ: -5 },
      limits,
    );
    expect(clamped.zoom).toBe(MAX_ZOOM);
    expect(clamped.offsetX).toBe(limits.halfLength);
    expect(clamped.offsetZ).toBe(-limits.halfWidth);
    expect(clamped.yaw).toBeCloseTo((3 * Math.PI) / 2, 9);
    expect(clampBoardTransform({ ...clamped, zoom: 0 }, limits).zoom).toBe(MIN_ZOOM);
  });
});
