import { METERS_PER_CELL } from '@btb/core';
import type { Figure } from '@btb/content';
import type { CreatureView } from '@btb/protocol';
import type { GridCell, MapView } from '@btb/spatial';
import {
  CircleGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Raycaster,
} from 'three';
import { cellCenterMeters } from '../coords';
import { mergeParts } from '../geometry/parts';
import { PRIMITIVES as P } from '../geometry/primitives';
import type { SharedMaterials } from '../materials';
import { TABLE } from '../scene/table';
import {
  clampBoardTransform,
  DEFAULT_BOARD_TRANSFORM,
  fitToTableScale,
  type BoardTransform,
} from './board-transform';
import { MapMesh } from './map-mesh';
import { miniatureIdentity, MiniatureView } from './miniature-view';

export type BoardPick =
  | { readonly kind: 'creature'; readonly entityId: string; readonly cell: GridCell | undefined }
  | { readonly kind: 'cell'; readonly cell: GridCell };

const MAX_PATH_MARKERS = 256;
const VALID = new Color('#6fe38a');
const INVALID = new Color('#ff6b5b');

/**
 * The miniature world on the table: map, miniatures, grid and interaction overlays. It renders a
 * player view and plays back events; it never computes outcomes.
 */
export class BoardView {
  /** Carries the player's personal board transform; attach to the table's board anchor. */
  readonly root = new Group();
  /** Map frame in full-scale meters, centred on the board. */
  private readonly frame = new Group();
  private readonly map: MapMesh;
  private readonly minis = new Map<string, MiniatureView>();
  private readonly hover: Mesh;
  private readonly selection: Mesh;
  private readonly pathMarkers: InstancedMesh;
  private readonly pathMaterial: MeshBasicMaterial;
  private readonly hoverMaterial;
  private transform: BoardTransform = DEFAULT_BOARD_TRANSFORM;
  private fitScale = 1 / 60;
  private mapView: MapView | undefined;
  /** Set by a world pack: the area to fit and centre instead of the whole map (ADR 0034). */
  private fitArea:
    { centerX: number; centerZ: number; width: number; depth: number; surface: number } | undefined;
  private selected: string | null = null;
  private time = 0;

  constructor(private readonly materials: SharedMaterials) {
    this.root.name = 'board';
    this.root.add(this.frame);
    this.map = new MapMesh(materials);
    this.frame.add(this.map.root);

    this.hoverMaterial = materials.overlay.clone();
    this.hover = new Mesh(
      new PlaneGeometry(METERS_PER_CELL * 0.92, METERS_PER_CELL * 0.92),
      this.hoverMaterial,
    );
    this.hover.rotation.x = -Math.PI / 2;
    this.hover.visible = false;
    this.hover.renderOrder = 3;

    this.selection = new Mesh(
      mergeParts([
        {
          geometry: P.torus,
          color: '#ffe08a',
          rotation: [Math.PI / 2, 0, 0],
          scale: [1.5, 1.5, 0.8],
        },
      ]),
      materials.glow,
    );
    this.selection.visible = false;

    const marker = new CircleGeometry(0.22, 12);
    marker.rotateX(-Math.PI / 2);
    this.pathMaterial = materials.overlay.clone();
    this.pathMarkers = new InstancedMesh(marker, this.pathMaterial, MAX_PATH_MARKERS);
    this.pathMarkers.count = 0;
    this.pathMarkers.renderOrder = 3;
    this.frame.add(this.hover, this.selection, this.pathMarkers);
  }

  setMap(view: MapView): void {
    this.map.setView(view);
    this.mapView = view;
    this.applyFit();
  }

  /** The map frame (full-scale meters, cell (0, 0) at the origin), for a world pack's scenes. */
  get mapFrame(): Group {
    return this.frame;
  }

  /** Hides the procedural floor and walls while a world pack draws the place. */
  setTerrainVisible(visible: boolean): void {
    this.map.setSolidVisible(visible);
  }

  /**
   * Fits and centres an area of the map frame (meters) on a playing surface `surface` meters
   * across, instead of the whole map on the rectangular table. `undefined` restores the default.
   */
  setFitArea(
    area:
      | { centerX: number; centerZ: number; width: number; depth: number; surface: number }
      | undefined,
  ): void {
    this.fitArea = area;
    this.applyFit();
  }

  private applyFit(): void {
    const area = this.fitArea;
    if (area) {
      this.frame.position.set(-area.centerX, 0, -area.centerZ);
      this.fitScale = fitToTableScale(area.width, area.depth, area.surface, area.surface, 0.95);
    } else if (this.mapView) {
      const view = this.mapView;
      this.frame.position.set(
        (-view.width * METERS_PER_CELL) / 2,
        0,
        (-view.height * METERS_PER_CELL) / 2,
      );
      this.fitScale = fitToTableScale(
        view.width * METERS_PER_CELL,
        view.height * METERS_PER_CELL,
        TABLE.length - TABLE.rim * 2,
        TABLE.width - TABLE.rim * 2,
      );
    }
    this.applyTransform();
  }

