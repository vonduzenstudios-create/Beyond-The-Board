import { Group, Mesh, Object3D } from 'three';
import { mergeParts, type Part } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';

/** The gaming table. The board sits on `boardAnchor`, at the centre of the playing surface. */
export const TABLE = { length: 3.2, width: 1.7, height: 0.8, rim: 0.12 } as const;

export interface GamingTable {
  readonly root: Group;
  /** Origin on top of the felt at the table centre; the board attaches here. */
  readonly boardAnchor: Object3D;
  dispose(): void;
}

export function buildGamingTable(materials: SharedMaterials): GamingTable {
  const { length: L, width: W, height: H, rim: R } = TABLE;
  const wood = '#6e4627';
  const dark = '#40291a';
  const parts: Part[] = [
    // Raised rim around a recessed felt playing surface.
    { geometry: P.box, color: wood, position: [0, H - 0.06, 0], scale: [L, 0.08, W] },
    {
      geometry: P.box,
      color: '#2d4a37',
      position: [0, H - 0.015, 0],
      scale: [L - R * 2, 0.01, W - R * 2],
    },
    { geometry: P.box, color: dark, position: [0, H + 0.01, W / 2 - R / 2], scale: [L, 0.06, R] },
    { geometry: P.box, color: dark, position: [0, H + 0.01, -W / 2 + R / 2], scale: [L, 0.06, R] },
    { geometry: P.box, color: dark, position: [L / 2 - R / 2, H + 0.01, 0], scale: [R, 0.06, W] },
    { geometry: P.box, color: dark, position: [-L / 2 + R / 2, H + 0.01, 0], scale: [R, 0.06, W] },
  ];
  for (const [x, z] of [
    [L / 2 - 0.25, W / 2 - 0.25],
    [-L / 2 + 0.25, W / 2 - 0.25],
    [L / 2 - 0.25, -W / 2 + 0.25],
    [-L / 2 + 0.25, -W / 2 + 0.25],
  ] as const) {
    parts.push({
      geometry: P.box,
      color: dark,
      position: [x, (H - 0.1) / 2, z],
      scale: [0.16, H - 0.1, 0.16],
    });
  }
  parts.push({ geometry: P.box, color: dark, position: [0, 0.18, 0], scale: [L - 0.6, 0.08, 0.1] });
  // Player stools along both long sides and the foot of the table.
  for (const x of [-0.8, 0.4]) {
    for (const z of [-1, 1]) {
      parts.push({
        geometry: P.cylinderSmooth,
        color: wood,
        position: [x, 0.45, z * (W / 2 + 0.45)],
        scale: [0.45, 0.06, 0.45],
      });
      parts.push({
        geometry: P.cylinder,
        color: dark,
        position: [x, 0.22, z * (W / 2 + 0.45)],
        scale: [0.1, 0.44, 0.1],
      });
    }
  }
  const root = new Group();
  root.name = 'gaming-table';
  const mesh = new Mesh(mergeParts(parts), materials.lit);
  root.add(mesh);
  const boardAnchor = new Object3D();
  boardAnchor.name = 'board-anchor';
  // 8 mm above the felt (whose top is at H - 0.01), so map tiles never share a plane with it.
  boardAnchor.position.set(0, H - 0.002, 0);
  root.add(boardAnchor);
  return {
    root,
    boardAnchor,
    dispose() {
      mesh.geometry.dispose();
      root.removeFromParent();
    },
  };
}
