import { Group, HemisphereLight, Mesh, PointLight } from 'three';
import { mergeParts, type Part } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';

/**
 * The persistent tavern around the gaming table, built procedurally (original placeholder art).
 * Everything static is merged into one lit mesh and one glow mesh. Room is 14 m × 11 m, the
 * gaming table sits at the origin with its long axis along X and the GM's seat at -X.
 */
export const TAVERN = { width: 14, depth: 11, height: 4.2 } as const;

export interface Tavern {
  readonly root: Group;
  update(dt: number): void;
  dispose(): void;
}

export function buildTavern(materials: SharedMaterials): Tavern {
  const lit: Part[] = [];
  const glow: Part[] = [];
  const { width: W, depth: D, height: H } = TAVERN;
  const wood = '#5a3b24';
  const darkWood = '#3a2617';
  const plaster = '#b9a27f';
  const stone = '#6d6660';

  // Floor planks: alternating tones in strips along X.
  for (let i = 0; i < 22; i += 1) {
    const z = -D / 2 + (i + 0.5) * (D / 22);
    lit.push({
      geometry: P.box,
      color: i % 2 ? '#6a4529' : '#61401f',
      position: [0, -0.05, z],
      scale: [W, 0.1, D / 22],
    });
  }
  // Walls with dark wainscoting and a stone fireplace wall at +Z.
  lit.push({ geometry: P.box, color: plaster, position: [0, H / 2, -D / 2], scale: [W, H, 0.2] });
  lit.push({ geometry: P.box, color: stone, position: [0, H / 2, D / 2], scale: [W, H, 0.2] });
  lit.push({ geometry: P.box, color: plaster, position: [-W / 2, H / 2, 0], scale: [0.2, H, D] });
  lit.push({ geometry: P.box, color: plaster, position: [W / 2, H / 2, 0], scale: [0.2, H, D] });
  for (const [x, z, sx, sz] of [
    [0, -D / 2 + 0.12, W, 0.05],
    [-W / 2 + 0.12, 0, 0.05, D],
    [W / 2 - 0.12, 0, 0.05, D],
  ] as const) {
    lit.push({ geometry: P.box, color: darkWood, position: [x, 0.55, z], scale: [sx, 1.1, sz] });
  }
  // Ceiling, beams and posts.
  lit.push({ geometry: P.box, color: '#2e2117', position: [0, H, 0], scale: [W, 0.1, D] });
  for (let i = -3; i <= 3; i += 1) {
    lit.push({
      geometry: P.box,
      color: darkWood,
      position: [i * 2, H - 0.2, 0],
      scale: [0.25, 0.3, D],
    });
  }
  for (const [x, z] of [
    [-4, -3],
    [4, -3],
    [-4, 3],
    [4, 3],
  ] as const) {
    lit.push({ geometry: P.box, color: wood, position: [x, H / 2, z], scale: [0.3, H, 0.3] });
  }
  // Fireplace on the +Z wall.
  lit.push({
    geometry: P.box,
    color: '#57504a',
    position: [0, 1.0, D / 2 - 0.45],
    scale: [2.6, 2.0, 0.7],
  });
  lit.push({
    geometry: P.box,
    color: '#1b1512',
    position: [0, 0.55, D / 2 - 0.79],
    scale: [1.4, 1.0, 0.05],
  });
  lit.push({
    geometry: P.box,
    color: darkWood,
    position: [0, 2.05, D / 2 - 0.85],
    scale: [2.9, 0.15, 0.35],
  });
  for (const [x, r] of [
    [-0.25, 0.4],
    [0.25, -0.3],
  ] as const) {
    lit.push({
      geometry: P.cylinder,
      color: '#3b2414',
      position: [x, 0.18, D / 2 - 0.95],
      rotation: [0, r, Math.PI / 2],
      scale: [0.14, 0.7, 0.14],
    });
  }
  glow.push({
    geometry: P.cone,
    color: '#ff8a2a',
    position: [0, 0.42, D / 2 - 0.95],
    scale: [0.6, 0.55, 0.35],
  });
  glow.push({
    geometry: P.cone,
    color: '#ffd166',
    position: [0.1, 0.38, D / 2 - 0.93],
    scale: [0.3, 0.35, 0.2],
  });
  // Bar counter along the -X wall, with shelves and bottles.
  lit.push({
    geometry: P.box,
    color: wood,
    position: [-W / 2 + 1.6, 0.55, 0],
    scale: [0.7, 1.1, 5],
  });
  lit.push({
    geometry: P.box,
    color: darkWood,
    position: [-W / 2 + 1.6, 1.13, 0],
    scale: [0.85, 0.06, 5.2],
  });
  for (let shelf = 0; shelf < 2; shelf += 1) {
    const y = 1.5 + shelf * 0.55;
    lit.push({
      geometry: P.box,
      color: darkWood,
      position: [-W / 2 + 0.3, y, 0],
      scale: [0.35, 0.05, 4],
    });
    for (let i = 0; i < 9; i += 1) {
      lit.push({
        geometry: P.cylinder,
        color: ['#2f5d3a', '#7a2f2f', '#8a6a2a'][(i + shelf) % 3] ?? '#2f5d3a',
        position: [-W / 2 + 0.3, y + 0.14, -1.8 + i * 0.45],
        scale: [0.09, 0.26, 0.09],
      });
    }
  }
  // Barrels and a few side tables with stools for atmosphere.
  for (const [x, z] of [
    [-5.6, -4.3],
    [-5.0, -4.6],
    [-5.6, 4.3],
  ] as const) {
    lit.push({
      geometry: P.cylinderSmooth,
      color: '#6b4426',
      position: [x, 0.45, z],
      scale: [0.6, 0.9, 0.6],
    });
    lit.push({
      geometry: P.cylinderSmooth,
      color: '#2b2b2b',
      position: [x, 0.7, z],
      scale: [0.62, 0.05, 0.62],
    });
  }
  for (const [x, z] of [
    [4.2, -3.6],
    [4.6, 3.4],
    [-2.4, -4.0],
  ] as const) {
    lit.push({
      geometry: P.cylinderSmooth,
      color: wood,
      position: [x, 0.72, z],
      scale: [1.1, 0.06, 1.1],
    });
    lit.push({
      geometry: P.cylinder,
      color: darkWood,
      position: [x, 0.36, z],
      scale: [0.12, 0.72, 0.12],
    });
    for (const a of [0, 2.1, 4.2]) {
      lit.push({
        geometry: P.cylinder,
        color: wood,
        position: [x + Math.sin(a) * 0.8, 0.22, z + Math.cos(a) * 0.8],
        scale: [0.4, 0.44, 0.4],
      });
    }
    glow.push({
      geometry: P.cylinder,
      color: '#ffe2a8',
      position: [x, 0.82, z],
      scale: [0.06, 0.14, 0.06],
    });
  }
  // Night windows on the -Z wall.
  for (const x of [-3, 3]) {
    lit.push({
      geometry: P.box,
      color: darkWood,
      position: [x, 2.1, -D / 2 + 0.1],
      scale: [1.3, 1.5, 0.08],
    });
    glow.push({
      geometry: P.box,
      color: '#22335a',
      position: [x, 2.1, -D / 2 + 0.15],
      scale: [1.1, 1.3, 0.02],
    });
  }
  // Iron chandelier with candles above the gaming table.
  lit.push({
    geometry: P.torus,
    color: '#2a2a2a',
    position: [0, 3.2, 0],
    rotation: [Math.PI / 2, 0, 0],
    scale: [1.4, 1.4, 1.4],
  });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    lit.push({
      geometry: P.cylinder,
      color: '#efe6d2',
      position: [Math.sin(a) * 0.7, 3.3, Math.cos(a) * 0.7],
      scale: [0.05, 0.16, 0.05],
    });
    glow.push({
      geometry: P.cone,
      color: '#ffcf70',
      position: [Math.sin(a) * 0.7, 3.43, Math.cos(a) * 0.7],
      scale: [0.04, 0.08, 0.04],
    });
  }
  lit.push({
    geometry: P.cylinder,
    color: '#2a2a2a',
    position: [0, 3.65, 0],
    scale: [0.03, 0.9, 0.03],
  });

  const root = new Group();
  root.name = 'tavern';
  const litMesh = new Mesh(mergeParts(lit), materials.lit);
  const glowMesh = new Mesh(mergeParts(glow), materials.glow);
  root.add(litMesh, glowMesh);

  // Lighting: one hemisphere fill, the chandelier key light and the hearth. No shadows.
  const hemisphere = new HemisphereLight(0xffe3b8, 0x2a1a10, 1.4);
  const chandelier = new PointLight(0xffd59a, 18, 12, 1.6);
  chandelier.position.set(0, 3.0, 0);
  const hearth = new PointLight(0xff8a3a, 9, 8, 1.8);
  hearth.position.set(0, 0.9, D / 2 - 1.3);
  root.add(hemisphere, chandelier, hearth);

  let time = 0;
  return {
    root,
    update(dt) {
      time += dt;
      hearth.intensity = 9 + Math.sin(time * 7.3) * 0.8 + Math.sin(time * 11.1) * 0.5;
    },
    dispose() {
      litMesh.geometry.dispose();
      glowMesh.geometry.dispose();
      root.removeFromParent();
    },
  };
}
