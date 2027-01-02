import { panelNavigationKey } from './panel-navigation';
import { DesktopPointer } from '@btb/input';
import {
  DEFAULT_BOARD_TRANSFORM,
  MAX_ZOOM,
  type TabletopScene,
  type WorldPresentation,
} from '@btb/rendering';
import { MathUtils, Mesh, Plane, Raycaster, Vector2, Vector3 } from 'three';

const DEG = Math.PI / 180;
const KEYS = new Set([
  'w',
  'a',
  's',
  'd',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'q',
  'e',
  '-',
  '=',
  'r',
  't',
  'pageup',
  'pagedown',
  'home',
]);
const { clamp } = MathUtils;

function controlKey(e: KeyboardEvent): string {
  return e.key === '+' ? '=' : e.key === '_' ? '-' : e.key.toLowerCase();
}

/** Hearth's desktop controls. The seat and overhead cameras stay fixed during map gestures.
 * Map positions are local to the well, independent of the player's seat and session. */
export class PortalControls {
  private readonly ray = new Raycaster();
  private readonly keys = new Set<string>();
  private drag:
    { id: number; x: number; y: number; moving: boolean; pivot: Vector3 | undefined } | undefined;
  private overhead = false;
  private throwing = false;
  private overheadPitch = 0;
  private seatPitch = 0;
  private tableHeight: -1 | 0 | 1 = 0;
  private aspect = 0;
  private sceneId: string | undefined;
  private readonly defaultLens: { near: number; far: number; fov: number };

