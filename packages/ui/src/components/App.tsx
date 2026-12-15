import type { GameMasterProfile } from '@btb/content';
import type { GmSelectionModel } from '../view-models/gm-selection';
import type { UiState } from '../view-models/ui-state';
import { GmSelectionScreen } from './GmSelectionScreen';
import { HelpPanel, type KeyBinding } from './HelpPanel';
import { Hud, type HudActions } from './Hud';
import { Notices } from './Notices';
import { PerfOverlay } from './PerfOverlay';
import { Tooltip } from './Tooltip';

export interface AppProps {
  readonly ui: UiState;
  readonly gmSelection: GmSelectionModel;
  readonly profiles: ReadonlyMap<string, GameMasterProfile>;
  readonly actions: HudActions;
  readonly keyBindings: readonly KeyBinding[];
}

/** Root of the desktop interface. Pure presentation: state comes in through signals. */
export function App({ ui, gmSelection, profiles, actions, keyBindings }: AppProps) {
  const view = ui.view.value;
  const gm = view?.gameMasterId ? profiles.get(view.gameMasterId) : undefined;
  if (ui.connection.value === 'error') {
    return (
      <div class="overlay">
        <p class="fatal">The game session could not start. See the console for details.</p>
      </div>
    );
  }
  return (
    <>
      <Hud ui={ui} gm={gm} actions={{ ...actions, changeGameMaster: () => gmSelection.reopen() }} />
      {gmSelection.open.value && <GmSelectionScreen model={gmSelection} />}
      {ui.perfVisible.value && <PerfOverlay ui={ui} />}
      {ui.helpOpen.value && <HelpPanel bindings={keyBindings} onClose={actions.toggleHelp} />}
      <Notices ui={ui} />
      <Tooltip ui={ui} />
    </>
  );
}
