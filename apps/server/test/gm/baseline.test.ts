import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { baselineOf, baselineProblems, pinnable, type BaselineInputs } from '../../src/gm/baseline';

/** The R9 baseline pin, against throwaway git repositories (offline). */
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'btb-pin-'));
  roots.push(root);
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'test');
  write(root, files);
  commit(root);
  return root;
}

function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function commit(root: string, message = 'c'): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
}

const SET = '{"schemaVersion":1,"id":"s"}';

function setup() {
  const engine = repo({
    'packages/gm/a.ts': 'a',
    'content/x.json': '{}',
    'apps/server/src/s.ts': 's',
    'tools/content-files.ts': 'loader',
    'tools/other.ts': 'unrelated',
    'pnpm-lock.yaml': 'lock',
    'docs/readme.md': 'd',
  });
  const content = repo({ 'adventures/m/a.json': '{}', 'creatures/c.json': '{}' });
  const inputs = (over: Partial<BaselineInputs> = {}): BaselineInputs => ({
    engineRoot: engine,
    contentRoot: content,
    gmConfigText: '{"g":1}',
    probeSetText: SET,
    systemPrompts: ['prompt'],
    arms: [{ id: 'full' }, { id: 'lean' }],
    gameMasterIds: ['a'],
    rawContent: { adventures: [{ id: 'm' }] },
    ...over,
  });
  return { engine, content, inputs, pin: baselineOf(inputs()) };
}

