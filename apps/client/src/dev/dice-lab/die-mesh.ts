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
 * A die mesh built from the same `DieShape` as its collider: one flat-shaded triangle per face,
 * each mapped to a cell of a canvas atlas showing that face's number. The numbers are fixed in the
 * geometry; nothing ever rewrites them.
 *
 * Prototype only. At integration this moves to `packages/rendering` (which then needs the dice
 * package as an allowed import; ADR 0025).
 */

export interface DieStyle {
  readonly body: string;
  readonly edge: string;
  readonly ink: string;
}

export const CRIMSON: DieStyle = { body: '#8e1b22', edge: '#5a0f14', ink: '#f4e6c4' };

const COLUMNS = 5;
const CELL = 256;

export function createDieMesh(shape: DieShape, style: DieStyle = CRIMSON): Mesh {
  const rows = Math.ceil(shape.faces.length / COLUMNS);
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * CELL;
  canvas.height = rows * CELL;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = style.edge;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Equilateral triangle inside a cell, apex up, with padding against mip bleeding.
  const pad = CELL * 0.04;
  const side = CELL - 2 * pad;
  const height = (side * Math.sqrt(3)) / 2;
  const top = pad + (CELL - 2 * pad - height) / 2;
  const corners = (col: number, row: number) => {
    const x0 = col * CELL + pad;
    const y0 = row * CELL + top;
    return {
      apex: [x0 + side / 2, y0] as const,
      left: [x0, y0 + height] as const,
      right: [x0 + side, y0 + height] as const,
    };
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  shape.faces.forEach((face, i) => {
    const col = i % COLUMNS;
    const row = Math.floor(i / COLUMNS);
    const c = corners(col, row);
    drawFace(ctx, c, shape.labels[i]!, style, height);
    // Face vertices are [apex, b, c], counter-clockwise from outside: b is bottom-left.
    const uv = [c.apex, c.left, c.right];
    const n = shape.normals[i]!;
    face.forEach((vi, k) => {
      const v = shape.vertices[vi]!;
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      const [u, w] = uv[k]!;
      uvs.push(u / canvas.width, 1 - w / canvas.height);
    });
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

type Point = readonly [number, number];

function drawFace(
  ctx: CanvasRenderingContext2D,
  c: { apex: Point; left: Point; right: Point },
  label: number,
  style: DieStyle,
  height: number,
): void {
  const tri = () => {
    ctx.beginPath();
    ctx.moveTo(...c.apex);
    ctx.lineTo(...c.left);
    ctx.lineTo(...c.right);
    ctx.closePath();
  };
  tri();
  ctx.fillStyle = style.body;
  ctx.fill();
  ctx.lineWidth = height * 0.05;
  ctx.strokeStyle = style.edge;
  ctx.stroke();

  // Number at the incentre (two thirds of the way down from the apex).
  const cx = c.apex[0];
  const cy = c.apex[1] + (height * 2) / 3;
  const size = height * (label >= 10 ? 0.34 : 0.4);
  ctx.fillStyle = style.ink;
  ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(label), cx, cy);
  if (label === 6 || label === 9) {
    // Underline so 6 and 9 cannot be confused at any rotation.
    const w = size * 0.42;
    ctx.fillRect(cx - w / 2, cy + size * 0.42, w, size * 0.08);
  }
}
