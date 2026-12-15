import type { Figure, FigureAccessory, FigureEffect } from '@btb/content';
import { type BufferGeometry, Color } from 'three';
import { mergeParts, type Part } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';

/**
 * Builds placeholder figures (GM avatars and miniatures) from Figure data. Origin is at the feet
 * (standing) or the seat (seated), facing +Z. Output is merged geometry: one lit mesh for the body
 * and accessories, plus one geometry per effect so each can animate as a unit.
 */
export type FigurePose = 'standing' | 'seated';

export interface BuiltFigure {
  readonly body: BufferGeometry;
  /** Effects drawn with the glow material or lit material, animated by the caller. */
  readonly effects: readonly BuiltEffect[];
  /** Height of the head top above the origin, for placing labels and effects. */
  readonly topY: number;
}

export interface BuiltEffect {
  readonly kind: FigureEffect;
  readonly geometry: BufferGeometry;
  readonly glows: boolean;
  /** Suggested animation. */
  readonly motion: 'orbit' | 'bob' | 'flicker' | 'spin';
}

interface Proportions {
  readonly width: number;
  readonly head: number;
  readonly limb: number;
}

const BUILDS: Readonly<Record<Figure['build'], Proportions>> = {
  slender: { width: 0.82, head: 1, limb: 0.85 },
  average: { width: 1, head: 1, limb: 1 },
  broad: { width: 1.28, head: 1.05, limb: 1.2 },
  small: { width: 1.15, head: 1.45, limb: 1 },
  skeletal: { width: 0.72, head: 0.95, limb: 0.6 },
};

const WOOD = '#6b4528';
const METAL = '#b9bcc6';
const LEATHER = '#4a2e1a';

function darken(hex: string, amount: number): string {
  return `#${new Color(hex).multiplyScalar(1 - amount).getHexString()}`;
}

