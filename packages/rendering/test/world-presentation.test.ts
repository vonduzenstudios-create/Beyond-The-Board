import { WorldPackManifestSchema } from '@btb/content';
import { METERS_PER_CELL } from '@btb/core';
import type { PlayerView } from '@btb/protocol';
import {
  AlwaysDepth,
  EqualStencilFunc,
  type ShaderMaterial,
  BoxGeometry,
  BufferGeometry,
  Material,
  InstancedMesh,
  Texture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Raycaster,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BoardView } from '../src/board/board-view';
import { createSharedMaterials } from '../src/materials';
import { TabletopScene } from '../src/tabletop-scene';
import { WorldModelResources, loadWorldAssets } from '../src/world/world-pack-loader';
import { WorldPresentation } from '../src/world/world-presentation';

/**
 * A world pack (ADR 0034) only presents what the view says: the scene where your character
 * stands, pieces of revealed regions only, doors open only when the session says so. Neutral
 * fixture: a two-room house ("hall" and "vault", the vault secret) on one map.
 */
const mesh = (name: string): Mesh => {
  const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  m.name = name;
  return m;
};
const group = (...names: string[]): Group => {
  const g = new Group();
  for (const name of names) g.add(mesh(name));
  return g;
};

const manifest = WorldPackManifestSchema.parse({
  version: 1,
  locationId: 'house',
  hall: {
    file: 'hall.glb',
    hiddenNodes: ['Felt'],
    gameMaster: { node: 'GM', stands: ['aldric'], seat: [0, 0, -2] },
    portal: { center: [0, 0.8, 0], apothem: 1, depth: 0.4 },
    arrival: { eye: [0, 1.6, 5], target: [0, 1, 0] },
    seat: { eye: [0, 1.6, 2], target: [0, 0.9, 0] },
  },
  scenes: [
    { id: 'upstairs', file: 'up.glb', offset: [1, 2], regions: ['hall'], tableHidden: ['Roof'] },
    {
      id: 'downstairs',
      file: 'down.glb',
      offset: [0, 0],
      regions: ['cellar', 'vault'],
      walkFixtures: [{ region: 'vault', center: [1, 2], halfSize: [0.4, 0.8] }],
      revealedWith: { 'V wall': 'vault', 'C ceiling': 'cellar' },
      tableHidden: ['C ceiling'],
      walkHidden: ['C floor'],
      hiddenWhileIn: { 'V wall': ['hall'] },
    },
  ],
  objects: {
    'front-door': {
      scene: 'upstairs',
      nodes: ['Door'],
      pivot: [1, 0, 0],
      axis: 'y',
      openAngle: 1.5,
    },
  },
});

function view(opts: {
  row: number;
  vaultKnown?: boolean;
  door?: 'open' | 'closed' | 'broken';
  allyRow?: number;
}): PlayerView {
  const regions = [
    { key: 'H', id: 'hall', name: 'Hall' },
    { key: 'C', id: 'cellar', name: 'Cellar' },
    ...(opts.vaultKnown ? [{ key: 'V', id: 'vault', name: 'Vault' }] : []),
  ];
  return {
    location: {
      id: 'house',
      name: 'House',
      map: {
        width: 4,
        height: 3,
        rows: ['HHHH', 'CCCC', opts.vaultKnown ? 'VVVV' : '####'],
        regions,
        walls: [],
      },
    },
    you: { playerId: 'p1', characterIds: ['hero'] },
    creatures: [
      // Another player's character, listed first as the projection sorts by id.
      ...(opts.allyRow === undefined
        ? []
        : [
            {
              entityId: 'ally',
              name: 'Ally',
              faction: 'party',
              size: 'medium',
              position: { x: 60, y: 0, z: opts.allyRow * 120 * 5 + 60 },
              controlledBy: 'p2',
              effects: [],
            },
          ]),
      {
        entityId: 'hero',
        name: 'Hero',
        faction: 'party',
        size: 'medium',
        position: { x: 60, y: 0, z: opts.row * 120 * 5 + 60 },
        controlledBy: 'p1',
        effects: [],
      },
    ],
    objects: [
      {
        id: 'front-door',
        name: 'Door',
        description: '',
        state: opts.door ?? 'closed',
        cells: [{ col: 0, row: 0 }],
        kind: 'door',
      },
    ],
  } as unknown as PlayerView;
}