describe('the baseline pin', () => {
  it('matches an unchanged checkout and a reformatted probe set', () => {
    const { inputs, pin } = setup();
    expect(pinnable(pin)).toBe(true);
    expect(baselineProblems(pin, baselineOf(inputs()))).toEqual([]);
    const reformatted = JSON.stringify(JSON.parse(SET), null, 2);
    expect(baselineProblems(pin, baselineOf(inputs({ probeSetText: reformatted })))).toEqual([]);
  });

  it('keeps the pin across a commit that changes no compared tree (a merge, docs)', () => {
    const { engine, inputs, pin } = setup();
    write(engine, { 'docs/readme.md': 'changed' });
    commit(engine);
    expect(baselineProblems(pin, baselineOf(inputs()))).toEqual([]);
  });

  it('fails on a changed probe set, GM config or system prompt', () => {
    const { inputs, pin } = setup();
    const changed = (over: Partial<BaselineInputs>) =>
      baselineProblems(pin, baselineOf(inputs(over)));
    expect(changed({ probeSetText: '{"schemaVersion":1,"id":"t"}' }).join()).toMatch(/probeSet/);
    expect(changed({ gmConfigText: '{"g":2}' }).join()).toMatch(/gmConfig/);
    expect(changed({ systemPrompts: ['prompt plus one sentence'] }).join()).toMatch(
      /systemPrompts/,
    );
  });

  it('fails on committed engine or content changes', () => {
    const { engine, content, inputs, pin } = setup();
    write(engine, { 'packages/gm/a.ts': 'b' });
    commit(engine);
    expect(baselineProblems(pin, baselineOf(inputs())).join()).toMatch(/engineTree/);
    const second = setup();
    write(second.content, { 'creatures/c.json': '{"x":1}' });
    commit(second.content);
    expect(baselineProblems(second.pin, baselineOf(second.inputs())).join()).toMatch(/contentTree/);
    void content;
  });

  it('fails on uncommitted changes in either checkout, and such a baseline is no pin', () => {
    const { engine, content, inputs, pin } = setup();
    write(engine, { 'packages/gm/a.ts': 'edited, not committed' });
    const dirtyEngine = baselineOf(inputs());
    expect(pinnable(dirtyEngine)).toBe(false);
    // The trees are unchanged, so only the dirty flag can catch it.
    expect(dirtyEngine['engineTree']).toEqual(pin['engineTree']);
    expect(baselineProblems(pin, dirtyEngine).join()).toMatch(/engine checkout .* local changes/);
    // A dirty pin never matches, even against itself.
    expect(baselineProblems(dirtyEngine, dirtyEngine).length).toBeGreaterThan(0);

    git(engine, 'checkout', '--', '.');
    write(content, { 'adventures/m/a.json': '{"edited":true}' });
    expect(baselineProblems(pin, baselineOf(inputs())).join()).toMatch(
      /private content checkout .* local changes/,
    );
  });

  it('a folder that is not a git checkout is never clean', () => {
    const { inputs, pin } = setup();
    const plain = mkdtempSync(join(tmpdir(), 'btb-plain-'));
    roots.push(plain);
    const current = baselineOf(inputs({ engineRoot: plain }));
    expect(pinnable(current)).toBe(false);
    expect(baselineProblems(pin, current).length).toBeGreaterThan(0);
  });

  it('fingerprints each content folder alone, so a missing creatures folder hides nothing', () => {
    const { inputs } = setup();
    const content = repo({ 'adventures/demo/adventure.json': '{"v":1}' });
    const pin = baselineOf(inputs({ contentRoot: content }));
    expect(pinnable(pin)).toBe(true);
    expect(pin['contentTree']).toMatchObject({ creatures: 'absent' });
    write(content, { 'adventures/demo/adventure.json': '{"v":2}' });
    commit(content);
    const current = baselineOf(inputs({ contentRoot: content }));
    expect(baselineProblems(pin, current).join()).toMatch(/contentTree/);
  });

  it('rejects unreadable tree data when making or checking a pin', () => {
    const { content, inputs, pin } = setup();
    // HEAD names a commit that does not exist: git answers, but no tree can be read.
    const branch = git(content, 'symbolic-ref', 'HEAD');
    writeFileSync(join(content, '.git', branch), `${'0'.repeat(40)}\n`);
    const broken = baselineOf(inputs());
    expect(broken['contentTree']).toBe('unreadable');
    expect(pinnable(broken)).toBe(false);
    expect(baselineProblems(pin, broken).join()).toMatch(/private content is not a readable/);
    expect(baselineProblems(broken, broken).length).toBeGreaterThan(0);
  });

  it('pins content kept in a folder of the engine repository', () => {
    const { engine, inputs } = setup();
    const inRepo = join(engine, 'content-private');
    write(inRepo, { 'adventures/demo/adventure.json': '{}', 'creatures/c.json': '{}' });
    git(engine, 'add', '-A');
    commit(engine);
    const pin = baselineOf(inputs({ contentRoot: inRepo }));
    expect(pin['contentTree']).toEqual({
      adventures: git(engine, 'rev-parse', 'HEAD:content-private/adventures'),
      creatures: git(engine, 'rev-parse', 'HEAD:content-private/creatures'),
    });
    expect(pinnable(pin)).toBe(true);
    expect(baselineProblems(pin, baselineOf(inputs({ contentRoot: inRepo })))).toEqual([]);

    write(inRepo, { 'adventures/demo/adventure.json': '{"v":2}' });
    expect(pinnable(baselineOf(inputs({ contentRoot: inRepo })))).toBe(false);
    git(engine, 'add', '-A');
    commit(engine);
    const changed = baselineOf(inputs({ contentRoot: inRepo }));
    expect(baselineProblems(pin, changed).join()).toMatch(/contentTree/);
  });

  it('never pins a content folder git does not track', () => {
    const { engine, inputs } = setup();
    const untracked = join(engine, 'loose-content');
    write(untracked, { 'adventures/demo/adventure.json': '{}' });
    writeFileSync(join(engine, '.gitignore'), 'loose-content/\n');
    commit(engine);
    const current = baselineOf(inputs({ contentRoot: untracked }));
    expect(current['contentTree']).toEqual({ adventures: 'absent', creatures: 'absent' });
    expect(pinnable(current)).toBe(false);
  });

  it('pins and matches a public-only run', () => {
    const { inputs } = setup();
    const pin = baselineOf(inputs({ contentRoot: null }));
    expect(pin['contentTree']).toBeNull();
    expect(pinnable(pin)).toBe(true);
    expect(baselineProblems(pin, baselineOf(inputs({ contentRoot: null })))).toEqual([]);
    // A private run never matches a public-only pin.
    expect(baselineProblems(pin, baselineOf(inputs())).join()).toMatch(/contentTree/);
  });

  it('pins the content loader and the lockfile, not the rest of tools', () => {
    const { engine, inputs, pin } = setup();
    write(engine, { 'tools/other.ts': 'changed' });
    commit(engine);
    expect(baselineProblems(pin, baselineOf(inputs()))).toEqual([]);

    write(engine, { 'tools/content-files.ts': 'loader, edited' });
    const uncommitted = baselineOf(inputs());
    expect(pinnable(uncommitted)).toBe(false);
    expect(baselineProblems(pin, uncommitted).join()).toMatch(/engine checkout .* local changes/);
    commit(engine);
    expect(baselineProblems(pin, baselineOf(inputs())).join()).toMatch(/engineTree/);

    const second = setup();
    write(second.engine, { 'pnpm-lock.yaml': 'lock, upgraded' });
    commit(second.engine);
    expect(baselineProblems(second.pin, baselineOf(second.inputs())).join()).toMatch(/engineTree/);
  });

  it('fails when the loaded content differs, whatever the trees say', () => {
    const { inputs, pin } = setup();
    const current = baselineOf(inputs({ rawContent: { adventures: [{ id: 'm', extra: true }] } }));
    expect(baselineProblems(pin, current).join()).toMatch(/rawContent/);
  });
});
