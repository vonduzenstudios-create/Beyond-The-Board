import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Starts the game server and the client together for server play (ADR 0021):
 *
 *   pnpm play                  free mock GM; no request reaches the Claude API
 *   pnpm play:live             Haiku first; Haiku and Sonnet selectable in the game (paid)
 *   pnpm play --live --gm sonnet
 *
 * Every argument is passed to the game server (see apps/server/src/main.ts). Stop with Ctrl+C.
 */
const serverArgs = process.argv.slice(2).filter((arg) => arg !== '--');
const port = Number(valueOf('--port') ?? 8787);
const url = `http://localhost:5173/?server=ws://127.0.0.1:${port}`;

const children: ChildProcess[] = [];
function run(name: string, args: string[]): void {
  // `shell` so that pnpm resolves on Windows as well; every argument here is a plain flag.
  const child = spawn('pnpm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: true });
  const prefix = (chunk: Buffer, write: (text: string) => void): void => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line) write(`[${name}] ${line}\n`);
  };
  child.stdout?.on('data', (chunk: Buffer) => prefix(chunk, (t) => process.stdout.write(t)));
  child.stderr?.on('data', (chunk: Buffer) => prefix(chunk, (t) => process.stderr.write(t)));
  child.on('exit', (code) => {
    console.info(`[${name}] stopped${code ? ` (exit code ${code})` : ''}`);
    stopAll(code ?? 0);
  });
  children.push(child);
}

let stopping = false;
function stopAll(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill('SIGINT');
  setTimeout(() => process.exit(code), 1500).unref();
}

function valueOf(flag: string): string | undefined {
  const index = serverArgs.indexOf(flag);
  return index >= 0 ? serverArgs[index + 1] : undefined;
}

for (const arg of serverArgs) {
  if (!/^[\w.:/=-]+$/.test(arg)) {
    console.error(`Unsupported characters in argument "${arg}".`);
    process.exit(1);
  }
}

run('server', ['game-server', ...serverArgs]);
run('client', ['dev']);
console.info(`\nOpen ${url} once both have started.\n`);
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
