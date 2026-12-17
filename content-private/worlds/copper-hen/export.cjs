// Builds the private Copper Hen world pack from Codex's Hearth 11 reference build.
//
//   node worlds/copper-hen/export.cjs <path to BTB-Hearth-11.html> [out dir]
//
// The reference lives on the private branch coordination/creative-references-20261216
// (creative/world/BTB-Hearth-11.html at da3709c). Output: hall.glb (the Lantern Room, the GM and
// the octagon table, copied as authored), surface.glb (the village, the inn and the yard) and
// below.glb (the cellars under the inn), with each study's per-vertex lighting baked into vertex
// colours, plus world.json. Everything here is server-only: never copy it into the client or content/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const [, , input, outArg] = process.argv;
if (!input) throw Error('usage: node export.cjs <BTB-Hearth-11.html> [out dir]');
const out = outArg ?? path.join(__dirname, 'pack');
fs.mkdirSync(out, { recursive: true });

const html = fs.readFileSync(input, 'utf8');

// ---------------------------------------------------------------------------------------------
// The hall: Hearth stores it as a gzipped GLB with linear vertex colours and an unlit material.
const study = zlib.gunzipSync(Buffer.from(html.match(/window\.study="([^"]+)"/)[1], 'base64'));
fs.writeFileSync(path.join(out, 'hall.glb'), study);
const lights = JSON.parse(html.match(/window\.lights=(\[\[.*?\]\]);/)[1]);

// The two map studies are complete pages stored as JSON strings in the host page.
const docsAt = html.indexOf('{', html.indexOf('const docs='));
const docs = parseObjectAt(html, docsAt);

function parseObjectAt(text, start) {
  // JSON.parse needs the exact extent: walk strings and braces.
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw Error('Unterminated docs object');
}

function packed(doc) {
  const data = doc.match(/Uint8Array\.from\(atob\('([A-Za-z0-9+/=]+)'\)/)[1];
  const raw = zlib.gunzipSync(Buffer.from(data, 'base64'));
  const len = raw.readUInt32LE(0);
  return { raw, desc: JSON.parse(raw.subarray(4, 4 + len)), start: 4 + len };
}

// ---------------------------------------------------------------------------------------------
// Small vector helpers.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const SUN = norm([-0.556, 0.702, 0.445]);
const EDGE = norm([0.235, 0.542, -0.803]);

// ---------------------------------------------------------------------------------------------
// The village (surface). Lighting follows the study's daytime shader, evaluated per vertex with
// the table view's settings (no walk haze, no animation).
function bakeSurface(doc) {
  const { raw, desc, start } = packed(doc);
  const kinds = {
    Frame09: 1,
    Inn: 2,
    Hatch: 2,
    Window0: 3,
    Window1: 3,
    Drain: 10,
    DrainStone: 10,
    Fire: 4,
    Lights: 4,
    Water: 5,
    Ripple: 6,
    Scout09: 7,
    Hills: 8,
    Door: 9,
    Town: 10,
    Pavers: 11,
    Grass: 11,
    Ground: 11,
    Meadow: 11,
  };
  const skip = new Set(['Frame09', 'Scout09']);
  const lamps = desc.lamps;
  const walls = desc.walls
    .filter(([, z, w, h]) => !(h > 4.02 && w < 0.2 && z > 10.34))
    .map(([x, z, w, h, rad, a]) => ({
      x,
      z,
      w,
      h,
      rad,
      c: Math.cos(a),
      s: Math.sin(a),
      bound: Math.hypot(w, h) + rad,
    }));
  const floorShadow = (px, pz) => {
    let lit = 1;
    for (const { x, z, w, h, rad, c, s, bound } of walls) {
      const reach = bound + 2.7;
      const u = px - x;
      const v = pz - z;
      if (Math.abs(u) > reach || Math.abs(v) > reach) continue;
      const base = Math.max(0.084, rad - 0.376);
      const large = w + h > 2.25;
      const fall = large ? 1.37 : Math.max(0.351, 0.237 + base * 0.92);
      const a = Math.max(0, Math.abs(c * u + s * v) - w);
      const b = Math.max(0, Math.abs(c * v - s * u) - h);
      const d = Math.max(0, Math.sqrt(a * a + b * b) - base);
      const k = Math.min(1, d / fall);
      const g = 1 - k * k * (3 - 2 * k);
      lit = Math.min(lit, 1 - (0.411 * g + 0.296 * Math.exp(-d * 8)));
    }
    return lit;
  };
  const glow = (v, n) => (0.233 + 0.771 * Math.max(0, dot(norm(v), n))) / (1 + 0.67 * dot(v, v));
  const parts = [];
  let ix = start;
  for (const [name, count] of desc.parts) {
    const kind = kinds[name] ?? 0;
    const positions = new Float32Array(count * 3);
    const colours = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++, ix += 14) {
      const P = [
        raw.readInt16LE(ix) / 250,
        raw.readInt16LE(ix + 2) / 400,
        raw.readInt16LE(ix + 4) / 250,
      ];
      let n = norm([raw.readInt8(ix + 6), raw.readInt8(ix + 7), raw.readInt8(ix + 8)]);
      const dye = [raw[ix + 10] / 255, raw[ix + 11] / 255, raw[ix + 12] / 255];
      const ax = raw[ix + 9] / 255;
      const ay = raw[ix + 13] / 255;
      let az = 0;
      if ([10, 11, 9, 2, 0].includes(kind)) {
        for (const h of lamps) {
          const dv = [h[0] - P[0], h[1] - P[1], h[2] - P[2]];
          const d = dot(dv, dv);
          if (d >= 22) continue;
          const facing = Math.max(0, dot(dv, n) / Math.sqrt(Math.max(0.001, d)));
          az += (h[3] * (0.346 + 0.777 * facing) * (1 - d / 22)) / (1 + 0.433 * d);
        }
      }
      // Double-sided: light the side facing up or out, as the study does for the front face.
      if (n[1] < -0.2 && kind === 11) n = scale(n, -1);
      const top = Math.max(0, n[1]);
      const sun = Math.max(0, dot(n, SUN));
      const edge = Math.max(0, dot(n, EDGE));
      const shade = scale(dye, ax);
      let c;
      if (kind === 4) c = [1, 0.827, 0.401];
      else {
        const dim = add(
          add([0.415, 0.429, 0.565], scale([0.162, 0.161, 0.151], top)),
          scale([0.207, 0.207, 0.284], edge),
        );
        const beam = scale([1.006, 0.699, 0.391], sun * ay);
        const wick = 1.24 * az;
        c = mul(shade, add(add(dim, beam), scale([1, 0.572, 0.172], wick)));
        if (kind === 2 || kind === 3 || kind === 9) {
          const v = [P[0], P[1], P[2] + 10.68];
          const inside =
            (1 - smooth(4.411, 4.686, Math.abs(v[2]))) * (1 - smooth(5.934, 6.19, Math.abs(v[0])));
          const hot =
            glow([-5.19 - v[0], 0.914 - v[1], -0.76 - v[2]], n) * 1.24 +
            glow([3.11 - v[0], 1.435 - v[1], -0.49 - v[2]], n) +
            glow([-0.36 - v[0], 1.27 - v[1], -1.293 - v[2]], n);
          let b = mul(
            shade,
            add(
              add(
                add([0.412, 0.353, 0.391], scale([0.42, 0.367, 0.303], sun)),
                scale([0.381, 0.414, 0.492], edge),
              ),
              [top * 0.124, top * 0.124, top * 0.124],
            ),
          );
          const fx = v[0] + 5.21;
          const fz = v[2] + 0.76;
          b = add(
            b,
            mul(
              shade,
              add(
                scale([2.14, 1.173, 0.416], hot),
                scale([0.37, 0.165, 0.062], Math.exp(-0.127 * (fx * fx + fz * fz))),
              ),
            ),
          );
          c = mix(c, b, inside);
          if (kind === 3 && dye[2] > 0.445 && dye[1] > 0.41) c = [1, 0.63, 0.237];
        }
        if (kind === 10 && dye[0] > 0.96 && dye[1] > 0.708 && dye[2] < 0.434) c = [1, 0.676, 0.295];
        if (kind === 5) {
          const u = P[0];
          const band = Math.sin(
            P[2] * 21 + Math.sin(u * 1.747) + 0.57 * Math.cos(1.9 * P[2] - u * 2.3),
          );
          const g =
            0.5 +
            0.5 * Math.sin(P[2] * 5.85 + 0.728 * Math.cos(u * 1.63) + 0.222 * Math.sin(P[2] * 17));
          const refl = Math.exp(-0.632 * Math.abs(P[0] - 4.22 + 0.54 * band));
          c = mix([0.088, 0.255, 0.294], [0.24, 0.486, 0.536], 0.55 + 0.234 * g + 0.113 * band);
          c = add(c, scale([0.611, 0.304, 0.115], refl * smooth(0.12, 0.85, band)));
          c = scale(
            c,
            0.563 +
              0.437 *
                smooth(1.184, 2.834, Math.min(Math.abs(P[0] + 2.398), Math.abs(P[0] + 31) + 0.29)),
          );
        }
        if (kind === 6) c = scale(c, 0.892);
        if (kind === 8) c = mix(dye, [0.593, 0.463, 0.542], 0.66);
        if (kind === 11) {
          c = scale(c, floorShadow(P[0], P[2]));
          const vx = Math.abs(P[0] - 2.331);
          const vz = Math.abs(P[2] - 0.691);
          c = scale(c, 0.61 + 0.39 * smooth(1.021, 2.195, Math.hypot(vx, vz)));
          c = scale(
            c,
            1 -
              0.317 *
                (1 - smooth(0, 1.618, Math.abs(P[2] + 6.106))) *
                (1 - smooth(6.1, 7.9, Math.abs(P[0]))),
          );
          if (dye[1] > dye[0] && P[1] < 0.35) {
            const f =
              0.49 * Math.sin(0.414 * P[0] + 0.161 * P[2]) +
              0.31 * Math.cos(0.201 * P[0] - 0.56 * P[2]) +
              0.22 * Math.cos(0.632 * P[0] + 0.796 * P[2]);
            c = scale(c, 0.896 + 0.135 * f);
          }
          const gx = (P[0] + 22.772) * 0.324;
          const gz = (P[2] + 7.602) * 0.275;
          c = scale(c, 1 - 0.288 * Math.max(0, 1 - Math.hypot(gx, gz)));
        }
      }
      positions.set(P, i * 3);
      for (let k = 0; k < 3; k++)
        colours[i * 4 + k] = Math.round(255 * toLinear(clamp(c[k], 0, 1)));
      colours[i * 4 + 3] = 255;
    }
    if (!skip.has(name)) parts.push({ name, positions, colours });
  }
  if (ix !== raw.length) throw Error('Unexpected village mesh layout');
  return { parts, lamps };
}

// ---------------------------------------------------------------------------------------------
// The cellars (below). The study lights them from the player's lantern as they walk; here every
// room gets a steady, warm overhead light so it reads from the table.
function bakeBelow(doc) {
  const { raw, desc, start } = packed(doc);
  const WX = 30.48;
  const VY = 13.716;
  const BY = -22.86;
  // Figures stand in for creatures the session places itself; the ring is the study's own frame.
  const skip = /^(Figure |Foot |Frame$|A rats|A bases|H alert|H guest|H bases)/;
  // A lamp near the middle of each room, at ceiling height.
  const roomLamps = [
    [-4.31, 1.66, 0],
    [10.65, 1.72, -3.59],
    [WX + 4.66, 1.33, 2.12],
    [WX - 3.8, 2.34, -VY - 4.38],
    [WX + 2.26, 1.25, -VY + 3.24],
    [13.716 - 2.19, 1.41, -14.478 - 2.41],
    [13.716 + 3.06, 2.13, -14.478 - 1.6],
  ];
  const lamp = (v, n) => (0.26 + 0.74 * Math.max(0, dot(norm(v), n))) / (1 + 0.35 * dot(v, v));
  const parts = [];
  let ix = start;
  for (const [name, count] of desc) {
    const originX = /^[FGHI] /.test(name) ? WX : name.startsWith('J ') ? 15.24 : 0;
    const originZ = name.startsWith('H ') ? -VY : name.startsWith('J ') ? BY : 0;
    const positions = new Float32Array(count * 3);
    const colours = new Uint8Array(count * 4);
    const emissive = / glow$/.test(name);
    for (let i = 0; i < count; i++, ix += 14) {
      const P = [
        raw.readInt16LE(ix) / 1500 + originX,
        raw.readInt16LE(ix + 2) / 1500,
        raw.readInt16LE(ix + 4) / 1500 + originZ,
      ];
      let n = norm([raw.readInt8(ix + 6), raw.readInt8(ix + 7), raw.readInt8(ix + 8)]);
      const occ = clamp(raw.readInt8(ix + 9) / 127, 0, 1);
      const dye = [raw[ix + 10] / 255, raw[ix + 11] / 255, raw[ix + 12] / 255];
      if (n[1] < -0.5 && P[1] < 0.3) n = scale(n, -1);
      const top = Math.max(0, n[1]);
      const key = Math.max(0, dot(n, SUN));
      const edge = Math.max(0, dot(n, EDGE));
      let light = add(
        add(
          add([0.36, 0.364, 0.454], scale([0.479, 0.436, 0.387], key)),
          scale([0.38, 0.44, 0.56], edge),
        ),
        [top * 0.04, top * 0.04, top * 0.04],
      );
      let warm = 0;
      for (const l of roomLamps) warm += lamp([l[0] - P[0], l[1] - P[1], l[2] - P[2]], n);
      light = add(light, scale([1.9, 1.05, 0.3], Math.min(1.2, warm)));
      let c = emissive ? [1, 0.915, 0.573] : mul(scale(dye, occ), light);
      positions.set(P, i * 3);
      for (let k = 0; k < 3; k++)
        colours[i * 4 + k] = Math.round(255 * toLinear(clamp(c[k], 0, 1)));
      colours[i * 4 + 3] = 255;
    }
    if (skip.test(name) || /^F leaf (rim|upper)$/.test(name)) continue;
    if (/^J (shell|rim|upper)$/.test(name)) {
      // The study capped the west end of J. Open the junction with X at row 2.
      let kept = 0;
      for (let i = 0; i < count; i += 3) {
        const xs = [0, 1, 2].map((j) => positions[(i + j) * 3]);
        const zs = [0, 1, 2].map((j) => positions[(i + j) * 3 + 2]);
        if (Math.min(...xs) < -2.1 && Math.max(...zs) > -23.5 && Math.min(...zs) < -22.2) continue;
        positions.copyWithin(kept * 3, i * 3, i * 3 + 9);
        colours.copyWithin(kept * 4, i * 4, i * 4 + 12);
        kept += 3;
      }
      parts.push({
        name,
        positions: positions.slice(0, kept * 3),
        colours: colours.slice(0, kept * 4),
      });
    } else parts.push({ name, positions, colours });
  }
  if (ix !== raw.length) throw Error('Unexpected cellar mesh layout');
  addCulvert(parts);
  return { parts };
}

// Build the missing L-shaped passage in the same local frame as the cellar.
function addCulvert(parts) {
  const cells = new Set();
  for (let row = 2; row <= 20; row++) cells.add('4,' + row);
  for (let col = 5; col <= 8; col++) cells.add(col + ',2');
  const layers = new Map();
  function quad(layer, a, b, c, d, rgb) {
    if (!layers.has(layer)) layers.set(layer, { positions: [], colours: [] });
    const part = layers.get(layer);
    for (const v of [a, b, c, a, c, d]) {
      part.positions.push(...v);
      part.colours.push(...rgb, 255);
    }
  }
  for (const key of cells) {
    const [col, row] = key.split(',').map(Number);
    const x = (col - 10.5) * 1.524,
      z = (row - 17.5) * 1.524;
    const corners = [
      [x, z],
      [x + 1.524, z],
      [x + 1.524, z + 1.524],
      [x, z + 1.524],
    ];
    const at = ([u, v], h) => [u, h, v];
    const tint = (row + col) % 2 ? [31, 33, 34] : [28, 30, 31];
    quad('floor', ...corners.map((p) => at(p, 0)), tint);
    quad('ceiling', ...corners.map((p) => at(p, 2.4)), [12, 13, 16]);
    for (const [i, [dx, dz]] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].entries()) {
      if (
        cells.has([col + dx, row + dz].join(',')) ||
        (col === 8 && dx === 1) ||
        (row === 20 && dz === 1)
      )
        continue;
      const a = corners[i],
        b = corners[(i + 1) % 4];
      const inset = ([u, v]) => [u - dx * 0.11, 0.76, v - dz * 0.11];
      quad('shell', at(a, 0), at(b, 0), at(b, 0.76), at(a, 0.76), [22, 24, 29]);
      quad('upper', at(a, 0.76), at(b, 0.76), at(b, 2.4), at(a, 2.4), [18, 19, 24]);
      quad('rim', at(a, 0.76), at(b, 0.76), inset(b), inset(a), [54, 52, 49]);
    }
  }
  for (const [layer, p] of layers)
    parts.push({
      name: 'X ' + layer,
      positions: new Float32Array(p.positions),
      colours: new Uint8Array(p.colours),
    });
}

