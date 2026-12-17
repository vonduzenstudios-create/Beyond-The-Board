import { METERS_PER_CELL } from '@btb/core';
import type { ObjectView } from '@btb/protocol';
import type { ObjectState } from '@btb/rules';
import { edgeKey, type EdgeKey, type GridCell } from '@btb/spatial';
import {
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { cellCenterMeters } from '../coords';
import { mergeParts, type Part } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';

/** How strongly an object is marked: pointed at, or chosen as the target of the next action. */
export type ObjectHighlight = 'none' | 'hover' | 'target';

const C = METERS_PER_CELL;
/** Door frames stand above the cut-away walls so a doorway reads from across the room. */
const FRAME_HEIGHT = 1.55;
const POST_WIDTH = 0.2;
const FRAME_DEPTH = 0.34;
const OPENING = C - 0.3;
const PANEL_WIDTH = OPENING - 0.04;
const PANEL_HEIGHT = 1.36;
const PANEL_THICKNESS = 0.09;
/** Radians per second a door panel swings. */
const SWING_SPEED = Math.PI / 0.7;

const WOOD = '#8a5a2b';
const FRAME_WOOD = '#3f2716';
const IRON = '#2b2826';
const BRASS = '#d4ad3a';
const HIGHLIGHT = new Color('#ffe08a');

/**
 * The edge a door object sits on, from its two projected cells (in either order). Undefined for
 * anything that is not a door between two orthogonally adjacent cells.
 */
export function doorEdgeOf(
  object: Pick<ObjectView, 'kind' | 'cells' | 'carriedBy'>,
): EdgeKey | undefined {
  if (object.kind !== 'door' || object.carriedBy !== undefined) return undefined;
  const [a, b] = object.cells;
  if (!a || !b) return undefined;
  try {
    return edgeKey(a, b);
  } catch {
    return undefined;
  }
}

/** Panel angle for a state: shut in the frame, or swung a quarter turn toward `swing`. */
export function panelAngle(state: ObjectState, swing: 1 | -1): number {
  return state === 'open' ? -swing * (Math.PI / 2) : 0;
}

const pickMaterial = new MeshBasicMaterial({ visible: false });
const pickDoorGeometry = new BoxGeometry(C, FRAME_HEIGHT, 0.7);
const pickFeatureGeometry = new BoxGeometry(0.9, 1, 0.9);
const pickPanelGeometry = new BoxGeometry(PANEL_WIDTH, PANEL_HEIGHT, 0.3);
const highlightGeometry = new PlaneGeometry(1, 1);

/** Common to doors and features: highlight plate, pick volume, dispose. */
abstract class BoardObjectView {
  readonly root = new Group();
  readonly objectId: string;
  /** The invisible volume the pointer hits; carries `objectId` in its userData. */
  readonly pickable: Mesh;
  /** Every invisible volume that picks this object (a door adds one that swings with its panel). */
  readonly pickables: Mesh[] = [];
  protected readonly geometries: BufferGeometry[] = [];
  private readonly highlightMaterial: MeshBasicMaterial;
  protected readonly plate: Mesh;
  private highlight: ObjectHighlight = 'none';

  protected constructor(
    object: ObjectView,
    pickGeometry: BufferGeometry,
    plateSize: readonly [number, number],
    materials: SharedMaterials,
  ) {
    this.objectId = object.id;
    this.root.name = `object:${object.id}`;
    this.pickable = new Mesh(pickGeometry, pickMaterial);
    this.pickable.userData['objectId'] = object.id;
    this.pickables.push(this.pickable);
    this.highlightMaterial = materials.overlay.clone();
    this.highlightMaterial.color.copy(HIGHLIGHT);
    this.plate = new Mesh(highlightGeometry, this.highlightMaterial);
    this.plate.rotation.x = -Math.PI / 2;
    this.plate.scale.set(plateSize[0], plateSize[1], 1);
    this.plate.position.y = 0.025;
    this.plate.renderOrder = 3;
    this.plate.visible = false;
    this.root.add(this.pickable, this.plate);
  }

  get highlighted(): ObjectHighlight {
    return this.highlight;
  }

  setHighlight(highlight: ObjectHighlight): void {
    this.highlight = highlight;
    this.plate.visible = highlight !== 'none';
    this.highlightMaterial.opacity = highlight === 'target' ? 0.7 : 0.35;
  }

  protected mesh(parts: readonly Part[], materials: SharedMaterials): Mesh {
    const geometry = mergeParts(parts);
    this.geometries.push(geometry);
    const mesh = new Mesh(geometry, materials.lit);
    mesh.userData['objectId'] = this.objectId;
    return mesh;
  }

  abstract setState(state: ObjectState, animate: boolean): void;
  abstract update(dt: number, hold: boolean): void;

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.highlightMaterial.dispose();
    this.root.removeFromParent();
  }
}

