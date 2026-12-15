import type { TraySpec } from '@btb/dice';
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * The prototype's stage: a wooden table, a felt dice tray matching the physics tray, warm light
 * and one shadow-casting light. The production renderer has shadows off (ADR 0011); this page
 * turns them on for one small die so the settle reads clearly. Whether Quest can afford that, or
 * needs a blob shadow, is an open question for integration.
 */
export interface Stage {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  resize(): void;
}

export function createStage(canvas: HTMLCanvasElement, tray: TraySpec): Stage {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = new Color('#1b1410');

  const camera = new PerspectiveCamera(38, 1, 0.01, 10);
  camera.position.set(-0.05, 0.4, 0.46);
  const controls = new OrbitControls(camera, canvas);
  // Aim a little left of the tray centre so the tray sits clear of the control panel.
  controls.target.set(-0.08, 0, 0.02);
  controls.enableDamping = true;
  controls.minDistance = 0.08;
  controls.maxDistance = 1.5;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.update();

  scene.add(new HemisphereLight('#ffe7c4', '#2a1c12', 0.55));
  const key = new DirectionalLight('#fff1dc', 1.6);
  key.position.set(-0.25, 0.6, 0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const s = Math.max(tray.width, tray.depth) * 0.6;
  key.shadow.camera.left = -s;
  key.shadow.camera.right = s;
  key.shadow.camera.top = s;
  key.shadow.camera.bottom = -s;
  key.shadow.camera.near = 0.2;
  key.shadow.camera.far = 1.2;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.002;
  scene.add(key);
  const candle = new PointLight('#ffb36b', 0.25, 2, 2);
  candle.position.set(0.3, 0.25, -0.25);
  scene.add(candle);

  // Table top (y = -0.006 .. -0.026) under the tray base (top at y = 0).
  const wood = new MeshStandardMaterial({ color: '#3b2516', roughness: 0.85 });
  const table = new Mesh(new BoxGeometry(1.6, 0.04, 1.0), wood);
  table.position.y = -0.026 - 0.02;
  table.receiveShadow = true;
  scene.add(table);

  const felt = new MeshStandardMaterial({ color: '#1f4a35', roughness: 0.95 });
  const t = tray.wallThickness;
  const floor = new Mesh(new BoxGeometry(tray.width, 0.006, tray.depth), felt);
  floor.position.y = -0.003;
  floor.receiveShadow = true;
  scene.add(floor);

  const rim = new MeshStandardMaterial({ color: '#5a3820', roughness: 0.7 });
  const base = new Mesh(new BoxGeometry(tray.width + 2 * t, 0.02, tray.depth + 2 * t), rim);
  base.position.y = -0.006 - 0.01;
  base.receiveShadow = true;
  scene.add(base);
  const wall = (w: number, d: number, x: number, z: number) => {
    const m = new Mesh(new BoxGeometry(w, tray.wallHeight, d), rim);
    m.position.set(x, tray.wallHeight / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  };
  wall(t, tray.depth + 2 * t, -(tray.width / 2 + t / 2), 0);
  wall(t, tray.depth + 2 * t, tray.width / 2 + t / 2, 0);
  wall(tray.width, t, 0, -(tray.depth / 2 + t / 2));
  wall(tray.width, t, 0, tray.depth / 2 + t / 2);

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  resize();
  return { renderer, scene, camera, controls, resize };
}
