import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadContent } from '@btb/content';
import type { PlayerSetup } from '@btb/session';
import { privateContentRoot, PUBLIC_CONTENT_ROOT, readAllContent } from '@btb/tools/content-files';
import { AnthropicGmProvider, createAnthropicClient } from './gm/anthropic-provider';
import { realClock } from './gm/clock';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, type AnthropicProfile } from './gm/config';
import { preflight } from './gm/preflight';
import { ServerGm } from './gm/runtime';
import { sampleRequests } from './gm/samples';
import { openSpendStore, spendLedgerPath } from './gm/stores';
import {
  isLoopbackOrigin,
  PLAY_PATH,
  RecoveryError,
  setSessionAside,
  startGameServer,
} from './server';
import { sessionHolder } from './session-store';

/**
 * CLI: `pnpm game-server [options]`. Hosts one session, recovering it from its directory if it
 * exists, with an AI Game Master (ADR 0021).
 *
 *   --port <n>            default 8787 (0 picks a free port)
 *   --hostname <addr>     default 127.0.0.1 (there is no player authentication yet)
 *   --data-dir <path>     default .data/server (sessions, and the spend ledger in spend/)
 *   --session <id>        default "default"
 *   --adventure <id>      for a new session, default "proving-grounds"; the host may pick
 *                         another of the loaded adventures for each new game (R7)
 *   --player <id[:chars]> for a new session, repeatable; the first is the host. Without
 *                         characters, the host plays every party character of the adventure
 *                         that no other player was given. default "player-1"
 *   --content-dir <path>  the public content folder (default content/)
 *   --content-private <path>
 *                         the private content root (ADR 0024 §6; default content-private/
 *                         when it exists). Its adventures play only through this server.
 *   --public-only         ignore any private content root
 *   --allow-origin <url>  browser origin allowed besides loopback, repeatable
 *   --reset               set the session's directory aside and start the scenario afresh
 *   --gm <profile>        GM model profile from the GM config (default: its defaultProfile)
 *   --gm-config <path>    default apps/server/config/gm.json
 *   --live                allow the paid profiles (Haiku, Sonnet). Without it only the free
 *                         mock GM runs and no request reaches the Claude API.
 */
const { values } = parseArgs({
  // `pnpm <script> -- --flag` passes the `--` through; it separates nothing here.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    port: { type: 'string', default: '8787' },
    hostname: { type: 'string', default: '127.0.0.1' },
    'data-dir': { type: 'string', default: '.data/server' },
    session: { type: 'string', default: 'default' },
    adventure: { type: 'string', default: 'proving-grounds' },
    player: { type: 'string', multiple: true, default: ['player-1'] },
    'allow-origin': { type: 'string', multiple: true, default: [] },
    'content-dir': { type: 'string' },
    'content-private': { type: 'string' },
    'public-only': { type: 'boolean', default: false },
    reset: { type: 'boolean', default: false },
    gm: { type: 'string' },
    'gm-config': { type: 'string', default: DEFAULT_GM_CONFIG_PATH },
    live: { type: 'boolean', default: false },
  },
});

if (!/^[A-Za-z0-9_-]{1,64}$/.test(values.session)) {
  fail(`Session ids are letters, digits, "-" and "_": "${values.session}"`);
}

const contentRoot = values['content-dir'] ?? PUBLIC_CONTENT_ROOT;
const privateRoot = privateContentRoot(values['public-only'] ? false : values['content-private']);
const loaded = loadContent(readAllContent(contentRoot, privateRoot));
if (!loaded.ok) {
  fail(`Invalid content:\n  ${loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n  ')}`);
}
const content = loaded.bundle;
if (privateRoot) {
  console.info(
    `Private content root ${privateRoot}: ${loaded.bundle.privateAdventures?.size ?? 0} adventure(s).`,
  );
}
if (!loaded.bundle.adventures.has(values.adventure)) {
  fail(
    `No adventure "${values.adventure}". Loaded: ${[...loaded.bundle.adventures.keys()].join(', ')}`,
  );
}

const gmConfig = loadGmConfig(values['gm-config']);
if (!gmConfig.ok)
  fail(`GM config ${values['gm-config']} is invalid:\n  ${gmConfig.problems.join('\n  ')}`);
const config = gmConfig.config;
const initialProfile = values.gm ?? config.defaultProfile;
if (!Object.hasOwn(config.profiles, initialProfile)) {
  fail(
    `No GM profile "${initialProfile}" in ${values['gm-config']}. ` +
      `Choose one of: ${Object.keys(config.profiles).join(', ')}`,
  );
}

const sessionDir = resolve(values['data-dir'], 'sessions', values.session);
if (values.reset) {
  const holder = sessionHolder(sessionDir);
  if (holder !== undefined)
    fail(`Session "${values.session}" is open in process ${holder}; stop it first.`);
  const aside = setSessionAside(sessionDir, 'reset');
  if (aside) console.info(`Previous session moved to ${aside}`);
}

