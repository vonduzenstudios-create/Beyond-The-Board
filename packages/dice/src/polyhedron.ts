import {
  type Quat,
  type Vec3,
  UP,
  cross,
  dot,
  length,
  normalize,
  quatFromBasis,
  quatMultiply,
  rotate,
  scale,
  sub,
} from './math';

/**
 * A die's rigid shape: vertices, triangular faces and the number printed on each face. The same
 * data drives the collider, the rendered mesh and face detection, so they can never disagree.
 * Coordinates are in metres in the die's local frame, centred on its centre of mass.
 */
export interface DieShape {
  readonly name: string;
  readonly vertices: readonly Vec3[];
  /** Vertex indices, counter-clockwise seen from outside. The first vertex is the face's "top". */
  readonly faces: readonly (readonly [number, number, number])[];
  /** Outward unit normal of each face. */
  readonly normals: readonly Vec3[];
  /** The number printed on each face. */
  readonly labels: readonly number[];
  /** Centre-to-face distance: the height of the centre above the table when resting on a face. */
  readonly inradius: number;
  /** Centre-to-vertex distance. */
  readonly circumradius: number;
  /** Every proper rotation that maps the shape onto itself (60 for an icosahedron). */
  readonly symmetries: readonly Quat[];
}

export interface UpFace {
  /** Index into `faces`. */
  readonly face: number;
  readonly label: number;
  /** Cosine of the angle between that face's normal and world up: 1 when it lies flat. */
  readonly alignment: number;
}

/** The face pointing most nearly up for a die at orientation `q`. */
export function upFace(shape: DieShape, q: Quat): UpFace {
  let best = 0;
  let bestDot = -Infinity;
  shape.normals.forEach((n, i) => {
    const d = dot(rotate(q, n), UP);
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  });
  return { face: best, label: shape.labels[best]!, alignment: bestDot };
}

export function faceWithLabel(shape: DieShape, label: number): number {
  const face = shape.labels.indexOf(label);
  if (face < 0) throw new Error(`${shape.name} has no face labelled ${label}`);
  return face;
}

/**
 * The symmetry rotation `g` that carries face `from` onto face `to` (`g · n_from = n_to`). The die
 * is drawn at `bodyOrientation · g`: because `g` maps the shape onto itself, the drawn die occupies
 * exactly the collider's volume at every instant, so this is a choice of starting orientation, not
 * a relabelling. Three rotations qualify (turns about the face axis); `twist` picks one.
 */
export function symmetryTaking(shape: DieShape, from: number, to: number, twist = 0): Quat {
  const nFrom = shape.normals[from]!;
  const nTo = shape.normals[to]!;
  const matches = shape.symmetries.filter((g) => dot(rotate(g, nFrom), nTo) > 1 - 1e-9);
  if (matches.length === 0) throw new Error(`no symmetry takes face ${from} to face ${to}`);
  return matches[((twist % matches.length) + matches.length) % matches.length]!;
}

/** Visual orientation for a body orientation and a chosen symmetry. */
export const visualOrientation = (body: Quat, symmetry: Quat): Quat => quatMultiply(body, symmetry);

/**
 * All proper rotations mapping `vertices` onto themselves: fix a vertex and one neighbour, try
 * every vertex pair at the same distances, and keep the rotations that permute the whole set.
 * Works for any convex die shape.
 */
export function findSymmetries(vertices: readonly Vec3[], tolerance = 1e-6): Quat[] {
  const v0 = vertices[0]!;
  const r0 = length(v0);
  const neighbourDistance = Math.min(...vertices.slice(1).map((v) => length(sub(v, v0))));
  const v1 = vertices.find((v) => Math.abs(length(sub(v, v0)) - neighbourDistance) < tolerance)!;
  const frame = (a: Vec3, b: Vec3): [Vec3, Vec3, Vec3] => {
    const e0 = normalize(a);
    const e1 = normalize(sub(b, scale(e0, dot(b, e0))));
    return [e0, e1, cross(e0, e1)];
  };
  const [s0, s1, s2] = frame(v0, v1);
  const result: Quat[] = [];
  for (const a of vertices) {
    if (Math.abs(length(a) - r0) > tolerance) continue;
    for (const b of vertices) {
      if (b === a || Math.abs(length(sub(b, a)) - neighbourDistance) > tolerance) continue;
      const [t0, t1, t2] = frame(a, b);
      // R = T · Sᵀ, assembled column by column.
      const col = (i: 'x' | 'y' | 'z'): Vec3 => ({
        x: t0.x * s0[i] + t1.x * s1[i] + t2.x * s2[i],
        y: t0.y * s0[i] + t1.y * s1[i] + t2.y * s2[i],
        z: t0.z * s0[i] + t1.z * s1[i] + t2.z * s2[i],
      });
      const q = quatFromBasis(col('x'), col('y'), col('z'));
      const permutes = vertices.every((v) => {
        const w = rotate(q, v);
        return vertices.some((u) => length(sub(u, w)) < tolerance * 10);
      });
      if (permutes) result.push(q);
    }
  }
  return result;
}

/** Outward normals for counter-clockwise faces. */
export function faceNormals(
  vertices: readonly Vec3[],
  faces: readonly (readonly [number, number, number])[],
): Vec3[] {
  return faces.map(([a, b, c]) => {
    const p = vertices[a]!,
      q = vertices[b]!,
      r = vertices[c]!;
    return normalize(cross(sub(q, p), sub(r, p)));
  });
}
