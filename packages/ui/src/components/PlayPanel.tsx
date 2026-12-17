import { TERMS } from '@btb/core';
import type { IntentType } from '@btb/rules';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AdventureChoice } from '@btb/protocol';
import type { HandoutReader } from '../view-models/adventure';
import { signed, type CharacterSheet } from '../view-models/character';
import type { CombatModel } from '../view-models/combat';
import { CharacterSheetBody } from './CharacterSheetView';
import { CombatPanel } from './CombatPanel';
import { ResourceTrackerView } from './ResourceTrackerView';
import { INTENT_LABELS, secondsLeft, type PlayModel, type RollPrompt } from '../view-models/play';
import type { UiState } from '../view-models/ui-state';

export interface PlayPanelProps {
  readonly ui: UiState;
  readonly play: PlayModel;
  readonly character: CharacterSheet | undefined;
  /** The fight, when there is one (ADR 0035). */
  readonly combat?: CombatModel | undefined;
  /** Starts over from the beginning, back to choosing a GM: the adventure picked, or this one. */
  readonly newGame: (adventureId?: string) => void;
  /** Opens a known handout again (task #87). */
  readonly handouts: HandoutReader;
}

const INTENTS = Object.keys(INTENT_LABELS) as IntentType[];

/**
 * The text play loop on the desktop (phase 3): what happened, what you can do now, the roll when
 * the GM asks for one, and what your character knows.
 */
