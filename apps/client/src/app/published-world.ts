import { loadWorldAssets } from '@btb/rendering';
import manifest from '../../../../content-private/worlds/copper-hen/pack/world.json';

// Vite fingerprints the three player assets and resolves their URLs under the Pages subpath.
// Partition files belong to the server. The local session projects discoveries as usual.
const assets = import.meta.glob<string>(
  '../../../../content-private/worlds/copper-hen/pack/{hall,surface,below}.glb',
  { eager: true, query: '?url', import: 'default' },
);
export const publishedLocation = manifest.locationId;
export function isPublishedLocation(id: string | undefined) {
  return id === manifest.locationId || id === 'copper-hen-below';
}

/** The opening pack covers both maps. Reject an unrelated or
 * missing destination before transferring ownership to the scene. */
export function requirePublishedLocation(id: string | undefined, pack: { dispose?(): void }) {
  if (isPublishedLocation(id)) return;
  pack.dispose?.();
  throw new Error('Unexpected opening location');
}

/** Register the visible treads of this published model in map coordinates.
 * Each run ends at the first cell of the connector, never the far landing. */
const stairRuns = [
  [
    { col: 10, row: 23 },
    { col: 10, row: 22 },
  ],
  [
    { col: 10, row: 19 },
    { col: 10, row: 20 },
    { col: 10, row: 21 },
  ],
] as const;

export function publishedStairRuns(adventureId: string, locationId: string) {
  if (adventureId !== 'ratcatcher' || !isPublishedLocation(locationId)) return [];
  return [stairRuns[locationId === manifest.locationId ? 0 : 1]];
}

export function publishedAsset(file: string): string {
  const url = assets['../../../../content-private/worlds/copper-hen/pack/' + file];
  if (!url) throw new Error('Unknown published world asset');
  return url;
}
export function loadPublishedWorld() {
  return loadWorldAssets(manifest, publishedAsset);
}
