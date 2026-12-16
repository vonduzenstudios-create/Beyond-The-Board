import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { worldFileHandler } from '../src/world-files';

/**
 * World packs (ADR 0034) are served from the private content root's worlds directory: only a
 * pack's manifest and GLB files, to allowed browser origins, with the private network preflight
 * answered so a page served over HTTPS can load them from this loopback server.
 */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function serve(worldsRoot: string | undefined): Promise<string> {
  const handler = worldFileHandler(worldsRoot, (origin) => origin === 'https://allowed.example');
  const server: Server = createServer((request, response) => {
    if (!handler(request, response)) response.writeHead(426).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function worlds(): string {
  const root = mkdtempSync(join(tmpdir(), 'btb-worlds-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'inn', 'pack'), { recursive: true });
  writeFileSync(join(root, 'inn', 'pack', 'world.json'), '{"version":1}');
  writeFileSync(join(root, 'inn', 'pack', 'hall.glb'), Buffer.from([1, 2, 3]));
  writeFileSync(join(root, 'inn', 'notes.txt'), 'private notes');
  return root;
}

describe('world pack files (ADR 0034)', () => {
  it("serves a pack's manifest and GLB files with CORS for an allowed origin", async () => {
    const base = await serve(worlds());
    const manifest = await fetch(`${base}/world/inn/world.json`, {
      headers: { origin: 'https://allowed.example' },
    });
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('access-control-allow-origin')).toBe('https://allowed.example');
    expect(await manifest.json()).toEqual({ version: 1 });
    const glb = await fetch(`${base}/world/inn/hall.glb`);
    expect(glb.status).toBe(200);
    expect(glb.headers.get('content-type')).toBe('model/gltf-binary');
    expect([...new Uint8Array(await glb.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it('answers the private network preflight', async () => {
    const base = await serve(worlds());
    const response = await fetch(`${base}/world/inn/world.json`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://allowed.example',
        'access-control-request-private-network': 'true',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-private-network')).toBe('true');
  });

  it('refuses other origins, other files, traversal and missing packs', async () => {
    const base = await serve(worlds());
    const status = async (path: string, origin?: string) =>
      (await fetch(`${base}${path}`, origin ? { headers: { origin } } : {})).status;
    expect(await status('/world/inn/world.json', 'https://evil.example')).toBe(403);
    expect(await status('/world/inn/notes.txt')).toBe(426);
    expect(await status('/world/inn/../inn/notes.txt')).toBe(426);
    expect(await status('/world/inn/%2e%2e/notes.txt')).toBe(426);
    expect(await status('/world/other/world.json')).toBe(404);
    expect(await status('/world/inn/below.glb')).toBe(404);
  });

  it('has nothing to serve without a private content root', async () => {
    const base = await serve(undefined);
    expect((await fetch(`${base}/world/inn/world.json`)).status).toBe(404);
  });
});
