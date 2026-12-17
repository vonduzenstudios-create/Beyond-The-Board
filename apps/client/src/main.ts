import '@btb/ui/styles.css';
import { bootstrap } from './app/bootstrap';

const container = document.getElementById('app');
const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
if (!container || !(canvas instanceof HTMLCanvasElement) || !uiRoot) {
  throw new Error('index.html is missing #app, #scene or #ui');
}
bootstrap({ container, canvas, uiRoot }).catch((error: unknown) => {
  const entrance = document.querySelector<HTMLButtonElement>('#entrance button');
  if (entrance) {
    entrance.disabled = false;
    entrance.textContent = 'Could not start. Try again';
    entrance.onclick = () => window.location.reload();
  }
  console.error('[btb] failed to start', error);
});
