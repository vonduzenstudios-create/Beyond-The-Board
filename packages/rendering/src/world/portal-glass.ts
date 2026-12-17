import {
  BufferGeometry,
  CircleGeometry,
  DataTexture,
  DoubleSide,
  EqualStencilFunc,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  MathUtils,
  Mesh,
  RedFormat,
  ShaderMaterial,
  Vector3,
} from 'three';
import { rimShader, sealShader, vertexShader } from './glass-shaders';

const APOTHEM = 8.777;
export const REVEAL_SECONDS = 6.8;

// The same seeded, tiling noise field as the Hearth prototype, shared by the seal and rim.
function brook(): DataTexture {
  const field = new Float32Array(256 * 256);
  let seed = 4791;
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  for (let size = 4, weight = 1; size <= 128; size *= 2, weight *= 0.575) {
    const grid = Float32Array.from({ length: size * size }, noise);
    for (let y = 0; y < 256; y++) {
      const v = (y * size) / 255,
        row = Math.floor(v);
      const dy = MathUtils.smoothstep(v - row, 0, 1);
      const top = (row % size) * size,
        bottom = ((row + 1) % size) * size;
      for (let x = 0; x < 256; x++) {
        const u = (x * size) / 255,
          col = Math.floor(u);
        const dx = MathUtils.smoothstep(u - col, 0, 1);
        const left = col % size,
          right = (col + 1) % size;
        const a = MathUtils.lerp(grid[top + left]!, grid[top + right]!, dx);
        const b = MathUtils.lerp(grid[bottom + left]!, grid[bottom + right]!, dx);
        const i = y * 256 + x;
        field[i] = field[i]! + weight * MathUtils.lerp(a, b, dy);
      }
    }
  }
  const data = Uint8Array.from(field, (n) =>
    Math.round(255 * MathUtils.clamp(0.51 + n * 0.769, 0, 1)),
  );
  const texture = new DataTexture(data, 256, 256, RedFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function rim(): BufferGeometry {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const angle = ((i + 0.5) * Math.PI) / 4;
    for (const inset of [0, 2.14]) {
      const r = (APOTHEM - inset) / Math.cos(Math.PI / 8);
      vertices.push(r * Math.cos(angle), 0, r * Math.sin(angle));
    }
    const j = i * 2;
    if (i < 8) indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(vertices, 3))
    .setIndex(indices);
}

/** The camera shot drives opening progress, including skip and reduced motion. */
export class PortalGlass {
  readonly root = new Group();
  private readonly texture = brook();
  private readonly time = { value: 0 };
  private readonly opening = { value: 1 };
  private readonly seal: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly ribbon: Mesh<BufferGeometry, ShaderMaterial>;
  private reduced = false;

  constructor(center: readonly [number, number, number], apothem: number, stencilRef: number) {
    this.root.name = 'portal-glass';
    this.root.position.set(...center);
    this.root.scale.setScalar(apothem / APOTHEM);
    const eye = new Vector3();
    const uniforms = {
      current: this.time,
      brook: { value: this.texture },
      opening: this.opening,
      paneEye: { value: eye },
    };
    const pane = (geometry: BufferGeometry, fragmentShader: string, order: number) => {
      const material = new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        stencilWrite: true,
        stencilRef,
        stencilFunc: EqualStencilFunc,
        stencilWriteMask: 0,
      });
      const mesh = new Mesh(geometry, material);
      mesh.renderOrder = order;
      this.root.add(mesh);
      return mesh;
    };
    this.seal = pane(
      new CircleGeometry(APOTHEM / Math.cos(Math.PI / 8), 8, Math.PI / 8).rotateX(-Math.PI / 2),
      sealShader,
      99,
    );
    this.seal.visible = false;
    this.ribbon = pane(rim(), rimShader, 100);
    this.ribbon.onBeforeRender = (_renderer, _scene, camera) => {
      this.root.worldToLocal(camera.getWorldPosition(eye));
    };
  }
  close(reduced: boolean): void {
    this.reduced = reduced;
    this.reveal(0);
  }
  reveal(progress: number): void {
    this.opening.value = MathUtils.clamp(progress, 0, 1);
    this.seal.visible = this.opening.value < 1;
  }
  update(dt: number): void {
    if (!this.reduced) this.time.value += Math.min(dt, 0.065);
  }
  dispose(): void {
    this.texture.dispose();
    for (const mesh of [this.seal, this.ribbon]) {
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
    this.root.removeFromParent();
  }
}
