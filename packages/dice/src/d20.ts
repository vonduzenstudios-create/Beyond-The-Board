import { type Vec3, add, dot, length, normalize, scale, sub, vec } from './math';
import { type DieShape, faceNormals, findSymmetries } from './polyhedron';

const PHI = (1 + Math.sqrt(5)) / 2;

/** The 12 vertices of a regular icosahedron with edge length 2. */
function unitIcosahedronVertices(): Vec3[] {
  const v: Vec3[] = [];
  for (const a of [-1, 1])
    for (const b of [-PHI, PHI]) {
      v.push(vec(0, a, b), vec(a, b, 0), vec(b, 0, a));
    }
  return v;
}

/** The 20 triangles whose edges all have length 2, wound outward, in a stable order. */
function icosahedronFaces(vertices: readonly Vec3[]): [number, number, number][] {
  const edge = (i: number, j: number) =>
    Math.abs(length(sub(vertices[i]!, vertices[j]!)) - 2) < 1e-9;
  const faces: [number, number, number][] = [];
  for (let i = 0; i < vertices.length; i++)
    for (let j = i + 1; j < vertices.length; j++)
      for (let k = j + 1; k < vertices.length; k++) {
        if (!edge(i, j) || !edge(j, k) || !edge(i, k)) continue;
        const centroid = scale(add(add(vertices[i]!, vertices[j]!), vertices[k]!), 1 / 3);
        const [n] = faceNormals(vertices, [[i, j, k]]);
        faces.push(dot(n!, centroid) > 0 ? [i, j, k] : [i, k, j]);
      }
  const key = (f: readonly number[]) => {
    const c = normalize(f.reduce<Vec3>((s, i) => add(s, vertices[i]!), vec(0, 0, 0)));
    return [Math.round(-c.y * 1e6), Math.atan2(c.z, c.x)] as const;
  };
  return faces.sort((a, b) => {
    const [ay, aa] = key(a);
    const [by, ba] = key(b);
    return ay - by || aa - ba;
  });
}

/**
 * Numbers for each face (in face order). Opposite faces sum to 21, as on a real d20, and the
 * numbers are spread so every vertex touches five faces summing to 52 or 53 (a "balanced" layout:
 * high and low numbers do not cluster). Found once by search; `d20.test.ts` checks both properties.
 */
const D20_LABELS = [10, 13, 6, 12, 2, 20, 16, 4, 18, 7, 3, 14, 17, 5, 19, 1, 15, 9, 8, 11] as const;

/**
 * Builds a d20 of the given size. `faceToFace` is the distance between opposite faces (the size a
 * player would measure with calipers). Standard tabletop d20s are about 20 mm.
 */
export function createD20(faceToFace = 0.02): DieShape {
  const unit = unitIcosahedronVertices();
  const faces = icosahedronFaces(unit);
  const unitInradius = (PHI * PHI) / Math.sqrt(3);
  const k = faceToFace / 2 / unitInradius;
  const vertices = unit.map((v) => scale(v, k));
  return {
    name: 'd20',
    vertices,
    faces,
    normals: faceNormals(vertices, faces),
    labels: D20_LABELS,
    glyphs: D20_LABELS.map(String),
    reading: 'top',
    inradius: faceToFace / 2,
    circumradius: length(vertices[0]!),
    symmetries: findSymmetries(vertices, 1e-9 * Math.max(1, k)),
  };
}
