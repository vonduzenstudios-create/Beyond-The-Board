import '@btb/ui/styles.css';
import { bootstrap } from '../../app/bootstrap';
import fixture from './door-preview.adventure.json';

/**
 * The door preview (task #90): the real game, renderer, session and offline mock Game Master, on a
 * neutral fixture of a few rooms (one clear door, two matching doors, a door behind fallen rubble
 * and a hidden door). A playtest aid on its own page: it never talks to the game server, keeps no
 * other adventure and spends nothing.
 */
const container = document.getElementById('app');
const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
if (!container || !(canvas instanceof HTMLCanvasElement) || !uiRoot) {
  throw new Error('door-preview.html is missing #app, #scene or #ui');
}
bootstrap({
  container,
  canvas,
  uiRoot,
  preview: {
    adventureId: 'door-preview',
    adventure: { path: 'content/adventures/door-preview/adventure.json', data: fixture },
  },
}).catch((error: unknown) => {
  console.error('[btb] failed to start the door preview', error);
});
