import RAPIER from '@dimforge/rapier3d-compat';

/**
 * The physics side of a dice tray: a Rapier world with a felt floor, low wooden walls and
 * invisible containment above them so a wild throw cannot leave the tray. Units are metres and
 * seconds; the floor's top surface is at y = 0 and the tray is centred on the origin.
 *
 * Rapier here is cosmetic and client-side only (PROJECT_VISION Appendix A): nothing it computes is
 * ever a gameplay result.
 */

export interface SurfaceMaterial {
  readonly friction: number;
  readonly restitution: number;
}

export interface DieMaterial extends SurfaceMaterial {
  /** kg/m³. Resin dice are about 1200. */
  readonly density: number;
  readonly linearDamping: number;
  readonly angularDamping: number;
  /**
   * Rounding of the collider's edges and corners, in metres. Real dice have softened edges, which
   * makes them roll on rather than stop dead. The die keeps its outer size; the visual mesh stays
   * sharp (the difference is under a millimetre).
   */
  readonly edgeRadius: number;
  /**
   * Rapier's contact skin, in metres: contacts are found this far out, so two dice meeting fast
   * push apart instead of sinking into each other for a few steps (D3 part B measured up to 8 mm
   * of overlap without it). The collider is shrunk by the same amount, so the die keeps its outer
   * size and rests at its true height.
   */
  readonly contactSkin: number;
}

export interface TraySpec {
  /** A regular octagon has the same width and depth across its opposite flat edges. */
  readonly outline?: 'rectangle' | 'octagon';
  /** Inner size along x and z. */
  readonly width: number;
  readonly depth: number;
  /** Height of the visible walls. */
  readonly wallHeight: number;
  readonly wallThickness: number;
  /** Height of the invisible containment (walls and lid) above the floor. */
  readonly containmentHeight: number;
}

export interface TableSettings {
  readonly tray: TraySpec;
  /** Physics steps per second. Small dice need small steps. */
  readonly hz: number;
  /** Rapier's tolerance scale: roughly the size of the moving objects, in metres. */
  readonly lengthUnit: number;
  readonly solverIterations: number;
  readonly felt: SurfaceMaterial;
  readonly wall: SurfaceMaterial;
  readonly die: DieMaterial;
}

export const DEFAULT_TABLE: TableSettings = {
  tray: {
    width: 0.44,
    depth: 0.3,
    wallHeight: 0.035,
    wallThickness: 0.015,
    containmentHeight: 0.4,
  },
  hz: 120,
  lengthUnit: 0.1,
  solverIterations: 4,
  felt: { friction: 0.5, restitution: 0.45 },
  wall: { friction: 0.3, restitution: 0.45 },
  die: {
    density: 1200,
    friction: 0.35,
    restitution: 0.6,
    linearDamping: 0.1,
    angularDamping: 0.3,
    edgeRadius: 0.0008,
    contactSkin: 0.0008,
  },
};

let ready: Promise<void> | undefined;

/** Loads Rapier's WebAssembly once. Safe to call repeatedly. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

/**
 * The Rapier world is built ten times larger than the real tray (decimetres for metres), with
 * gravity scaled to match, and positions are divided back on the way out. Dynamics are unchanged
 * (lengths and gravity scale together, time does not), but Rapier's contacts between two convex
 * dice only hold at this size: at real size (2 cm dice) two dice meeting slowly sank up to a whole
 * die into each other (D3 part B), while dice against the walls and felt were fine.
 */
export const WORLD_SCALE = 10;

/** A Rapier world holding the tray. Reused across throws; each throw adds and removes its dice. */
export class DiceTable {
  /** The physics world, in units of `1 / WORLD_SCALE` metres. */
  readonly world: RAPIER.World;
  readonly settings: TableSettings;
  private busy = false;

  constructor(settings: TableSettings = DEFAULT_TABLE) {
    if (settings.tray.outline === 'octagon' && settings.tray.width !== settings.tray.depth)
      throw new Error('A regular octagon must have equal width and depth');
    this.settings = settings;
    const k = WORLD_SCALE;
    const world = new RAPIER.World({ x: 0, y: -9.81 * k, z: 0 });
    world.timestep = 1 / settings.hz;
    world.lengthUnit = settings.lengthUnit * k;
    world.numSolverIterations = settings.solverIterations;
    this.world = world;

    const { width, depth, wallThickness: t, containmentHeight: h } = settings.tray;
    const fixed = (
      hx: number,
      hy: number,
      hz: number,
      x: number,
      y: number,
      z: number,
      m: SurfaceMaterial,
      yaw = 0,
    ) =>
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx * k, hy * k, hz * k)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
          .setTranslation(x * k, y * k, z * k)
          .setFriction(m.friction)
          .setRestitution(m.restitution),
      );
    const { felt, wall } = settings;
    // Floor: top face at y = 0.
    fixed(width / 2 + t, 0.02, depth / 2 + t, 0, -0.02, 0, felt);
    // Walls run the full containment height; only the lower `wallHeight` is drawn.
    fixed(t / 2, h / 2, depth / 2 + t, -(width / 2 + t / 2), h / 2, 0, wall);
    fixed(t / 2, h / 2, depth / 2 + t, width / 2 + t / 2, h / 2, 0, wall);
    fixed(width / 2 + t, h / 2, t / 2, 0, h / 2, -(depth / 2 + t / 2), wall);
    fixed(width / 2 + t, h / 2, t / 2, 0, h / 2, depth / 2 + t / 2, wall);
    if (settings.tray.outline === 'octagon') {
      // The four bevels overlap the straight walls outside the throwing area.
      const radius = (width + t) / 2;
      const halfEdge = (width / 2) * Math.tan(Math.PI / 8);
      for (let i = 0; i < 4; i++) {
        const yaw = Math.PI / 4 + (i * Math.PI) / 2;
        fixed(
          halfEdge + t,
          h / 2,
          t / 2,
          radius * Math.sin(yaw),
          h / 2,
          radius * Math.cos(yaw),
          wall,
          yaw,
        );
      }
    }
    // Lid.
    fixed(width / 2 + t, 0.01, depth / 2 + t, 0, h + 0.01, 0, wall);
  }

  /**
   * True when a point lies over the tray's interior, shrunk by `margin` (or grown when negative),
   * above the felt and below the lid.
   */
  contains(p: { x: number; y: number; z: number }, margin = 0): boolean {
    const { width, depth, containmentHeight } = this.settings.tray;
    return (
      Math.abs(p.x) <= width / 2 - margin &&
      Math.abs(p.z) <= depth / 2 - margin &&
      (this.settings.tray.outline !== 'octagon' ||
        Math.abs(p.x) + Math.abs(p.z) <= Math.SQRT2 * (width / 2 - margin)) &&
      p.y >= 0 &&
      p.y <= containmentHeight
    );
  }

  /**
   * Takes the world for one simulation. A second throw in the same world would collide with the
   * first die, so overlapping simulations are refused rather than silently mixed.
   */
  claim(): void {
    if (this.busy) throw new Error('the dice table is already simulating a throw');
    this.busy = true;
  }

  release(): void {
    this.busy = false;
  }

  get simulating(): boolean {
    return this.busy;
  }

  dispose(): void {
    this.world.free();
  }
}