export function PlayPanel({ ui, play, character, combat, newGame, handouts }: PlayPanelProps) {
  const view = ui.view.value;
  if (!view?.gameMasterId) return null;
  return (
    <aside class="play" aria-label="Play">
      <Status play={play} />
      {view.objectives.map((objective) => (
        <p
          key={objective.id}
          class={`play__objective ${objective.complete ? 'play__objective--done' : ''}`}
        >
          <span class="play__label">
            {objective.complete ? 'Done' : objective.optional ? 'Optional' : 'Objective'}
          </span>{' '}
          {objective.text}
        </p>
      ))}
      {view.adventureState.length > 0 && (
        <ul class="play__state" aria-label="Situation">
          {view.adventureState.map((entry) => (
            <li key={entry.id}>
              <span class="play__label">{entry.label}</span> {entry.value}
            </li>
          ))}
        </ul>
      )}
      {view.ending && (
        <p class="play__objective play__objective--done" role="status">
          {view.ending.text}
        </p>
      )}
      {combat && <CombatPanel combat={combat} />}
      <Log play={play} actor={character?.name ?? 'your character'} />
      {play.canSkip.value && (
        <button
          type="button"
          class="button button--small button--ghost play__skip"
          onClick={play.skip}
        >
          Skip narration
        </button>
      )}
      {play.rollPrompt.value ? (
        <RollPanel play={play} prompt={play.rollPrompt.value} />
      ) : (
        <ActionEntry play={play} />
      )}
      <details class="play__drawer">
        <summary>Journal ({view.journal.length})</summary>
        {view.journal.length === 0 ? (
          <p class="play__empty">Nothing learned yet.</p>
        ) : (
          <ul class="play__journal">
            {view.journal.map((entry, index) => (
              // Two entries may share a title (two secrets with one name): the index keeps both.
              <li key={`${index}-${entry.kind}-${entry.title}`}>
                <strong>{entry.title.charAt(0).toUpperCase() + entry.title.slice(1)}</strong>
                {entry.private && <span class="badge">Only you</span>}
                <p>{entry.text}</p>
              </li>
            ))}
          </ul>
        )}
      </details>
      {view.handouts.length > 0 && (
        <details class="play__drawer">
          <summary>Handouts ({view.handouts.length})</summary>
          <ul class="play__journal">
            {view.handouts.map((handout) => (
              <li key={handout.id} class="play__handout">
                <strong>{handout.title}</strong>
                {handout.private && <span class="badge">Only you</span>}
                <button
                  type="button"
                  class="button button--small button--ghost"
                  aria-label={`Read ${handout.title}`}
                  onClick={() => handouts.show(handout.id)}
                >
                  Read
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {character && <CharacterCard sheet={character} play={play} />}
      <NewGame
        newGame={newGame}
        adventures={ui.adventures.value}
        currentAdventureId={view.adventureId}
      />
    </aside>
  );
}

function Status({ play }: { readonly play: PlayModel }) {
  const busy = play.status.value.startsWith('The table') ? '' : 'play__status--busy';
  return (
    <p class={`play__status ${busy}`} role="status" aria-live="polite">
      <span class="play__dot" aria-hidden="true" />
      {play.status.value}
    </p>
  );
}

function Log({ play, actor }: { readonly play: PlayModel; readonly actor: string }) {
  const end = useRef<HTMLLIElement>(null);
  const entries = play.log.value;
  const last = entries[entries.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [entries.length, last?.text.length]);
  return (
    <ol class="play__log" aria-label="What has happened" aria-live="polite">
      {entries.length === 0 && (
        <li class="play__empty">
          Describe what {actor} does in your own words. The {TERMS.gameMaster} decides what happens.
        </li>
      )}
      {entries.map((entry) => (
        <li key={entry.key} class={`play__entry play__entry--${entry.kind}`}>
          {entry.private && <span class="badge">Only you</span>}
          {entry.title && <strong class="play__entry-title">{entry.title}. </strong>}
          {entry.text}
        </li>
      ))}
      <li ref={end} class="play__end" aria-hidden="true" />
    </ol>
  );
}

function ActionEntry({ play }: { readonly play: PlayModel }) {
  const question = play.clarification.value;
  const blocked = question ? null : play.blocked.value;
  const send = (): void => (question ? play.answer() : play.declare());
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };
  const chosen = new Set(play.targetIds.value);
  const route = play.route.value.kind;
  return (
    <form
      class="play__entry-form"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {question && (
        <p class="play__question">
          <span class="play__label">{TERMS.gameMaster} asks</span> {question.question}
        </p>
      )}
      <label class="play__sr" for="play-text">
        {question ? 'Your answer' : 'What do you do?'}
      </label>
      <textarea
        id="play-text"
        class="play__text"
        rows={2}
        maxLength={500}
        placeholder={
          question
            ? 'Answer in your own words…'
            : 'What do you do? e.g. “I ask the old warden about the crypt.”'
        }
        value={play.draft.value}
        disabled={blocked !== null}
        onInput={(event) => {
          play.draft.value = event.currentTarget.value;
        }}
        onKeyDown={onKey}
      />
      {!question && (
        <>
          <div class="play__chips" role="group" aria-label="Kind of action">
            <button
              type="button"
              class="chip chip--engine"
              title={`Ask the ${TERMS.gameMaster} what you can see here. No roll.`}
              aria-pressed={route === 'look'}
              onClick={() => {
                play.chosenRoute.value = 'look';
                play.chosenIntent.value = null;
              }}
            >
              What do I see?
            </button>
            <button
              type="button"
              class="chip chip--engine"
              title="Walk into a room you name, like a click on the board."
              aria-pressed={route === 'move'}
              onClick={() => {
                play.chosenRoute.value = 'move';
                play.chosenIntent.value = null;
              }}
            >
              Go there
            </button>
            {INTENTS.map((type) => (
              <button
                key={type}
                type="button"
                class="chip"
                aria-pressed={route === 'intent' && play.intentType.value === type}
                onClick={() => {
                  play.chosenRoute.value = 'intent';
                  play.chosenIntent.value = type;
                }}
              >
                {INTENT_LABELS[type]}
              </button>
            ))}
          </div>
          {route === 'intent' && play.targets.value.length > 0 && (
            <div class="play__chips" role="group" aria-label="Aimed at">
              {play.targets.value.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  class="chip chip--target"
                  aria-pressed={chosen.has(target.id)}
                  onClick={() => play.toggleTarget(target.id)}
                >
                  {target.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div class="play__send">
        <span class="play__hint">{blocked ?? 'Enter to send, Shift+Enter for a new line.'}</span>
        <button
          type="submit"
          class="button"
          disabled={blocked !== null || play.draft.value.trim() === ''}
        >
          {question ? 'Answer' : 'Act'}
        </button>
      </div>
    </form>
  );
}

function useNow(play: PlayModel, active: boolean): number {
  const [now, setNow] = useState(() => play.hostNow());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(play.hostNow()), 250);
    return () => clearInterval(timer);
  }, [active, play]);
  return now;
}

function RollPanel({ play, prompt }: { readonly play: PlayModel; readonly prompt: RollPrompt }) {
  const now = useNow(play, prompt.deadlineAt !== null);
  const left = secondsLeft(prompt.deadlineAt, now);
  const manual = play.rollMethod.value === 'manual';
  const values = play.manualValues.value;
  const problem = play.manualProblem.value;
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (manual) first.current?.focus();
  }, [manual, prompt.adjudicationId]);
  const total = prompt.modifiers.reduce((sum, m) => sum + m.value, 0);
  return (
    <section class="roll" aria-labelledby="roll-title">
      <h2 id="roll-title" class="roll__title">
        Roll {prompt.label}
        {prompt.dc !== undefined && <span class="roll__dc">DC {prompt.dc}</span>}
      </h2>
      <p class="roll__dice">
        {prompt.dice}
        {prompt.advantage !== 'none' && (
          <span class="badge">
            {prompt.advantage === 'advantage' ? 'Advantage' : 'Disadvantage'}
          </span>
        )}
        {prompt.edges.length > 0 && <span class="roll__edges"> {edgeText(prompt)}</span>}
        {prompt.modifiers.length > 0 && (
          <span class="roll__mods">
            {' '}
            {prompt.modifiers.map((m) => `${m.label} ${signed(m.value)}`).join(', ')} (total{' '}
            {signed(total)})
          </span>
        )}
      </p>
      <div class="roll__methods" role="radiogroup" aria-label="How to roll">
        <button
          type="button"
          role="radio"
          class="chip"
          aria-checked={!manual}
          onClick={() => {
            play.rollMethod.value = 'virtual';
          }}
        >
          Roll for me
        </button>
        <button
          type="button"
          role="radio"
          class="chip"
          aria-checked={manual}
          onClick={() => {
            play.rollMethod.value = 'manual';
          }}
        >
          Enter my own dice
        </button>
      </div>
      {manual ? (
        <form
          class="roll__manual"
          onSubmit={(event) => {
            event.preventDefault();
            play.submitManual();
          }}
        >
          <p class="roll__help">
            Roll your real dice and enter each one as it landed. The game adds the modifiers
            {prompt.advantage !== 'none' ? ' and keeps the right die' : ''}.
          </p>
          <div class="roll__slots">
            {prompt.slots.map((sides, index) => {
              const value = values[index] ?? '';
              return (
                <label
                  key={index}
                  class={`roll__slot ${value.trim() === '' ? 'roll__slot--empty' : ''}`}
                >
                  <span>d{sides}</span>
                  <input
                    {...(index === 0 ? { ref: first } : {})}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={sides}
                    value={value}
                    aria-label={`Die ${index + 1}, a d${sides}`}
                    onInput={(event) => {
                      const next = [...values];
                      while (next.length < prompt.slots.length) next.push('');
                      next[index] = event.currentTarget.value;
                      play.manualValues.value = next;
                    }}
                  />
                </label>
              );
            })}
          </div>
          <p class="roll__problem" aria-live="polite">
            {problem && values.some((v) => v.trim() !== '') ? problem : ''}
          </p>
          <button type="submit" class="button" disabled={problem !== null}>
            Confirm dice
          </button>
        </form>
      ) : (
        <button type="button" class="button roll__button" onClick={play.rollVirtual}>
          Roll {prompt.dice}
        </button>
      )}
      <p class="roll__footer">
        {left !== null && <span>Rolls itself in {left} s.</span>}{' '}
        <label class="roll__default">
          <input
            type="checkbox"
            checked={play.defaultMethod.value === play.rollMethod.value}
            onChange={() => play.setDefaultMethod(play.rollMethod.value)}
          />{' '}
          Always start with “{manual ? 'Enter my own dice' : 'Roll for me'}”
        </label>
      </p>
    </section>
  );
}

function CharacterCard({
  sheet,
  play,
}: {
  readonly sheet: CharacterSheet;
  readonly play: PlayModel;
}) {
  const tracker = play.tracker.value;
  return (
    <details class="play__drawer">
      <summary>
        {sheet.name}
        {tracker && ` · ${tracker.hitPoints.remaining}/${tracker.hitPoints.maximum} HP`}
      </summary>
      {tracker && <ResourceTrackerView tracker={tracker} correct={play.correctResource} />}
      <CharacterSheetBody sheet={sheet} />
    </details>
  );
}

/**
 * Starts a new game, with a picker when there is more than one adventure (ADR 0024, R7): the
 * server's list (private adventures included, by title only) or the bundled public ones.
 */
function NewGame({
  newGame,
  adventures,
  currentAdventureId,
}: {
  readonly newGame: (adventureId?: string) => void;
  readonly adventures: readonly AdventureChoice[];
  readonly currentAdventureId: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [picked, setPicked] = useState(currentAdventureId);
  const choosing = adventures.length > 1;
  return (
    <div class="play__new-game">
      {confirming ? (
        <>
          {choosing && (
            <label class="play__adventure">
              Adventure{' '}
              <select
                class="hud__select"
                value={picked}
                onChange={(event) => setPicked((event.target as HTMLSelectElement).value)}
              >
                {adventures.map((adventure) => (
                  <option key={adventure.id} value={adventure.id}>
                    {adventure.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span>Start over? This adventure’s progress is lost.</span>
          <button
            type="button"
            class="button button--small"
            onClick={() => newGame(choosing ? picked : undefined)}
          >
            Start over
          </button>
          <button
            type="button"
            class="button button--small button--ghost"
            onClick={() => setConfirming(false)}
          >
            Keep playing
          </button>
        </>
      ) : (
        <button
          type="button"
          class="button button--small button--ghost"
          onClick={() => setConfirming(true)}
        >
          New game
        </button>
      )}
    </div>
  );
}

/** "Disadvantage: Chain Mail (Stealth)", or both sides and that they cancel (SRD 5.2.1 p. 8). */
function edgeText(prompt: RollPrompt): string {
  const side = (effect: 'advantage' | 'disadvantage'): string =>
    prompt.edges
      .filter((e) => e.effect === effect)
      .map((e) => e.label)
      .join(', ');
  const advantage = side('advantage');
  const disadvantage = side('disadvantage');
  if (advantage && disadvantage) {
    return `(Advantage: ${advantage}; Disadvantage: ${disadvantage}; they cancel)`;
  }
  return advantage ? `(${advantage})` : `(${disadvantage})`;
}
