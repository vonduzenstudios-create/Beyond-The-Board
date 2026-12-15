import { BufferAttribute, BufferGeometry, Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Low-poly art is built from primitives with baked vertex colors and merged into one geometry per
 * material. That keeps a whole tavern or figure at one or two draw calls, which matters on Quest.
 */
export interface Part {
  readonly geometry: BufferGeometry;
  readonly color: string | Color;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

const tmpColor = new Color();

export function partMatrix(part: Pick<Part, 'position' | 'rotation' | 'scale'>): Matrix4 {
  const [px, py, pz] = part.position ?? [0, 0, 0];
  const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
  const [sx, sy, sz] = part.scale ?? [1, 1, 1];
  return new Matrix4().compose(
    new Vector3(px, py, pz),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz)),
    new Vector3(sx, sy, sz),
  );
}

/** Bakes transform and color into a copy of each part's geometry and merges them. */
export function mergeParts(parts: readonly Part[]): BufferGeometry {
  if (parts.length === 0) return new BufferGeometry();
  const prepared = parts.map((part) => {
    const source = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    source.deleteAttribute('uv');
    source.applyMatrix4(partMatrix(part));
    tmpColor.set(part.color);
    const count = source.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    source.setAttribute('color', new BufferAttribute(colors, 3));
    return source;
  });
  const merged = mergeGeometries(prepared, false);
  for (const geometry of prepared) geometry.dispose();
  if (!merged) throw new Error('mergeParts: incompatible geometries');
  merged.computeBoundingSphere();
  return merged;
}

/** Disposes geometries created for parts (primitives are usually shared templates; call once). */
export function disposeAll(geometries: readonly BufferGeometry[]): void {
  for (const geometry of geometries) geometry.dispose();
}