/**
 * A door in its doorway: a dark frame taller than the cut-away walls, a threshold, and a banded
 * wooden panel on a hinge. Shut (closed or locked look the same: a lock is not something the board
 * shows), swung open a quarter turn, or broken off and lying in pieces. Drawn only from what the
 * player's view says; the wall is left out of the doorway by the map.
 */
export class DoorView extends BoardObjectView {
  readonly edge: EdgeKey;
  /** The side the panel opens toward: +1 the higher cell of the edge (east or south), -1 the lower. */
  private swingSide: 1 | -1;
  private readonly hinge = new Group();
  private readonly debris: Mesh;
  private angle = 0;
  private targetAngle = 0;
  private state: ObjectState;

  /**
   * `near` is the side the player knows (+1 the higher cell of the edge, -1 the lower): the
   * highlight lies there, and the panel opens away from it until `swingAway` says otherwise.
   */
  constructor(object: ObjectView, edge: EdgeKey, near: 1 | -1, materials: SharedMaterials) {
    super(object, pickDoorGeometry, [C * 0.92, C * 0.6], materials);
    this.edge = edge;
    this.swingSide = near === 1 ? -1 : 1;
    // The highlight lies on the side the player knows.
    this.plate.position.z = near * C * 0.32;
    this.state = object.state;
    const [coords, side] = edge.split(':') as [string, 'e' | 's'];
    const [col, row] = coords.split(',').map(Number) as [number, number];
    // Local x runs along the doorway, local +z toward the higher cell.
    if (side === 'e') {
      this.root.position.set((col + 1) * C, 0, (row + 0.5) * C);
      this.root.rotation.y = Math.PI / 2;
    } else {
      this.root.position.set((col + 0.5) * C, 0, (row + 1) * C);
    }
    // With rotation.y = π/2, local +z points to +x: the higher cell in both cases. Local x then
    // points to -z, which does not matter for a symmetric frame.
    this.pickable.position.y = FRAME_HEIGHT / 2;

    const postX = C / 2 - POST_WIDTH / 2 + 0.02;
    const frame = this.mesh(
      [
        {
          geometry: P.box,
          color: FRAME_WOOD,
          position: [-postX, FRAME_HEIGHT / 2, 0],
          scale: [POST_WIDTH, FRAME_HEIGHT, FRAME_DEPTH],
        },
        {
          geometry: P.box,
          color: FRAME_WOOD,
          position: [postX, FRAME_HEIGHT / 2, 0],
          scale: [POST_WIDTH, FRAME_HEIGHT, FRAME_DEPTH],
        },
        {
          geometry: P.box,
          color: FRAME_WOOD,
          position: [0, FRAME_HEIGHT - 0.08, 0],
          scale: [C + 0.12, 0.16, FRAME_DEPTH + 0.04],
        },
        {
          geometry: P.box,
          color: '#8c8172',
          position: [0, 0.012, 0],
          scale: [OPENING, 0.024, FRAME_DEPTH],
        },
      ],
      materials,
    );

    const panel = this.mesh(
      [
        {
          geometry: P.box,
          color: WOOD,
          position: [PANEL_WIDTH / 2, PANEL_HEIGHT / 2 + 0.03, 0],
          scale: [PANEL_WIDTH, PANEL_HEIGHT, PANEL_THICKNESS],
        },
        ...[0.32, PANEL_HEIGHT - 0.25].map((y): Part => ({
          geometry: P.box,
          color: IRON,
          position: [PANEL_WIDTH / 2, y, 0],
          scale: [PANEL_WIDTH * 0.96, 0.07, PANEL_THICKNESS + 0.03],
        })),
        // Hinge straps on the hinge side, reading from either face.
        ...[0.32, PANEL_HEIGHT - 0.25].map((y): Part => ({
          geometry: P.box,
          color: IRON,
          position: [0.09, y, 0],
          scale: [0.2, 0.12, PANEL_THICKNESS + 0.06],
        })),
        ...[1, -1].map((face): Part => ({
          geometry: P.sphere,
          color: BRASS,
          position: [PANEL_WIDTH - 0.2, 0.72, face * (PANEL_THICKNESS / 2 + 0.04)],
          scale: [0.1, 0.1, 0.1],
        })),
      ],
      materials,
    );
    this.hinge.position.x = -OPENING / 2 + 0.02;
    this.hinge.add(panel);
    // The panel picks the door wherever it has swung to, not only inside the doorway.
    const panelPick = new Mesh(pickPanelGeometry, pickMaterial);
    panelPick.position.set(PANEL_WIDTH / 2, PANEL_HEIGHT / 2, 0);
    panelPick.userData['objectId'] = object.id;
    this.hinge.add(panelPick);
    this.pickables.push(panelPick);

    // A broken door: its planks on the floor on the far side, the doorway clear.
    const swing = this.swingSide;
    this.debris = this.mesh(
      [
        {
          geometry: P.box,
          color: WOOD,
          position: [-0.15, 0.05, swing * 0.55],
          rotation: [0, 0.35, 0],
          scale: [PANEL_WIDTH * 0.7, 0.07, 0.42],
        },
        {
          geometry: P.box,
          color: '#6e4622',
          position: [0.3, 0.05, swing * 0.95],
          rotation: [0, -0.6, 0],
          scale: [0.6, 0.06, 0.28],
        },
        {
          geometry: P.box,
          color: IRON,
          position: [-0.1, 0.1, swing * 0.58],
          rotation: [0, 0.35, 0],
          scale: [PANEL_WIDTH * 0.6, 0.04, 0.07],
        },
      ],
      materials,
    );
    this.root.add(frame, this.hinge, this.debris);
    this.setState(object.state, false);
  }