function setup() {
  const board = new BoardView(createSharedMaterials());
  const scenes = new Map([
    ['upstairs', group('Roof', 'Door', 'Floor')],
    // GLTFLoader names nodes with underscores for spaces, as a loaded pack would.
    ['downstairs', group('C_floor', 'V_wall', 'C_ceiling')],
  ]);
  const hall = group('Felt', 'GM', 'Shell');
  const world = new WorldPresentation({ manifest, hall, scenes }, board);
  return { board, world, scenes, hall };
}

describe('world pack presentation (ADR 0034)', () => {
  it('reuses only this pack’s nodes while following mode, focus and discovery on each sync (#646)', () => {
    const { world, scenes, board } = setup();
    const other = setup();
    const below = scenes.get('downstairs')!;
    const wall = below.getObjectByName('V_wall')!;
    const ceiling = below.getObjectByName('C_ceiling')!;
    const floor = below.getObjectByName('C_floor')!;
    const hinge = scenes.get('upstairs')!.getObjectByName('door:front-door')!;
    const otherWall = other.scenes.get('downstairs')!.getObjectByName('V_wall')!;
    const searches = [...scenes.values()].map((root) => vi.spyOn(root, 'getObjectByName'));
    const hidden = { ...view({ row: 1 }), seq: 42 },
      revealed = { ...view({ row: 1, vaultKnown: true }), seq: 42 };
    other.world.sync(hidden);
    world.sync(hidden);
    expect(floor.visible).toBe(true);
    world.setWalking(true);
    for (let frame = 0; frame < 5; frame++) world.sync(hidden);
    expect(wall.visible).toBe(false);
    expect(ceiling.visible).toBe(true);
    expect(floor.visible).toBe(false);
    world.sync(revealed);
    expect(board.walkFixtures).toHaveLength(1);
    expect(wall.visible).toBe(true);
    expect(otherWall.visible).toBe(false);
    world.setWalking(false);
    expect(ceiling.visible).toBe(false);
    expect(floor.visible).toBe(true);
    world.sync({ ...view({ row: 0, vaultKnown: true, door: 'open' }), seq: 42 });
    world.update(1);
    expect(hinge.rotation.y).toBeCloseTo(1.5);
    expect(wall.visible).toBe(false);
    world.sync(revealed);
    world.update(1);
    expect(hinge.rotation.y).toBe(0);
    expect(wall.visible).toBe(true);
    world.sync(hidden);
    expect(wall.visible).toBe(false);
    expect(board.walkFixtures).toEqual([]);
    for (const search of searches) expect(search).not.toHaveBeenCalled();
    world.dispose();
    other.world.sync(revealed);
    expect(otherWall.visible).toBe(true);
    other.world.dispose();
  });
  it('fits newly disclosed and revoked floor on the same scene without resetting the player’s controls (#676)', () => {
    const { world, scenes, board } = setup();
    const hidden = { ...view({ row: 1 }), seq: 42 };
    const shown = { ...view({ row: 1, vaultKnown: true }), seq: 42 };
    const wall = scenes.get('downstairs')!.getObjectByName('V_wall')!;
    const fit = vi.spyOn(board, 'setFitArea');
    const fixtures = vi.spyOn(board, 'setWalkFixtures');
    world.sync(hidden);
    board.setTransform({ offsetX: 0.12, offsetZ: -0.07, zoom: 1.6, yaw: 0.8 });
    const transform = board.getTransform();
    expect(board.mapFrame.position.z).toBeCloseTo(-1.5 * METERS_PER_CELL);
    world.setWalking(true);
    for (let frame = 0; frame < 6; frame++) world.sync(hidden, 'hero');
    const opened = structuredClone(hidden);
    opened.objects[0]!.state = 'open';
    opened.location.map.walls = ['0,1:e'];
    world.sync(opened);
    expect(fit).toHaveBeenCalledOnce();
    expect(fixtures).toHaveBeenCalledOnce();
    world.sync(shown);
    expect(world.activeSceneId).toBe('downstairs');
    expect(board.mapFrame.position.z).toBeCloseTo(-2 * METERS_PER_CELL);
    expect(wall.visible).toBe(true);
    expect(board.walkFixtures).toHaveLength(1);
    world.setWalking(false);
    world.sync(structuredClone(shown));
    expect(fit).toHaveBeenCalledTimes(2);
    expect(fixtures).toHaveBeenCalledTimes(2);
    world.sync(hidden);
    expect(fit).toHaveBeenCalledTimes(3);
    expect(board.mapFrame.position.z).toBeCloseTo(-1.5 * METERS_PER_CELL);
    expect(wall.visible).toBe(false);
    expect(board.walkFixtures).toEqual([]);
    expect(board.getTransform()).toEqual(transform);
    world.dispose();
  });

  it('shows the scene where your character stands and fits the board to the portal', () => {
    const { world, scenes, board } = setup();
    world.sync(view({ row: 0 }));
    expect(scenes.get('upstairs')!.visible).toBe(true);
    expect(scenes.get('downstairs')!.visible).toBe(false);
    expect(scenes.get('upstairs')!.position.toArray()).toEqual([1, 0, 2]);
    expect(board.mapFrame.children).toContain(scenes.get('upstairs'));
    world.sync(view({ row: 1 }));
    expect(scenes.get('upstairs')!.visible).toBe(false);
    expect(scenes.get('downstairs')!.visible).toBe(true);
  });

  it("follows your character, never another player's", () => {
    const { world, scenes } = setup();
    world.sync(view({ row: 1, allyRow: 0 }), 'ally');
    expect(scenes.get('downstairs')!.visible).toBe(true);
    expect(scenes.get('upstairs')!.visible).toBe(false);
  });

  it('draws pieces of a secret region only once it is revealed', () => {
    const { world, scenes, board } = setup();
    const wall = scenes.get('downstairs')!.getObjectByName('V_wall')!;
    world.sync(view({ row: 1 }));
    expect(wall.visible).toBe(false);
    expect(board.walkFixtures).toEqual([]);
    world.setWalking(true);
    expect(wall.visible).toBe(false);
    world.setWalking(false);
    world.sync(view({ row: 1, vaultKnown: true }));
    expect(board.walkFixtures).toMatchObject([{ x: 1, z: 2, halfX: 0.4, halfZ: 0.8 }]);
    expect(wall.visible).toBe(true);
  });

  it("keeps a revealed room's ceiling off at the table and shows it when walking", () => {
    const { world, scenes } = setup();
    const ceiling = scenes.get('downstairs')!.getObjectByName('C_ceiling')!;
    world.sync(view({ row: 1 }));
    expect(ceiling.visible).toBe(false);
    world.setWalking(true);
    world.sync(view({ row: 1 }));
    expect(ceiling.visible).toBe(true);
    world.setWalking(false);
    world.sync(view({ row: 1 }));
    expect(ceiling.visible).toBe(false);
  });

  it('keeps a visible combat grid and the same acknowledged door across both views', () => {
    const { world, scenes, board } = setup();
    const current = view({ row: 0, door: 'open' });
    board.setMap(current.location.map);
    board.setGridVisible(true);
    world.sync(current);
    const door = scenes.get('upstairs')!.getObjectByName('door:front-door')!;
    for (const walking of [true, false, true]) {
      world.setWalking(walking);
      world.update(1);
      expect(board.gridShown).toBe(true);
      expect(door.rotation.y).toBeCloseTo(1.5, 5);
    }
    world.sync({ ...current, objects: [] });
    expect(door.visible).toBe(false);
  });

  it('opens a door only when the view says it is open, around its hinge', () => {
    const { world, scenes } = setup();
    const door = scenes.get('upstairs')!.getObjectByName('door:front-door')!;
    world.sync(view({ row: 0 }));
    world.update(1);
    expect(door.rotation.y).toBe(0);
    world.sync({ ...view({ row: 0 }), objects: [] });
    expect(door.visible).toBe(false);
    world.sync(view({ row: 0, door: 'broken' }));
    world.update(1);
    expect(door.visible).toBe(true);
    expect(door.rotation.y).toBe(1.5);
    world.sync(view({ row: 0, door: 'open' }));
    for (let i = 0; i < 30; i += 1) world.update(0.1);
    expect(door.rotation.y).toBeCloseTo(1.5, 2);
    expect(door.position.toArray()).toEqual([1, 0, 0]);
    world.sync(view({ row: 0, door: 'closed' }));
    for (let i = 0; i < 30; i += 1) world.update(0.1);
    expect(door.rotation.y).toBeCloseTo(0, 2);
  });

  it("hides the pack's hidden and table-hidden nodes, and shows its GM only for its GMs", () => {
    const { world, scenes, hall } = setup();
    expect(hall.getObjectByName('Felt')!.visible).toBe(false);
    expect(scenes.get('upstairs')!.getObjectByName('Roof')!.visible).toBe(false);
    expect(world.showsGameMaster(null)).toBe(true);
    expect(hall.getObjectByName('GM')!.visible).toBe(true);
    expect(world.showsGameMaster('aldric')).toBe(true);
    expect(hall.getObjectByName('GM')!.visible).toBe(true);
    expect(world.showsGameMaster('morvane')).toBe(false);
    expect(hall.getObjectByName('GM')!.visible).toBe(false);
  });

  it('clears hall depth inside the opening before drawing the moving map', () => {
    const { board } = setup();
    const mask = (board.portalMask as Mesh).material as ShaderMaterial;
    expect(mask.depthTest).toBe(true);
    expect(mask.depthWrite).toBe(false);
    expect(mask.depthFunc).not.toBe(AlwaysDepth);
    const reset = ((board.portalMask as Mesh).children[0] as Mesh).material as ShaderMaterial;
    expect(reset.stencilFunc).toBe(EqualStencilFunc);
    expect(reset.depthFunc).toBe(AlwaysDepth);
    expect(reset.fragmentShader).toContain('gl_FragDepth=1.');
  });

  it('draws board pieces only inside the portal, without changing shared materials', () => {
    const { world, scenes } = setup();
    const floor = scenes.get('upstairs')!.getObjectByName('Floor') as Mesh;
    const original = floor.material as MeshBasicMaterial;
    world.update(0.016);
    const drawn = floor.material as MeshBasicMaterial;
    expect(drawn).not.toBe(original);
    expect(drawn.stencilWrite).toBe(true);
    expect(original.stencilWrite).toBe(false);
  });

  it('keeps a nested door in its region and preserves its closed transform', () => {
    const board = new BoardView(createSharedMaterials());
    const root = group('Floor');
    const gate = group('Door');
    gate.name = 'Gate';
    gate.position.set(1, 2, 3);
    gate.rotation.y = 0.8;
    gate.scale.set(2, 1, 3);
    const door = gate.children[0]!;
    door.position.set(1, 0, 2);
    root.add(gate);
    root.position.set(1, 0, 2);
    root.updateMatrixWorld(true);
    const original = door.matrixWorld.clone();
    const def = structuredClone(manifest);
    def.scenes[0]!.revealedWith = { Gate: 'vault' };
    const world = new WorldPresentation(
      { manifest: def, hall: group(), scenes: new Map([['upstairs', root]]) },
      board,
    );
    world.sync(view({ row: 0 }));
    world.update(1);
    expect(gate.visible).toBe(false);
    expect(gate.getObjectByName('Door')).toBe(door);
    root.updateMatrixWorld(true);
    door.matrixWorld.elements.forEach((v, i) => expect(v).toBeCloseTo(original.elements[i]!, 6));
    world.sync(view({ row: 0, vaultKnown: true, door: 'open' }));
    world.update(1);
    expect(gate.visible).toBe(true);
    expect(gate.getObjectByName('door:front-door')!.rotation.y).toBe(1.5);
    world.setWalking(true);
    world.sync(view({ row: 0 }));
    expect(gate.visible).toBe(false);
  });

  it('clips picking at the octagon and restores shared overlays when detached', () => {
    const { board, world } = setup();
    const overlay = mesh('marker');
    const original = overlay.material;
    board.mapFrame.add(overlay);
    world.hall.updateMatrixWorld(true);
    world.update(0.1);
    const ray = new Raycaster(new Vector3(3, 3, 3), new Vector3(0, -1, 0));
    expect(board.pick(ray)).toBeNull();
    expect(ray.intersectObject(board.portalMask!)).toHaveLength(0);
    ray.ray.origin.set(0.1, 3, 0.1);
    expect(ray.intersectObject(board.portalMask!).length).toBeGreaterThan(0);
    world.setWalking(true);
    expect(board.portalMask).toBeUndefined();
    world.setWalking(false);
    expect(overlay.material).not.toBe(original);
    world.dispose();
    expect(overlay.material).toBe(original);
    expect(board.portalMask).toBeUndefined();
  });

  it('rechecks borrowed scene groups when a material changes in place (#783)', () => {
    const { world, board, scenes } = setup();
    const floor = scenes.get('upstairs')!.getObjectByName('Floor') as Mesh;
    world.update(0.016);
    const replacement = new MeshBasicMaterial();
    floor.material = [replacement, replacement];
    world.update(0.016);
    const copies = floor.material;
    expect(copies[0]).toBe(copies[1]);
    expect(copies[0]?.stencilWrite).toBe(true);
    expect(replacement.stencilWrite).toBe(false);
    world.dispose();
    board.dispose();
    replacement.dispose();
  });

  it('masks a board piece replaced by another of the same size', () => {
    const { world, board } = setup();
    const piece = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    board.mapFrame.add(piece);
    world.update(0.016);
    expect(piece.material.stencilWrite).toBe(true);
    // A rebuild: one piece out, one in, the same count of objects on the board.
    piece.removeFromParent();
    const replacement = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    board.mapFrame.add(replacement);
    world.update(0.016);
    expect(replacement.material.stencilWrite).toBe(true);
  });
});

