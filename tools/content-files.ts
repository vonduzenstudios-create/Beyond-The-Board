import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { RawContent, RawContentFile } from '@btb/content';

/**
 * Reads the content/ folder from disk in the layout the client bundles with import.meta.glob:
 *   game-masters/*.json, game-masters/scenarios/*.json, creatures/*.json, items/*.json,
 *   backgrounds/*.json, feats/*.json, species/*.json, classes/*.json, subclasses/*.json,
 *   spells/*.json,
 *   adventures/<id>/adventure.json
 */
export function readContentFolder(root: string): RawContent {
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
        return {
          path: relative(root, path),
          data: JSON.parse(readFileSync(path, 'utf8')) as unknown,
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
    adventures: adventureDirs
      .sort()
      .flatMap((dir) => read(join('adventures', dir), (name) => name === 'adventure.json')),
  };
}