// ---------------------------------------------------------------------------------------------
// A minimal GLB writer: one node and one unlit, vertex-coloured, double-sided mesh per part.
function writeGlb(file, parts) {
  const chunks = [];
  let offset = 0;
  const gltf = {
    asset: { version: '2.0', generator: 'BTB Copper Hen world pack' },
    extensionsUsed: ['KHR_materials_unlit'],
    materials: [
      {
        name: 'Baked',
        doubleSided: true,
        pbrMetallicRoughness: { metallicFactor: 0 },
        extensions: { KHR_materials_unlit: {} },
      },
    ],
    scenes: [{ nodes: parts.map((_, i) => i) }],
    scene: 0,
    nodes: [],
    meshes: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  const view = (buf, target) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) (chunks.push(Buffer.alloc(pad)), (offset += pad));
    chunks.push(buf);
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: buf.length,
      target,
    });
    offset += buf.length;
    return gltf.bufferViews.length - 1;
  };
  for (const [i, { name, positions, colours }] of parts.entries()) {
    const count = positions.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let j = 0; j < positions.length; j++) {
      min[j % 3] = Math.min(min[j % 3], positions[j]);
      max[j % 3] = Math.max(max[j % 3], positions[j]);
    }
    const pv = view(
      Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength),
      34962,
    );
    gltf.accessors.push({
      bufferView: pv,
      componentType: 5126,
      count,
      type: 'VEC3',
      min,
      max,
    });
    const cv = view(Buffer.from(colours.buffer, colours.byteOffset, colours.byteLength), 34962);
    gltf.accessors.push({
      bufferView: cv,
      componentType: 5121,
      normalized: true,
      count,
      type: 'VEC4',
    });
    gltf.meshes.push({
      name,
      primitives: [{ attributes: { POSITION: 2 * i, COLOR_0: 2 * i + 1 }, material: 0 }],
    });
    gltf.nodes.push({ name, mesh: i });
  }
  const bin = Buffer.concat(chunks);
  gltf.buffers.push({ byteLength: bin.length });
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + binPadded.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(json.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binPadded.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([header, jh, json, bh, binPadded]));
}

