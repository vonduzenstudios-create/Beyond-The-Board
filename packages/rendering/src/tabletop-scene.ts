import { Color, Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { BoardView } from './board/board-view';
import type { SharedMaterials } from './materials';
import { VrPerfPanel } from './perf/vr-perf-panel';
import { GameMasterSeat } from './scene/gm-seat';
import { buildGamingTable, TABLE } from './scene/table';
import { buildTavern } from './scene/tavern';

/** Where a player's head is placed on entering VR: seated at the foot of the table, facing the GM. */
export const PLAYER_SEAT = { x: TABLE.length / 2 + 0.55, yaw: Math.PI / 2 } as const;
/** Desktop camera: above the foot of the table, looking down the board towards the GM. */
export const DESKTOP_VIEW = {
  position: new Vector3(1.55, 2.05, 0),
  target: new Vector3(-0.45, TABLE.height, 0),
} as const;

/**
 * Composes the tavern, the gaming table, the GM's seat and the board into one scene, plus a camera
 * rig. Each part owns its own resources; this file only places them.
 */
export class TabletopScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 1, 0.02, 60);
  /** Parent of the camera and XR controllers; moved to the player's seat in VR. */
  readonly rig = new Group();
  readonly board: BoardView;
  readonly gmSeat: GameMasterSeat;
  readonly perfPanel = new VrPerfPanel();
  private readonly tavern;
  private readonly table;
  private savedDesktopCamera:
    { position: Vector3; quaternion: { x: number; y: number; z: number; w: number } } | undefined;

  constructor(materials: SharedMaterials) {
    this.scene.background = new Color('#120c08');
    this.tavern = buildTavern(materials);
    this.table = buildGamingTable(materials);
    this.gmSeat = new GameMasterSeat(materials);
    this.board = new BoardView(materials);
    this.table.boardAnchor.add(this.board.root);

    this.rig.name = 'player-rig';
    this.rig.add(this.camera);
    this.camera.position.copy(DESKTOP_VIEW.position);
    this.camera.lookAt(DESKTOP_VIEW.target);

    this.perfPanel.mesh.position.set(TABLE.length / 2 - 0.3, TABLE.height + 0.2, 0.62);
    this.perfPanel.mesh.rotation.set(-0.35, PLAYER_SEAT.yaw, 0, 'YXZ');

    this.scene.add(
      this.tavern.root,
      this.table.root,
      this.gmSeat.root,
      this.rig,
      this.perfPanel.mesh,
    );
  }

  /** Seats the player for VR (head pose then comes from the headset) or restores the desktop view. */
  setXrMode(active: boolean): void {
    if (active) {
      this.savedDesktopCamera = {
        position: this.camera.position.clone(),
        quaternion: this.camera.quaternion.clone(),
      };
      this.rig.position.set(PLAYER_SEAT.x, 0, 0);
      this.rig.rotation.set(0, PLAYER_SEAT.yaw, 0);
    } else {
      this.rig.position.set(0, 0, 0);
      this.rig.rotation.set(0, 0, 0);
      if (this.savedDesktopCamera) {
        this.camera.position.copy(this.savedDesktopCamera.position);
        const { x, y, z, w } = this.savedDesktopCamera.quaternion;
        this.camera.quaternion.set(x, y, z, w);
      }
    }
  }

  setAspect(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    this.tavern.update(dt);
    this.gmSeat.update(dt);
    this.board.update(dt);
  }

  dispose(): void {
    this.board.dispose();
    this.gmSeat.dispose();
    this.table.dispose();
    this.tavern.dispose();
    this.perfPanel.dispose();
  }
}