export function buildFigure(figure: Figure, pose: FigurePose): BuiltFigure {
  const h = figure.heightMeters;
  const b = BUILDS[figure.build];
  const { primary, secondary, accent, skin } = figure.palette;
  const parts: Part[] = [];
  const seated = pose === 'seated';

  // Vertical landmarks as fractions of height (standing).
  const hipY = seated ? 0 : 0.48 * h;
  const shoulderY = hipY + 0.33 * h;
  const headR = 0.075 * h * b.head;
  const headY = shoulderY + headR * 1.15;
  const torsoR = 0.13 * h * b.width;
  const limbR = 0.035 * h * b.limb;

  // Lower body.
  if (seated) {
    const thigh = 0.24 * h;
    const shin = 0.24 * h;
    const legColor = figure.outfit === 'robe' ? primary : darken(secondary, 0.2);
    for (const side of [-1, 1]) {
      parts.push({
        geometry: P.cylinder,
        color: legColor,
        position: [side * torsoR * 0.45, limbR, thigh / 2],
        rotation: [Math.PI / 2, 0, 0],
        scale: [limbR * 2.6, thigh, limbR * 2.6],
      });
      parts.push({
        geometry: P.cylinder,
        color: legColor,
        position: [side * torsoR * 0.45, -shin / 2, thigh],
        scale: [limbR * 2.2, shin, limbR * 2.2],
      });
      parts.push({
        geometry: P.box,
        color: LEATHER,
        position: [side * torsoR * 0.45, -shin, thigh + limbR],
        scale: [limbR * 2.4, limbR * 1.4, limbR * 4],
      });
    }
    if (figure.outfit === 'robe') {
      parts.push({
        geometry: P.box,
        color: primary,
        position: [0, limbR, thigh * 0.55],
        scale: [torsoR * 2, limbR * 2.4, thigh * 1.1],
      });
      parts.push({
        geometry: P.box,
        color: primary,
        position: [0, -shin * 0.45, thigh + limbR * 0.6],
        scale: [torsoR * 2, shin * 0.9, limbR * 1.2],
      });
    }
  } else if (figure.outfit === 'robe') {
    parts.push({
      geometry: P.taper,
      color: primary,
      position: [0, hipY / 2, 0],
      scale: [torsoR * 2.6, hipY, torsoR * 2.6],
    });
  } else {
    const legColor = figure.outfit === 'armor' ? darken(primary, 0.1) : darken(secondary, 0.2);
    for (const side of [-1, 1]) {
      parts.push({
        geometry: P.cylinder,
        color: legColor,
        position: [side * torsoR * 0.42, hipY / 2, 0],
        scale: [limbR * 2.6, hipY, limbR * 2.6],
      });
      parts.push({
        geometry: P.box,
        color: LEATHER,
        position: [side * torsoR * 0.42, limbR * 0.6, limbR],
        scale: [limbR * 2.6, limbR * 1.2, limbR * 4],
      });
    }
  }

  // Torso.
  const torsoH = shoulderY - hipY;
  parts.push({
    geometry: P.taper,
    color: primary,
    position: [0, hipY + torsoH / 2, 0],
    rotation: [Math.PI, 0, 0],
    scale: [torsoR * 2, torsoH, torsoR * 1.6],
  });
  parts.push({
    geometry: P.cylinder,
    color: secondary,
    position: [0, hipY + torsoH * 0.08, 0],
    scale: [torsoR * 2.05, torsoH * 0.1, torsoR * 1.65],
  });
  if (figure.outfit === 'armor') {
    for (const side of [-1, 1]) {
      parts.push({
        geometry: P.sphere,
        color: secondary,
        position: [side * torsoR * 1.05, shoulderY - limbR, 0],
        scale: [torsoR * 0.9, torsoR * 0.6, torsoR * 0.9],
      });
    }
    parts.push({
      geometry: P.box,
      color: accent,
      position: [0, hipY + torsoH * 0.55, torsoR * 0.78],
      scale: [torsoR * 0.25, torsoH * 0.55, 0.01],
    });
  }

  // Arms, resting forward (on the armrests when seated).
  const armLen = 0.3 * h * (figure.build === 'small' ? 0.85 : 1);
  for (const side of [-1, 1]) {
    const x = side * (torsoR + limbR * 0.8);
    parts.push({
      geometry: P.cylinder,
      color: figure.outfit === 'tunic' ? skin : primary,
      position: [x, shoulderY - armLen * 0.45, armLen * 0.15],
      rotation: [-0.35, 0, 0],
      scale: [limbR * 2.4, armLen, limbR * 2.4],
    });
    parts.push({
      geometry: P.sphere,
      color: skin,
      position: [x, shoulderY - armLen * 0.9, armLen * 0.35],
      scale: [limbR * 2.6, limbR * 2.6, limbR * 2.6],
    });
  }

  // Head and face.
  parts.push({
    geometry: P.cylinder,
    color: skin,
    position: [0, shoulderY + headR * 0.1, 0],
    scale: [headR * 0.8, headR * 0.6, headR * 0.8],
  });
  parts.push({
    geometry: P.sphere,
    color: skin,
    position: [0, headY, 0],
    scale: [headR * 2, headR * 2.1, headR * 2],
  });
  const eyeColor = figure.build === 'skeletal' ? '#111114' : '#1d1a18';
  for (const side of [-1, 1]) {
    parts.push({
      geometry: P.sphere,
      color: eyeColor,
      position: [side * headR * 0.38, headY + headR * 0.1, headR * 0.86],
      scale: [headR * 0.32, headR * 0.32, headR * 0.2],
    });
  }
  if (figure.ears !== 'round') {
    const large = figure.ears === 'large';
    for (const side of [-1, 1]) {
      parts.push({
        geometry: P.cone,
        color: skin,
        position: [side * headR * (large ? 1.4 : 1.05), headY + headR * 0.2, 0],
        rotation: [0, 0, -side * (large ? 1.3 : 0.6)],
        scale: [headR * (large ? 0.6 : 0.35), headR * (large ? 1.6 : 0.9), headR * 0.3],
      });
    }
  }

  let topY = headY + headR;
  for (const accessory of figure.accessories) {
    topY = Math.max(
      topY,
      addAccessory(parts, accessory, {
        h,
        headR,
        headY,
        shoulderY,
        torsoR,
        limbR,
        armLen,
        primary,
        secondary,
        accent,
      }),
    );
  }

  const effects = figure.effects.map((kind) =>
    buildEffect(kind, { h, headY, topY, accent, primary, secondary }),
  );
  return { body: mergeParts(parts), effects, topY };
}