const surface = bakeSurface(docs.Village);
writeGlb(path.join(out, 'surface.glb'), surface.parts);
const below = bakeBelow(docs.Inn);
writeGlb(path.join(out, 'below.glb'), below.parts);
fs.writeFileSync(
  path.join(out, 'glows.json'),
  JSON.stringify({ hall: lights, surface: surface.lamps }),
);
for (const f of fs.readdirSync(out)) console.log(f, fs.statSync(path.join(out, f)).size);

// Build standalone files per authorization group. The source GLBs are retained
// for the offline viewer only. The server will not serve them or this index.
require('node:child_process').execFileSync(process.execPath, [
  path.join(__dirname, 'manifest.cjs'),
  out,
]);
const manifest = JSON.parse(fs.readFileSync(path.join(out, 'world.json'), 'utf8'));
const delivery = [];
for (const [id, parts] of [
  ['surface', surface.parts],
  ['below', below.parts],
]) {
  const scene = manifest.scenes.find((s) => s.id === id);
  const groups = new Map();
  for (const part of parts) {
    const name = part.name;
    const object = Object.entries(manifest.objects).find(
      ([, o]) => o.scene === id && o.nodes.includes(name),
    )?.[0];
    const region =
      scene.revealedWith[name] ??
      (id === 'surface'
        ? /^(Inn|Bases09|Roof|Fire|Lights)$/.test(name)
          ? 'common-room'
          : /^Drain/.test(name)
            ? 'rear-yard'
            : object
              ? undefined
              : 'street'
        : undefined);
    if (id === 'below' && !region) throw Error('Missing region ' + name);
    if (name === 'People') continue; // only session miniatures represent occupants
    const key = JSON.stringify([object, region]);
    if (!groups.has(key)) groups.set(key, { parts: [], regions: region ? [region] : [] });
    groups.get(key).parts.push(part);
  }
  for (const group of groups.values()) {
    const file = 'part-' + delivery.length + '.glb';
    writeGlb(path.join(out, file), group.parts);
    delivery.push({
      scene: id,
      file,
      nodes: group.parts.map((p) => p.name),
      regions: group.regions,
    });
  }
}
fs.writeFileSync(path.join(out, 'delivery.json'), JSON.stringify(delivery, null, 2) + '\n');
