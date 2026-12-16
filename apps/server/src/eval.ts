import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadContent } from '@btb/content';
import {
  blindSheet,
  checkPairs,
  coverage,
  formatSummary,
  MockGmProvider,
  ProbeSetSchema,
  ReferenceProvider,
  richnessArms,
  runEvaluation,
  summarize,
  type GmProvider,
  type ProbeSet,
  type ProviderRequest,
  type TurnResult,
} from '@btb/gm';
import { privateContentRoot, PUBLIC_CONTENT_ROOT, readAllContent } from '@btb/tools/content-files';
import { AnthropicGmProvider, createAnthropicClient } from './gm/anthropic-provider';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, type AnthropicProfile } from './gm/config';
import { estimateRun, type RecordedAction } from './gm/estimate';
import { RecordingProvider, sampleRequests } from './gm/samples';

/**
 * The R9 evaluation, offline (docs/GM_EVALUATION_PLAN.md, issue #72): a probe set played under the
 * `full` and `lean` context arms for every GM. Nothing here can call a paid API: there is no live
 * mode. A live comparison needs the owner's separate authorization and is not built yet.
 *
 *   pnpm eval:gm --set <file>                 the mock GM: checks pairing and the harness
 *   pnpm eval:gm --set <file> --reference     each probe answered with its reference ruling:
 *                                             proves every probe is playable and scored clean
 *   pnpm eval:gm --set <file> --estimate      what a live run of the set would cost (no network)
 *
 *   --content-private <dir>  the private content root, for private probe sets
 *   --gm <id>                GM persona, repeatable (default: all five)
 *   --out <dir>              write results.json, summary.md, blind-sheet.md, blind-key.json and
 *                            baseline.json there
 *   --check-baseline <file>  fail unless engine, content, GM config, prompts and the set match it
 *   --blind-seed <text>      the order of X and Y on the blind sheet (default "r9")
 */
/**
 * Real input-token counts from the free count_tokens preflight (owner's PC, Old Crypt default
 * session, after PR 33): adjudication 14,123. Divided by this estimator's own figure for the same
 * request, it calibrates the character-based estimate. Measured once; an assumption beyond that.
 */
const MEASURED_ADJUDICATION_TOKENS = 14_123;

