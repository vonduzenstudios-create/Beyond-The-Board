import type { Figure } from '@btb/content';
import { Group, Mesh } from 'three';
import { FigureView } from '../figures/figure-view';
import { mergeParts, type Part } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';
import { TABLE } from './table';

/**
 * The enchanted chair at the head of the table and the selected GM sitting in it. The chair is
 * sized to its occupant and trimmed in their accent color. Only the selected GM's figure exists
 * in the scene; switching GMs disposes the previous one.
 */
export class GameMasterSeat {
  readonly root = new Group();
  private chair: Mesh | undefined;
  private runes: Mesh | undefined;
  private figure: FigureView | undefined;
  private time = 0;
  private chairShown = true;

  constructor(private readonly materials: SharedMaterials) {
    this.root.name = 'gm-seat';
    // Head of the table, facing along +X toward the players.
    this.root.position.set(-(TABLE.length / 2 + 0.6), 0, 0);
    this.root.rotation.y = Math.PI / 2;
    this.setFigure(null);
  }

  /** Shows `figure` seated in the chair, or an empty chair when null. */
  setFigure(figure: Figure | null): void {
    this.clear();
    const height = figure?.heightMeters ?? 1.8;
    const accent = figure?.palette.accent ?? '#8fb3ff';
    const seatHeight = Math.max(0.45, 0.24 * height);
    const scale = Math.max(0.85, height / 1.8);
    const wood = '#3b2416';
    const lit: Part[] = [
      {
        geometry: P.box,
        color: wood,
        position: [0, seatHeight - 0.05, 0.1],
        scale: [0.8 * scale, 0.1, 0.75 * scale],
      },
      {
        geometry: P.box,
        color: '#5b1f2a',
        position: [0, seatHeight + 0.01, 0.1],
        scale: [0.7 * scale, 0.04, 0.65 * scale],
      },
      {
        geometry: P.box,
        color: wood,
        position: [0, seatHeight + 0.95 * scale, -0.27 * scale],
        scale: [0.85 * scale, 1.9 * scale, 0.12],
      },
      {
        geometry: P.cone,
        color: wood,
        position: [0, seatHeight + 2.05 * scale, -0.27 * scale],
        scale: [0.5 * scale, 0.35 * scale, 0.12],
      },
    ];
    for (const side of [-1, 1]) {
      lit.push({
        geometry: P.box,
        color: wood,
        position: [side * 0.42 * scale, seatHeight + 0.28, 0.12],
        scale: [0.1, 0.07, 0.7 * scale],
      });
      lit.push({
        geometry: P.box,
        color: wood,
        position: [side * 0.42 * scale, seatHeight / 2 + 0.12, 0.42],
        scale: [0.09, seatHeight + 0.3, 0.09],
      });
      lit.push({
        geometry: P.box,
        color: wood,
        position: [side * 0.36 * scale, (seatHeight - 0.1) / 2, -0.2],
        scale: [0.09, seatHeight - 0.1, 0.09],
      });
    }
    // Small diamond runes down both edges of the chair back, tinted with the GM's accent colour.
    const glow: Part[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        glow.push({
          geometry: P.box,
          color: accent,
          position: [side * 0.33 * scale, seatHeight + (0.45 + i * 0.4) * scale, -0.2 * scale],
          rotation: [0, 0, Math.PI / 4],
          scale: [0.05 * scale, 0.05 * scale, 0.01],
        });
      }
    }
    this.chair = new Mesh(mergeParts(lit), this.materials.lit);
    this.runes = new Mesh(mergeParts(glow), this.materials.glow);
    this.chair.visible = this.runes.visible = this.chairShown;
    this.root.add(this.chair, this.runes);

    if (figure) {
      this.figure = new FigureView(figure, 'seated', this.materials);
      this.figure.root.position.set(0, seatHeight + 0.03, 0.05);
      this.root.add(this.figure.root);
    }
  }

  /** Hides the chair and its runes when the GM sits in a chair of the world pack's hall. */
  setChairVisible(visible: boolean): void {
    this.chairShown = visible;
    if (this.chair) this.chair.visible = visible;
    if (this.runes) this.runes.visible = visible;
  }

  update(dt: number): void {
    this.time += dt;
    this.figure?.update(dt);
    if (this.runes) this.runes.position.y = Math.sin(this.time * 1.5) * 0.01;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }

  private clear(): void {
    this.figure?.dispose();
    this.figure = undefined;
    for (const mesh of [this.chair, this.runes]) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.chair = undefined;
    this.runes = undefined;
  }
}