  /** Adds, updates and removes miniatures to match the view. Moves are animated separately. */
  syncCreatures(
    creatures: readonly CreatureView[],
    /** Its look: from the view's miniature, or a plain figure for one the view does not identify. */
    figureFor: (creature: CreatureView) => Figure | undefined,
  ): void {
    const seen = new Set<string>();
    for (const creature of creatures) {
      seen.add(creature.entityId);
      const current = this.minis.get(creature.entityId);
      // Same creature, same look: nothing to rebuild. A changed template, faction or size (a
      // disguise seen through, or restored by an older snapshot) replaces the miniature in place.
      if (current?.identity === miniatureIdentity(creature)) continue;
      const figure = figureFor(creature);
      if (!figure) continue;
      const mini = new MiniatureView(creature, figure, this.materials);
      if (current) {
        mini.takeOver(current);
        current.dispose();
      }
      this.minis.set(creature.entityId, mini);
      this.frame.add(mini.root);
    }
    for (const [id, mini] of this.minis) {
      if (!seen.has(id)) {
        mini.dispose();
        this.minis.delete(id);
      }
    }
    if (this.selected && !this.minis.has(this.selected)) this.setSelected(null);
  }

  /** Animates a committed move; `final` is the authoritative end state. */
  playMove(entityId: string, path: readonly GridCell[], final: CreatureView): void {
    this.minis.get(entityId)?.followPath(path, final);
  }

  snapCreature(creature: CreatureView): void {
    this.minis.get(creature.entityId)?.snapTo(creature);
  }

  setSelected(entityId: string | null): void {
    this.selected = entityId;
    this.selection.visible = entityId !== null && this.minis.has(entityId);
  }

  setHover(cell: GridCell | null, valid: boolean): void {
    this.hover.visible = cell !== null;
    if (!cell) return;
    cellCenterMeters(cell, this.hover.position).setY(0.02);
    this.hoverMaterial.color.copy(valid ? VALID : INVALID);
  }

  setPathPreview(cells: readonly GridCell[] | null, valid: boolean): void {
    this.pathMaterial.color.copy(valid ? VALID : INVALID);
    const count = Math.min(cells?.length ?? 0, MAX_PATH_MARKERS);
    const matrix = new Matrix4();
    const position = new Vector3();
    const identity = new Quaternion();
    const one = new Vector3(1, 1, 1);
    for (let i = 0; i < count; i += 1) {
      const cell = cells?.[i];
      if (!cell) continue;
      cellCenterMeters(cell, position).setY(0.03);
      matrix.compose(position, identity, one);
      this.pathMarkers.setMatrixAt(i, matrix);
    }
    this.pathMarkers.count = count;
    this.pathMarkers.instanceMatrix.needsUpdate = true;
  }

  setGridVisible(visible: boolean): void {
    this.map.setGridVisible(visible);
  }

  /** World-space point at the centre of a cell's floor (for tooling and tests). */
  worldPointForCell(cell: GridCell, target = new Vector3()): Vector3 {
    cellCenterMeters(cell, target);
    return this.frame.localToWorld(target);
  }

  /** World-space point at a miniature's base, if it is shown. */
  worldPointForCreature(entityId: string, target = new Vector3()): Vector3 | undefined {
    const mini = this.minis.get(entityId);
    if (!mini) return undefined;
    target.copy(mini.root.position).setY(0.6);
    return this.frame.localToWorld(target);
  }

  getTransform(): BoardTransform {
    return this.transform;
  }

  setTransform(transform: BoardTransform): void {
    const half = this.fitArea ? this.fitArea.surface / 2 : undefined;
    this.transform = clampBoardTransform(transform, {
      halfLength: half ?? TABLE.length / 2 - 0.3,
      halfWidth: half ?? TABLE.width / 2 - 0.2,
    });
    this.applyTransform();
  }

  /** Picks a miniature first, then a floor cell, along the raycaster's ray. */
  pick(raycaster: Raycaster): BoardPick | null {
    const minis = [...this.minis.values()].map((mini) => mini.pickables);
    const creatureHit = raycaster.intersectObjects(minis, true)[0];
    const floor = this.map.floorMesh;
    const floorHit = floor ? raycaster.intersectObject(floor, false)[0] : undefined;
    const cell =
      floorHit?.instanceId !== undefined
        ? this.map.cellForInstance(floorHit.instanceId)
        : undefined;
    const entityId: unknown = creatureHit?.object.userData['entityId'];
    if (typeof entityId === 'string') {
      return { kind: 'creature', entityId, cell: this.creatureCell(entityId) ?? cell };
    }
    return cell ? { kind: 'cell', cell } : null;
  }

  update(dt: number): void {
    this.time += dt;
    for (const mini of this.minis.values()) mini.update(dt);
    const selected = this.selected ? this.minis.get(this.selected) : undefined;
    if (selected) {
      this.selection.position.copy(selected.root.position).setY(0.16);
      this.selection.rotation.y = this.time * 0.8;
    }
  }

  dispose(): void {
    for (const mini of this.minis.values()) mini.dispose();
    this.minis.clear();
    this.map.dispose();
    this.hover.geometry.dispose();
    this.hoverMaterial.dispose();
    this.selection.geometry.dispose();
    this.pathMarkers.dispose();
    this.pathMaterial.dispose();
    this.root.removeFromParent();
  }

  private creatureCell(entityId: string): GridCell | undefined {
    const mini = this.minis.get(entityId);
    if (!mini) return undefined;
    const { x, z } = mini.root.position;
    return { col: Math.floor(x / METERS_PER_CELL), row: Math.floor(z / METERS_PER_CELL) };
  }

  private applyTransform(): void {
    const scale = this.fitScale * this.transform.zoom;
    this.root.scale.setScalar(scale);
    this.root.rotation.y = this.transform.yaw;
    this.root.position.set(this.transform.offsetX, 0, this.transform.offsetZ);
  }
}
