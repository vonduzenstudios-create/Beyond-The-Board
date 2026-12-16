import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projectToTray } from '../src/dev/dice-lab/tray-projection';

// The lab's camera limits (scene.ts): distance 0.08..1.5 m, polar angle 0..0.48 pi (OrbitControls
// keeps the polar angle at least 1e-6 from straight down).
function cameraAt(distance: number, polar: number, azimuth: number, target = new Vector3()) {
  const camera = new PerspectiveCamera(38, 16 / 10, 0.01, 10);
  camera.position.setFromSphericalCoords(distance, polar, azimuth).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}

const grid = [-1, -0.5, 0, 0.5, 1];

describe('tray projection (PR 21 review: pickup at every camera angle)', () => {
  for (const distance of [0.08, 0.5, 1.5]) {
    for (const polar of [1e-6, Math.PI / 4, Math.PI * 0.3, Math.PI * 0.4, Math.PI * 0.48]) {
      it(`gives a finite, smooth mapping at ${distance} m, polar ${polar.toFixed(2)}`, () => {
        const target = new Vector3(0.03, 0, -0.02);
        const camera = cameraAt(distance, polar, 0.7, target);
        for (const x of grid)
          for (const y of grid) {
            const p = projectToTray(camera, target, x, y);
            expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
            // A small pointer move is a small (bounded) die move: no jumps to infinity.
            const q = projectToTray(camera, target, x + 0.01, y + 0.01);
            expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(0.2 * distance);
          }
        // The screen centre is the camera's target on the felt.
        const c = projectToTray(camera, target, 0, 0);
        expect(c.x).toBeCloseTo(target.x, 9);
        expect(c.z).toBeCloseTo(target.z, 9);
      });
    }
  }

  it('in steep views, the point is exactly where the pointer ray meets the felt', () => {
    const target = new Vector3();
    const camera = cameraAt(0.6, Math.PI / 4, 0);
    const felt = new Vector3(0.05, 0, 0.03);
    const s = felt.clone().project(camera);
    const p = projectToTray(camera, target, s.x, s.y);
    expect(p.x).toBeCloseTo(0.05, 9);
    expect(p.z).toBeCloseTo(0.03, 9);
  });

  it('in flat views, moving the pointer right and up moves the die right and away', () => {
    const target = new Vector3();
    const camera = cameraAt(0.08, Math.PI * 0.48, 0); // camera on +z looking toward -z
    const r = projectToTray(camera, target, 0.5, 0);
    const u = projectToTray(camera, target, 0, 0.5);
    expect(r.x).toBeGreaterThan(0.01);
    expect(Math.abs(r.z)).toBeLessThan(1e-9);
    expect(u.z).toBeLessThan(-0.01);
    expect(Math.abs(u.x)).toBeLessThan(1e-9);
  });
});
