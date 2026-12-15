import { DoubleSide, LineBasicMaterial, MeshBasicMaterial, MeshLambertMaterial } from 'three';

/**
 * The few materials the whole scene shares. Lambert is cheap per pixel on standalone headsets;
 * "glow" ignores lighting for fire, runes and magic. Reusing these keeps shader programs and
 * state changes to a minimum.
 */
export interface SharedMaterials {
  readonly lit: MeshLambertMaterial;
  readonly glow: MeshBasicMaterial;
  readonly instancedLit: MeshLambertMaterial;
  readonly overlay: MeshBasicMaterial;
  readonly gridLines: LineBasicMaterial;
  dispose(): void;
}

export function createSharedMaterials(): SharedMaterials {
  const lit = new MeshLambertMaterial({ vertexColors: true });
  const glow = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const instancedLit = new MeshLambertMaterial({ color: 0xffffff });
  const overlay = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: DoubleSide,
  });
  const gridLines = new LineBasicMaterial({
    color: 0xf3e6c8,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  return {
    lit,
    glow,
    instancedLit,
    overlay,
    gridLines,
    dispose() {
      for (const material of [lit, glow, instancedLit, overlay, gridLines]) material.dispose();
    },
  };
}