describe('loaded world models (#766)', () => {
  it('counts each parsed input in this pack only, including additional scene parts', async () => {
    // Minimal self-contained glTF. Exercise the actual parser without
    // reading the published pack or fetching external buffers.
    const model = JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{}],
    });
    const sizes: number[] = [];
    const fetcher: typeof fetch = () => {
      const body = model + ' '.repeat(sizes.length);
      sizes.push(body.length);
      return Promise.resolve(new Response(body));
    };
    const load = (extra: string[]) =>
      loadWorldAssets(
        {
          ...manifest,
          scenes: manifest.scenes.map((s, i) => (i ? s : { ...s, additionalFiles: extra })),
        },
        (name) => name,
        fetcher,
      );
    const first = await load(['left.glb', 'right.glb']);
    expect(sizes).toHaveLength(5);
    expect(first.modelFiles).toEqual({ count: 5, bytes: sizes.reduce((sum, n) => sum + n, 0) });
    const board = new BoardView(createSharedMaterials());
    const world = new WorldPresentation(first, board);
    expect(world.modelFiles).toBe(first.modelFiles);
    world.dispose();
    board.dispose();
    const next = await load([]);
    expect(sizes).toHaveLength(8);
    expect(next.modelFiles).toEqual({
      count: 3,
      bytes: sizes.slice(5).reduce((sum, n) => sum + n, 0),
    });
    expect(first.modelFiles?.count).toBe(5);
    await expect(
      loadWorldAssets(
        manifest,
        (name) => name,
        () => Promise.resolve(new Response(null, { status: 404 })),
      ),
    ).rejects.toThrow('World asset unavailable');
  });
});