const spend = openSpendStore(resolve(values['data-dir']));
if (!spend.ok) fail(`Cannot open the spend ledger:\n  ${spend.problems.join('\n  ')}`);
if (spend.store.tornBytes > 0) {
  console.info(`Spend ledger: discarded ${spend.store.tornBytes} bytes of a torn final entry.`);
}

// Paid profiles stay unavailable unless --live is given and the free preflight passes for them.
const unavailable: Record<string, string> = {};
const paidProfiles = Object.entries(config.profiles).flatMap(([id, profile]) =>
  profile.provider === 'anthropic' ? [[id, profile] as const] : [],
);
const client = values.live ? createAnthropicClient() : undefined;
if (!client) {
  for (const [id] of paidProfiles) unavailable[id] = 'the server was started without --live';
} else {
  const samples = await sampleRequests(loaded.bundle);
  for (const [id, profile] of paidProfiles) {
    const provider = new AnthropicGmProvider({ profile, client });
    const result = await preflight(provider, client, samples);
    for (const line of result.lines) {
      console.info(
        `[preflight] ${id} ${line.stage}: ${line.inputTokens} input tokens counted, ` +
          `${line.reservedInputTokens} reserved, reservation USD ${line.maxCostUsd.toFixed(4)}`,
      );
    }
    if (result.ok) console.info(`[preflight] ${id}: ready (${profile.model})`);
    else {
      unavailable[id] = result.problem;
      console.error(`[preflight] ${id} unavailable: ${result.problem}`);
    }
  }
}
if (unavailable[initialProfile]) {
  fail(`GM profile "${initialProfile}" cannot be used: ${unavailable[initialProfile]}.`);
}

const gm = new ServerGm({
  config,
  spend: spend.store,
  unavailable,
  initialProfile,
  clock: realClock,
  log: (line) => console.info(line),
  paidProvider: (_id, profile: AnthropicProfile) => {
    if (!client) throw new Error('Paid GM profiles need --live.');
    return new AnthropicGmProvider({
      profile,
      client,
      log: (line) => console.info(`[gm] ${line}`),
    });
  },
});

const playerSpecs = values.player.map((spec, index) => {
  const [playerId = '', characters = ''] = spec.split(':');
  return {
    playerId,
    displayName: index === 0 ? 'Host' : playerId,
    isHost: index === 0,
    characterIds: characters.split(',').filter((id) => id.length > 0),
  };
});

/** The players for an adventure: a host with no characters given plays the rest of the party. */
function playersFor(adventureId: string): PlayerSetup[] {
  const adventure = content.adventures.get(adventureId)!;
  const given = new Set(playerSpecs.flatMap((player) => player.characterIds));
  const rest = adventure.placements
    .filter((placement) => placement.faction === 'party' && !given.has(placement.entityId))
    .map((placement) => placement.entityId);
  return playerSpecs.map((player) =>
    player.isHost && player.characterIds.length === 0 ? { ...player, characterIds: rest } : player,
  );
}

const extraOrigins = new Set(values['allow-origin']);
try {
  const server = await startGameServer({
    content: loaded.bundle,
    sessionDir,
    newSession: (adventureId = values.adventure) => ({
      adventureId,
      // Unique per playthrough: spend records and recorded GM responses are keyed by it.
      sessionId: `${values.session}-${Date.now().toString(36)}`,
      seed: randomInt(1, 2 ** 31),
      players: playersFor(adventureId),
    }),
    port: Number(values.port),
    hostname: values.hostname,
    allowOrigin: (origin) => isLoopbackOrigin(origin) || extraOrigins.has(origin),
    gm,
  });
  const { created, replayedEntries, tornBytes } = server.opened;
  console.info(
    created
      ? `Created session "${values.session}" in ${sessionDir}`
      : `Recovered session "${values.session}": ${replayedEntries} journal entries replayed` +
          (tornBytes > 0 ? `, ${tornBytes} bytes of an unacknowledged torn entry discarded` : ''),
  );
  const totals = gm.ledger.totals();
  console.info(
    `GM: ${gm.describe()}. Spend so far: USD ${totals.monthUsd.toFixed(4)} this month, ` +
      `${totals.dayUsd.toFixed(4)} today (ledger ${spendLedgerPath(resolve(values['data-dir']))}).`,
  );
  console.info(
    `Listening on port ${server.port}: ws://${values.hostname}:${server.port}${PLAY_PATH}?player=<id>`,
  );
  for (const origin of extraOrigins) {
    console.info(
      `Play from ${origin}: add ?server=ws://127.0.0.1:${server.port} to the game's address.`,
    );
  }
  const stop = (): void => {
    void server.close().then(() => {
      spend.store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  spend.store.close();
  if (error instanceof RecoveryError) fail(error.message);
  throw error;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
