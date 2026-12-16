import { type PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { TrayPoint } from './pointer-throw';

/**
 * Maps a pointer position to a point on the tray (felt) for carrying the die, at every camera
 * angle and zoom the lab allows. It depends only on the camera, which stays still while the die is
 * held, so one gesture always uses one mapping; PointerThrow keeps the grab offset, so a still
 * grab never moves the die whichever mapping is used.
 *
 * - Looking down at `STEEP_PITCH` or more: the pointer's ray meets the felt (y = 0), so the cup
 *   stays under the pointer. The felt, not the 60 mm hold height, because the camera can come
 *   within 6 cm of the felt (minimum distance 8 cm at a 45 degree angle), below the hold height,
 *   where rays never meet that plane. At this pitch every ray in the view meets the felt.
 * - Flatter views (down to the controls' limit of 3.6 degrees): rays near the horizon meet the
 *   felt far away or not at all, so the pointer moves the die linearly instead, in the camera's
 *   own sideways and forward directions on the felt: sideways at the scale of the camera's target
 *   distance, forward foreshortened as the felt is (1 / sin pitch, at most `MAX_DEPTH_GAIN`).
 */
export const STEEP_PITCH = (30 * Math.PI) / 180;
export const MAX_DEPTH_GAIN = 3;

const felt = new Plane(new Vector3(0, 1, 0), 0);
const raycaster = new Raycaster();
const ndc = new Vector2();
const hit = new Vector3();
const forward = new Vector3();
const right = new Vector3();

/** `ndcX`, `ndcY` in -1..1 (y up); `target` is the point the camera looks at. */
export function projectToTray(
  camera: PerspectiveCamera,
  target: Vector3,
  ndcX: number,
  ndcY: number,
): TrayPoint {
  camera.getWorldDirection(forward);
  const pitch = Math.asin(Math.min(1, Math.max(-1, -forward.y)));
  if (pitch >= STEEP_PITCH) {
    raycaster.setFromCamera(ndc.set(ndcX, ndcY), camera);
    if (raycaster.ray.intersectPlane(felt, hit)) return { x: hit.x, z: hit.z };
  }
  forward.y = 0;
  // Straight down (only reachable here if the ray somehow missed): the screen's up is forward.
  if (forward.lengthSq() < 1e-12) forward.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);
  forward.normalize();
  right.set(-forward.z, 0, forward.x);
  const halfHeight = camera.position.distanceTo(target) * Math.tan((camera.fov * Math.PI) / 360);
  const sideways = ndcX * halfHeight * camera.aspect;
  const depth = ndcY * halfHeight * Math.min(MAX_DEPTH_GAIN, 1 / Math.max(1e-6, Math.sin(pitch)));
  return {
    x: target.x + right.x * sideways + forward.x * depth,
    z: target.z + right.z * sideways + forward.z * depth,
  };
}
