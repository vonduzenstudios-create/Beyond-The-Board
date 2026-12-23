import type { DieShape } from '@btb/dice';
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from 'three';

/**
 * A die mesh built from the same `DieShape` as its collider: one flat-shaded polygon per face
 * (a fan of triangles), each mapped to a cell of a canvas atlas showing that face's number. The
 * numbers are fixed in the geometry; nothing ever rewrites them.
 *
 * Each face is drawn in its own plane with its first vertex up, so a number stands upright toward
 * that vertex. A d4 instead shows three numbers per face, one at each corner and upright toward it:
 * the number at the top point is the same on every face you can see, and is the result.
 *
 * Both the lab and the optional desktop presentation use this atlas. Keep the physics dependency
 * on the client side of the rendering boundary (ADR 0025).
 */

export interface DieStyle {
  readonly body: string;
  readonly edge: string;
  readonly ink: string;
}

export const CRIMSON: DieStyle = { body: '#8e1b22', edge: '#5a0f14', ink: '#f4e6c4' };
export const IVORY: DieStyle = { body: '#e8dcc0', edge: '#a8987a', ink: '#2a1d12' };

const CELL = 256;

type Point = readonly [number, number];

export function createDieMesh(
  shape: DieShape,
  style: DieStyle = CRIMSON,
): Mesh<BufferGeometry, MeshStandardMaterial> {
  const columns = Math.ceil(Math.sqrt(shape.faces.length));
  const rows = Math.ceil(shape.faces.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * CELL;
  canvas.height = rows * CELL;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = style.edge;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Every face in its own 2D frame: origin at the vertex average, y toward the first vertex.
  const flat = shape.faces.map((face, i) => {
    const n = shape.normals[i]!;
    const pts = face.map((v) => shape.vertices[v]!);
    const c = pts.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y, z: s.z + p.z }), {
      x: 0,
      y: 0,
      z: 0,
    });
    const centre = { x: c.x / pts.length, y: c.y / pts.length, z: c.z / pts.length };
    const d = { x: pts[0]!.x - centre.x, y: pts[0]!.y - centre.y, z: pts[0]!.z - centre.z };
    const dl = Math.hypot(d.x, d.y, d.z);
    const up = { x: d.x / dl, y: d.y / dl, z: d.z / dl };
    // right = up × n: x to the right when the face is seen from outside.
    const right = {
      x: up.y * n.z - up.z * n.y,
      y: up.z * n.x - up.x * n.z,
      z: up.x * n.y - up.y * n.x,
    };
    return pts.map((p): Point => {
      const q = { x: p.x - centre.x, y: p.y - centre.y, z: p.z - centre.z };
      return [q.x * right.x + q.y * right.y + q.z * right.z, q.x * up.x + q.y * up.y + q.z * up.z];
    });
  });
  // One scale for the whole die so every face's numbers are the same size; padded for mip bleed.
  const reach = Math.max(...flat.flat().map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  const scale = (CELL * 0.46) / reach;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  shape.faces.forEach((face, i) => {
    const cx = (i % columns) * CELL + CELL / 2;
    const cy = Math.floor(i / columns) * CELL + CELL / 2;
    const corners = flat[i]!.map(([x, y]): Point => [cx + x * scale, cy - y * scale]);
    drawFace(ctx, shape, i, corners, [cx, cy], style);
    const n = shape.normals[i]!;
    // Fan triangulation of a convex polygon, counter-clockwise from outside.
    for (let k = 1; k + 1 < face.length; k++) {
      for (const j of [0, k, k + 1]) {
        const v = shape.vertices[face[j]!]!;
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        const [u, w] = corners[j]!;
        uvs.push(u / canvas.width, 1 - w / canvas.height);
      }
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new MeshStandardMaterial({ map: texture, roughness: 0.32, metalness: 0.05 });
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.name = shape.name;
  return mesh;
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  shape: DieShape,
  index: number,
  corners: readonly Point[],
  centre: Point,
  style: DieStyle,
): void {
  ctx.beginPath();
  corners.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = style.body;
  ctx.fill();
  // Distance from the centre to the nearest edge: the room for the number.
  const room = Math.min(
    ...corners.map(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % corners.length]!;
      const ex = bx - ax,
        ey = by - ay;
      return Math.abs((centre[0] - ax) * ey - (centre[1] - ay) * ex) / Math.hypot(ex, ey);
    }),
  );
  ctx.lineWidth = room * 0.1;
  ctx.strokeStyle = style.edge;
  ctx.stroke();
  ctx.fillStyle = style.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const vertexGlyphs = shape.vertexGlyphs;
  if (vertexGlyphs) {
    // A number near each corner, its top toward that corner.
    shape.faces[index]!.forEach((v, k) => {
      const [x, y] = corners[k]!;
      const px = centre[0] + (x - centre[0]) * 0.52;
      const py = centre[1] + (y - centre[1]) * 0.52;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.atan2(x - centre[0], -(y - centre[1])));
      glyph(ctx, vertexGlyphs[v]!, room * 0.62);
      ctx.restore();
    });
    return;
  }
  const text = shape.glyphs[index]!;
  ctx.save();
  ctx.translate(centre[0], centre[1]);
  // Triangles leave little room at the centre but plenty toward the corners.
  const fit = corners.length === 3 ? [1.2, 1.02] : [0.95, 0.78];
  glyph(ctx, text, room * fit[text.length > 1 ? 1 : 0]!);
  ctx.restore();
}

/** Draws `text` centred on the origin, underlining a lone 6 or 9 so they cannot be confused. */
function glyph(ctx: CanvasRenderingContext2D, text: string, size: number): void {
  ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
  ctx.fillText(text, 0, 0);
  if (text === '6' || text === '9') {
    const w = size * 0.42;
    ctx.fillRect(-w / 2, size * 0.42, w, size * 0.08);
  }
}
