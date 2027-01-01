import { METERS_PER_CELL } from '@btb/core';
import { cellKey, gridMapFromView, isFloor, type GridCell, type MapView } from '@btb/spatial';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineSegments,
  LineBasicMaterial,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import type { SharedMaterials } from '../materials';

/** Wall height on the tabletop: a cut-away so miniatures stay visible. Full height arrives with first person. */
export const TABLETOP_WALL_HEIGHT = 1.1;
const WALL_THICKNESS = 0.22;
const FLOOR_THICKNESS = 0.12;

const floorGeometry = new BoxGeometry(
  METERS_PER_CELL * 0.97,
  FLOOR_THICKNESS,
  METERS_PER_CELL * 0.97,
);
const wallGeometry = new BoxGeometry(1, 1, 1);

/**
 * Floors and walls of the revealed map as two instanced meshes (two draw calls however large the
 * map). Rebuilt when the map view changes, which only happens on discovery.
 */
export class MapMesh {
  readonly root = new Group();
  private floor: InstancedMesh | undefined;
  private walls: InstancedMesh | undefined;
  private grid: LineSegments | undefined;
  private terrain: LineSegments<BufferGeometry, LineBasicMaterial> | undefined;
  private cover: LineSegments<BufferGeometry, LineBasicMaterial> | undefined;
  private cellByInstance: GridCell[] = [];
  private solidVisible = true;
  private wallKeys: readonly string[] = [];
  /** Kept across rebuilds: discovering a room or a door must not hide the player's grid. */
  private gridVisible = false;

  constructor(private readonly materials: SharedMaterials) {
    this.root.name = 'map';
  }

