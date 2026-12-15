import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
} from 'three';

/**
 * Shared low-poly primitive templates. Unit-sized; parts scale them. They are cloned when merged,
 * so the templates themselves are never mutated or disposed.
 */
export const PRIMITIVES = {
  box: new BoxGeometry(1, 1, 1),
  cylinder: new CylinderGeometry(0.5, 0.5, 1, 10, 1),
  cylinderSmooth: new CylinderGeometry(0.5, 0.5, 1, 16, 1),
  /** Tapered: bottom radius 0.5, top radius 0.3. */
  taper: new CylinderGeometry(0.3, 0.5, 1, 10, 1),
  cone: new ConeGeometry(0.5, 1, 10, 1),
  sphere: new SphereGeometry(0.5, 10, 8),
  icosahedron: new IcosahedronGeometry(0.5, 0),
  octahedron: new OctahedronGeometry(0.5, 0),
  torus: new TorusGeometry(0.5, 0.08, 6, 16),
} as const;