describe('world model ownership (#767)', () => {
  // A zero-filled position accessor with no external buffer.
  const model = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, type: 'VEC3', count: 3, min: [0, 0, 0], max: [0, 0, 0] }],
  });
  it('releases model parts parsed before and after another file fails (#779)', async () => {
    let fail!: (value: Response) => void;
    let finish!: (value: Response) => void;
    const unavailable = new Promise<Response>((resolve) => {
      fail = resolve;
    });
    const late = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const added = vi.spyOn(WorldModelResources.prototype, 'add');
    const geometry = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const material = vi.spyOn(Material.prototype, 'dispose');
    const checkReleased = (count: number) => {
      expect(geometry).toHaveBeenCalledTimes(count);
      expect(material).toHaveBeenCalledTimes(count);
      for (let i = 0; i < count; i++) {
        const root = added.mock.calls[i]![0];
        const part = root.getObjectByProperty('isMesh', true) as Mesh;
        expect(geometry.mock.contexts[i]).toBe(part.geometry);
        expect(material.mock.contexts[i]).toBe(part.material);
      }
    };
    try {
      const result = loadWorldAssets(
        manifest,
        (name) => name,
        (url) => {
          if (url === 'up.glb') return unavailable;
          if (url === 'down.glb') return late;
          return Promise.resolve(new Response(model));
        },
      );
      await vi.waitFor(() => expect(added).toHaveBeenCalledTimes(1));
      checkReleased(0);
      fail(new Response(null, { status: 404 }));
      await expect(result).rejects.toThrow('World asset unavailable');
      checkReleased(1);
      finish(new Response(model));
      await vi.waitFor(() => expect(added).toHaveBeenCalledTimes(2));
      checkReleased(2);
    } finally {
      added.mockRestore();
      geometry.mockRestore();
      material.mockRestore();
    }
  });

  it('prepares both imported floors once and still picks up a new board piece (#783)', async () => {
    const pack = await loadWorldAssets(
      manifest,
      (name) => name,
      () => Promise.resolve(new Response(model)),
    );
    const board = new BoardView(createSharedMaterials());
    const floors = [...pack.scenes.values()].map((root) => {
      const mesh = root.getObjectByProperty('isMesh', true) as Mesh;
      let material = mesh.material;
      const original = material;
      let reads = 0;
      Object.defineProperty(mesh, 'material', {
        configurable: true,
        get() {
          reads++;
          return material;
        },
        set(value: Mesh['material']) {
          material = value;
        },
      });
      return {
        root,
        original,
        reads: () => reads,
        current: () => {
          if (Array.isArray(material)) throw Error('Expected one material');
          return material;
        },
      };
    });
    const world = new WorldPresentation(pack, board);
    world.sync(view({ row: 0 }));
    world.update(0.016);
    expect(floors.map((f) => f.root.visible)).toEqual([true, false]);
    const initial = floors.map((f) => f.reads());
    const copies = floors.map((f) => f.current());
    for (const floor of floors) {
      expect(floor.reads()).toBeGreaterThan(0);
      expect(floor.current()).not.toBe(floor.original);
      expect(floor.current().stencilWrite).toBe(true);
    }
    const piece = mesh('Marker');
    const original = piece.material;
    board.mapFrame.add(piece);
    world.setWalking(true);
    world.sync(view({ row: 1, vaultKnown: true }));
    for (let i = 0; i < 10; i++) world.update(0.016);
    expect(floors.map((f) => f.root.visible)).toEqual([false, true]);
    expect(copies.every((m) => !m.stencilWrite)).toBe(true);
    expect(piece.material).not.toBe(original);
    expect(piece.material).toMatchObject({ stencilWrite: false });
    world.setWalking(false);
    world.update(0.016);
    expect(piece.material).toMatchObject({ stencilWrite: true });
    expect(copies.every((m) => m.stencilWrite)).toBe(true);
    expect(floors.map((f) => f.reads())).toEqual(initial);
    world.dispose();
    expect(piece.material).toBe(original);
    piece.removeFromParent();
    piece.geometry.dispose();
    if (!Array.isArray(original)) original.dispose();
    board.dispose();
  });

  it('releases imported meshes on replacement and shutdown, keeping board and seat resources separate', async () => {
    // The dormant perf panel needs a canvas at construction only.
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
    const materials = createSharedMaterials();
    const shared = vi.spyOn(materials.lit, 'dispose');
    try {
      const scene = new TabletopScene(materials);
      const piece = new Mesh(new BoxGeometry(), materials.lit);
      const pieceDisposed = vi.spyOn(piece.geometry, 'dispose');
      scene.board.mapFrame.add(piece);
      async function install() {
        const pack = await loadWorldAssets(
          manifest,
          (name) => name,
          () => Promise.resolve(new Response(model)),
        );
        const roots = [pack.hall, ...pack.scenes.values()];
        const meshes = roots.map((root) => root.getObjectByProperty('isMesh', true) as Mesh);
        const original = meshes.map((m) => m.material);
        const released = meshes.flatMap((m) => {
          if (Array.isArray(m.material)) throw Error('Expected one material per fixture mesh');
          return [vi.spyOn(m.geometry, 'dispose'), vi.spyOn(m.material, 'dispose')];
        });
        const world = new WorldPresentation(pack, scene.board);
        scene.useWorld(world);
        world.sync(view({ row: 0 }));
        scene.update(0.016);
        expect(roots[2]!.visible).toBe(false);
        expect(piece.material).not.toBe(materials.lit);
        expect(meshes[0]!.material).toBe(original[0]);
        const copies = meshes.slice(1).map((m, i) => {
          expect(m.material).not.toBe(original[i + 1]);
          if (Array.isArray(m.material)) throw Error('Expected one stencil material');
          return vi.spyOn(m.material, 'dispose');
        });
        return (count: number) => {
          for (const spy of [...released, ...copies]) expect(spy).toHaveBeenCalledTimes(count);
        };
      }
      const first = await install();
      const previous = scene.worldPresentation!;
      first(0);
      scene.clearWorld();
      first(1);
      expect(piece.material).toBe(materials.lit);
      expect(pieceDisposed).not.toHaveBeenCalled();
      expect(shared).not.toHaveBeenCalled();
      const next = await install();
      const portal = scene.board.portalMask;
      expect(portal).toBeDefined();
      previous.dispose();
      expect(scene.board.portalMask).toBe(portal);
      first(1);
      next(0);
      scene.dispose();
      expect(scene.worldPresentation).toBeUndefined();
      next(1);
      first(1);
      expect(shared).not.toHaveBeenCalled();
      piece.geometry.dispose();
    } finally {
      vi.unstubAllGlobals();
      materials.dispose();
    }
  });

  it('deduplicates shared model resources, including material arrays and texture maps', () => {
    const owned = new WorldModelResources();
    const geo = new BoxGeometry();
    const texture = new Texture();
    const first = new MeshBasicMaterial({ map: texture });
    const second = new MeshBasicMaterial({ alphaMap: texture });
    const mesh = new InstancedMesh(geo, [first, second], 2);
    const released = [mesh, geo, first, second, texture].map((item) => vi.spyOn(item, 'dispose'));
    owned.add(new Group().add(mesh));
    owned.add(new Group().add(new Mesh(geo, second)));
    owned.dispose();
    owned.dispose();
    for (const spy of released) expect(spy).toHaveBeenCalledTimes(1);
  });
});

