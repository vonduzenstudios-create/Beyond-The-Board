import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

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
      headers['access-control-allow-methods'] = 'GET';
      if (request.headers['access-control-request-private-network'] === 'true') {
        headers['access-control-allow-private-network'] = 'true';
      }
      response.writeHead(204, headers).end();
      return true;
    }
    const [, locationId = '', file = ''] = match;
    const path = worldsRoot ? join(worldsRoot, locationId, 'pack', file) : undefined;
    if (request.method !== 'GET' || !path || !existsSync(path) || !statSync(path).isFile()) {
      response.writeHead(404, headers).end();
      return true;
    }
    headers['content-type'] = file.endsWith('.json') ? 'application/json' : 'model/gltf-binary';
    headers['content-length'] = String(statSync(path).size);
    headers['cache-control'] = 'no-cache';
    response.writeHead(200, headers);
    createReadStream(path).pipe(response);
    return true;
  };
}
