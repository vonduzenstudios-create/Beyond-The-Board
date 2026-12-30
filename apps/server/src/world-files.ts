import { WorldPackManifestSchema } from '@btb/content';
import { z } from 'zod';
import { createReadStream, readFileSync, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

interface Access {
  location: string;
  packId?: string;
  regions: ReadonlySet<string>;
  objects: ReadonlySet<string>;
}
// The private exporter partitions independent meshes BEFORE delivery. Legacy
// monolithic files are never eligible, even by direct request.
const Chunks = z.array(
  z.object({
    scene: z.string(),
    file: z.string().regex(/^part-[0-9]+\.glb$/),
    nodes: z.array(z.string()).min(1),
    regions: z.array(z.string()),
  }),
);
function projectPack(dir: string, access: Access) {
  const pack = WorldPackManifestSchema.parse(
    JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8')),
  );
  if (pack.locationId !== (access.packId ?? access.location) || pack.hall.file !== 'hall.glb')
    return;
  const chunks = Chunks.parse(JSON.parse(readFileSync(join(dir, 'delivery.json'), 'utf8')));
  if (new Set(chunks.map((c) => c.file)).size !== chunks.length) return;
  const objects: typeof pack.objects = {};
  const scenes = pack.scenes.flatMap((scene) => {
    const known = (r: string) => access.regions.has(r);
    const regions = scene.regions.filter(known);
    if (!regions.length) return [];
    const registrations = Object.entries(pack.objects).filter(([, o]) => o.scene === scene.id);
    const allowed = chunks.filter(
      (c) =>
        c.scene === scene.id &&
        c.regions.every(known) &&
        c.nodes.every((n) => {
          const gate = scene.revealedWith[n];
          return (
            (!gate || known(gate)) &&
            registrations.every(([id, o]) => !o.nodes.includes(n) || access.objects.has(id))
          );
        }),
    );
    const [first, ...rest] = allowed;
    if (!first) return [];
    const names = new Set(allowed.flatMap((c) => c.nodes));
    const shown = (name: string) => names.has(name);
    for (const [id, o] of registrations)
      if (access.objects.has(id) && o.nodes.every(shown)) objects[id] = o;
    return [
      {
        ...scene,
        regions,
        walkFixtures: scene.walkFixtures?.filter((f) => regions.includes(f.region)),
        file: first.file,
        additionalFiles: rest.map((c) => c.file),
        tableHidden: scene.tableHidden.filter(shown),
        walkHidden: scene.walkHidden.filter(shown),
        revealedWith: Object.fromEntries(
          Object.entries(scene.revealedWith).filter(([n]) => shown(n)),
        ),
        hiddenWhileIn: Object.fromEntries(
          Object.entries(scene.hiddenWhileIn)
            .filter(([n]) => shown(n))
            .map(([n, ids]) => [n, ids.filter(known)]),
        ),
      },
    ];
  });
  return scenes.length ? { ...pack, locationId: access.location, scenes, objects } : undefined;
}

/** World packs are served at /world/<location id>/<file> (ADR 0034). */
export const WORLD_PATH =
  /^\/world\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(world\.json|[a-z0-9][a-z0-9-]*\.glb)$/;

/**
 * Serves world packs from `<private content root>/worlds/<location id>/pack/`: presentation files
 * for the client, no rules or story. Only the manifest and GLB files of a pack are reachable; any
 * other path is a 404. Browser origins are checked like the game socket. A page served over HTTPS
 * may load from this loopback server, so the private network preflight is answered too.
 */
export function worldFileHandler(
  worldsRoot: string | undefined,
  allowOrigin: (origin: string) => boolean,
  authorize: (token: string, locationId: string) => Access | undefined,
): (request: IncomingMessage, response: ServerResponse) => boolean {
  return (request, response) => {
    const url = new URL(request.url ?? '/', 'http://server');
    const match = WORLD_PATH.exec(url.pathname);
    if (!match) return false;
    const origin = request.headers.origin;
    const headers: Record<string, string> = { vary: 'Origin' };
    if (origin !== undefined) {
      if (!allowOrigin(origin)) {
        response.writeHead(403, headers).end();
        return true;
      }
      headers['access-control-allow-origin'] = origin;
    }
    if (request.method === 'OPTIONS') {
      headers['access-control-allow-headers'] = 'Authorization';
      headers['access-control-allow-methods'] = 'GET';
      if (request.headers['access-control-request-private-network'] === 'true') {
        headers['access-control-allow-private-network'] = 'true';
      }
      response.writeHead(204, headers).end();
      return true;
    }
    const [, locationId = '', file = ''] = match;
    headers['cache-control'] = 'private, no-store';
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    const access = token ? authorize(token, locationId) : undefined;
    const dir =
      worldsRoot && access?.location === locationId
        ? join(worldsRoot, access.packId ?? locationId, 'pack')
        : undefined;
    let pack;
    try {
      if (dir && access) pack = projectPack(dir, access);
    } catch {
      /* Missing or invalid private index fails closed. */
    }
    if (!pack || !dir || request.method !== 'GET') {
      response.writeHead(404, headers).end();
      return true;
    }
    if (file === 'world.json') {
      response
        .writeHead(200, { ...headers, 'content-type': 'application/json' })
        .end(JSON.stringify(pack));
      return true;
    }
    const path =
      file === pack.hall.file ||
      pack.scenes.some((s) => s.file === file || s.additionalFiles.includes(file))
        ? join(dir, file)
        : undefined;
    if (request.method !== 'GET' || !path || !existsSync(path) || !statSync(path).isFile()) {
      response.writeHead(404, headers).end();
      return true;
    }
    headers['content-type'] = file.endsWith('.json') ? 'application/json' : 'model/gltf-binary';
    headers['content-length'] = String(statSync(path).size);

    response.writeHead(200, headers);
    createReadStream(path).pipe(response);
    return true;
  };
}
