import { PortalGlass } from './portal-glass';
import { mapFixtures } from './walk-fixtures';
import { METERS_PER_CELL, METERS_PER_UNIT } from '@btb/core';
import type { WorldPackManifest, WorldPackScene } from '@btb/content';
import type { PlayerView } from '@btb/protocol';
import { sameProjectedFloor } from '@btb/spatial';
import {
  AlwaysDepth,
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
  Matrix4,
  Object3D,
  ReplaceStencilOp,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { BoardView } from '../board/board-view';

/** A pack's manifest and its loaded scenes, one root per file. */
export interface LoadedWorldPack {
  /** The loader owns its imported resources. Hand-built groups may borrow theirs. */
  dispose?(): void;
  /** Imported scene subtrees keep their drawables and material bindings
   * after door setup. Neither the board nor borrowed groups assume this. */
  readonly fixedSceneMaterials?: true;
  /** Successfully parsed model inputs. Absent on hand-built groups. */
  readonly modelFiles?: { readonly count: number; readonly bytes: number };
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
  readonly glass: PortalGlass;
  /** The board attaches here: at the portal's centre, `depth` below the glass. */
  readonly boardAnchor = new Object3D();
  private readonly mask: Mesh;
  private readonly scenes = new Map<string, { def: WorldPackScene; root: Group }>();
  private readonly visibilityNodes: {
    node: Object3D;
    region: string | undefined;
    hiddenWhileIn: readonly string[] | undefined;
    tableHidden: boolean;
    walkHidden: boolean;
  }[] = [];
  private readonly doors = new Map<
    string,
    { pivot: Object3D; axis: 'x' | 'y' | 'z'; open: number; current: number; target: number }[]
  >();
  private lastView?: PlayerView;
  private lastFocus: string | undefined;
  private activeScene: string | undefined;
  private readonly known = new Set<string>();
  private stencilled = new WeakSet<Material>();
  private readonly copies = new Map<Material, Material>();
  private readonly preparedScenes = new Set<Object3D>();
  private gameMasterNode: Object3D | undefined;
  private walking = false;
  private disposed = false;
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
    // Mark only glass visible past foreground furniture, before clearing map depth.
    const maskMaterial = new ShaderMaterial({
      vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: STENCIL_REF,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
    });
    const resetMaterial = new ShaderMaterial({
      vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      // Reset depth only inside the octagon, where the glass passed the depth test.
      // Otherwise the far rail cuts through buildings as the map moves under it.
      fragmentShader: 'void main(){gl_FragColor=vec4(.012,.016,.03,1.);gl_FragDepth=1.;}',
      depthFunc: AlwaysDepth,
      depthTest: true,
      depthWrite: true,
      stencilWrite: true,
      stencilRef: STENCIL_REF,
      stencilFunc: EqualStencilFunc,
      stencilWriteMask: 0,
    });
    this.mask = new Mesh(octagon, maskMaterial);
    this.mask.position.set(cx, cy, cz);
    this.mask.renderOrder = ORDER.mask;
    this.hall.add(this.mask);
    const reset = new Mesh(octagon, resetMaterial);
    reset.renderOrder = ORDER.mask + 1;
    this.mask.add(reset);
    this.glass = new PortalGlass(hall.portal.center, hall.portal.apothem, STENCIL_REF);
    this.hall.add(this.glass.root);

    for (const def of pack.manifest.scenes) {
      const root = pack.scenes.get(def.id);
      if (!root) continue;
      root.position.set(def.offset[0], 0, def.offset[1]);
      root.visible = false;
      this.scenes.set(def.id, { def, root });
      board.mapFrame.add(root);
    }
    for (const [id, def] of Object.entries(pack.manifest.objects)) {
      const scene = this.scenes.get(def.scene);
      if (!scene) continue;

      scene.root.updateWorldMatrix(true, true);
      for (const name of def.nodes) {
        const node = scene.root.getObjectByName(nodeName(name));
        const parent = node?.parent;
        if (!node || !parent) continue;
        // Keep the original visibility ancestry. Sandwich the scene-space hinge
        // between inverse transforms so nested rotation and scale are preserved.
        const frame = new Object3D();
        frame.matrixAutoUpdate = false;
        frame.matrix.copy(parent.matrixWorld).invert().multiply(scene.root.matrixWorld);
        const pivot = new Object3D();
        pivot.name = 'door:' + id;
        pivot.position.set(...def.pivot);
        pivot.visible = false;
        const back = new Object3D();
        back.matrixAutoUpdate = false;
        back.matrix
          .copy(frame.matrix)
          .invert()
          .premultiply(new Matrix4().makeTranslation(...def.pivot).invert());
        parent.add(frame);
        frame.add(pivot);
        pivot.add(back);
        back.add(node);
        const leaves = this.doors.get(id) ?? [];
        leaves.push({ pivot, axis: def.axis, open: def.openAngle, current: 0, target: 0 });
        this.doors.set(id, leaves);
      }
    }
    // Bind after the door pivots are in place. Keep only this pack's
    // scene references. Discovery and focus still come from each view.
    for (const { def, root } of this.scenes.values()) {
      // Prepare even an initially hidden floor. Walking changes the
      // stencil state on the copies themselves, without re-binding them.
      if (pack.fixedSceneMaterials) {
        this.stencilBranch(root);
        this.preparedScenes.add(root);
      }
      const names = new Set([
        ...Object.keys(def.revealedWith),
        ...Object.keys(def.hiddenWhileIn),
        ...def.tableHidden,
        ...def.walkHidden,
      ]);
      for (const name of names) {
        const node = root.getObjectByName(nodeName(name));
        if (!node) continue;
        const tableHidden = def.tableHidden.includes(name);
        if (tableHidden) node.visible = false;
        this.visibilityNodes.push({
          node,
          region: def.revealedWith[name],
          hiddenWhileIn: def.hiddenWhileIn[name],
          tableHidden,
          walkHidden: def.walkHidden.includes(name),
        });
      }
    }
    board.portalMask = this.mask;
    board.setTerrainVisible(false);
  }

  get manifest(): WorldPackManifest {
    return this.pack.manifest;
  }

  get modelFiles() {
    return this.pack.modelFiles;
  }

  /** Aldric welcomes the party before selection. A saved choice still takes precedence. */
  showsGameMaster(gameMasterId: string | null | undefined): boolean {
    const gm = this.pack.manifest.hall.gameMaster;
    const shown = !!gm?.stands.includes(gameMasterId ?? 'aldric');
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
    this.glass.root.visible = !walking;
    for (const copy of this.copies.values()) copy.stencilWrite = !walking;
    this.board.portalMask = walking ? undefined : this.mask;
    if (this.lastView) this.sync(this.lastView, this.lastFocus);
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
    const previous = this.lastView?.location.map;
    const map = view.location.map;
    const floorChanged = !previous || !sameProjectedFloor(previous, map);
    this.lastView = view;
    this.lastFocus = focusEntityId;
    if (floorChanged) {
      this.known.clear();
      for (const region of map.regions) this.known.add(region.id);
    }
    const focusRegion = this.focusRegion(view, focusEntityId);
    const sceneId =
      this.sceneOf(focusRegion) ?? this.activeScene ?? this.scenes.keys().next().value;
    const sceneChanged = sceneId !== this.activeScene;
    if (sceneChanged) {
      this.activeScene = sceneId;
      for (const [id, { root }] of this.scenes) root.visible = id === sceneId;
    }
    if (floorChanged || sceneChanged) {
      const active = sceneId ? this.scenes.get(sceneId) : undefined;
      if (active) this.fitTo(active.def, view);
      this.board.setWalkFixtures(active ? mapFixtures(active.def, this.known) : []);
    }
    for (const part of this.visibilityNodes) {
      part.node.visible =
        (!part.region || this.known.has(part.region)) &&
        (this.walking
          ? !part.walkHidden
          : !part.tableHidden && (!focusRegion || !part.hiddenWhileIn?.includes(focusRegion)));
    }
    for (const [id, leaves] of this.doors) {
      const object = view.objects.find((o) => o.id === id);
      this.board.setPackObject(id, true);
      for (const door of leaves) {
        door.pivot.visible = !!object;
        door.target = object?.state === 'open' || object?.state === 'broken' ? door.open : 0;
      }
    }
  }

  update(dt: number): void {
    if (this.glass.root.visible) this.glass.update(dt);
    for (const leaves of this.doors.values())
      for (const door of leaves) {
        const step = Math.min(1, dt * 3.5);
        door.current += (door.target - door.current) * step;
        door.pivot.rotation[door.axis] = door.current;
      }
    this.stencilBranch(this.board.root);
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
      // Visit a newly visible seat before its first draw. Its materials
      // may have changed while the hall provided the figure.
      if (!root.visible) continue;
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
   * stencilled copies. Check dynamic pieces every frame, including replacements
   * that keep the same child count. Skip only the prepared model subtrees.
   */
  private stencilBranch(object: Object3D): void {
    if (this.preparedScenes.has(object)) return;
    const drawable = object as Mesh;
    const material = drawable.material;
    if (Array.isArray(material)) {
      if (!material.every((m) => this.stencilled.has(m)))
        drawable.material = material.map((m) => this.stencilledCopy(m));
    } else if (material && !this.stencilled.has(material)) {
      drawable.material = this.stencilledCopy(material);
    }
    for (const child of object.children) this.stencilBranch(child);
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
    // A retired presentation no longer owns the board. In particular
    // it must never clear a newer world's portal or fit.
    if (this.disposed) return;
    this.disposed = true;
    this.board.setWalkFixtures([]);
    this.glass.dispose();
    this.mask.geometry.dispose();
    this.mask.traverse((mesh) => {
      if (mesh instanceof Mesh && mesh.material instanceof ShaderMaterial) mesh.material.dispose();
    });
    this.visibilityNodes.length = 0;
    this.known.clear();
    for (const { root } of this.scenes.values()) root.removeFromParent();
    this.board.portalMask = undefined;
    for (const id of this.doors.keys()) this.board.setPackObject(id, false);
    const originals = new Map([...this.copies, ...this.outsideCopies].map(([a, b]) => [b, a]));
    for (const root of [this.board.root, ...this.outside])
      root.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.material)
          mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map((m) => originals.get(m) ?? m)
            : (originals.get(mesh.material) ?? mesh.material);
      });
    for (const m of originals.keys()) m.dispose();
    this.hall.removeFromParent();
    this.pack.dispose?.();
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
    const mine = view.you.characterIds;
    const requested = focusEntityId ?? mine[0];
    const focus =
      (requested && mine.includes(requested)
        ? view.creatures.find((creature) => creature.entityId === requested)
        : undefined) ?? view.creatures.find((creature) => mine.includes(creature.entityId));
    if (!focus) return undefined;
    const col = Math.floor((focus.position.x * METERS_PER_UNIT) / METERS_PER_CELL);
    const row = Math.floor((focus.position.z * METERS_PER_UNIT) / METERS_PER_CELL);
    const key = view.location.map.rows[row]?.[col - (view.location.map.minCol ?? 0)];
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
    if (!Number.isFinite(minC)) {
      this.board.setFitArea(undefined);
      return;
    }
    const span = def.span ?? this.pack.manifest.hall.portal.span;
    const center = new Vector3(
      ((map.minCol ?? 0) + (minC + maxC) / 2) * METERS_PER_CELL,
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