  /**
   * Rebuilds from a map view. `doorways` are edges where a visible door stands: the door draws its
   * own frame there, so no wall is drawn through it (open or shut).
   */
  setView(view: MapView, doorways: ReadonlySet<string> = new Set()): void {
    this.clear();
    const map = gridMapFromView(view);
    const cells: GridCell[] = [];
    for (let row = 0; row < map.height; row += 1) {
      for (let col = map.minCol; col < map.minCol + map.width; col += 1)
        if (isFloor(map, { col, row })) cells.push({ col, row });
    }

    const matrix = new Matrix4();
    const color = new Color();
    const identity = new Quaternion();
    this.floor = new InstancedMesh(
      floorGeometry,
      this.materials.instancedLit,
      Math.max(1, cells.length),
    );
    this.floor.count = cells.length;
    cells.forEach((cell, index) => {
      matrix.compose(
        new Vector3(
          (cell.col + 0.5) * METERS_PER_CELL,
          -FLOOR_THICKNESS / 2,
          (cell.row + 0.5) * METERS_PER_CELL,
        ),
        identity,
        new Vector3(1, 1, 1),
      );
      this.floor?.setMatrixAt(index, matrix);
      // Deterministic per-cell variation so flagstones don't look flat.
      const noise = ((cell.col * 73856093) ^ (cell.row * 19349663)) & 0xff;
      color.setRGB(0.42 + noise / 2550, 0.4 + noise / 2800, 0.37 + noise / 3000);
      this.floor?.setColorAt(index, color);
    });
    this.cellByInstance = cells;

    const walls = view.walls.filter((key) => !doorways.has(key));
    this.walls = new InstancedMesh(
      wallGeometry,
      this.materials.instancedLit,
      Math.max(1, walls.length),
    );
    this.walls.count = walls.length;
    this.wallKeys = walls;
    walls.forEach((key, index) => {
      const match = /^(-?\d+),(-?\d+):([es])$/.exec(key);
      if (!match) return;
      const col = Number(match[1]);
      const row = Number(match[2]);
      const east = match[3] === 'e';
      const position = east
        ? new Vector3(
            (col + 1) * METERS_PER_CELL,
            TABLETOP_WALL_HEIGHT / 2,
            (row + 0.5) * METERS_PER_CELL,
          )
        : new Vector3(
            (col + 0.5) * METERS_PER_CELL,
            TABLETOP_WALL_HEIGHT / 2,
            (row + 1) * METERS_PER_CELL,
          );
      const scale = east
        ? new Vector3(WALL_THICKNESS, TABLETOP_WALL_HEIGHT, METERS_PER_CELL + WALL_THICKNESS)
        : new Vector3(METERS_PER_CELL + WALL_THICKNESS, TABLETOP_WALL_HEIGHT, WALL_THICKNESS);
      matrix.compose(position, identity, scale);
      this.walls?.setMatrixAt(index, matrix);
      this.walls?.setColorAt(index, color.set(index % 3 === 0 ? '#5b544c' : '#66605a'));
    });

    this.grid = new LineSegments(buildGridLines(cells), this.materials.gridLines);
    this.grid.visible = this.gridVisible;
    this.grid.renderOrder = 2;
    this.floor.visible = this.solidVisible;
    this.walls.visible = this.solidVisible;
    this.root.add(this.floor, this.walls, this.grid);
    // A single batch of amber hatching remains visible over world-pack floors.
    if (view.difficultTerrain?.length) {
      const marks: number[] = [];
      for (const [col, row] of view.difficultTerrain) {
        if (!isFloor(map, { col, row })) continue;
        for (const shift of [-0.4, 0, 0.4]) {
          const low = 0.14 + Math.max(0, shift),
            high = 0.86 + Math.min(0, shift);
          for (const x of [low, high])
            marks.push((col + x) * METERS_PER_CELL, 0.016, (row + 1 - x + shift) * METERS_PER_CELL);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(marks, 3));
      this.terrain = new LineSegments(
        geometry,
        new LineBasicMaterial({
          color: 0xffb449,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
        }),
      );
      this.terrain.name = 'difficult-terrain';
      this.terrain.renderOrder = 2;
      this.terrain.visible = this.gridVisible;
      this.root.add(this.terrain);
    }
    // A shield outline leaves the amber difficult-ground hatching visible.
    // Batch all obstacles and use the grid's visibility even with a world pack.
    if (view.halfCover?.length || view.threeQuartersCover?.length) {
      const marks: number[] = [];
      const shield = [
        [0.5, 0.12],
        [0.84, 0.23],
        [0.8, 0.63],
        [0.5, 0.89],
        [0.2, 0.63],
        [0.16, 0.23],
        [0.5, 0.12],
      ] as const;
      const outline = (col: number, row: number, scale: number) => {
        if (!isFloor(map, { col, row })) return;
        for (let i = 1; i < shield.length; i++)
          for (const [x, z] of [shield[i - 1]!, shield[i]!])
            marks.push(
              (col + 0.5 + (x - 0.5) * scale) * METERS_PER_CELL,
              0.018,
              (row + 0.5 + (z - 0.5) * scale) * METERS_PER_CELL,
            );
      };
      // Give the stronger tier an inner outline in the same batch.
      for (const [col, row] of view.halfCover ?? [])
        if (!map.threeQuartersCover?.has(cellKey({ col, row }))) outline(col, row, 1);
      for (const [col, row] of view.threeQuartersCover ?? []) {
        outline(col, row, 1);
        outline(col, row, 0.64);
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(marks, 3));
      this.cover = new LineSegments(
        geometry,
        new LineBasicMaterial({
          color: 0x71e4ff,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
        }),
      );
      this.cover.name = 'half-cover-ground';
      this.cover.renderOrder = 3;
      this.cover.visible = this.gridVisible;
      this.root.add(this.cover);
    }
  }

  /** The floor mesh, for picking; instanceId maps to a cell through cellForInstance. */
  get floorMesh(): InstancedMesh | undefined {
    return this.floor;
  }

  cellForInstance(instanceId: number): GridCell | undefined {
    return this.cellByInstance[instanceId];
  }

  /** Whether the grid is shown (for tests and tooling). */
  get gridShown(): boolean {
    return this.grid?.visible ?? false;
  }

  /** The wall edges drawn (for tests and tooling). */
  get drawnWalls(): readonly string[] {
    return this.wallKeys;
  }

  setGridVisible(visible: boolean): void {
    this.gridVisible = visible;
    if (this.grid) this.grid.visible = visible;
    if (this.terrain) this.terrain.visible = visible;
    if (this.cover) this.cover.visible = visible;
  }

  /**
   * Shows or hides the procedural floor and walls, for when a world pack draws the place instead
   * (ADR 0034). Hidden floors still answer picks: raycasting ignores visibility.
   */
  setSolidVisible(visible: boolean): void {
    this.solidVisible = visible;
    if (this.floor) this.floor.visible = visible;
    if (this.walls) this.walls.visible = visible;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }

  private clear(): void {
    this.floor?.dispose();
    this.walls?.dispose();
    this.grid?.geometry.dispose();
    this.terrain?.geometry.dispose();
    this.terrain?.material.dispose();
    this.terrain?.removeFromParent();
    this.terrain = undefined;
    this.cover?.geometry.dispose();
    this.cover?.material.dispose();
    this.cover?.removeFromParent();
    this.cover = undefined;
    for (const object of [this.floor, this.walls, this.grid]) object?.removeFromParent();
    this.floor = undefined;
    this.walls = undefined;
    this.grid = undefined;
    this.cellByInstance = [];
    this.wallKeys = [];
  }
}

/** Square outlines around each floor cell, deduplicated, slightly above the floor. */
function buildGridLines(cells: readonly GridCell[]): BufferGeometry {
  const segments = new Set<string>();
  const positions: number[] = [];
  const y = 0.012;
  const add = (x1: number, z1: number, x2: number, z2: number): void => {
    const key = `${x1},${z1},${x2},${z2}`;
    if (segments.has(key)) return;
    segments.add(key);
    positions.push(
      x1 * METERS_PER_CELL,
      y,
      z1 * METERS_PER_CELL,
      x2 * METERS_PER_CELL,
      y,
      z2 * METERS_PER_CELL,
    );
  };
  for (const { col, row } of cells) {
    add(col, row, col + 1, row);
    add(col, row + 1, col + 1, row + 1);
    add(col, row, col, row + 1);
    add(col + 1, row, col + 1, row + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}
