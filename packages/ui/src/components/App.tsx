import type { GameMasterProfile } from '@btb/content';
import type { ReadonlySignal } from '@preact/signals-core';
import type { HandoutReader } from '../view-models/adventure';
import type { CharacterSheet } from '../view-models/character';
import type { CharacterChoiceModel } from '../view-models/character-choice';
import type { GmSelectionModel } from '../view-models/gm-selection';
import type { CombatModel } from '../view-models/combat';
import type { PlayModel } from '../view-models/play';
import type { UiState } from '../view-models/ui-state';
import type { VoiceModel } from '../view-models/voice';
import { CharacterChoiceScreen } from './CharacterChoiceScreen';
import { GmSelectionScreen } from './GmSelectionScreen';
import { HandoutReaderPanel } from './HandoutReader';
import { HelpPanel, type KeyBinding } from './HelpPanel';
import { Hud, type HudActions } from './Hud';
import { Notices } from './Notices';
import { Subtitles } from './Subtitles';
import { PerfOverlay } from './PerfOverlay';
import { PlayPanel } from './PlayPanel';
import { Tooltip } from './Tooltip';
import { VoicePanel } from './VoicePanel';

export interface AppProps {
  readonly ui: UiState;
  readonly gmSelection: GmSelectionModel;
  /** Choosing your character, where the adventure offers a choice (slice S3). */
  readonly characterChoice?: CharacterChoiceModel;
  readonly profiles: ReadonlyMap<string, GameMasterProfile>;
  readonly actions: HudActions;
  readonly keyBindings: readonly KeyBinding[];
  readonly play: PlayModel;
  /** The fight (ADR 0035); absent where the host offers no combat. */
  readonly combat?: CombatModel;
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
  characterChoice,
  profiles,
  actions,
  keyBindings,
  play,
  combat,
  character,
  newGame,
  voice,
  handouts,
}: AppProps) {
  const view = ui.view.value;
  const gm = view?.gameMasterId ? profiles.get(view.gameMasterId) : undefined;
  // Who you play comes before who runs the game: the GM's introduction begins with that choice.
  const choosingCharacter = characterChoice?.open.value ?? false;
  const choosingGm = gmSelection.open.value && !choosingCharacter;
  if (ui.connection.value === 'connecting' && ui.view.value) {
    return (
      <div class="overlay">
        <p class="fatal" role="status">
          Game paused. Reconnecting to the host…
        </p>
      </div>
    );
  }
  if (ui.connection.value === 'error') {
    return (
      <div class="overlay">
        <p class="fatal">
          {ui.notices.value.at(-1)?.text ??
            'The game session could not start. See the console for details.'}
        </p>
      </div>
    );
  }
  if (view?.pausedByHost)
    return (
      <>
        <div class="overlay">
          <section class="fatal" aria-labelledby="pause-title">
            <div role="status">
              <h2 id="pause-title">Game paused</h2>
            </div>
            {view.you.isHost && actions.setPaused ? (
              <button type="button" class="button" onClick={() => actions.setPaused?.(false)}>
                Resume game
              </button>
            ) : (
              <p>Waiting for the host to resume.</p>
            )}
          </section>
        </div>
        <Notices ui={ui} />
      </>
    );
  // Walking in to the table: the choices and the play panel wait until you are seated.
  const arriving = ui.arriving.value;
  return (
    <>
      <Hud ui={ui} gm={gm} actions={{ ...actions, changeGameMaster: () => gmSelection.reopen() }} />
      {!arriving && !gmSelection.open.value && !choosingCharacter && (
        <PlayPanel
          quiet={() => voice.skip()}
          ui={ui}
          play={play}
          combat={combat}
          character={character.value}
          newGame={newGame}
          handouts={handouts}
        />
      )}
      {!arriving && !gmSelection.open.value && !choosingCharacter && <VoicePanel voice={voice} />}
      {!gmSelection.open.value && !choosingCharacter && <HandoutReaderPanel reader={handouts} />}
      {!arriving && choosingCharacter && characterChoice && (
        <CharacterChoiceScreen model={characterChoice} />
      )}
      {!arriving && choosingGm && <GmSelectionScreen model={gmSelection} />}
      <Subtitles ui={ui} />
      {ui.perfVisible.value && <PerfOverlay ui={ui} />}
      {ui.helpOpen.value && (
        <HelpPanel
          bindings={keyBindings}
          renderPercent={ui.renderPercent}
          frameLimit={ui.frameLimit}
          limitBackground={ui.limitBackground}
          readingPercent={ui.readingPercent}
          tableHeight={ui.tableHeight}
          walkPercent={ui.walkPercent}
          snapTurn={ui.snapTurn}
          dragLookOnly={ui.dragLookOnly}
          walkFov={ui.walkFov}
          characterEyeLevel={ui.characterEyeLevel}
          lookPercent={ui.lookPercent}
          invertLook={ui.invertLook}
          watchRolls={ui.watchRolls}
          onClose={actions.toggleHelp}
        />
      )}
      <Notices ui={ui} />
      <Tooltip ui={ui} />
    </>
  );
}
