import { loadContent, type ContentBundle, type RawContentFile } from '@btb/content';

/**
 * Bundles the public content/ folder into the client, for local play in the browser (where the
 * whole public adventure, secrets included, is in this bundle; ADR 0005) and for the GM profiles,
 * the character card and the SRD catalog. The private content root (ADR 0024 §6) is never read
 * here: its adventures play only through the game server, and `pnpm check:bundle` fails if any
 * of the private fixture's text reaches a built chunk.
 */
const files = (modules: Record<string, unknown>): RawContentFile[] =>
  Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, data]) => ({ path: path.replace(/^(\.\.\/)+/, ''), data }));

/**
 * `extraAdventures` adds adventure files that are not in content/ (the door preview's neutral
 * fixture), so they reach only the page that passes them.
 */
export function loadBundledContent(extraAdventures: readonly RawContentFile[] = []): ContentBundle {
  const result = loadContent({
    gameMasters: files(
      import.meta.glob('../../../../content/game-masters/*.json', {
        eager: true,
        import: 'default',
      }),
    ),
    comparisonScenarios: files(
      import.meta.glob('../../../../content/game-masters/scenarios/*.json', {
        eager: true,
        import: 'default',
      }),
    ),
    creatures: files(
      import.meta.glob('../../../../content/creatures/*.json', { eager: true, import: 'default' }),
    ),
    items: files(
      import.meta.glob('../../../../content/items/*.json', { eager: true, import: 'default' }),
    ),
    backgrounds: files(
      import.meta.glob('../../../../content/backgrounds/*.json', {
        eager: true,
        import: 'default',
      }),
    ),
    feats: files(
      import.meta.glob('../../../../content/feats/*.json', { eager: true, import: 'default' }),
    ),
    species: files(
      import.meta.glob('../../../../content/species/*.json', { eager: true, import: 'default' }),
    ),
    classes: files(
      import.meta.glob('../../../../content/classes/*.json', { eager: true, import: 'default' }),
    ),
    subclasses: files(
      import.meta.glob('../../../../content/subclasses/*.json', {
        eager: true,
        import: 'default',
      }),
    ),
    spells: files(
      import.meta.glob('../../../../content/spells/*.json', { eager: true, import: 'default' }),
    ),
    // The module layout (packages/content/src/module.ts): one folder per public adventure.
    adventures: files({
      ...import.meta.glob(
        [
          '../../../../content/adventures/*/{adventure,cast,objects}.json',
          '../../../../content/adventures/*/locations/*.json',
        ],
        { eager: true, import: 'default' },
      ),
      ...import.meta.glob('../../../../content/adventures/*/handouts/*.md', {
        eager: true,
        query: '?raw',
        import: 'default',
      }),
    }).concat(extraAdventures),
  });
  if (!result.ok) {
    throw new Error(
      `Invalid content:\n${result.problems.map((p) => `${p.path}: ${p.message}`).join('\n')}`,
    );
  }
  return result.bundle;
}