  constructor(
    private readonly scene: TabletopScene,
    private readonly canvas: HTMLCanvasElement,
    private readonly ready: () => boolean,
    private readonly character: () => string | undefined,
    private readonly cancelPress: () => void,
    // Fractions of the viewport left clear of the right panel and top bar.
    private readonly viewport = () => ({ width: 1, height: 1 }),
  ) {
    const { near, far, fov } = scene.camera;
    this.defaultLens = { near, far, fov };
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.release);
    canvas.addEventListener('pointercancel', this.release);
    canvas.addEventListener('lostpointercapture', this.release);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(controlKey(e)));
    window.addEventListener('blur', () => this.suspend());
  }

  private get active() {
    return this.scene.worldPresentation && this.ready();
  }

  suspend(levelBoard = false): void {
    if (levelBoard) this.scene.worldPresentation?.boardAnchor.rotation.set(0, 0, 0);
    this.drag = undefined;
    this.keys.clear();
    this.cancelPress();
    this.invalidate();
  }

  invalidate(): void {
    this.aspect = 0;
  }

  setTableHeight(height: -1 | 0 | 1): void {
    if (this.tableHeight === height) return;
    this.tableHeight = height;
    this.invalidate();
  }

  /** Move only this viewer's eye. Cap the offset at 12 cm and keep
   * at least 85% of the authored clearance over the glass. */
  private seatedEyeY(world: WorldPresentation): number {
    const { seat, portal } = world.manifest.hall;
    const height = seat.eye[1];
    return height - this.tableHeight * clamp((height - portal.center[1]) * 0.15, 0, 0.12);
  }

  /** Arrival, the glass reveal and the interactive portal share one local seat. */
  seatPose(world: WorldPresentation) {
    const { seat } = world.manifest.hall;
    return {
      eye: [seat.eye[0], this.seatedEyeY(world), seat.eye[2]] as const,
      target: seat.target,
    };
  }

  private seatTilt(world: WorldPresentation, delta = 0): number {
    // Home at the default height always uses the pack's original framing.
    if (this.tableHeight === 0 && this.seatPitch === 0 && delta === 0) return 0;
    const { seat, portal } = world.manifest.hall;
    const [x, y, z] = portal.center;
    const elevation = Math.atan2(
      this.seatedEyeY(world) - y,
      Math.hypot(seat.eye[0] - x, seat.eye[2] - z),
    );
    const min = 12.8 * DEG - elevation,
      max = 64 * DEG - elevation;
    return clamp(clamp(this.seatPitch, min, max) + delta, min, max);
  }

  /** Temporarily fit all eight edges without changing the player's camera preference. */
  setThrowView(active: boolean): void {
    if (this.throwing === active) return;
    this.throwing = active;
    this.invalidate();
  }

  detach(): void {
    this.suspend(true);
    const world = this.scene.worldPresentation;
    if (world) {
      const { center, depth } = world.manifest.hall.portal;
      world.boardAnchor.position.set(center[0], center[1] - depth, center[2]);
    }
    Object.assign(this.scene.camera, this.defaultLens);
    this.scene.camera.updateProjectionMatrix();
  }

  /** Keep the player's framing on a fresh projection of the same place. */
  attach(world: WorldPresentation, reset: boolean): void {
    const newScene = this.sceneId !== world.activeSceneId;
    this.sceneId = world.activeSceneId;
    if (reset) {
      this.overhead = false;
      this.seatPitch = 0;
    }
    if (reset || newScene) this.center(world);
    this.frame(world);
  }

  reset(): void {
    const world = this.scene.worldPresentation;
    if (!world || !this.ready()) return;
    this.center(world);
    this.frame(world);
  }

  private center(world: WorldPresentation): void {
    this.overheadPitch = 0;
    const { board } = this.scene;
    const id = this.character();
    const focus = id && board.creatureFramePosition(id);
    // Hearth's home view spans about 18.5 metres at road level.
    const fit = board.root.scale.x / board.getTransform().zoom;
    const zoom = clamp(world.manifest.hall.portal.apothem / (9.25 * fit), 1, MAX_ZOOM);
    const point = focus
      ? focus.add(board.mapFrame.position).multiplyScalar(-zoom * fit)
      : new Vector3();
    board.setTransform({ ...DEFAULT_BOARD_TRANSFORM, zoom, offsetX: point.x, offsetZ: point.z });
  }

  private frame(world: WorldPresentation): void {
    const { camera } = this.scene;
    const { portal } = world.manifest.hall;
    const [x, y, z] = portal.center;
    this.aspect = camera.aspect;
    Object.assign(camera, this.defaultLens);
    if (this.overhead || this.throwing) {
      // Fit the glass. Only the board beneath it can tilt.
      const edge = portal.apothem;
      const range = edge * Math.max(6.42, 5.45 / camera.aspect);
      const view = this.viewport();
      const half = edge / (range * Math.min(view.height, camera.aspect * view.width) * 0.97);
      camera.position.set(x, y + range, z);
      camera.rotation.set(-Math.PI / 2, 0, 0, 'YXZ');
      camera.fov = (2 * Math.atan(half)) / DEG;
      // Look past the ceiling and near wall of the enclosing hall.
      camera.near = range - edge * 0.55;
      camera.updateProjectionMatrix();
      camera.projectionMatrix.elements[8] = 1 - view.width;
      camera.projectionMatrix.elements[9] = 1 - view.height;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    } else {
      const seat = this.seatPose(world);
      camera.position.set(...seat.eye);
      camera.lookAt(...seat.target);
      camera.fov = clamp((2 * Math.atan(0.78 / camera.aspect)) / DEG, 53, 92);
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    this.alignWell(world);
  }

  /** Pitch the whole diorama about the focal height seen through the centre of the glass.
   * Yaw, pan and zoom stay local to this frame. The mask and the hall are its siblings. */
  private alignWell(world: WorldPresentation): void {
    const { camera, board } = this.scene;
    const { center, depth, apothem } = world.manifest.hall.portal;
    // A height change may put an old tilt just past the limit. Keep
    // the chosen tilt so returning to the original height restores it.
    const pitch = this.overhead
      ? this.overheadPitch
      : this.throwing
        ? this.seatPitch
        : this.seatTilt(world);
    const scale = board.root.scale.x;
    const focus = 1.856 * scale;
    // Keep the raised edge clear of the overhead camera's ceiling cut.
    const clearance =
      this.overhead || this.throwing
        ? apothem * (Math.abs(Math.tan(pitch)) - 0.55) + (4.25 * scale) / Math.cos(pitch)
        : 0;
    const below = Math.max(depth, (3.81 * apothem) / 8.777, 4.25 * scale, clearance);
    const anchor = world.boardAnchor;
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    anchor.setRotationFromAxisAngle(right, pitch);
    const eye = camera.position.clone().sub(new Vector3(...center));
    anchor.position
      .set(...center)
      .addScaledVector(eye, -(below - focus) / eye.y)
      .addScaledVector(new Vector3(0, 1, 0).applyQuaternion(anchor.quaternion), -focus);
  }

  private ground(x: number, y: number, clip = false): Vector3 | undefined {
    const { board, camera, worldPresentation: world } = this.scene;
    if (!world) return;
    const rect = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
      camera,
    );
    if (clip && board.portalMask && !this.ray.intersectObject(board.portalMask, false).length)
      return;
    const anchor = world.boardAnchor;
    anchor.updateWorldMatrix(true, false);
    // Leave the world ray intact for mesh hits. Intersect y=0 in the tilted frame.
    return (
      this.ray.ray
        .clone()
        .applyMatrix4(anchor.matrixWorld.clone().invert())
        .intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3()) ?? undefined
    );
  }

  private landmark(x: number, y: number): Vector3 {
    const { board, worldPresentation: world } = this.scene;
    const ground = this.ground(x, y, true);
    if (!ground || !world) return new Vector3();
    // Only on grab. A hidden roof or unrevealed room must never influence the pivot.
    board.mapFrame.updateWorldMatrix(true, true);
    const surfaces: Mesh[] = [];
    board.mapFrame.traverseVisible((obj) => {
      if (!(obj instanceof Mesh)) return;
      const surface = obj as Mesh;
      const materials = Array.isArray(surface.material) ? surface.material : [surface.material];
      if (materials.some((m) => m.visible && !m.transparent)) surfaces.push(surface);
    });
    const hit = this.ray.intersectObjects(surfaces, false)[0];
    return hit ? world.boardAnchor.worldToLocal(hit.point) : ground;
  }

  private pan(dx: number, dz: number): void {
    const board = this.scene.board,
      t = board.getTransform();
    board.setTransform({ ...t, offsetX: t.offsetX + dx, offsetZ: t.offsetZ + dz });
  }

  private turn(angle: number, pivot = new Vector3()): void {
    const board = this.scene.board,
      t = board.getTransform();
    const dx = t.offsetX - pivot.x,
      dz = t.offsetZ - pivot.z;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    board.setTransform({
      ...t,
      yaw: t.yaw + angle,
      offsetX: pivot.x + c * dx + s * dz,
      offsetZ: pivot.z - s * dx + c * dz,
    });
  }

  private zoom(delta: number, cursor?: WheelEvent): void {
    const { board, worldPresentation: world } = this.scene;
    if (!world) return;
    const t = board.getTransform(),
      zoom = clamp(t.zoom * Math.exp(delta), 1, MAX_ZOOM);
    if (zoom === t.zoom) return;
    const before = cursor && this.ground(cursor.clientX, cursor.clientY, true);
    const ratio = zoom / t.zoom;
    board.setTransform({ ...t, zoom, offsetX: t.offsetX * ratio, offsetZ: t.offsetZ * ratio });
    this.alignWell(world);
    const after = before && cursor && this.ground(cursor.clientX, cursor.clientY);
    if (before && after) this.pan(after.x - before.x * ratio, after.z - before.z * ratio);
  }

  private angle(degrees: number, reset = false): void {
    const world = this.scene.worldPresentation!;
    if (this.overhead) {
      this.overheadPitch = reset
        ? 0
        : clamp(this.overheadPitch + degrees * DEG, -40 * DEG, 40 * DEG);
    } else {
      // Keep the sightline above the ground even at the shallow end.
      this.seatPitch = reset ? 0 : this.seatTilt(world, degrees * DEG);
    }
    this.alignWell(world);
  }

  private readonly down = (e: PointerEvent): void => {
    if (!this.active || this.drag) return;
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(e.pointerId);
    const { clientX: x, clientY: y } = e;
    this.drag = {
      id: e.pointerId,
      moving: false,
      x,
      y,
      pivot: e.button !== 0 || e.shiftKey ? this.landmark(x, y) : undefined,
    };
  };
  private readonly release = (e: PointerEvent): void => {
    if (this.drag?.id === e.pointerId) this.drag = undefined;
  };
  private readonly move = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || d.id !== e.pointerId || !this.active) return;
    const { clientX: x, clientY: y } = e;
    if (!d.moving) {
      if (Math.hypot(x - d.x, y - d.y) <= DesktopPointer.clickTolerance) return;
      this.cancelPress();
      d.moving = true;
    }
    if (d.pivot) {
      if (x !== d.x) this.turn((x - d.x) * 0.00655, d.pivot);
      if (y !== d.y) this.angle((y - d.y) * 0.173);
    } else {
      const a = this.ground(d.x, d.y),
        b = this.ground(x, y);
      if (a && b) this.pan(b.x - a.x, b.z - a.z);
    }
    d.x = x;
    d.y = y;
  };
  private readonly wheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    this.cancelPress();
    this.zoom(-clamp(e.deltaY * (e.deltaMode === 1 ? 14 : 1), -210, 210) * 0.00212, e);
  };
  private readonly keyDown = (e: KeyboardEvent): void => {
    const key = controlKey(e);
    const target = e.target as HTMLElement | null;
    if (
      !this.active ||
      !KEYS.has(key) ||
      panelNavigationKey(e) ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      target?.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')
    )
      return;
    e.preventDefault();
    this.cancelPress();
    if (key === 't') {
      if (!e.repeat) {
        this.overhead = !this.overhead;
        this.overheadPitch = 0;
        this.frame(this.scene.worldPresentation!);
      }
    } else if (key === 'r') this.reset();
    else if (key === 'pageup' || key === 'pagedown' || key === 'home')
      this.angle(key === 'pageup' ? 5 : -5, key === 'home');
    else if (!e.repeat) this.keys.add(key);
  };

  update(dt: number): void {
    const world = this.scene.worldPresentation;
    if (!world || !this.active) {
      if (this.drag || this.keys.size) this.suspend();
      return;
    }
    if (world.activeSceneId !== this.sceneId) {
      this.sceneId = world.activeSceneId;
      this.reset();
    } else if (this.aspect !== this.scene.camera.aspect) this.frame(world);
    if (!this.keys.size) return;
    if (document.activeElement?.matches('input, textarea, select, [contenteditable]')) {
      this.keys.clear();
      return;
    }
    const key = (a: string, b?: string) => Number(this.keys.has(a) || (!!b && this.keys.has(b)));
    this.cancelPress();
    const speed = world.manifest.hall.portal.apothem * 1.025 * dt;
    const dx = key('a', 'arrowleft') - key('d', 'arrowright'),
      dz = key('w', 'arrowup') - key('s', 'arrowdown');
    if (dx || dz) this.pan(dx * speed, dz * speed);
    const turn = key('e') - key('q'),
      zoom = key('=') - key('-');
    if (turn) this.turn(turn * dt * 1.74);
    if (zoom) this.zoom(zoom * dt * 1.49);
  }
}