interface AccessoryContext {
  h: number;
  headR: number;
  headY: number;
  shoulderY: number;
  torsoR: number;
  limbR: number;
  armLen: number;
  primary: string;
  secondary: string;
  accent: string;
}

/** Adds one accessory; returns the highest point it reaches. */
function addAccessory(parts: Part[], accessory: FigureAccessory, c: AccessoryContext): number {
  const handY = c.shoulderY - c.armLen * 0.9;
  const handZ = c.armLen * 0.35;
  switch (accessory) {
    case 'beard':
      parts.push({
        geometry: P.cone,
        color: c.accent,
        position: [0, c.headY - c.headR * 1.25, c.headR * 0.55],
        rotation: [Math.PI + 0.25, 0, 0],
        scale: [c.headR * 1.3, c.headR * 2.2, c.headR * 0.9],
      });
      return c.headY;
    case 'spectacles':
      for (const side of [-1, 1]) {
        parts.push({
          geometry: P.torus,
          color: c.accent,
          position: [side * c.headR * 0.38, c.headY + c.headR * 0.1, c.headR * 0.98],
          scale: [c.headR * 0.5, c.headR * 0.5, c.headR * 0.5],
        });
      }
      return c.headY;
    case 'rulebook':
      parts.push({
        geometry: P.box,
        color: LEATHER,
        position: [0, handY + c.headR * 0.2, handZ + c.headR * 0.3],
        rotation: [-0.5, 0, 0],
        scale: [c.torsoR * 2.2, c.headR * 0.5, c.torsoR * 1.6],
      });
      parts.push({
        geometry: P.box,
        color: c.secondary,
        position: [0, handY + c.headR * 0.42, handZ + c.headR * 0.26],
        rotation: [-0.5, 0, 0],
        scale: [c.torsoR * 2.0, c.headR * 0.1, c.torsoR * 1.5],
      });
      return c.headY;
    case 'wizard-hat': {
      const brimY = c.headY + c.headR * 0.55;
      parts.push({
        geometry: P.cylinder,
        color: c.primary,
        position: [0, brimY, 0],
        scale: [c.headR * 3.6, c.headR * 0.12, c.headR * 3.6],
      });
      parts.push({
        geometry: P.cone,
        color: c.primary,
        position: [c.headR * 0.3, brimY + c.headR * 1.6, 0],
        rotation: [0, 0, -0.25],
        scale: [c.headR * 2.2, c.headR * 3.2, c.headR * 2.2],
      });
      parts.push({
        geometry: P.cylinder,
        color: c.accent,
        position: [0, brimY + c.headR * 0.2, 0],
        scale: [c.headR * 2.05, c.headR * 0.25, c.headR * 2.05],
      });
      return brimY + c.headR * 3.2;
    }
    case 'hood':
      parts.push({
        geometry: P.sphere,
        color: c.primary,
        position: [0, c.headY + c.headR * 0.15, -c.headR * 0.15],
        scale: [c.headR * 2.3, c.headR * 2.3, c.headR * 2.3],
      });
      return c.headY + c.headR * 1.3;
    case 'fractured-crown': {
      const crownY = c.headY + c.headR * 0.85;
      parts.push({
        geometry: P.cylinder,
        color: METAL,
        position: [0, crownY, 0],
        scale: [c.headR * 1.9, c.headR * 0.25, c.headR * 1.9],
      });
      for (let i = 0; i < 7; i += 1) {
        if (i === 2) continue; // the fracture
        const angle = (i / 7) * Math.PI * 2;
        parts.push({
          geometry: P.cone,
          color: METAL,
          position: [
            Math.sin(angle) * c.headR * 0.85,
            crownY + c.headR * 0.35,
            Math.cos(angle) * c.headR * 0.85,
          ],
          scale: [c.headR * 0.3, c.headR * (i % 2 ? 0.7 : 0.5), c.headR * 0.3],
        });
      }
      return crownY + c.headR * 0.7;
    }
    case 'circlet':
      parts.push({
        geometry: P.torus,
        color: c.secondary,
        position: [0, c.headY + c.headR * 0.45, 0],
        rotation: [Math.PI / 2, 0, 0],
        scale: [c.headR * 2.05, c.headR * 2.05, c.headR * 1.2],
      });
      parts.push({
        geometry: P.octahedron,
        color: c.accent,
        position: [0, c.headY + c.headR * 0.5, c.headR * 1.0],
        scale: [c.headR * 0.3, c.headR * 0.4, c.headR * 0.2],
      });
      return c.headY + c.headR;
    case 'cape':
      parts.push({
        geometry: P.box,
        color: c.primary,
        position: [0, c.shoulderY - c.h * 0.22, -c.torsoR * 0.95],
        rotation: [0.08, 0, 0],
        scale: [c.torsoR * 2.4, c.h * 0.46, c.h * 0.015],
      });
      parts.push({
        geometry: P.box,
        color: c.secondary,
        position: [0, c.shoulderY - c.headR * 0.1, -c.torsoR * 0.7],
        scale: [c.torsoR * 2.5, c.headR * 0.25, c.torsoR * 0.5],
      });
      return c.headY;
    case 'lute':
      parts.push({
        geometry: P.sphere,
        color: WOOD,
        position: [c.torsoR * 0.4, c.shoulderY - c.h * 0.17, c.torsoR * 1.1],
        rotation: [0, 0, 0.6],
        scale: [c.torsoR * 1.3, c.torsoR * 1.7, c.torsoR * 0.6],
      });
      parts.push({
        geometry: P.box,
        color: darken(WOOD, 0.3),
        position: [-c.torsoR * 0.35, c.shoulderY - c.h * 0.06, c.torsoR * 1.1],
        rotation: [0, 0, 0.6],
        scale: [c.limbR * 1.2, c.h * 0.2, c.limbR * 0.8],
      });
      return c.headY;
    case 'sword':
      parts.push({
        geometry: P.box,
        color: METAL,
        position: [c.torsoR + c.limbR * 2.2, handY - c.h * 0.02, handZ + c.h * 0.17],
        rotation: [Math.PI / 2 - 0.4, 0, 0],
        scale: [c.limbR * 0.9, c.h * 0.42, c.limbR * 0.25],
      });
      parts.push({
        geometry: P.box,
        color: LEATHER,
        position: [c.torsoR + c.limbR * 2.2, handY, handZ],
        scale: [c.limbR * 2.4, c.limbR * 0.7, c.limbR * 0.7],
      });
      return c.headY;
    case 'shield':
      parts.push({
        geometry: P.cylinderSmooth,
        color: c.secondary,
        position: [-(c.torsoR + c.limbR * 2.4), c.shoulderY - c.armLen * 0.55, c.torsoR * 0.6],
        rotation: [0, 0, Math.PI / 2],
        scale: [c.torsoR * 2.2, c.limbR * 0.8, c.torsoR * 2.2],
      });
      parts.push({
        geometry: P.sphere,
        color: METAL,
        position: [-(c.torsoR + c.limbR * 3), c.shoulderY - c.armLen * 0.55, c.torsoR * 0.6],
        scale: [c.limbR * 1.5, c.limbR * 1.5, c.limbR * 1.5],
      });
      return c.headY;
    case 'staff':
      parts.push({
        geometry: P.cylinder,
        color: WOOD,
        position: [c.torsoR + c.limbR * 2.2, c.shoulderY - c.h * 0.1, handZ],
        scale: [c.limbR * 0.9, c.h * 0.95, c.limbR * 0.9],
      });
      parts.push({
        geometry: P.icosahedron,
        color: c.accent,
        position: [c.torsoR + c.limbR * 2.2, c.shoulderY + c.h * 0.38, handZ],
        scale: [c.headR * 0.8, c.headR * 0.8, c.headR * 0.8],
      });
      return c.shoulderY + c.h * 0.42;
  }
}