it('pauses hidden scenery while the board and opening doors keep updating (#770)', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
  const materials = createSharedMaterials();
  try {
    const scene = new TabletopScene(materials);
    const tavern = scene.scene.getObjectByName('tavern')!;
    const lights = tavern.children.filter(
      (light): light is PointLight => light instanceof PointLight,
    );
    const lighting = () => lights.map((light) => light.intensity);
    const initial = lighting();
    const board = vi.spyOn(scene.board, 'update');
    const seat = vi.spyOn(scene.gmSeat, 'update');
    scene.update(0.1);
    const lit = lighting();
    expect(lit).not.toEqual(initial);
    expect(seat).toHaveBeenCalledTimes(1);
    const upstairs = group('Door');
    const world = new WorldPresentation(
      { manifest, hall: group('GM'), scenes: new Map([['upstairs', upstairs]]) },
      scene.board,
    );
    scene.useWorld(world);
    world.sync(view({ row: 0, door: 'closed' }));
    expect(scene.gmSeat.root.visible).toBe(false);
    const seatScan = vi.spyOn(scene.gmSeat.root, 'traverse');
    const glass = vi.spyOn(world.glass, 'update');
    scene.update(0.1);
    expect(glass).toHaveBeenCalledTimes(1);
    world.setWalking(true);
    world.sync(view({ row: 0, door: 'open' }));
    for (let frame = 0; frame < 10; frame++) scene.update(0.1);
    expect(board).toHaveBeenCalledTimes(12);
    expect(upstairs.getObjectByName('door:front-door')!.rotation.y).toBeGreaterThan(1.4);
    expect(glass).toHaveBeenCalledTimes(1);
    expect(seat).toHaveBeenCalledTimes(1);
    expect(seatScan).not.toHaveBeenCalled();
    expect(lighting()).toEqual(lit);
    world.setWalking(false);
    scene.gmSeat.root.visible = true;
    const piece = mesh('new seat piece');
    const original = piece.material;
    scene.gmSeat.root.add(piece);
    scene.update(0.1);
    expect(glass).toHaveBeenCalledTimes(2);
    expect(seat).toHaveBeenCalledTimes(2);
    expect(seatScan).toHaveBeenCalledTimes(1);
    expect(piece.material).not.toBe(original);
    expect(lighting()).toEqual(lit);
    scene.clearWorld();
    expect(piece.material).toBe(original);
    scene.update(0.1);
    expect(lighting()).not.toEqual(lit);
    expect(glass).toHaveBeenCalledTimes(2);
    expect(board).toHaveBeenCalledTimes(14);
    scene.dispose();
  } finally {
    vi.unstubAllGlobals();
    materials.dispose();
  }
});

describe('world pack address', () => {
  it('is served by the game host the client plays on', async () => {
    const { worldPackBase } = await import('../src/world/world-pack-loader');
    expect(worldPackBase('ws://127.0.0.1:8787/play?player=player-1', 'river-inn')).toBe(
      'http://127.0.0.1:8787/world/river-inn',
    );
    expect(worldPackBase('wss://example.org/play', 'inn')).toBe('https://example.org/world/inn');
  });
});
