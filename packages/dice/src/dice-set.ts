import { type Vec3, add, cross, dot, length, normalize, scale, sub, vec } from './math';
import { type DieShape, faceNormals, findSymmetries } from './polyhedron';
import { createD20 } from './d20';

/**
 * The rest of a standard polyhedral set (D3): d4, d6, d8, d10, d12 and the percentile tens die,
 * built the same way as the d20 so the collider, the mesh and face detection share one shape.
 *
 * Every die here is face-transitive: a rotation of the die carries any face onto any other, so the
 * symmetry method of `plan.ts` can land any result without ever relabelling a face. The d10 is a
 * pentagonal trapezohedron, whose rotations are only the ten of a pentagonal dihedral group: one
 * rotation per pair of faces, but still one for every pair.
 *
 * Sizes are those of common resin dice. Numbering follows real dice: opposite faces sum to one more
 * than the number of faces (d6: 7, d8: 9, d12: 13), opposite d10 faces sum to 9 as printed, and a
 * d4 is read from the number at its top point.
 */

const PHI = (1 + Math.sqrt(5)) / 2;

export const DIE_KINDS = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd%'] as const;
export type DieKind = (typeof DIE_KINDS)[number];

/** Builds one die of a standard set. `d%` is the percentile tens die (00 to 90). */
export function createDie(kind: DieKind): DieShape {
  switch (kind) {
    case 'd4':
      return createD4();
    case 'd6':
      return createD6();
    case 'd8':
      return createD8();
    case 'd10':
      return createD10();
    case 'd12':
      return createD12();
    case 'd20':
      return createD20();
    case 'd%':
      return createPercentileTens();
  }
}

/** The results a die can show, in ascending order (a d10 gives 1 to 10, the tens die 0 to 90). */
export const dieValues = (shape: DieShape): number[] => [...shape.labels].sort((a, b) => a - b);

/**
 * A d4 (regular tetrahedron), 18 mm along an edge. Each face carries three numbers, one at each
 * corner; the result is the number at the top point, which every visible face shows upright
 * toward that point. That number is the value of the face the die rests on.
 */
export function createD4(edge = 0.018): DieShape {
  const unit = [vec(1, 1, 1), vec(1, -1, -1), vec(-1, 1, -1), vec(-1, -1, 1)];
  const built = build('d4', unit, (edge * Math.sqrt(6)) / 4);
  const labels = built.faces.map((_, i) => i + 1);
  // The number at a vertex is the value of the one face that does not touch it.
  const vertexGlyphs = built.vertices.map((_, v) =>
    String(labels[built.faces.findIndex((f) => !f.includes(v))]!),
  );
  return finish(built, labels, labels.map(String), 'bottom', vertexGlyphs);
}

/** A d6 (cube), 16 mm along an edge. Opposite faces sum to 7. */
export function createD6(edge = 0.016): DieShape {
  const unit: Vec3[] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) unit.push(vec(x, y, z));
  const built = build('d6', unit, (edge * Math.sqrt(3)) / 2);
  const labels = pairedLabels(built.normals);
  return finish(built, labels, labels.map(String), 'top');
}

/** A d8 (regular octahedron), 21 mm from point to point. Opposite faces sum to 9. */
export function createD8(pointToPoint = 0.021): DieShape {
  const unit = [
    vec(1, 0, 0),
    vec(-1, 0, 0),
    vec(0, 1, 0),
    vec(0, -1, 0),
    vec(0, 0, 1),
    vec(0, 0, -1),
  ];
  const built = build('d8', unit, pointToPoint / 2);
  const labels = pairedLabels(built.normals);
  return finish(built, labels, labels.map(String), 'top');
}

/** A d12 (regular dodecahedron), 18 mm between opposite faces. Opposite faces sum to 13. */
export function createD12(faceToFace = 0.018): DieShape {
  const unit: Vec3[] = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) unit.push(vec(x, y, z));
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      unit.push(vec(0, a / PHI, b * PHI), vec(a / PHI, b * PHI, 0), vec(b * PHI, 0, a / PHI));
    }
  // Inradius over circumradius for a regular dodecahedron (about 0.7947).
  const ratio = Math.sqrt((25 + 11 * Math.sqrt(5)) / 10) / ((Math.sqrt(15) + Math.sqrt(3)) / 2);
  const built = build('d12', unit, faceToFace / 2 / ratio);
  const labels = pairedLabels(built.normals);
  return finish(built, labels, labels.map(String), 'top');
}

