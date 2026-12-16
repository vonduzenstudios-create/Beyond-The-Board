import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';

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

/**
 * Engine paths whose trees shape play and prompts: the packages, public content, the server (which
 * runs the GMs), the content loader the server imports from tools, and the lockfile (dependency
 * versions). Folders or single files.
 */
const ENGINE_TREES = [
  'packages',
  'content',
  'apps/server/src',
  'tools/content-files.ts',
  'pnpm-lock.yaml',
];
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

/** A folder's tree, or its recorded absence from the commit. */
export const ABSENT = 'absent';
/** Git could not give the trees: such a checkout can neither make nor match a pin. */
export const UNREADABLE = 'unreadable';

/**
 * Each folder's git tree at HEAD, one read per folder, so a missing folder never hides the
 * others. The root must be its own checkout: a plain folder inside another repository (such as
 * an uncloned content-private) would otherwise read that repository's trees.
 */
function trees(
  root: string,
  folders: readonly string[],
): Record<string, string> | typeof UNREADABLE {
  const top = git(root, 'rev-parse', '--show-toplevel');
  let real: string;
  try {
    real = realpathSync(root);
  } catch {
    return UNREADABLE;
  }
  if (top === null || realpathSync(top) !== real) return UNREADABLE;
  const result: Record<string, string> = {};
  for (const folder of folders) {
    const line = git(root, 'ls-tree', 'HEAD', '--', folder);
    if (line === null) return UNREADABLE;
    if (line === '') {
      result[folder] = ABSENT;
      continue;
    }
    const match = /^(?:040000 tree|100644 blob|100755 blob) ([0-9a-f]{40,64})\t(.+)$/.exec(line);
    if (!match || match[2] !== folder) return UNREADABLE;
    result[folder] = match[1]!;
  }
  return result;
}

/** Why a baseline's trees cannot be trusted; empty when they can. */
function treeProblems(baseline: Baseline): string[] {
  const problems: string[] = [];
  const engine = baseline['engineTree'];
  if (typeof engine !== 'object' || engine === null) {
    problems.push('The engine is not a readable git checkout: there is no tree to pin.');
  } else if (Object.values(engine).includes(ABSENT)) {
    problems.push('The engine checkout lacks a folder the pin compares.');
  }
  const content = baseline['contentTree'];
  if (content === null) return problems; // a public-only run
  if (typeof content !== 'object') {
    problems.push('The private content is not a readable git checkout: there is no tree to pin.');
  } else if (Object.values(content).every((tree) => tree === ABSENT)) {
    problems.push('The private content checkout holds none of the folders the pin compares.');
  }
  return problems;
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
  /**
   * The raw content as the loader read it (public and private), so a change to what is loaded
   * shows even where no compared tree changed.
   */
  readonly rawContent: unknown;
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
    rawContent: sha256(JSON.stringify(inputs.rawContent)),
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
  for (const side of [pinned, current]) {
    for (const problem of treeProblems(side)) {
      if (!problems.includes(problem)) problems.push(problem);
    }
  }
  return problems;
}

/** Whether a baseline can serve as a pin. */
export function pinnable(baseline: Baseline): boolean {
  return (
    baseline['engineDirty'] === false &&
    baseline['contentDirty'] === false &&
    treeProblems(baseline).length === 0
  );
}
