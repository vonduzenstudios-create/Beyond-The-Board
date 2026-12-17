import { METERS_PER_CELL, METERS_PER_UNIT } from '@btb/core';
import type { WorldPackManifest, WorldPackScene } from '@btb/content';
import type { PlayerView } from '@btb/protocol';
import {
  AlwaysStencilFunc,
  PropertyBinding,
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  EqualStencilFunc,
  Group,
  KeepStencilOp,
  NotEqualStencilFunc,
  type Material,
  Mesh,
  Object3D,
  ReplaceStencilOp,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { BoardView } from '../board/board-view';

/** A pack's manifest and its loaded scenes, one root per file. */
export interface LoadedWorldPack {
  readonly manifest: WorldPackManifest;
  readonly hall: Group;
  readonly scenes: ReadonlyMap<string, Group>;
}

const STENCIL_REF = 1;
/** GLTFLoader turns spaces and other characters in node names into underscores. */
const nodeName = (name: string): string => PropertyBinding.sanitizeNodeName(name);
/** Draw order: the hall, then the portal mask, then the map seen through it, then overlays. */
const ORDER = { hall: -20, mask: -10, map: 0, overlay: 50 } as const;

/**
 * Draws a location with its world pack (ADR 0034): the hall around an octagonal table and the
 * map's scenes seen through the table's portal, on the same board frame as the miniatures. Only
 * the projected view decides what is shown: which scene (where your character stands), which
 * pieces (revealed regions) and which doors stand open. Nothing here changes the game.
 */
export class WorldPresentation {
  readonly hall = new Group();
  /** The board attaches here: at the portal's centre, `depth` below the glass. */
  readonly boardAnchor = new Object3D();
  private readonly mask: Mesh;
  private readonly scenes = new Map<string, { def: WorldPackScene; root: Group }>();
  private readonly doors = new Map<
    string,
    { pivot: Object3D; axis: 'x' | 'y' | 'z'; open: number; current: number; target: number }
  >();
  private activeScene: string | undefined;
  private stencilled = new WeakSet<Material>();
  private readonly copies = new Map<Material, Material>();
  private gameMasterNode: Object3D | undefined;
  private walking = false;
  /** Things outside the board that must never show through the portal (the GM below the glass). */
  private readonly outside = new Set<Object3D>();
  private readonly outsideCopies = new Map<Material, Material>();
  private readonly outsideMaterials = new WeakSet<Material>();

  constructor(
    private readonly pack: LoadedWorldPack,
    private readonly board: BoardView,
  ) {
    const { hall } = pack.manifest;
    this.hall.name = 'world-hall';
    this.hall.add(pack.hall);
    pack.hall.traverse((object) => {
      if (object instanceof Mesh) {
        const overlay = hall.overlayNodes.map(nodeName).includes(object.name);
        object.renderOrder = overlay ? ORDER.overlay : ORDER.hall;
      }
      if (hall.hiddenNodes.map(nodeName).includes(object.name)) object.visible = false;
    });
    if (hall.gameMaster)
      this.gameMasterNode = pack.hall.getObjectByName(nodeName(hall.gameMaster.node));

    // The pack is lit in its vertex colours; miniatures and the procedural GM need real lights.
    const fill = new HemisphereLight(0xffe7c4, 0x2a1c12, 2.2);
    const key = new DirectionalLight(0xffd7a0, 1.6);
    key.position.set(-2, 5, 3);
    this.hall.add(fill, key);

    const [cx, cy, cz] = hall.portal.center;
    this.boardAnchor.position.set(cx, cy - hall.portal.depth, cz);
    this.hall.add(this.boardAnchor);

    // The portal: an octagon on the glass that marks where the map may be drawn. The table's well
    // is not drawn (the pack lists it as hidden), so the map below the glass shows through.
    const radius = hall.portal.apothem / Math.cos(Math.PI / 8);
    const octagon = new CircleGeometry(radius, 8, Math.PI / 8);
    octagon.rotateX(-Math.PI / 2);
    const maskMaterial = new ShaderMaterial({
      vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'void main(){gl_FragColor=vec4(.012,.016,.03,1.);}',
      depthTest: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: STENCIL_REF,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
    });
    this.mask = new Mesh(octagon, maskMaterial);
    this.mask.position.set(cx, cy, cz);
    this.mask.renderOrder = ORDER.mask;
    this.hall.add(this.mask);

    for (const def of pack.manifest.scenes) {
      const root = pack.scenes.get(def.id);
      if (!root) continue;
      root.position.set(def.offset[0], 0, def.offset[1]);
      root.visible = false;
      for (const name of def.tableHidden) {
        const node = root.getObjectByName(nodeName(name));
        if (node) node.visible = false;
      }
      this.scenes.set(def.id, { def, root });
      board.mapFrame.add(root);
    }
    for (const [id, def] of Object.entries(pack.manifest.objects)) {
      const scene = this.scenes.get(def.scene);
      if (!scene) continue;
      const pivot = new Object3D();
      pivot.name = `door:${id}`;
      pivot.position.set(...def.pivot);
      scene.root.add(pivot);
      for (const name of def.nodes) {
        const node = scene.root.getObjectByName(nodeName(name));
        if (!node) continue;
        // Re-parent around the hinge, keeping where it is drawn.
        node.position.sub(pivot.position);
        pivot.add(node);
      }
      this.doors.set(id, { pivot, axis: def.axis, open: def.openAngle, current: 0, target: 0 });
    }
    board.setTerrainVisible(false);
  }

  get manifest(): WorldPackManifest {
    return this.pack.manifest;
  }

  /** Shows the pack's own GM figure only for the GMs it stands for. */
  showsGameMaster(gameMasterId: string | null | undefined): boolean {
    const gm = this.pack.manifest.hall.gameMaster;
    const shown = !!gameMasterId && !!gm?.stands.includes(gameMasterId);
    if (this.gameMasterNode) this.gameMasterNode.visible = shown;
    return shown;
  }

  /** The scene now drawn: the one holding the region your character stands in. */
  get activeSceneId(): string | undefined {
    return this.activeScene;
  }

  /** The sky colour of the active scene, for walking in it. */
  get activeSky(): string | undefined {
    return this.activeScene ? this.scenes.get(this.activeScene)?.def.sky : undefined;
  }

  /**
   * Walking in the place (first person) instead of looking at it from the table: the hall and the
   * portal mask are put away, the board is drawn unmasked and ceilings come back.
   */
  setWalking(walking: boolean): void {
    this.walking = walking;
    this.pack.hall.visible = !walking;
    this.mask.visible = !walking;
    for (const copy of this.copies.values()) copy.stencilWrite = !walking;
    for (const { def, root } of this.scenes.values()) {
      for (const name of [...def.tableHidden, ...def.walkHidden]) {
        // Revealed-with nodes follow on the next sync, which knows what is revealed.
        if (name in def.revealedWith) continue;
        const node = root.getObjectByName(nodeName(name));
        if (node) node.visible = this.shownInMode(def, name);
      }
    }
  }

  /** Whether a node belongs in the current mode: the table's cutaway or walking. */
  private shownInMode(def: WorldPackScene, name: string): boolean {
    return this.walking ? !def.walkHidden.includes(name) : !def.tableHidden.includes(name);
  }

  /**
   * Keeps `root` (the GM's figure and chair) out of the portal: whatever of it lies below the glass
   * is not drawn through the opening, as a solid table top would hide it.
   */
  excludeFromPortal(root: Object3D): void {
    this.outside.add(root);
  }

  /** Brings the scenes, revealed pieces and doors in line with the player's view. */
  sync(view: PlayerView, focusEntityId?: string): void {
    const known = new Set(view.location.map.regions.map((region) => region.id));
    const focusRegion = this.focusRegion(view, focusEntityId);
    const sceneId =
      this.sceneOf(focusRegion) ?? this.activeScene ?? this.scenes.keys().next().value;
    if (sceneId !== this.activeScene) {
      this.activeScene = sceneId;
      const active = sceneId ? this.scenes.get(sceneId) : undefined;
      for (const [id, { root }] of this.scenes) root.visible = id === sceneId;
      if (active) this.fitTo(active.def, view);
    }
    for (const { def, root } of this.scenes.values()) {
      for (const [name, regionId] of Object.entries(def.revealedWith)) {
        const node = root.getObjectByName(nodeName(name));
        // A revealed room is drawn as a cutaway at the table (no ceiling) and whole on foot.
        if (node) node.visible = known.has(regionId) && this.shownInMode(def, name);
      }
      for (const [name, regions] of Object.entries(def.hiddenWhileIn)) {
        const node = root.getObjectByName(nodeName(name));
        if (node) node.visible = this.walking || !focusRegion || !regions.includes(focusRegion);
      }
    }
    for (const object of view.objects) {
      const door = this.doors.get(object.id);
      if (door) door.target = object.state === 'open' ? door.open : 0;
    }
  }

  update(dt: number): void {
    for (const door of this.doors.values()) {
      const step = Math.min(1, dt * 3.5);
      door.current += (door.target - door.current) * step;
      door.pivot.rotation[door.axis] = door.current;
    }
    this.stencilBoard();
    this.keepOutside();
  }

  private keepOutside(): void {
    const copyOf = (material: Material): Material => {
      if (this.outsideMaterials.has(material)) return material;
      let copy = this.outsideCopies.get(material);
      if (!copy) {
        copy = material.clone();
        copy.stencilWrite = true;
        copy.stencilRef = STENCIL_REF;
        copy.stencilFunc = NotEqualStencilFunc;
        copy.stencilWriteMask = 0;
        copy.stencilZPass = KeepStencilOp;
        this.outsideCopies.set(material, copy);
        this.outsideMaterials.add(copy);
      }
      return copy;
    };
    for (const root of this.outside) {
      root.traverse((object) => {
        const drawable = object as Mesh;
        const material = drawable.material;
        if (!material) return;
        if (Array.isArray(material)) {
          if (!material.every((m) => this.outsideMaterials.has(m)))
            drawable.material = material.map(copyOf);
        } else if (!this.outsideMaterials.has(material)) {
          drawable.material = copyOf(material);
        }
      });
    }
  }

  /**
   * Everything on the board (the map, miniatures, overlays) is drawn only inside the portal.
   * Board pieces share materials with things outside it (the GM's figure), so they get their own
   * stencilled copies. Checked every frame: the board rebuilds pieces (the map on discovery, a
   * miniature that changes look), and each new material is swapped before it is drawn.
   */
  private stencilBoard(): void {
    this.board.root.traverse((object) => {
      const drawable = object as Mesh;
      const material = drawable.material;
      if (!material) return;
      if (Array.isArray(material)) {
        if (material.every((m) => this.stencilled.has(m))) return;
        drawable.material = material.map((m) => this.stencilledCopy(m));
      } else if (!this.stencilled.has(material)) {
        drawable.material = this.stencilledCopy(material);
      }
    });
  }

  private stencilledCopy(material: Material): Material {
    if (this.stencilled.has(material)) return material;
    let copy = this.copies.get(material);
    if (!copy) {
      copy = material.clone();
      copy.stencilWrite = !this.walking;
      copy.stencilRef = STENCIL_REF;
      copy.stencilFunc = EqualStencilFunc;
      copy.stencilWriteMask = 0;
      copy.stencilZPass = KeepStencilOp;
      this.copies.set(material, copy);
      this.stencilled.add(copy);
    }
    return copy;
  }

  dispose(): void {
    for (const { root } of this.scenes.values()) root.removeFromParent();
    this.hall.removeFromParent();
    this.board.setTerrainVisible(true);
    this.board.setFitArea(undefined);
  }

  private sceneOf(regionId: string | undefined): string | undefined {
    if (!regionId) return undefined;
    for (const [id, { def }] of this.scenes) if (def.regions.includes(regionId)) return id;
    return undefined;
  }

  /** The region your character stands in. */
  private focusRegion(view: PlayerView, focusEntityId?: string): string | undefined {
    // Yours: the one asked for, else your first character. Another player's character never
    // decides what you see.
    const mine = new Set(view.you.characterIds);
    const focus =
      view.creatures.find((creature) => creature.entityId === focusEntityId) ??
      view.creatures.find((creature) => mine.has(creature.entityId));
    if (!focus) return undefined;
    const col = Math.floor((focus.position.x * METERS_PER_UNIT) / METERS_PER_CELL);
    const row = Math.floor((focus.position.z * METERS_PER_UNIT) / METERS_PER_CELL);
    const key = view.location.map.rows[row]?.[col];
    return view.location.map.regions.find((region) => region.key === key)?.id;
  }

  /** Centres the board on the scene's revealed regions, sized to fit the portal. */
  private fitTo(def: WorldPackScene, view: PlayerView): void {
    const map = view.location.map;
    const keys = new Set(
      map.regions.filter((region) => def.regions.includes(region.id)).map((region) => region.key),
    );
    let minC = Infinity;
    let minR = Infinity;
    let maxC = -Infinity;
    let maxR = -Infinity;
    map.rows.forEach((line, row) => {
      for (let col = 0; col < line.length; col += 1) {
        if (!keys.has(line[col] ?? '')) continue;
        minC = Math.min(minC, col);
        maxC = Math.max(maxC, col + 1);
        minR = Math.min(minR, row);
        maxR = Math.max(maxR, row + 1);
      }
    });
    if (!Number.isFinite(minC)) return;
    const span = def.span ?? this.pack.manifest.hall.portal.span;
    const center = new Vector3(
      ((minC + maxC) / 2) * METERS_PER_CELL,
      0,
      ((minR + maxR) / 2) * METERS_PER_CELL,
    );
    this.board.setFitArea({
      centerX: center.x,
      centerZ: center.z,
      width: Math.max(span, (maxC - minC + 2) * METERS_PER_CELL),
      depth: Math.max(span, (maxR - minR + 2) * METERS_PER_CELL),
      surface: this.pack.manifest.hall.portal.apothem * 2,
    });
  }
}