export interface D10Options {
  /**
   * What the face printed "0" counts as: 10 for a d10 on its own (the default), 0 when the die is
   * the units die of a percentile pair.
   */
  readonly zero?: 10 | 0;
  /** Distance between the two points. Common d10s are about 20 mm tall and 17 mm wide. */
  readonly pointToPoint?: number;
}

/** A d10 (pentagonal trapezohedron) printed 0 to 9; opposite faces sum to 9 as printed. */
export function createD10(options: D10Options = {}): DieShape {
  const zero = options.zero ?? 10;
  const { built, digits } = trapezohedron('d10', options.pointToPoint ?? 0.02);
  const labels = digits.map((d) => (d === 0 ? zero : d));
  return finish(built, labels, digits.map(String), 'top');
}

/**
 * The percentile tens die: a d10 printed 00, 10, … 90. Read with a units d10 (`createD10({ zero:
 * 0 })`) by `readPercentile`; 00 with 0 is 100.
 */
export function createPercentileTens(pointToPoint = 0.02): DieShape {
  const { built, digits } = trapezohedron('d%', pointToPoint);
  return finish(
    built,
    digits.map((d) => d * 10),
    digits.map((d) => `${d}0`),
    'top',
  );
}

/** The two dice of a percentile result from 1 to 100 (100 is 00 and 0). */
export function splitPercentile(result: number): { tens: number; units: number } {
  if (!Number.isInteger(result) || result < 1 || result > 100) {
    throw new Error(`a percentile result is 1 to 100, not ${result}`);
  }
  return { tens: Math.floor((result % 100) / 10) * 10, units: result % 10 };
}

/** Reads a percentile pair: tens (0 to 90) plus units (0 to 9), with 00 and 0 meaning 100. */
export function readPercentile(tens: number, units: number): number {
  if (!Number.isInteger(tens) || tens < 0 || tens > 90 || tens % 10 !== 0) {
    throw new Error(`the tens die shows 00 to 90, not ${tens}`);
  }
  if (!Number.isInteger(units) || units < 0 || units > 9) {
    throw new Error(`the units die shows 0 to 9, not ${units}`);
  }
  return tens + units === 0 ? 100 : tens + units;
}

// --- Construction ----------------------------------------------------------------------------

interface Built {
  readonly name: string;
  readonly vertices: Vec3[];
  readonly faces: number[][];
  readonly normals: Vec3[];
}

/** Scales unit vertices to `circumradius` and finds the faces of their convex hull. */
function build(
  name: string,
  unit: readonly Vec3[],
  circumradius: number,
  topVertex?: (face: readonly number[], vertices: readonly Vec3[]) => number,
): Built {
  const r = Math.max(...unit.map(length));
  const vertices = unit.map((v) => scale(v, circumradius / r));
  const faces = hullFaces(vertices).map((f) => {
    if (!topVertex) return f;
    const k = f.indexOf(topVertex(f, vertices));
    return [...f.slice(k), ...f.slice(0, k)];
  });
  return { name, vertices, faces, normals: faceNormals(vertices, faces) };
}

function finish(
  built: Built,
  labels: readonly number[],
  glyphs: readonly string[],
  reading: DieShape['reading'],
  vertexGlyphs?: readonly string[],
): DieShape {
  const { vertices, faces, normals } = built;
  const scaleOf = Math.max(...vertices.map(length));
  return {
    name: built.name,
    vertices,
    faces,
    normals,
    labels,
    glyphs,
    reading,
    ...(vertexGlyphs ? { vertexGlyphs } : {}),
    inradius: Math.min(...faces.map((f, i) => dot(normals[i]!, vertices[f[0]!]!))),
    circumradius: scaleOf,
    symmetries: findSymmetries(vertices, 1e-9 * scaleOf),
  };
}

/**
 * The flat faces of a convex point set: every plane through three points with all points on one
 * side, merged when coplanar, each face's points ordered counter-clockwise seen from outside.
 * Faces come in a stable order: top to bottom, then by angle around the vertical.
 */
