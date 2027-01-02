import { WorldPackManifestSchema } from '@btb/content';
import { Group, InstancedMesh, Line, Mesh, Points, SkinnedMesh, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { LoadedWorldPack } from './world-presentation';

/** Only GLTFLoader's own scene roots belong here. Record the original
 * resources before attaching the board or substituting stencil copies. */
export class WorldModelResources {
  private readonly owned = new Set<{ dispose(): void }>();

  add(root: Group): void {
    root.traverse((node) => {
      if (!(node instanceof Mesh || node instanceof Line || node instanceof Points)) return;
      if (node instanceof InstancedMesh) this.owned.add(node);
      if (node instanceof SkinnedMesh && node.skeleton) this.owned.add(node.skeleton);
      const drawable: Mesh | Line | Points = node;
      this.owned.add(drawable.geometry);
      for (const material of Array.isArray(drawable.material)
        ? drawable.material
        : [drawable.material]) {
        if (this.owned.has(material)) continue;
        this.owned.add(material);
        // glTF materials expose their texture maps as direct properties.
        for (const value of Object.values(material)) {
          if (value instanceof Texture) this.owned.add(value);
        }
      }
    });
  }

  dispose(): void {
    for (const item of this.owned) item.dispose();
    this.owned.clear();
  }
}

/**
 * Fetches a world pack from the game host (ADR 0034): `<base>/world.json`, validated, then its
 * GLB files. Resolves to undefined when the host has no pack for the location (or none at all),
 * so the caller keeps the procedural scene. Rejects on a malformed pack.
 */
export async function loadWorldPack(
  base: string,
  fetcher: typeof fetch = fetch,
  token?: string,
): Promise<LoadedWorldPack | undefined> {
  const headers: Record<string, string> = token ? { Authorization: 'Bearer ' + token } : {};
  let response: Response;
  try {
    response = await fetcher(`${base}/world.json`, { headers, cache: 'no-store' });
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  return loadWorldAssets(await response.json(), (file) => base + '/' + file, fetcher, headers);
}

/** Same schema and parser for the projected host response and a published static pack. */
export async function loadWorldAssets(
  data: unknown,
  urlFor: (file: string) => string,
  fetcher: typeof fetch = fetch,
  headers: Record<string, string> = {},
): Promise<LoadedWorldPack> {
  const manifest = WorldPackManifestSchema.parse(data);
  const loader = new GLTFLoader();
  const resources = new WorldModelResources();
  let abandoned = false;
  // Count parsed inputs for this pack alone. No second read, resource
  // timing dependency or retention of individual asset names or buffers.
  const modelFiles = { count: 0, bytes: 0 };
  const load = async (file: string): Promise<Group> => {
    const asset = await fetcher(urlFor(file), {
      headers,
      ...(headers.Authorization ? { cache: 'no-store' } : {}),
    });
    if (!asset.ok) throw new Error('World asset unavailable');
    const buffer = await asset.arrayBuffer();
    const bytes = buffer.byteLength;
    const { scene } = await loader.parseAsync(buffer, '');
    resources.add(scene);
    // Promise.all rejects immediately, but another file may still finish parsing.
    if (abandoned) resources.dispose();
    modelFiles.count++;
    modelFiles.bytes += bytes;
    return scene;
  };
  const [hall, ...scenes] = await Promise.all([
    load(manifest.hall.file),
    ...manifest.scenes.map(async (scene) =>
      new Group().add(
        ...(await Promise.all([scene.file, ...(scene.additionalFiles ?? [])].map(load))),
      ),
    ),
  ]).catch((error: unknown) => {
    abandoned = true;
    resources.dispose();
    throw error;
  });
  return {
    manifest,
    modelFiles,
    fixedSceneMaterials: true,
    dispose: () => resources.dispose(),
    hall,
    scenes: new Map(manifest.scenes.map((scene, index) => [scene.id, scenes[index]!])),
  };
}

/** Where a game host at a WebSocket address serves a location's world pack. */
export function worldPackBase(serverUrl: string, locationId: string): string {
  const url = new URL(serverUrl);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  url.pathname = `/world/${encodeURIComponent(locationId)}`;
  url.search = '';
  return url.href;
}
