import type { Figure } from '@btb/content';
import { Group, Mesh } from 'three';
import type { SharedMaterials } from '../materials';
import { buildFigure, type BuiltEffect, type FigurePose } from './figure-builder';

/** A figure in the scene: one body mesh plus one mesh per effect, with idle animation. */
export class FigureView {
  readonly root = new Group();
  readonly topY: number;
  private readonly body: Mesh;
  private readonly effects: { mesh: Mesh; effect: BuiltEffect; phase: number }[] = [];
  private time = 0;

  constructor(figure: Figure, pose: FigurePose, materials: SharedMaterials) {
    const built = buildFigure(figure, pose);
    this.topY = built.topY;
    this.body = new Mesh(built.body, materials.lit);
    this.root.add(this.body);
    built.effects.forEach((effect, index) => {
      const mesh = new Mesh(effect.geometry, effect.glows ? materials.glow : materials.lit);
      this.root.add(mesh);
      this.effects.push({ mesh, effect, phase: index * 1.7 });
    });
  }

  /** Idle motion only; purely cosmetic and never synchronized. */
  update(dt: number): void {
    this.time += dt;
    for (const { mesh, effect, phase } of this.effects) {
      const t = this.time + phase;
      switch (effect.motion) {
        case 'orbit':
          mesh.rotation.y = t * 0.35;
          mesh.position.y = Math.sin(t * 1.3) * 0.02;
          break;
        case 'spin':
          mesh.rotation.y = -t * 0.25;
          break;
        case 'bob':
          mesh.position.y = Math.sin(t * 1.1) * 0.04;
          mesh.rotation.y = Math.sin(t * 0.4) * 0.3;
          break;
        case 'flicker': {
          const s = 1 + Math.sin(t * 9) * 0.06 + Math.sin(t * 13.7) * 0.04;
          mesh.scale.set(1, s, 1);
          break;
        }
      }
    }
  }

  dispose(): void {
    this.body.geometry.dispose();
    for (const { mesh } of this.effects) mesh.geometry.dispose();
    this.root.removeFromParent();
  }
}
