import {
  BufferGeometry,
  Float32BufferAttribute,
  type Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  BoxGeometry,
  Ray,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import type { PointerIntentHandlers, PointerSource } from '../intents';

/** What we learned about a connected controller or hand. Logged and shown in the UI. */
export interface XrInputInfo {
  readonly index: number;
  readonly handedness: XRHandedness;
  readonly targetRayMode: XRTargetRayMode;
  readonly profiles: readonly string[];
  readonly hasGamepad: boolean;
  readonly isHand: boolean;
}

const MAX_CONTROLLERS = 2;
const RAY_LENGTH = 3;

/**
 * XR controller input, kept separate from desktop input. Tracks connected input sources, draws a
 * simple ray (no controller models are fetched from a CDN) and turns trigger presses into
 * select intents. Head pose is never touched.
 */
export class XrControllers {
  private readonly controllers: Group[] = [];
  private readonly connected = new Map<number, XrInputInfo>();
  private readonly listeners = new Set<(inputs: readonly XrInputInfo[]) => void>();
  private readonly ray = new Ray();
  private readonly rotation = new Matrix4();
  private active = 0;
  private enabled = false;

  constructor(
    renderer: WebGLRenderer,
    parent: Object3D,
    private readonly handlers: PointerIntentHandlers,
  ) {
    const lineGeometry = new BufferGeometry();
    lineGeometry.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 0, 0, -RAY_LENGTH], 3),
    );
    const lineMaterial = new LineBasicMaterial({
      color: 0xfff1c1,
      transparent: true,
      opacity: 0.7,
    });
    const tipGeometry = new BoxGeometry(0.03, 0.03, 0.09);
    const tipMaterial = new MeshBasicMaterial({ color: 0x8a6a3a });

    for (let index = 0; index < MAX_CONTROLLERS; index += 1) {
      const controller = renderer.xr.getController(index);
      controller.add(new Line(lineGeometry, lineMaterial), new Mesh(tipGeometry, tipMaterial));
      controller.visible = false;
      controller.addEventListener('connected', (event) => {
        const source = event.data as XRInputSource | undefined;
        if (!source) return;
        const info: XrInputInfo = {
          index,
          handedness: source.handedness,
          targetRayMode: source.targetRayMode,
          profiles: [...source.profiles],
          hasGamepad: source.gamepad !== undefined && source.gamepad !== null,
          isHand: source.hand !== undefined && source.hand !== null,
        };
        this.connected.set(index, info);
        controller.visible = source.targetRayMode === 'tracked-pointer';
        console.info('[xr] input connected', info);
        this.emit();
      });
      controller.addEventListener('disconnected', () => {
        this.connected.delete(index);
        controller.visible = false;
        console.info('[xr] input disconnected', { index });
        this.emit();
      });
      controller.addEventListener('select', () => {
        if (!this.enabled) return;
        this.active = index;
        this.handlers.select(this.rayFrom(controller), this.sourceOf(index));
      });
      controller.addEventListener('squeeze', () => {
        if (this.enabled) this.handlers.cancel();
      });
      parent.add(controller);
      this.controllers.push(controller);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  get inputs(): readonly XrInputInfo[] {
    return [...this.connected.values()];
  }

  onChange(listener: (inputs: readonly XrInputInfo[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Emits a hover ray from the most recently used controller. Call once per XR frame. */
  update(): void {
    if (!this.enabled) return;
    const controller = this.controllers[this.active];
    if (controller && this.connected.has(this.active)) {
      this.handlers.hover(this.rayFrom(controller), this.sourceOf(this.active));
    }
  }

  private rayFrom(controller: Group): Ray {
    controller.updateMatrixWorld();
    this.rotation.identity().extractRotation(controller.matrixWorld);
    this.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    this.ray.direction.set(0, 0, -1).applyMatrix4(this.rotation).normalize();
    return this.ray;
  }

  private sourceOf(index: number): PointerSource {
    const handedness = this.connected.get(index)?.handedness;
    return handedness === 'left' ? 'xr-left' : handedness === 'right' ? 'xr-right' : 'xr-other';
  }

  private emit(): void {
    const inputs = this.inputs;
    for (const listener of this.listeners) listener(inputs);
  }
}
