import { loadContent } from '@btb/content';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readContentFolder } from './content-files';

/** CLI: validates every file under content/ and its cross-references. Exits non-zero on problems. */
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'content');
const result = loadContent(readContentFolder(root));
if (!result.ok) {
  console.error(`Content validation failed with ${result.problems.length} problem(s):`);
  for (const problem of result.problems) console.error(`  ${problem.path}: ${problem.message}`);
  process.exit(1);
}
const { bundle } = result;
console.info(
  `Content OK: ${bundle.gameMasters.size} GMs, ${bundle.comparisonScenarios.size} comparison scenarios, ` +
    `${bundle.creatures.size} creatures, ${bundle.items.size} items, ${bundle.backgrounds.size} backgrounds, ` +
    `${bundle.feats.size} feats, ${bundle.species.size} species, ${bundle.classes.size} classes, ${bundle.subclasses.size} subclasses, ${bundle.spells.size} spells, ${bundle.adventures.size} adventures.`,
);
