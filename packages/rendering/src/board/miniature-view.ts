import { UNITS_PER_CELL } from '@btb/core';
import type { Figure } from '@btb/content';
import type { CreatureView } from '@btb/protocol';
import { footprintCells } from '@btb/rules';
import type { GridCell } from '@btb/spatial';
import { Group, Mesh, Vector3 } from 'three';
import { cellCenterMeters, positionToMeters } from '../coords';
import { fitStandingPoint, type WalkFixture } from '../world/walk-fixtures';
import { FigureView } from '../figures/figure-view';
import { mergeParts } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';

const FACTION_COLORS = { party: '#3d7fd6', hostile: '#c0392b', neutral: '#c9a227' } as const;
const STEP_SECONDS = 0.16;

/**
 * What a miniature is built from: its figure (by template), its faction ring and its footprint. A
 * creature whose view changes any of these, such as a disguised creature seen through (ADR 0024,
 * R5) or one disguised again by an older snapshot, needs a new miniature.
 */
export function miniatureIdentity(creature: CreatureView): string {
  return `${creature.templateId ?? ''}|${creature.faction}|${creature.size}`;
}

/**
 * A painted miniature on a round base. The figure is modelled at full scale and shrinks with the
 * board, so the same data can drive a full-size figure in first person later. Movement animation
 * follows the authoritative path; it never decides where the creature ends up.
 */
export class MiniatureView {
  readonly root = new Group();
  readonly entityId: string;
  /** See `miniatureIdentity`. */
  readonly identity: string;
  private readonly figure: FigureView;
  private readonly base: Mesh;
  private readonly waypoints: Vector3[] = [];
  private readonly size: number;
  private finalYaw = 0;

  constructor(creature: CreatureView, figure: Figure, materials: SharedMaterials) {
    this.entityId = creature.entityId;
    this.identity = miniatureIdentity(creature);
    this.size = footprintCells(creature.size);
    const radius = 0.68 * this.size;
    this.base = new Mesh(
      mergeParts([
        {
          geometry: P.cylinderSmooth,
          color: '#1e1e22',
          position: [0, 0.05, 0],
          scale: [radius * 2, 0.1, radius * 2],
        },
        {
          geometry: P.cylinderSmooth,
          color: FACTION_COLORS[creature.faction],
          position: [0, 0.11, 0],
          scale: [radius * 1.9, 0.03, radius * 1.9],
        },
        // An ivory notch on the front of the base reads from overhead too.
        {
          geometry: P.cone,
          color: '#fff1b9',
          position: [0, 0.15, radius * 0.87],
          rotation: [Math.PI / 2, 0, 0],
          scale: [0.22 * this.size, 0.21 * this.size, 0.055],
        },
      ]),
      materials.lit,
    );
    this.figure = new FigureView(figure, 'standing', materials);
    this.figure.root.position.y = 0.12;
    this.figure.root.scale.setScalar(this.size);
    this.root.add(this.base, this.figure.root);
    this.root.userData['entityId'] = creature.entityId;
    this.base.userData['entityId'] = creature.entityId;
    this.figure.root.traverse((object) => {
      object.userData['entityId'] = creature.entityId;
    });
    this.snapTo(creature);
  }

  /** Meshes to raycast when picking this miniature. */
  get pickables(): Group {
    return this.root;
  }

  snapTo(creature: CreatureView): void {
    this.waypoints.length = 0;
    positionToMeters(creature.position, this.root.position);
    this.root.rotation.y = this.finalYaw = this.yawFor(creature);
    this.setDown(creature.down === true);
  }

  /** At 0 Hit Points (ADR 0035) the figure lies on its side on its base. */
  setDown(down: boolean): void {
    this.figure.root.rotation.z = down ? Math.PI / 2 : 0;
    this.figure.root.position.y = down ? 0.12 + 0.25 * this.size : 0.12;
  }

  /**
   * Continues where a replaced miniature of the same creature was: its place on the board and any
   * move still being animated.
   */
  takeOver(previous: MiniatureView): void {
    this.root.position.copy(previous.root.position);
    this.root.rotation.y = previous.root.rotation.y;
    this.finalYaw = previous.finalYaw;
    this.waypoints.length = 0;
    this.waypoints.push(...previous.waypoints.map((point) => point.clone()));
  }

  /** Walks the path cell by cell, then settles on the authoritative final position. */
  followPath(
    path: readonly GridCell[],
    final: CreatureView,
    fixtures: readonly WalkFixture[] = [],
  ): void {
    this.waypoints.length = 0;
    this.finalYaw = this.yawFor(final);
    const offset = ((this.size - 1) / 2) * 1.524;
    // A free step crosses cell edges on a straight line. Visiting the
    // centre of each traversed cell first would overshoot a fractional stop.
    const centred = (axis: number) => Number.isInteger(axis / UNITS_PER_CELL - this.size / 2);
    const gridMove = centred(final.position.x) && centred(final.position.z);
    for (const cell of gridMove ? path : []) {
      const point = cellCenterMeters(cell);
      this.waypoints.push(
        fitStandingPoint(new Vector3(point.x + offset, 0, point.z + offset), fixtures),
      );
    }
    this.waypoints.push(fitStandingPoint(positionToMeters(final.position), fixtures));
  }

  private yawFor(creature: CreatureView) {
    return creature.position.heading === undefined
      ? this.root.rotation.y
      : Math.PI - (creature.position.heading * Math.PI) / 180;
  }

  /** Whether a committed move is still being walked. */
  get moving(): boolean {
    return this.waypoints.length > 0;
  }

  update(dt: number): void {
    this.figure.update(dt);
    let remaining = dt;
    while (remaining > 0 && this.waypoints.length > 0) {
      const target = this.waypoints[0];
      if (!target) break;
      const distance = this.root.position.distanceTo(target);
      if (distance > 0.001)
        this.root.rotation.y = Math.atan2(
          target.x - this.root.position.x,
          target.z - this.root.position.z,
        );
      const speed = 1.524 / STEP_SECONDS;
      const step = speed * remaining;
      if (step >= distance) {
        this.root.position.copy(target);
        this.waypoints.shift();
        if (!this.waypoints.length) this.root.rotation.y = this.finalYaw;
        remaining -= distance / speed;
      } else {
        this.root.position.lerp(target, step / distance);
        remaining = 0;
      }
    }
  }

  dispose(): void {
    this.figure.dispose();
    this.base.geometry.dispose();
    this.root.removeFromParent();
  }
}
