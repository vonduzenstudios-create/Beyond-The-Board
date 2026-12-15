import { loadContent, type ContentBundle } from '@btb/content';
import aldric from '../../../content/game-masters/aldric.json';
import grimble from '../../../content/game-masters/grimble.json';
import magnus from '../../../content/game-masters/magnus.json';
import morvane from '../../../content/game-masters/morvane.json';
import seraphina from '../../../content/game-masters/seraphina.json';
import chandelier from '../../../content/game-masters/scenarios/chandelier-swing.json';
import disguise from '../../../content/game-masters/scenarios/skeleton-disguise.json';
import warden from '../../../content/creatures/crypt-warden.json';
import bones from '../../../content/creatures/restless-bones.json';
import adventurer from '../../../content/creatures/test-adventurer.json';
import provingGrounds from '../../../content/adventures/proving-grounds/adventure.json';

/** The real bundled content: the playtest scenario and all five GMs. */
export function realContent(): ContentBundle {
  const file = (path: string, data: unknown) => ({ path, data });
  const result = loadContent({
    gameMasters: [
      file('game-masters/aldric.json', aldric),
      file('game-masters/grimble.json', grimble),
      file('game-masters/magnus.json', magnus),
      file('game-masters/morvane.json', morvane),
      file('game-masters/seraphina.json', seraphina),
    ],
    comparisonScenarios: [
      file('game-masters/scenarios/chandelier-swing.json', chandelier),
      file('game-masters/scenarios/skeleton-disguise.json', disguise),
    ],
    creatures: [
      file('creatures/crypt-warden.json', warden),
      file('creatures/restless-bones.json', bones),
      file('creatures/test-adventurer.json', adventurer),
    ],
    adventures: [file('adventures/proving-grounds/adventure.json', provingGrounds)],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

export const GM_IDS = ['magnus', 'seraphina', 'aldric', 'grimble', 'morvane'] as const;
