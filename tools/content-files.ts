import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeRawContent, type RawContent, type RawContentFile } from '@btb/content';

/** The repository's own content/ folder. */
export const PUBLIC_CONTENT_ROOT = fileURLToPath(new URL('../content', import.meta.url));

/**
 * The conventional server-only content root, a tracked folder of this repository (ADR 0024 §6,
 * amended 2026-12-17). The published playtest is allowlisted in the client (task #106).
 */
export const CONVENTIONAL_PRIVATE_ROOT = fileURLToPath(
  new URL('../content-private', import.meta.url),
);

/**
 * Reads a content folder from disk in the layout the client bundles with import.meta.glob:
 *   game-masters/*.json, game-masters/scenarios/*.json, creatures/*.json, items/*.json,
 *   backgrounds/*.json, feats/*.json, species/*.json, classes/*.json, subclasses/*.json,
 *   spells/*.json,
 *   adventures/<id>/ in the module layout (adventure.json, cast.json, objects.json,
 *   locations/*.json, handouts/*.md; see packages/content/src/module.ts)
 * `private` marks every file as read from the private content root.
 */
export function readContentFolder(
  root: string,
  origin: 'public' | 'private' = 'public',
): RawContent {
  const read = (dir: string, match: (name: string) => boolean): RawContentFile[] => {
    const full = join(root, dir);
    let names: string[];
    try {
      names = readdirSync(full);
    } catch {
      return [];
    }
    return names
      .filter((name) => match(name) && statSync(join(full, name)).isFile())
      .sort()
      .map((name) => {
        const path = join(full, name);
        const text = readFileSync(path, 'utf8');
        return {
          // Problems in private files name them "[private]/adventures/...".
          path: `${origin === 'private' ? '[private]/' : ''}${relative(root, path).replace(/\\/g, '/')}`,
          data: name.endsWith('.md') ? text : (JSON.parse(text) as unknown),
          ...(origin === 'private' ? { origin } : {}),
        };
      });
  };
  const isJson = (name: string): boolean => name.endsWith('.json');

  const adventureDirs = (() => {
    try {
      return readdirSync(join(root, 'adventures')).filter((name) =>
        statSync(join(root, 'adventures', name)).isDirectory(),
      );
    } catch {
      return [];
    }
  })();

  return {
    gameMasters: read('game-masters', isJson),
    comparisonScenarios: read('game-masters/scenarios', isJson),
    creatures: read('creatures', isJson),
    items: read('items', isJson),
    backgrounds: read('backgrounds', isJson),
    feats: read('feats', isJson),
    species: read('species', isJson),
    classes: read('classes', isJson),
    subclasses: read('subclasses', isJson),
    spells: read('spells', isJson),
    adventures: adventureDirs.sort().flatMap((dir) => {
      const folder = join('adventures', dir);
      return [
        ...read(folder, (name) => ['adventure.json', 'cast.json', 'objects.json'].includes(name)),
        ...read(join(folder, 'locations'), isJson),
        ...read(join(folder, 'handouts'), (name) => name.endsWith('.md')),
      ];
    }),
  };
}

/**
 * Which private content root to use: the one given (`--content-private <dir>`), else the
 * conventional in-tree clone if there is one, else none. `false` turns it off.
 */
export function privateContentRoot(given: string | false | undefined): string | undefined {
  if (given === false) return undefined;
  if (given !== undefined) return resolve(given);
  return existsSync(CONVENTIONAL_PRIVATE_ROOT) ? CONVENTIONAL_PRIVATE_ROOT : undefined;
}

/** The public content folder, with the private content root merged in when there is one. */
export function readAllContent(publicRoot: string, privateRoot: string | undefined): RawContent {
  const publicContent = readContentFolder(publicRoot);
  if (privateRoot === undefined) return publicContent;
  if (!existsSync(privateRoot)) {
    throw new Error(`The private content root ${privateRoot} does not exist`);
  }
  return mergeRawContent(publicContent, readContentFolder(privateRoot, 'private'));
}
