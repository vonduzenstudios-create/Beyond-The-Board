import { MOUSE, type PerspectiveCamera, type Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Desktop camera: orbit around the table with left drag, zoom with the wheel. Limits keep the
 * camera above the table and inside the tavern. Disabled while in VR.
 */
export class OrbitCamera {
  private readonly controls: OrbitControls;

  constructor(camera: PerspectiveCamera, element: HTMLElement, target: Vector3) {
    this.controls = new OrbitControls(camera, element);
    this.controls.target.copy(target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 6;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.enablePan = false;
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: null };
    this.controls.update();
  }

  /** Moves the camera to `eye`, orbiting around `target` from then on. */
  setView(eye: Vector3, target: Vector3): void {
    this.controls.object.position.copy(eye);
    this.controls.target.copy(target);
    this.controls.update();
  }

  /** Limits on the distance to the target, meters. */
  setDistanceLimits(min: number, max: number): void {
    this.controls.minDistance = min;
    this.controls.maxDistance = max;
  }

  setEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  update(): void {
    if (this.controls.enabled) this.controls.update();
  }

  dispose(): void {
    this.controls.dispose();
  }
}
