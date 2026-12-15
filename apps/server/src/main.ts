import { randomInt } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadContent } from '@btb/content';
import type { PlayerSetup } from '@btb/session';
import { readContentFolder } from '@btb/tools/content-files';
import { isLoopbackOrigin, PLAY_PATH, RecoveryError, startGameServer } from './server';
import { sessionHolder } from './session-store';

/**
 * CLI: `pnpm game-server [options]`. Hosts one session, recovering it from its directory if it exists.
 *
 *   --port <n>            default 8787 (0 picks a free port)
 *   --hostname <addr>     default 127.0.0.1 (there is no player authentication yet)
 *   --data-dir <path>     default .data/server
 *   --session <id>        default "default"
 *   --adventure <id>      for a new session, default "proving-grounds"
 *   --player <id:chars>   for a new session, repeatable; the first is the host.
 *                         default "player-1:hero"
 *   --allow-origin <url>  browser origin allowed besides loopback, repeatable
 *   --reset               set the session's directory aside and start the scenario afresh
 */
const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '8787' },
    hostname: { type: 'string', default: '127.0.0.1' },
    'data-dir': { type: 'string', default: '.data/server' },
    session: { type: 'string', default: 'default' },
    adventure: { type: 'string', default: 'proving-grounds' },
    player: { type: 'string', multiple: true, default: ['player-1:hero'] },
    'allow-origin': { type: 'string', multiple: true, default: [] },
    'content-dir': { type: 'string' },
    reset: { type: 'boolean', default: false },
  },
});

if (!/^[A-Za-z0-9_-]{1,64}$/.test(values.session)) {
  fail(`Session ids are letters, digits, "-" and "_": "${values.session}"`);
}

const contentRoot =
  values['content-dir'] ?? join(fileURLToPath(new URL('.', import.meta.url)), '../../../content');
const loaded = loadContent(readContentFolder(contentRoot));
if (!loaded.ok) {
  fail(`Invalid content:\n  ${loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n  ')}`);
}

const sessionDir = resolve(values['data-dir'], 'sessions', values.session);
if (values.reset && existsSync(sessionDir)) {
  const holder = sessionHolder(sessionDir);
  if (holder !== undefined)
    fail(`Session "${values.session}" is open in process ${holder}; stop it first.`);
  // Kept, not deleted: a reset is a new playthrough, and the old one may be worth a look.
  const aside = `${sessionDir}.reset-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  renameSync(sessionDir, aside);
  console.info(`Previous session moved to ${aside}`);
}

const players: PlayerSetup[] = values.player.map((spec, index) => {
  const [playerId = '', characters = ''] = spec.split(':');
  return {
    playerId,
    displayName: index === 0 ? 'Host' : playerId,
    isHost: index === 0,
    characterIds: characters.split(',').filter((id) => id.length > 0),
  };
});

const extraOrigins = new Set(values['allow-origin']);
try {
  const server = await startGameServer({
    content: loaded.bundle,
    sessionDir,
    newSession: () => ({
      adventureId: values.adventure,
      sessionId: values.session,
      seed: randomInt(1, 2 ** 31),
      players,
    }),
    port: Number(values.port),
    hostname: values.hostname,
    allowOrigin: (origin) => isLoopbackOrigin(origin) || extraOrigins.has(origin),
  });
  const { created, replayedEntries, tornBytes } = server.opened;
  console.info(
    created
      ? `Created session "${values.session}" in ${sessionDir}`
      : `Recovered session "${values.session}": ${replayedEntries} journal entries replayed` +
          (tornBytes > 0 ? `, ${tornBytes} bytes of an unacknowledged torn entry discarded` : ''),
  );
  console.info(
    `Listening on port ${server.port}: ws://${values.hostname}:${server.port}${PLAY_PATH}?player=<id>`,
  );
  const stop = (): void => {
    void server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  if (error instanceof RecoveryError) fail(error.message);
  throw error;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
