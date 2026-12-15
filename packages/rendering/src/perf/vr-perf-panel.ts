import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import type { PerfSnapshot } from './perf-monitor';

/**
 * The performance overlay inside VR, where DOM overlays cannot be shown. A small canvas texture
 * redrawn only when a new snapshot arrives (a few times per second), never every frame.
 */
export class VrPerfPanel {
  readonly mesh: Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 320;
    this.canvas.height = 150;
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('2D canvas unavailable');
    this.context = context;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(
      new PlaneGeometry(0.32, 0.15),
      new MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }),
    );
    this.mesh.name = 'vr-perf-panel';
    this.mesh.visible = false;
  }

  draw(snapshot: PerfSnapshot): void {
    const c = this.context;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.fillStyle = 'rgba(12, 10, 8, 0.82)';
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.fillStyle = snapshot.worstFrameMs > 14 ? '#ffb4a8' : '#d8f5c8';
    c.font = '22px monospace';
    const lines = [
      `${snapshot.fps.toFixed(0)} fps  ${snapshot.frameMs.toFixed(1)} ms`,
      `worst ${snapshot.worstFrameMs.toFixed(1)} ms  cpu ${snapshot.cpuMs.toFixed(1)}`,
      `calls ${snapshot.drawCalls}  tris ${(snapshot.triangles / 1000).toFixed(1)}k`,
      `geo ${snapshot.geometries}  tex ${snapshot.textures}  prog ${snapshot.programs}`,
    ];
    lines.forEach((line, index) => c.fillText(line, 12, 32 + index * 32));
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
    this.texture.dispose();
  }
}
