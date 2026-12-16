import { WorldPackManifestSchema } from '@btb/content';
import type { Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { LoadedWorldPack } from './world-presentation';

/**
 * Fetches a world pack from the game host (ADR 0034): `<base>/world.json`, validated, then its
 * GLB files. Resolves to undefined when the host has no pack for the location (or none at all),
 * so the caller keeps the procedural scene. Rejects on a malformed pack.
 */
export async function loadWorldPack(
  base: string,
  fetcher: typeof fetch = fetch,
): Promise<LoadedWorldPack | undefined> {
  let response: Response;
  try {
    response = await fetcher(`${base}/world.json`);
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  const manifest = WorldPackManifestSchema.parse(await response.json());
  const loader = new GLTFLoader();
  const load = async (file: string): Promise<Group> =>
    (await loader.loadAsync(`${base}/${file}`)).scene;
  const [hall, ...scenes] = await Promise.all([
    load(manifest.hall.file),
    ...manifest.scenes.map((scene) => load(scene.file)),
  ]);
  return {
    manifest,
    hall: hall,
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