const { values } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    set: { type: 'string', default: 'apps/server/evaluation/proving-grounds.json' },
    'content-private': { type: 'string' },
    gm: { type: 'string', multiple: true, default: [] },
    reference: { type: 'boolean', default: false },
    estimate: { type: 'boolean', default: false },
    out: { type: 'string' },
    'check-baseline': { type: 'string' },
    'blind-seed': { type: 'string', default: 'r9' },
    'gm-config': { type: 'string', default: DEFAULT_GM_CONFIG_PATH },
  },
});

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const privateRoot = privateContentRoot(values['content-private']);
const loaded = loadContent(readAllContent(PUBLIC_CONTENT_ROOT, privateRoot));
if (!loaded.ok) fail(loaded.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
const content = loaded.bundle;

const setPath = resolve(values.set);
const setText = readFileSync(setPath, 'utf8');
const parsedSet = ProbeSetSchema.safeParse(JSON.parse(setText));
if (!parsedSet.success) fail(`Probe set ${values.set} is invalid:\n${parsedSet.error.message}`);
const set: ProbeSet = parsedSet.data;
if (!content.adventures.has(set.adventureId)) {
  fail(`The set plays "${set.adventureId}", which is not loaded (private content root?).`);
}

const gmConfig = loadGmConfig(values['gm-config']);
if (!gmConfig.ok) fail(`GM config is invalid:\n  ${gmConfig.problems.join('\n  ')}`);
const config = gmConfig.config;

const gameMasterIds = values.gm.length > 0 ? values.gm : [...content.gameMasters.keys()].sort();
for (const id of gameMasterIds) if (!content.gameMasters.has(id)) fail(`No GM "${id}".`);
const arms = richnessArms(config.orchestrator);
const armIds = arms.map((arm) => arm.id) as [string, string];

const paidProfiles = Object.entries(config.profiles).flatMap(([id, profile]) =>
  profile.provider === 'anthropic' ? [{ id, profile }] : [],
);
/** Built only to shape and price requests; its client is never called. */
const pricer = (profile: AnthropicProfile) =>
  new AnthropicGmProvider({ profile, client: createAnthropicClient('unused') });

// Every request the set makes, recorded with the mock (free, offline).
const requests: ProviderRequest[] = [];
const recorded: RecordedAction[] = [];
let mark = 0;
const recordedResults = await runEvaluation({
  content,
  set,
  arms,
  gameMasterIds,
  baseConfig: config.orchestrator,
  provider: () => new RecordingProvider(requests),
  onTurn: (r) => {
    recorded.push({
      gameMasterId: r.gameMasterId,
      path: config.orchestrator.rollPath ?? 'C',
      scenarioId: `${r.arm} ${r.scenarioId}/${r.probeId}#${r.turn}`,
      requests: requests.slice(mark),
    });
    mark = requests.length;
  },
});

const baseline = baselineOf(requests);
/** Kept in the pin for the record, not compared: they change with commits that change nothing. */
const RECORD_ONLY = new Set(['recordedAt', 'engineCommit', 'contentCommit']);
if (values['check-baseline']) {
  const pinned = JSON.parse(readFileSync(values['check-baseline'], 'utf8')) as Record<
    string,
    unknown
  >;
  const differs = Object.keys(pinned).filter(
    (key) => !RECORD_ONLY.has(key) && JSON.stringify(pinned[key]) !== JSON.stringify(baseline[key]),
  );
  if (differs.length > 0) fail(`Not the pinned baseline: ${differs.join(', ')} differ.`);
  // Trees say nothing about uncommitted edits, so a dirty checkout can match while playing
  // different mechanics: neither the pin nor the run may have local changes.
  for (const [key, side] of [
    ['engineDirty', 'engine'],
    ['contentDirty', 'private content'],
  ] as const) {
    if (pinned[key] !== false || baseline[key] !== false) {
      fail(`The ${side} checkout of the pin or of this run has local changes: commit them first.`);
    }
  }
  console.info('Baseline matches the pin.');
}

if (values.estimate) {
  console.info(await estimateText(recordedResults));
  process.exit(0);
}

const results = await runEvaluation({
  content,
  set,
  arms,
  gameMasterIds,
  baseConfig: config.orchestrator,
  provider: ({ probe }): GmProvider =>
    values.reference ? new ReferenceProvider(probe) : new MockGmProvider({}),
});
const pairs = checkPairs(results, armIds);
const summary = formatSummary(summarize(results), pairs);
console.info(
  `${values.reference ? 'Reference rulings' : 'Mock GM'}: ${set.title}. ` +
    'Offline: no request was sent to a model.\n',
);
console.info(summary);
if (values.out) {
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const blind = blindSheet(results, set, armIds, values['blind-seed']);
  writeFileSync(join(out, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
  writeFileSync(join(out, 'summary.md'), `${summary}\n`);
  writeFileSync(join(out, 'blind-sheet.md'), `${blind.sheet}\n`);
  writeFileSync(join(out, 'blind-key.json'), `${JSON.stringify(blind.key, null, 2)}\n`);
  writeFileSync(join(out, 'baseline.json'), `${JSON.stringify(baseline, null, 2)}\n`);
  if (baseline['engineDirty'] !== false || baseline['contentDirty'] !== false) {
    console.warn('\nThis baseline has local changes and cannot serve as a pin: commit them first.');
  }
  console.info(`\nWritten to ${out}.`);
}
if (pairs.startMismatches.length > 0 || pairs.inputMismatches.length > 0) {
  fail(
    `Pairs did not start alike: ${[...pairs.startMismatches, ...pairs.inputMismatches].join('; ')}`,
  );
}

// ---------------------------------------------------------------------------------------------

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function git(cwd: string, ...args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * What the comparison depends on, so a later run can prove it plays the same baseline: the engine
 * and private content commits (and whether either has local changes), the GM configuration, the
 * probe set, and the system prompts every GM would be sent.
 */
function baselineOf(recordedRequests: readonly ProviderRequest[]): Record<string, unknown> {
  const prompts = new Set<string>();
  const first = paidProfiles[0];
  if (first) {
    const provider = pricer(first.profile);
    for (const request of recordedRequests) {
      const params = provider.params(request);
      prompts.add(
        Array.isArray(params.system)
          ? params.system.map((block) => block.text).join('')
          : (params.system ?? ''),
      );
    }
  }
  return {
    recordedAt: new Date().toISOString(),
    // For the record only: a merge commit differs while the code stays the same.
    engineCommit: git(repoRoot, 'rev-parse', 'HEAD'),
    // What is compared: the git trees of everything that shapes play and prompts.
    engineTree: git(repoRoot, 'rev-parse', 'HEAD:packages', 'HEAD:content', 'HEAD:apps/server/src'),
    engineDirty:
      (git(repoRoot, 'status', '--porcelain', '--', 'apps', 'packages', 'content') ?? '') !== '',
    contentCommit: privateRoot ? git(privateRoot, 'rev-parse', 'HEAD') : null,
    contentTree: privateRoot
      ? git(privateRoot, 'rev-parse', 'HEAD:adventures', 'HEAD:creatures')
      : null,
    contentDirty: privateRoot
      ? (git(privateRoot, 'status', '--porcelain', '--', 'adventures', 'creatures') ?? '') !== ''
      : false,
    gmConfig: sha256(readFileSync(values['gm-config'], 'utf8')),
    // Parsed, so reformatting the file keeps the pin; any change to its content does not.
    probeSet: sha256(JSON.stringify(JSON.parse(setText))),
    systemPrompts: sha256([...prompts].sort().join('\u0000')),
    arms: arms.map((arm) => ({ id: arm.id, config: arm.config })),
    gameMasterIds,
  };
}

async function estimateText(rows: readonly TurnResult[]): Promise<string> {
  const lines = [
    `Estimated cost of one live run of "${set.title}": ${gameMasterIds.length} GMs x arms ` +
      `${armIds.join(', ')}, ${rows.length} turns. No request was sent to make this estimate; ` +
      'mock answers stand in for the model, so retries after refused answers are not included.',
    '',
    `Coverage: ${Object.entries(coverage(set))
      .map(([category, n]) => `${category} ${n}`)
      .join(', ')}.`,
    '',
    '| Profile | Model | Turns | Requests | Expected USD | Calibrated USD | Worst case USD | Per turn (calibrated) |',
    '| ------- | ----- | ----- | -------- | ------------ | -------------- | -------------- | --------------------- |',
  ];
  const factor = await calibration();
  for (const { id, profile } of paidProfiles) {
    const e = estimateRun(id, pricer(profile), profile, recorded);
    lines.push(
      `| ${id} | ${profile.model} | ${e.actions} | ${e.requests} | ${e.expectedUsd.toFixed(3)} | ` +
        `${(e.expectedUsd * factor).toFixed(3)} | ${e.worstUsd.toFixed(3)} | ` +
        `${((e.expectedUsd * factor) / Math.max(1, e.actions)).toFixed(5)} |`,
    );
  }
  lines.push(
    '',
    `Calibrated = expected x ${factor.toFixed(2)}, the ratio of a measured count_tokens result ` +
      `(${MEASURED_ADJUDICATION_TOKENS} input tokens, Old Crypt adjudication) to this estimator's ` +
      'figure for the same request today. Worst case is the sum of the reservations, which real ' +
      'spend cannot exceed for these requests; it does not cover retries.',
  );
  return lines.join('\n');
}

/**
 * Measured tokens over the estimator's own count for the same request: the preflight sample's
 * adjudication (the Old Crypt persuasion the measurement was taken on), rebuilt from today's code.
 */
async function calibration(): Promise<number> {
  const first = paidProfiles[0];
  if (!first || !content.adventures.has('proving-grounds')) return 1;
  const sample = (await sampleRequests(content)).find((r) => r.stage === 'adjudication');
  if (!sample) return 1;
  const params = pricer(first.profile).params(sample);
  const system = Array.isArray(params.system)
    ? params.system.map((block) => block.text).join('')
    : (params.system ?? '');
  const chars =
    system.length +
    JSON.stringify(params.messages).length +
    JSON.stringify(params.output_config ?? {}).length;
  return MEASURED_ADJUDICATION_TOKENS / Math.ceil(chars / 3.5);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
