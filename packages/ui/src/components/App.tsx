import type { GameMasterProfile } from '@btb/content';
import type { ReadonlySignal } from '@preact/signals-core';
import type { HandoutReader } from '../view-models/adventure';
import type { CharacterSheet } from '../view-models/character';
import type { GmSelectionModel } from '../view-models/gm-selection';
import type { PlayModel } from '../view-models/play';
import type { UiState } from '../view-models/ui-state';
import type { VoiceModel } from '../view-models/voice';
import { GmSelectionScreen } from './GmSelectionScreen';
import { HandoutReaderPanel } from './HandoutReader';
import { HelpPanel, type KeyBinding } from './HelpPanel';
import { Hud, type HudActions } from './Hud';
import { Notices } from './Notices';
import { PerfOverlay } from './PerfOverlay';
import { PlayPanel } from './PlayPanel';
import { Tooltip } from './Tooltip';
import { VoicePanel } from './VoicePanel';

export interface AppProps {
  readonly ui: UiState;
  readonly gmSelection: GmSelectionModel;
  readonly profiles: ReadonlyMap<string, GameMasterProfile>;
  readonly actions: HudActions;
  readonly keyBindings: readonly KeyBinding[];
  readonly play: PlayModel;
  /** Your character's card, once the view says which character is yours. */
  readonly character: ReadonlySignal<CharacterSheet | undefined>;
  /** Starts over with the adventure picked (R7), or the current one. */
  readonly newGame: (adventureId?: string) => void;
  readonly voice: VoiceModel;
  /** Newly revealed and reopened handouts (task #87). */
  readonly handouts: HandoutReader;
}

/** Root of the desktop interface. Pure presentation: state comes in through signals. */
export function App({
  ui,
  gmSelection,
  profiles,
  actions,
  keyBindings,
  play,
  character,
  newGame,
  voice,
  handouts,
}: AppProps) {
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
      {!gmSelection.open.value && (
        <PlayPanel
          ui={ui}
          play={play}
          character={character.value}
          newGame={newGame}
          handouts={handouts}
        />
      )}
      {!gmSelection.open.value && <VoicePanel voice={voice} />}
      {!gmSelection.open.value && <HandoutReaderPanel reader={handouts} />}
      {gmSelection.open.value && <GmSelectionScreen model={gmSelection} />}
      {ui.perfVisible.value && <PerfOverlay ui={ui} />}
      {ui.helpOpen.value && <HelpPanel bindings={keyBindings} onClose={actions.toggleHelp} />}
      <Notices ui={ui} />
      <Tooltip ui={ui} />
    </>
  );
}
