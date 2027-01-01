import {
  InstancedBufferGeometry,
  InstancedMesh,
  Line,
  Mesh,
  type Object3D,
  Points,
  Sprite,
} from 'three';

function isDrawable(node: Object3D): node is Mesh | Line | Points | Sprite {
  return (
    node instanceof Mesh || node instanceof Line || node instanceof Points || node instanceof Sprite
  );
}

/** Count enabled drawables before frustum culling, masking or occlusion.
 * Sample only while Perf is open. Never retain objects or update their transforms. */
export function enabledSceneObjects(root: Object3D, cameraLayers: number): number {
  let count = 0;
  root.traverseVisible((node) => {
    if (!(node.layers.mask & cameraLayers) || !isDrawable(node)) return;
    const { geometry, material } = node;
    if (node instanceof InstancedMesh && node.count === 0) return;
    if (geometry instanceof InstancedBufferGeometry && geometry.instanceCount === 0) return;
    const { start, count: length } = geometry.drawRange;
    const end = Math.min(
      start + length,
      geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0,
    );
    if (end <= start) return;
    // Material groups can generate several calls for the same object.
    if (Array.isArray(material)) {
      for (const group of geometry.groups) {
        if (
          group.count > 0 &&
          group.start < end &&
          group.start + group.count > start &&
          material[group.materialIndex ?? 0]?.visible
        ) {
          count++;
          break;
        }
      }
    } else if (material.visible) count++;
  });
  return count;
}
