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
  const handler = worldFileHandler(
    worldsRoot,
    (origin) => origin === 'https://allowed.example',
    (token, locationId) =>
      locationId === 'loft' && token === 'upstairs'
        ? {
            location: locationId,
            packId: 'inn',
            regions: new Set(['room']),
            objects: new Set<string>(),
          }
        : locationId === 'inn' && ['guest', 'host'].includes(token)
          ? {
              location: 'inn',
              regions: new Set(token === 'host' ? ['room', 'vault'] : ['room']),
              objects: new Set(token === 'host' ? ['panel'] : []),
            }
          : undefined,
  );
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
  writeFileSync(
    join(root, 'inn', 'pack', 'world.json'),
    JSON.stringify({
      version: 1,
      locationId: 'inn',
      hall: {
        file: 'hall.glb',
        portal: { center: [0, 1, 0], apothem: 1, depth: 0.2 },
        arrival: { eye: [0, 1, 2], target: [0, 0, 0] },
        seat: { eye: [0, 1, 1], target: [0, 0, 0] },
      },
      scenes: [
        {
          id: 'floor',
          regions: ['room', 'vault'],
          file: 'all.glb',
          offset: [0, 0],
          walkFixtures: [
            { region: 'room', center: [1, 2], halfSize: [0.5, 1] },
            { region: 'vault', center: [8, 9], halfSize: [0, 0], radius: 1 },
          ],
          revealedWith: { Secret: 'vault' },
          tableHidden: ['Secret'],
          hiddenWhileIn: { Wall: ['vault'] },
        },
      ],
      objects: {
        panel: { scene: 'floor', nodes: ['Panel'], pivot: [0, 0, 0], axis: 'x', openAngle: 1 },
      },
    }),
  );
  writeFileSync(join(root, 'inn', 'pack', 'hall.glb'), Buffer.from([1, 2, 3]));
  writeFileSync(join(root, 'inn', 'notes.txt'), 'private notes');
  const parts = ['Wall', 'Secret', 'Panel'].map((name, i) => ({
    scene: 'floor',
    nodes: [name],
    file: 'part-' + i + '.glb',
    regions: [],
  }));
  for (const part of parts) writeFileSync(join(root, 'inn', 'pack', part.file), part.nodes[0]!);
  writeFileSync(join(root, 'inn', 'pack', 'delivery.json'), JSON.stringify(parts));
  return root;
}

describe('world pack files (ADR 0034)', () => {
  it("serves a pack's manifest and GLB files with CORS for an allowed origin", async () => {
    const base = await serve(worlds());
    const manifest = await fetch(`${base}/world/inn/world.json`, {
      headers: { authorization: 'Bearer guest', origin: 'https://allowed.example' },
    });
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('access-control-allow-origin')).toBe('https://allowed.example');
    const guest = await manifest.text();
    expect(guest).not.toMatch(/Secret|vault|panel|part-[12]/i);
    expect(guest).toContain('"walkFixtures":[{"region":"room"');
    for (const file of ['world.json', 'hall.glb', 'part-1.glb', 'part-2.glb']) {
      const url = base + '/world/inn/' + file;
      expect((await fetch(url)).status).toBe(404);
      const host = await fetch(url, { headers: { authorization: 'Bearer host' } });
      expect(host.status).toBe(200);
      if (file === 'world.json') {
        const text = await host.text();
        expect(text).toMatch(/Secret/);
        expect(text).toContain('"region":"vault","center":[8,9]');
      }
      if (file.startsWith('part-'))
        expect((await fetch(url, { headers: { authorization: 'Bearer guest' } })).status).toBe(404);
    }
    const glb = await fetch(`${base}/world/inn/hall.glb`, {
      headers: { authorization: 'Bearer guest' },
    });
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

it('uses shared scenery only for the requested authorized region and keeps the board identity', async () => {
  const base = await serve(worlds());
  const request = (path: string, token = 'upstairs') =>
    fetch(base + '/world/' + path, { headers: { authorization: 'Bearer ' + token } });
  const response = await request('loft/world.json');
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({ locationId: 'loft' });
  expect(body).not.toMatch(/Secret|vault|panel|part-[12]/i);
  expect((await request('loft/part-0.glb')).status).toBe(200);
  expect((await request('loft/part-1.glb')).status).toBe(404);
  expect((await request('inn/world.json')).status).toBe(404);
  expect((await request('loft/world.json', 'host')).status).toBe(404);
});