function hullFaces(vertices: readonly Vec3[]): number[][] {
  const size = Math.max(...vertices.map(length));
  const eps = 1e-9 * size;
  const found: { normal: Vec3; members: number[] }[] = [];
  const n = vertices.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const a = vertices[i]!;
        const c = cross(sub(vertices[j]!, a), sub(vertices[k]!, a));
        if (length(c) < eps * size) continue;
        let normal = normalize(c);
        let d = dot(normal, a);
        const side = vertices.map((v) => dot(normal, v) - d);
        if (side.every((s) => s <= eps)) {
          // outward already
        } else if (side.every((s) => s >= -eps)) {
          normal = scale(normal, -1);
          d = -d;
        } else continue;
        if (found.some((f) => dot(f.normal, normal) > 1 - 1e-9)) continue;
        const members = vertices.flatMap((v, m) =>
          Math.abs(dot(normal, v) - d) <= eps ? [m] : [],
        );
        found.push({ normal, members });
      }
  const ordered = found.map(({ normal, members }) => {
    const centre = scale(
      members.reduce<Vec3>((s, m) => add(s, vertices[m]!), vec(0, 0, 0)),
      1 / members.length,
    );
    const e1 = normalize(sub(vertices[members[0]!]!, centre));
    const e2 = cross(normal, e1);
    const angle = (m: number) => {
      const p = sub(vertices[m]!, centre);
      return Math.atan2(dot(p, e2), dot(p, e1));
    };
    return { normal, face: [...members].sort((p, q) => angle(p) - angle(q)) };
  });
  const key = (v: Vec3) => [Math.round(-v.y * 1e6), Math.atan2(v.z, v.x)] as const;
  ordered.sort((p, q) => {
    const [py, pa] = key(p.normal);
    const [qy, qa] = key(q.normal);
    return py - qy || pa - qa;
  });
  return ordered.map((o) => o.face);
}

/**
 * Numbers for a die whose faces come in opposite pairs, summing to faces + 1. Pairs are numbered
 * in face order, alternating which side takes the low number so neither the top nor the bottom
 * gathers all the low numbers.
 */
function pairedLabels(normals: readonly Vec3[]): number[] {
  const count = normals.length;
  const labels = new Array<number>(count).fill(0);
  let pair = 0;
  normals.forEach((normal, i) => {
    if (labels[i] !== 0) return;
    const opposite = normals.findIndex((m) => dot(m, normal) < -1 + 1e-9);
    if (opposite < 0) throw new Error('face without an opposite face');
    const low = pair + 1;
    const [mine, theirs] = pair % 2 === 0 ? [low, count + 1 - low] : [count + 1 - low, low];
    labels[i] = mine;
    labels[opposite] = theirs;
    pair++;
  });
  return labels;
}

/**
 * A pentagonal trapezohedron: two points on the vertical axis and a zigzag ring of ten vertices.
 * Each kite face joins a point, two ring vertices on its side and one ring vertex on the other;
 * the ring's zigzag height `a` fixes how tall the die is, and the points sit where every kite is
 * exactly flat. Returns the shape and the digit printed on each face (0 to 9).
 */
function trapezohedron(name: string, pointToPoint: number): { built: Built; digits: number[] } {
  const c = Math.cos(Math.PI / 5);
  // Unit ring radius. Flat kites need apex height b = a (1 + cos 36°) / (1 − cos 36°).
  const a = 0.12;
  const b = (a * (1 + c)) / (1 - c);
  const unit: Vec3[] = [vec(0, b, 0), vec(0, -b, 0)];
  for (let k = 0; k < 10; k++) {
    const t = (k * Math.PI) / 5;
    unit.push(vec(Math.cos(t), k % 2 === 0 ? a : -a, Math.sin(t)));
  }
  // The points are the farthest vertices, so the circumradius is half the point-to-point length.
  const built = build(name, unit, pointToPoint / 2, (face, vertices) =>
    face.reduce((best, v) => (Math.abs(vertices[v]!.y) > Math.abs(vertices[best]!.y) ? v : best)),
  );
  // Around the top point, in angle order: 1, 7, 3, 9, 5; each bottom face shows 9 minus its
  // opposite, as on a real d10.
  const top = [1, 7, 3, 9, 5];
  const digits = new Array<number>(10).fill(-1);
  let next = 0;
  built.normals.forEach((normal, i) => {
    if (normal.y <= 0) return;
    const opposite = built.normals.findIndex((m) => dot(m, normal) < -1 + 1e-9);
    digits[i] = top[next]!;
    digits[opposite] = 9 - top[next]!;
    next++;
  });
  return { built, digits };
}
