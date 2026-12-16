import { loadContent, type ContentBundle, type RawContentFile } from '@btb/content';

/**
 * Bundles content/ into the client. Milestone 1 runs the session in the browser (offline/dev
 * mode), so the whole adventure, secrets included, is in this bundle. Once the Phase 3 server
 * exists, production builds will bundle public content only (see ADR 0005).
 */
const files = (modules: Record<string, unknown>): RawContentFile[] =>
  Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, data]) => ({ path: path.replace(/^(\.\.\/)+/, ''), data }));

export function loadBundledContent(): ContentBundle {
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
    adventures: files(
      import.meta.glob('../../../../content/adventures/*/adventure.json', {
        eager: true,
        import: 'default',
      }),
    ),
  });
  if (!result.ok) {
    throw new Error(
      `Invalid content:\n${result.problems.map((p) => `${p.path}: ${p.message}`).join('\n')}`,
    );
  }
  return result.bundle;
}
