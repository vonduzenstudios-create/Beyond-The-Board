import { spawn, type ChildProcess } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { loadContent } from '@btb/content';
import { SpendLedger } from '@btb/gm';
import { readAllContent } from '@btb/tools/content-files';
import { AnthropicGmProvider, createAnthropicClient } from './gm/anthropic-provider';
import { realClock } from './gm/clock';
import { loadGmConfig } from './gm/config';
import { preflight } from './gm/preflight';
import { ServerGm } from './gm/runtime';
import { sampleRequests } from './gm/samples';
import { openSpendStore, type DurableSpendStore } from './gm/stores';
import { InviteHub, makeInviteKey, playLink, PAGES_ORIGIN } from './invite-hub';
import { playersFor } from './players';
import { startGameServer, type GameServer } from './server';

// Launched by the Windows host window. Standard output is its private pipe, never a log.
const hub = new InviteHub();
const games: GameServer[] = [];
let spend: DurableSpendStore | undefined;
let tunnel: ChildProcess | undefined;
let stopping = false;
const report = (data: Record<string, unknown>) => process.stdout.write(JSON.stringify(data) + '\n');

async function stop(message?: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (message) report({ error: message });
  tunnel?.kill();
  await Promise.allSettled(games.map((g) => g.close()));
  await hub.close();
  spend?.close();
  process.exit(message ? 1 : 0);
}

async function share(exe: string): Promise<string> {
  // Give the tunnel process no Anthropic credentials or other inherited API keys.
  const child = spawn(exe, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + hub.port], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      SystemRoot: process.env['SystemRoot'],
      TEMP: process.env['TEMP'],
      TMP: process.env['TMP'],
      USERPROFILE: process.env['USERPROFILE'],
    },
  });
  tunnel = child;
  child.on('error', () => void stop('Could not start the verified tunnel helper.'));
  child.on('exit', () => void stop('The tunnel stopped. Restart the host to issue fresh links.'));
  const lines = createInterface({ input: child.stderr });
  const timeout = setTimeout(
    () => void stop('Cloudflare did not connect. Check the network and restart.'),
    65000,
  );
  let domain = '';
  try {
    for await (const line of lines) {
      domain = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)\s/.exec(line)?.[1] ?? domain;
      if (domain && line.includes('Registered tunnel connection')) return 'wss://' + domain;
    }
    throw new Error('Tunnel unavailable');
  } finally {
    clearTimeout(timeout);
    lines.close();
    child.stderr.resume();
  }
}

async function run(): Promise<void> {
  const exe = process.argv[2];
  if (!exe || !existsSync(exe)) return stop('The tunnel helper is missing.');
  const root = resolve('content-private');
  const adventureId = 'ratcatcher';
  const loaded = loadContent(readAllContent(resolve('content'), root));
  if (!loaded.ok) return stop('The local content failed validation. Check the game installation.');
  const content = loaded.bundle;
  const adventure = content.adventures.get(adventureId);
  if (
    !adventure ||
    !content.gameMasters.has('aldric') ||
    !existsSync(join(root, 'worlds', 'copper-hen', 'pack', 'delivery.json'))
  )
    return stop('Install the complete Ratcatcher game and its world pack first.');
  const parsed = loadGmConfig(resolve('apps/server/config/gm.json'));
  if (!parsed.ok) return stop('The GM configuration failed validation.');
  const profile = parsed.config.profiles['haiku'];
  if (profile?.provider !== 'anthropic') return stop('The Haiku profile is missing.');
  const config = { ...parsed.config, profiles: { haiku: profile }, defaultProfile: 'haiku' };
  const round = config.limits.round;
  if (
    !round ||
    round.usd <= 0 ||
    !round.models?.includes(profile.model) ||
    !profile.model.toLowerCase().includes('haiku') ||
    Date.parse(round.since) > Date.now()
  )
    return stop('Set an active playtest round budget for Haiku before hosting.');
  const dataDir = resolve('.data/server');
  const opened = openSpendStore(dataDir);
  if (!opened.ok)
    return stop('Cannot open the shared spending record. Close any other game server first.');
  spend = opened.store;
  const ledger = new SpendLedger(spend, config.limits, '', Date.now);
  // One recovery pass before starting any game. A second game must never recover
  // another player's in-flight reservations.
  ledger.recover();
  const remaining = () => Math.max(0, round.usd - ledger.totals().roundUsd);
  if (!remaining()) return stop('The shared playtest budget has been reached.');
  report({ status: 'Checking Haiku access and spending limits...' });
  const client = createAnthropicClient();
  const provider = new AnthropicGmProvider({ profile, client });
  const check = await preflight(provider, client, await sampleRequests(content, 'aldric'));
  if (!check.ok)
    return stop(
      'Haiku preflight failed. Check Anthropic sign-in, model access and connection. No mock fallback.',
    );
  await hub.listen();
  report({ status: 'Connecting the private invite links through Cloudflare...' });
  const address = await share(exe);
  const links: string[] = [];
  for (let i = 0; i < 5; i++) {
    const key = makeInviteKey();
    const gm = new ServerGm({
      config,
      spend,
      clock: realClock,
      initialProfile: 'haiku',
      unavailable: {},
      paidProvider: () => new AnthropicGmProvider({ profile, client }),
      log: () => {},
    });
    const game = await startGameServer({
      content,
      port: 0,
      sessionDir: join(dataDir, 'sessions', 'invited-' + i),
      allowOrigin: (origin) => origin === PAGES_ORIGIN,
      worldsRoot: join(root, 'worlds'),
      gm,
      invitation: { hub, key, adventureId, owner: i === 0 },
      newSession: () => ({
        adventureId,
        sessionId: 'invite-' + randomUUID(),
        seed: randomInt(1, 2 ** 31),
        players: playersFor(adventure, [
          { playerId: 'player-1', displayName: 'Player', isHost: true, characterIds: [] },
        ]),
      }),
    });
    games.push(game);
    links.push(playLink(i === 0 ? 'ws://127.0.0.1:' + hub.port : address, key));
  }
  report({ links, model: profile.label, remaining: remaining(), cap: round.usd });
  setInterval(() => report({ remaining: remaining(), cap: round.usd }), 5000).unref();
}

if (process.stdout.isTTY || process.stdin.isTTY) {
  console.error('Open Start-Haiku-Playtest.cmd instead.');
  process.exit(1);
}
process.stdin.on('data', () => void stop());
process.stdin.on('end', () => void stop());
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
process.on('exit', () => tunnel?.kill());
void run().catch(
  () =>
    void stop(
      'Could not start the playtest. Check Anthropic credentials, game files and saved sessions.',
    ),
);