  get swing(): 1 | -1 {
    return this.swingSide;
  }

  /**
   * Opens away from whoever stands on `side` (+1 the higher cell, -1 the lower): a door swings away
   * from the figure approaching it, from either side (art direction). Only a shut panel turns its
   * swing round; one already open stays as it is, unless this is its `initial` placement.
   */
  swingAwayFrom(side: 1 | -1, initial = false): void {
    // `initial`: a door built already open from a snapshot, set before anyone has seen it.
    if (this.angle !== 0 && !initial) return;
    this.swingSide = side === 1 ? -1 : 1;
    this.targetAngle = panelAngle(this.state, this.swingSide);
    if (initial) {
      this.angle = this.targetAngle;
      this.hinge.rotation.y = this.angle;
    }
  }

  /** A point on the panel's face, `along` 0 at the hinge to 1 at the free edge (tests, tooling). */
  panelPoint(along: number, target = new Vector3()): Vector3 {
    target.set(PANEL_WIDTH * along, PANEL_HEIGHT * 0.6, 0);
    return this.hinge.localToWorld(target);
  }

  /** The panel's current swing, radians (for tests and tooling). */
  get panelAngle(): number {
    return this.angle;
  }

  get panelVisible(): boolean {
    return this.hinge.visible;
  }

  /** Whether the panel is still swinging toward its state. */
  get moving(): boolean {
    return this.hinge.visible && this.angle !== this.targetAngle;
  }

  setState(state: ObjectState, animate: boolean): void {
    this.state = state;
    const broken = state === 'broken';
    this.hinge.visible = !broken;
    this.debris.visible = broken;
    this.targetAngle = panelAngle(state, this.swingSide);
    if (!animate || broken) this.angle = this.targetAngle;
    this.hinge.rotation.y = this.angle;
  }

  get currentState(): ObjectState {
    return this.state;
  }

  /** Swings toward the state's angle; `hold` keeps it still (a miniature is still walking up). */
  update(dt: number, hold: boolean): void {
    if (hold || this.angle === this.targetAngle) return;
    const step = SWING_SPEED * dt;
    const remaining = this.targetAngle - this.angle;
    this.angle =
      Math.abs(remaining) <= step ? this.targetAngle : this.angle + Math.sign(remaining) * step;
    this.hinge.rotation.y = this.angle;
  }
}

/**
 * Anything else in a room the party can see and act on: a low stone plinth with a small chest on
 * it, a simple landmark that is clearly not a door. Its name comes from the view on hover.
 */
export class FeatureView extends BoardObjectView {
  constructor(object: ObjectView, cell: GridCell, materials: SharedMaterials) {
    super(object, pickFeatureGeometry, [C * 0.8, C * 0.8], materials);
    cellCenterMeters(cell, this.root.position);
    this.pickable.position.y = 0.5;
    this.root.add(
      this.mesh(
        [
          {
            geometry: P.box,
            color: '#7d776e',
            position: [0, 0.16, 0],
            scale: [0.62, 0.32, 0.62],
          },
          {
            geometry: P.box,
            color: '#6b4a2a',
            position: [0, 0.45, 0],
            scale: [0.38, 0.26, 0.28],
          },
          {
            geometry: P.box,
            color: BRASS,
            position: [0, 0.45, 0.15],
            scale: [0.08, 0.1, 0.02],
          },
        ],
        materials,
      ),
    );
  }

  setState(): void {}

  update(): void {}
}
