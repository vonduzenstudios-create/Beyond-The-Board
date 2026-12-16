import '@btb/ui/styles.css';
import {
  createHandoutReader,
  createPlayModel,
  createUiState,
  HandoutReaderPanel,
  PlayPanel,
} from '@btb/ui';
import { effect } from '@preact/signals';
import { render } from 'preact';
import { demoView, LETTER, MAP, NOTE, type DemoHandout } from './views';

/**
 * The handout demonstration (task #87): a development page that shows the play panel and the
 * handout reader on neutral, made-up views. Nothing here starts a session or reads adventure
 * content. `window.handoutDemo` drives it for the browser check in `e2e/handouts.e2e.mjs`:
 * reveal handouts, deliver the same view again (a reconnect), make the note the party's (a change
 * of scope), or start another game. A reload of the page is a reload of the client.
 */
const root = document.getElementById('ui');
if (!root) throw new Error('handouts.html is missing #ui');

const ui = createUiState();
ui.connection.value = 'connected';
const play = createPlayModel({ ui, submit: () => undefined, hostNow: () => Date.now() });
const reader = createHandoutReader();
effect(() => reader.receive(ui.view.value));

let session = 'demo-1';
let known: DemoHandout[] = [];
const show = (): void => {
  ui.view.value = demoView(session, known);
};
// Coming back to a game where the note is already known: a reload must not open it again.
if (new URLSearchParams(location.search).has('known')) known = [NOTE];
show();

Object.assign(window, {
  handoutDemo: {
    reveal(...ids: string[]) {
      const all = [NOTE, MAP, LETTER];
      known = [...known, ...all.filter((h) => ids.includes(h.id) && !known.includes(h))];
      show();
    },
    reconnect: show,
    shareNote() {
      known = known.map((handout) =>
        handout.id === NOTE.id ? { ...handout, private: false } : handout,
      );
      show();
    },
    newGame() {
      session = `demo-${Number(session.slice(5)) + 1}`;
      known = [];
      show();
    },
  },
});

render(
  <>
    <PlayPanel
      ui={ui}
      play={play}
      character={undefined}
      newGame={() => undefined}
      handouts={reader}
    />
    <HandoutReaderPanel reader={reader} />
  </>,
  root,
);
