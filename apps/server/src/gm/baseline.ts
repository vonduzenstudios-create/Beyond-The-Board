import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

/**
 * The R9 baseline pin (docs/GM_EVALUATION_PLAN.md): what a comparison depends on, so a later run
 * can prove it plays the same baseline. Git trees, not commits, are compared, so a merge that
 * changes no code keeps the pin; a checkout with local changes can neither make nor match one,
 * since trees do not show uncommitted edits.
 */

export type Baseline = Record<string, unknown>;

/** Kept in the pin for the record, not compared: they change with commits that change nothing. */
export const RECORD_ONLY: ReadonlySet<string> = new Set([
  'recordedAt',
  'engineCommit',
  'contentCommit',
]);

/** Engine folders whose trees shape play and prompts. */
const ENGINE_TREES = ['packages', 'content', 'apps/server/src'];
/** Private content folders the game reads. */
const CONTENT_TREES = ['adventures', 'creatures'];

export function sha256(text: string): string {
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

/** Local changes under the folders, or no answer from git: either way not a clean checkout. */
function dirty(root: string, folders: readonly string[]): boolean {
  const status = git(root, 'status', '--porcelain', '--', ...folders);
  return status === null || status !== '';
}

function trees(root: string, folders: readonly string[]): string | null {
  return git(root, 'rev-parse', ...folders.map((folder) => `HEAD:${folder}`));
}

export interface BaselineInputs {
  readonly engineRoot: string;
  /** The private content root, if the set plays private content. */
  readonly contentRoot: string | null;
  readonly gmConfigText: string;
  readonly probeSetText: string;
  /** Every system prompt the GMs would be sent. */
  readonly systemPrompts: Iterable<string>;
  readonly arms: readonly unknown[];
  readonly gameMasterIds: readonly string[];
  readonly now?: Date;
}

export function baselineOf(inputs: BaselineInputs): Baseline {
  const { engineRoot, contentRoot } = inputs;
  return {
    recordedAt: (inputs.now ?? new Date()).toISOString(),
    engineCommit: git(engineRoot, 'rev-parse', 'HEAD'),
    engineTree: trees(engineRoot, ENGINE_TREES),
    engineDirty: dirty(engineRoot, ['apps', ...ENGINE_TREES]),
    contentCommit: contentRoot ? git(contentRoot, 'rev-parse', 'HEAD') : null,
    contentTree: contentRoot ? trees(contentRoot, CONTENT_TREES) : null,
    contentDirty: contentRoot ? dirty(contentRoot, CONTENT_TREES) : false,
    gmConfig: sha256(inputs.gmConfigText),
    // Parsed, so reformatting the file keeps the pin; any change to its content does not.
    probeSet: sha256(JSON.stringify(JSON.parse(inputs.probeSetText))),
    systemPrompts: sha256([...inputs.systemPrompts].sort().join('\u0000')),
    arms: inputs.arms,
    gameMasterIds: inputs.gameMasterIds,
  };
}

/** Why a run is not at the pinned baseline; empty when it is. */
export function baselineProblems(pinned: Baseline, current: Baseline): string[] {
  const problems: string[] = [];
  const keys = new Set([...Object.keys(pinned), ...Object.keys(current)]);
  const differs = [...keys].filter(
    (key) => !RECORD_ONLY.has(key) && JSON.stringify(pinned[key]) !== JSON.stringify(current[key]),
  );
  if (differs.length > 0) problems.push(`Not the pinned baseline: ${differs.join(', ')} differ.`);
  for (const [key, side] of [
    ['engineDirty', 'engine'],
    ['contentDirty', 'private content'],
  ] as const) {
    if (pinned[key] !== false || current[key] !== false) {
      problems.push(
        `The ${side} checkout of the pin or of this run has local changes: commit them first.`,
      );
    }
  }
  if (pinned['engineTree'] === null || current['engineTree'] === null) {
    problems.push('The engine is not a git checkout: there is no tree to pin.');
  }
  return problems;
}

/** Whether a baseline can serve as a pin. */
export function pinnable(baseline: Baseline): boolean {
  return (
    baseline['engineDirty'] === false &&
    baseline['contentDirty'] === false &&
    baseline['engineTree'] !== null
  );
}
