import { loadWorldAssets } from '@btb/rendering';
import manifest from '../../../../content-private/worlds/copper-hen/pack/world.json';

// Vite fingerprints the three player assets and resolves their URLs under the Pages subpath.
// Partition files belong to the server. The local session projects discoveries as usual.
const assets = import.meta.glob<string>(
  '../../../../content-private/worlds/copper-hen/pack/{hall,surface,below}.glb',
  { eager: true, query: '?url', import: 'default' },
);
export const publishedLocation = manifest.locationId;
export function publishedAsset(file: string): string {
  const url = assets['../../../../content-private/worlds/copper-hen/pack/' + file];
  if (!url) throw new Error('Unknown published world asset');
  return url;
}
export function loadPublishedWorld() {
  return loadWorldAssets(manifest, publishedAsset);
}
