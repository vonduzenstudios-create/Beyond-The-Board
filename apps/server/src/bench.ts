import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadContent } from '@btb/content';
import {
  ExecutionPathSchema,
  formatReport,
  LIFELIKE,
  MockGmProvider,
  PLAYTEST_SCENARIOS,
  runBenchmark,
  sleep,
  type ExecutionPath,
  type GmProvider,
} from '@btb/gm';
import { readContentFolder } from '@btb/tools/content-files';
import { AnthropicGmProvider, createAnthropicClient } from './gm/anthropic-provider';
import { realClock } from './gm/clock';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, type AnthropicProfile } from './gm/config';
import { estimateRun, formatEstimate, recordRun } from './gm/estimate';
import { openSpendStore } from './gm/stores';

/**
 * The phase 3 GM benchmark (docs/AI_GM_SPEC.md, ADR 0021): the same scripted actions in the
 * playtest scenario for every GM and execution path.
 *
 *   pnpm bench:gm                          mock provider, virtual clock: free, no network
 *   pnpm bench:gm --estimate               what a live run would cost, from the real requests
 *                                          (no network, no credentials)
 *   pnpm bench:gm --profile haiku --live --confirm-spend
 *                                          a paid run: real Claude calls, recorded in the
 *                                          server's durable spend ledger and held to its limits
 *
 *   --profile <id>   GM config profile, repeatable (default: every paid profile for --estimate)
 *   --gm <id>        GM persona, repeatable (default: all five)
 *   --path <A|B|C>   execution path, repeatable (default: A, B and C)
 *   --out <file>     write the full results as JSON
 *   --data-dir <dir> where the spend ledger is (default .data/server, shared with the server)
 */
const { values } = parseArgs({
  // `pnpm <script> -- --flag` passes the `--` through; it separates nothing here.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    profile: { type: 'string', multiple: true, default: [] },
    gm: { type: 'string', multiple: true, default: [] },
    path: { type: 'string', multiple: true, default: [] },
    out: { type: 'string' },
    estimate: { type: 'boolean', default: false },
    live: { type: 'boolean', default: false },
    'confirm-spend': { type: 'boolean', default: false },
    'data-dir': { type: 'string', default: '.data/server' },
    'gm-config': { type: 'string', default: DEFAULT_GM_CONFIG_PATH },
  },
});

const contentRoot = join(fileURLToPath(new URL('.', import.meta.url)), '../../../content');
const loaded = loadContent(readContentFolder(contentRoot));
if (!loaded.ok) fail(loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
const content = loaded.bundle;

const gmConfig = loadGmConfig(values['gm-config']);
if (!gmConfig.ok) fail(`GM config is invalid:\n  ${gmConfig.problems.join('\n  ')}`);
const config = gmConfig.config;

const gameMasterIds = values.gm.length > 0 ? values.gm : [...content.gameMasters.keys()];
for (const id of gameMasterIds) if (!content.gameMasters.has(id)) fail(`No GM "${id}".`);
const paths: ExecutionPath[] =
  values.path.length > 0
    ? values.path.map((p) => {
        const parsed = ExecutionPathSchema.safeParse(p);
        return parsed.success ? parsed.data : fail(`No execution path "${p}" (A, B or C).`);
      })
    : ['A', 'B', 'C'];

function paidProfile(id: string): AnthropicProfile {
  const profile = config.profiles[id];
  if (!profile) fail(`No profile "${id}" in the GM config.`);
  if (profile.provider !== 'anthropic') fail(`Profile "${id}" is not a paid profile.`);
  return profile;
}

const paidIds = Object.entries(config.profiles)
  .filter(([, profile]) => profile.provider === 'anthropic')
  .map(([id]) => id);
const profileIds = values.profile.length > 0 ? values.profile : paidIds;

// Every request a run makes, recorded with the mock (free, offline): the base of each estimate.
const recorded = await recordRun(content, { gameMasterIds, paths });
const estimates = profileIds.map((id) => {
  const profile = paidProfile(id);
  // The client is never used here: an estimate only builds and prices requests.
  const provider = new AnthropicGmProvider({ profile, client: createAnthropicClient('unused') });
  return estimateRun(id, provider, profile, recorded);
});

if (values.estimate) {
  console.info(
    formatEstimate(estimates, { gameMasterIds, paths, scenarios: PLAYTEST_SCENARIOS.length }),
  );
  process.exit(0);
}

if (!values.live) {
  const report = await runBenchmark({
    content,
    gameMasterIds,
    paths,
    provider: (_gm, clock) =>
      new MockGmProvider({ latency: LIFELIKE, delay: (ms) => sleep(clock, ms) }),
  });
  console.info(formatReport(report));
  writeOut(report);
  process.exit(0);
}

// A paid run. Both flags are needed, and the estimate is shown first.
if (values.profile.length !== 1) fail('A live run takes exactly one --profile.');
const liveId = values.profile[0]!;
const profile = paidProfile(liveId);
console.info(
  formatEstimate(estimates, { gameMasterIds, paths, scenarios: PLAYTEST_SCENARIOS.length }),
);
if (!values['confirm-spend']) {
  fail('\nThis run makes paid Claude API calls. Run again with --confirm-spend to start it.');
}

const spend = openSpendStore(resolve(values['data-dir']));
if (!spend.ok) fail(`Cannot open the spend ledger:\n  ${spend.problems.join('\n  ')}`);
const client = createAnthropicClient();
const runId = `bench-${liveId}-${Date.now().toString(36)}`;
try {
  const report = await runBenchmark({
    content,
    gameMasterIds,
    paths,
    clock: () => realClock,
    // No reading pauses: the benchmark measures the GM, not the table's pacing.
    config: { ...config.orchestrator, pacing: { charsPerSecond: 45, minMs: 0, maxMs: 0 } },
    spendStore: spend.store,
    limits: config.limits,
    runId,
    provider: (): GmProvider =>
      new AnthropicGmProvider({ profile, client, log: (line) => console.info(`  ${line}`) }),
    onAction: (result) =>
      console.info(
        `${result.gameMasterId} ${result.path} ${result.scenarioId}: ${result.status}, ` +
          `${result.calls} calls, ${Math.round(result.totalMs)} ms, USD ${result.usd.toFixed(5)}`,
      ),
  });
  console.info(`\n${formatReport(report)}`);
  writeOut(report);
} finally {
  spend.store.close();
}

function writeOut(report: unknown): void {
  if (!values.out) return;
  writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
  console.info(`\nFull results: ${values.out}`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
