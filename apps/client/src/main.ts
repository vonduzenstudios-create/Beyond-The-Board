import '@btb/ui/styles.css';
import { bootstrap } from './app/bootstrap';

const container = document.getElementById('app');
const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
if (!container || !(canvas instanceof HTMLCanvasElement) || !uiRoot) {
  throw new Error('index.html is missing #app, #scene or #ui');
}
bootstrap({ container, canvas, uiRoot }).catch((error: unknown) => {
  console.error('[btb] failed to start', error);
});