interface EffectContext {
  h: number;
  headY: number;
  topY: number;
  accent: string;
  primary: string;
  secondary: string;
}

/** Effects are built around the origin's vertical axis so orbit animation is a Y rotation. */
function buildEffect(kind: FigureEffect, c: EffectContext): BuiltEffect {
  const ring = (
    count: number,
    radius: number,
    y: number,
    make: (angle: number, i: number) => Part,
  ): Part[] =>
    Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2;
      const part = make(angle, i);
      return {
        ...part,
        position: [
          Math.sin(angle) * radius,
          y + (part.position?.[1] ?? 0),
          Math.cos(angle) * radius,
        ] as const,
      };
    });
  const s = c.h;
  switch (kind) {
    case 'floating-parchment':
      return {
        kind,
        glows: false,
        motion: 'orbit',
        geometry: mergeParts(
          ring(4, s * 0.38, c.headY, (a) => ({
            geometry: P.box,
            color: '#efe3c0',
            rotation: [0.3, a, 0.15],
            scale: [s * 0.09, s * 0.12, s * 0.004],
          })),
        ),
      };
    case 'floating-books':
      return {
        kind,
        glows: false,
        motion: 'orbit',
        geometry: mergeParts(
          ring(3, s * 0.42, c.headY - s * 0.05, (_a, i) => ({
            geometry: P.box,
            color: [c.primary, c.secondary, '#6a3b2a'][i % 3] ?? c.primary,
            rotation: [0.2 * i, 0.5 * i, 0.3],
            scale: [s * 0.09, s * 0.03, s * 0.12],
          })),
        ),
      };
    case 'glowing-runes':
      return {
        kind,
        glows: true,
        motion: 'spin',
        geometry: mergeParts(
          ring(8, s * 0.5, s * 0.08, () => ({
            geometry: P.box,
            color: c.accent,
            scale: [s * 0.05, s * 0.05, s * 0.008],
          })),
        ),
      };
    case 'magical-threads':
      return {
        kind,
        glows: true,
        motion: 'spin',
        geometry: mergeParts([
          {
            geometry: P.torus,
            color: c.accent,
            position: [0, c.headY - s * 0.15, 0],
            rotation: [Math.PI / 2 + 0.3, 0, 0],
            scale: [s * 0.7, s * 0.7, s * 0.15],
          },
          {
            geometry: P.torus,
            color: c.secondary,
            position: [0, c.headY - s * 0.3, 0],
            rotation: [Math.PI / 2 - 0.25, 0.4, 0],
            scale: [s * 0.62, s * 0.62, s * 0.15],
          },
        ]),
      };
    case 'oversized-dice':
      return {
        kind,
        glows: false,
        motion: 'bob',
        geometry: mergeParts([
          {
            geometry: P.icosahedron,
            color: c.accent,
            position: [s * 0.55, s * 0.3, s * 0.25],
            scale: [s * 0.32, s * 0.32, s * 0.32],
          },
          {
            geometry: P.box,
            color: c.secondary,
            position: [-s * 0.55, s * 0.2, s * 0.3],
            rotation: [0.4, 0.6, 0.2],
            scale: [s * 0.22, s * 0.22, s * 0.22],
          },
        ]),
      };
    case 'spectral-flames':
      return {
        kind,
        glows: true,
        motion: 'flicker',
        geometry: mergeParts(
          ring(7, s * 0.36, -s * 0.05, (_a, i) => ({
            geometry: P.cone,
            color: c.accent,
            position: [0, (i % 3) * s * 0.03, 0],
            scale: [s * 0.08, s * (0.18 + (i % 3) * 0.05), s * 0.08],
          })),
        ),
      };
    case 'floating-dice':
      return {
        kind,
        glows: false,
        motion: 'orbit',
        geometry: mergeParts(
          ring(5, s * 0.45, c.headY + s * 0.02, (_a, i) => ({
            geometry: i % 2 ? P.icosahedron : P.octahedron,
            color: i % 2 ? c.secondary : c.accent,
            scale: [s * 0.06, s * 0.06, s * 0.06],
          })),
        ),
      };
    case 'miniature-worlds':
      return {
        kind,
        glows: true,
        motion: 'orbit',
        geometry: mergeParts(
          ring(3, s * 0.55, c.headY + s * 0.12, (_a, i) => ({
            geometry: P.sphere,
            color: ['#5fb3ff', '#8fe388', '#ffcf6b'][i] ?? '#ffffff',
            scale: [s * 0.08, s * 0.08, s * 0.08],
          })),
        ),
      };
  }
}
