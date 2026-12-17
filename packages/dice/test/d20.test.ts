import { describe, expect, it } from 'vitest';
import {
  cosmeticRandom,
  createD20,
  dot,
  length,
  quatMultiply,
  randomQuat,
  rotate,
  sub,
  symmetryTaking,
  upFace,
  visualOrientation,
} from '../src';

const d20 = createD20();

describe('d20 geometry and numbering', () => {
  it('is a regular icosahedron of the requested size', () => {
    expect(d20.vertices).toHaveLength(12);
    expect(d20.faces).toHaveLength(20);
    const edges = d20.faces.flatMap(([a = 0, b = 0, c = 0]) =>
      [
        [a, b],
        [b, c],
        [c, a],
      ].map(([i, j]) => length(sub(d20.vertices[i!]!, d20.vertices[j!]!))),
    );
    for (const e of edges) expect(e).toBeCloseTo(edges[0]!, 12);
    // Every face plane is `inradius` from the centre and its normal points outward.
    d20.faces.forEach(([a = 0], i) => {
      const n = d20.normals[i]!;
      expect(length(n)).toBeCloseTo(1, 12);
      expect(dot(n, d20.vertices[a]!)).toBeCloseTo(d20.inradius, 12);
    });
    expect(d20.inradius * 2).toBeCloseTo(0.02, 12);
  });

  it('prints each number from 1 to 20 exactly once', () => {
    expect([...d20.labels].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });

  it('puts opposite faces summing to 21, like a real d20', () => {
    d20.normals.forEach((n, i) => {
      const opposite = d20.normals.findIndex((m) => dot(n, m) < -1 + 1e-9);
      expect(d20.labels[i]! + d20.labels[opposite]!).toBe(21);
    });
  });

  it('is balanced: the five faces around every vertex sum to 52 or 53', () => {
    d20.vertices.forEach((_, v) => {
      const sum = d20.faces.reduce((s, f, i) => (f.includes(v) ? s + d20.labels[i]! : s), 0);
      expect([52, 53]).toContain(sum);
    });
  });
});

describe('rotational symmetry', () => {
  it('has the 60 rotations of the icosahedral group, each mapping the die onto itself', () => {
    expect(d20.symmetries).toHaveLength(60);
    for (const g of d20.symmetries) {
      for (const v of d20.vertices) {
        const w = rotate(g, v);
        expect(Math.min(...d20.vertices.map((u) => length(sub(u, w))))).toBeLessThan(1e-12);
      }
    }
  });

  it('can carry any face onto any other face (so any result is reachable from any landing)', () => {
    for (let from = 0; from < 20; from++) {
      for (let to = 0; to < 20; to++) {
        for (let twist = 0; twist < 3; twist++) {
          const g = symmetryTaking(d20, from, to, twist);
          expect(dot(rotate(g, d20.normals[from]!), d20.normals[to]!)).toBeCloseTo(1, 12);
        }
      }
    }
  });

  it('shows the target on top when drawn at body · g', () => {
    // Any orientation without ties for the top face.
    const body = randomQuat(cosmeticRandom(5));
    const landed = upFace(d20, body).face;
    for (let target = 1; target <= 20; target++) {
      const g = symmetryTaking(d20, d20.labels.indexOf(target), landed);
      expect(upFace(d20, visualOrientation(body, g)).label).toBe(target);
      expect(quatMultiply(body, g)).toEqual(visualOrientation(body, g));
    }
  });
});
