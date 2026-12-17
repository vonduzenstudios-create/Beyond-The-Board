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
 * A die's rigid shape: vertices, flat polygonal faces and the value of each face. The same data
 * drives the collider, the rendered mesh and face detection, so they can never disagree.
 * Coordinates are in metres in the die's local frame, centred on its centre of mass.
 */
export interface DieShape {
  /** d4, d6, d8, d10, d12, d20, or d% for the percentile tens die. */
  readonly name: string;
  readonly vertices: readonly Vec3[];
  /**
   * Vertex indices of each flat face, counter-clockwise seen from outside. The first vertex is the
   * face's "top": printed numbers stand upright with their top toward it.
   */
  readonly faces: readonly (readonly number[])[];
  /** Outward unit normal of each face. */
  readonly normals: readonly Vec3[];
  /**
   * The result each face stands for when it is the reading face (see `reading`). For a d10 the
   * face printed "0" is 10; for the percentile tens die "00" is 0.
   */
  readonly labels: readonly number[];
  /** What is printed on each face, in face order ("0" on a d10, "00" on the tens die). */
  readonly glyphs: readonly string[];
  /**
   * Which face gives the result: `top`, the face pointing up (d6, d8, d10, d12, d20), or `bottom`,
   * the face resting on the table (d4). A d4 is read from the number at its top point; that number
   * is the value of the face opposite the point, which is the face it rests on.
   */
  readonly reading: 'top' | 'bottom';
  /**
   * For dice read at a point (d4): the number printed at each vertex, which is the value of the
   * face opposite it. Each face shows the numbers of its corners, each upright toward its corner.
   */
  readonly vertexGlyphs?: readonly string[];
  /** Centre-to-face distance: the height of the centre above the table when resting on a face. */
  readonly inradius: number;
  /** Centre-to-vertex distance (the farthest vertex). */
  readonly circumradius: number;
  /** Every proper rotation that maps the shape onto itself (60 for an icosahedron). */
  readonly symmetries: readonly Quat[];
}

export interface UpFace {
  /** Index into `faces`. */
  readonly face: number;
  readonly label: number;
  /** Cosine of the angle between that face's normal and world up (down for a resting face). */
  readonly alignment: number;
}

const DOWN: Vec3 = { x: 0, y: -1, z: 0 };

function mostAligned(shape: DieShape, q: Quat, direction: Vec3): UpFace {
  let best = 0;
  let bestDot = -Infinity;
  shape.normals.forEach((n, i) => {
    const d = dot(rotate(q, n), direction);
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  });
  return { face: best, label: shape.labels[best]!, alignment: bestDot };
}

/** The face pointing most nearly up for a die at orientation `q`. */
export function upFace(shape: DieShape, q: Quat): UpFace {
  return mostAligned(shape, q, UP);
}

/**
 * The face the die rests on at orientation `q`: the one pointing most nearly down. Its alignment
 * says whether the die lies flat, for every shape (a d4 has no face pointing up).
 */
export function restingFace(shape: DieShape, q: Quat): UpFace {
  return mostAligned(shape, q, DOWN);
}

/** The face whose value is the die's result at orientation `q` (see `DieShape.reading`). */
export function resultFace(shape: DieShape, q: Quat): UpFace {
  return shape.reading === 'bottom' ? restingFace(shape, q) : upFace(shape, q);
}

export function faceWithLabel(shape: DieShape, label: number): number {
  const face = shape.labels.indexOf(label);
  if (face < 0) throw new Error(`${shape.name} has no face labelled ${label}`);
  return face;
}

/**
 * The symmetry rotation `g` that carries face `from` onto face `to` (`g · n_from = n_to`). The die
 * is drawn at `bodyOrientation · g`: because `g` maps the shape onto itself, the drawn die occupies
 * exactly the collider's volume (and has the same mass distribution) at every instant, so this is a
 * choice of starting orientation, not a relabelling. Several rotations may qualify (turns about the
 * face axis: three on a d20, four on a d6, one on a d10); `twist` picks one.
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

/** Outward normals for flat, convex, counter-clockwise faces. */
export function faceNormals(
  vertices: readonly Vec3[],
  faces: readonly (readonly number[])[],
): Vec3[] {
  return faces.map(([a, b, c]) => {
    const p = vertices[a!]!,
      q = vertices[b!]!,
      r = vertices[c!]!;
    return normalize(cross(sub(q, p), sub(r, p)));
  });
}
