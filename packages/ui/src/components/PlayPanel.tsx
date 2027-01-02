import { TERMS } from '@btb/core';
import type { IntentType } from '@btb/rules';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { offerPrice, type AdventureChoice } from '@btb/protocol';
import type { HandoutReader } from '../view-models/adventure';
import { signed, type CharacterSheet } from '../view-models/character';
import type { CombatModel } from '../view-models/combat';
import { CharacterSheetBody } from './CharacterSheetView';
import { AdventureTools } from './AdventureTools';
import { Dictation } from './Dictation';
import { ThrowButton } from './ThrowButton';
import { CombatPanel } from './CombatPanel';
import { SurvivalPanel } from './SurvivalPanel';
import { ResourceTrackerView } from './ResourceTrackerView';
import {
  doorAction,
  doorDestination,
  currentRegion,
  objectsHere,
  INTENT_LABELS,
  secondsLeft,
  type PlayModel,
  type RollPrompt,
} from '../view-models/play';
import type { UiState } from '../view-models/ui-state';

export interface PlayPanelProps {
  readonly quiet?: (() => void) | undefined;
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
export function PlayPanel({
  ui,
  play,
  character,
  combat,
  newGame,
  handouts,
  quiet,
}: PlayPanelProps) {
  const view = ui.view.value;
  if (!view?.gameMasterId) return null;
  const inspected = view.creatures.find((c) => c.entityId === ui.inspectedCreatureId.value);
  const offers = view.offers?.filter((o) => o.actorId === play.actorId.value);
  const nearby = objectsHere(view, play.actorId.value);
  const stairs = view.location.stairs?.find(
    (s) =>
      s.from === currentRegion(view, play.actorId.value) &&
      !view.objects.some(
        (o) =>
          o.kind === 'door' &&
          o.state !== 'open' &&
          o.state !== 'broken' &&
          doorDestination(view, play.actorId.value, { ...o, state: 'open' })?.regionId === s.via,
      ),
  );
  return (
    <aside
      class={view.encounter ? 'play play--battle' : 'play'}
      aria-label="Play"
      style={{ '--reading-scale': String(ui.readingPercent.value / 100) }}
    >
      {combat && <CombatPanel combat={combat} play={play} facing={ui.walkFacing} />}
      {combat && <SurvivalPanel view={view} combat={combat} />}
      {inspected && inspected.controlledBy !== view.you.playerId && (
        <section class="play__drawer" aria-label="Miniature">
          <button
            type="button"
            onClick={() => {
              ui.inspectedCreatureId.value = null;
            }}
            aria-label="Close inspection"
          >
            Close
          </button>
          <strong>{inspected.name}</strong>
          {inspected.description && <p>{inspected.description}</p>}
          <p>
            {[inspected.down ? 'Down' : inspected.attitude, ...inspected.effects]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </section>
      )}
      {character && (
        <CharacterCard key={play.actorId.value} ui={ui} sheet={character} play={play} />
      )}
      <AdventureTools
        facing={ui.walkFacing}
        shortcutsPaused={ui.helpOpen.value}
        key={view.adventureId}
        view={view}
        combat={combat}
        character={character}
        play={play}
        handouts={handouts}
      />
      {!view.encounter && <Status play={play} />}
      {!view.encounter &&
        nearby
          .filter((o) => o.kind === 'feature' && o.use === 'read')
          .map((o) => (
            <button
              key={o.id}
              type="button"
              class="button button--small button--ghost"
              disabled={!!play.blocked.value || !!play.draft.value.trim()}
              onClick={() => {
                play.chosenTargets.value = [o.id];
                play.chosenIntent.value = 'search';
                play.chosenRoute.value = 'intent';
                play.draft.value = 'I examine the ' + o.name.toLowerCase() + '.';
                play.declare();
              }}
            >
              Read {o.name}
            </button>
          ))}
      {!view.encounter && (stairs || nearby.some((o) => o.kind === 'door')) && (
        <div class="play__doors" aria-label="Doors">
          {nearby
            .filter((o) => o.kind === 'door')
            .map((door) => {
              const to = doorDestination(view, play.actorId.value, door);
              return (
                <span key={door.id} class="play__door">
                  {door.use !== 'passage' && (
                    <button
                      class="button button--small"
                      type="button"
                      disabled={!!play.blocked.value}
                      onClick={() => play.useDoor(door.id)}
                    >
                      {doorAction(view, play.actorId.value, door)}
                    </button>
                  )}
                  {to?.name && to.regionId !== stairs?.via && door.state === 'open' && (
                    <button
                      class="button button--small"
                      type="button"
                      disabled={!!view.attention || !!play.blocked.value}
                      onClick={() => play.useDoor(door.id, undefined, true)}
                    >
                      Go to {to.name}
                    </button>
                  )}
                </span>
              );
            })}
          {stairs && (
            <button
              type="button"
              class="button button--small"
              disabled={!!view.attention || !!play.blocked.value}
              onClick={() => play.travel(stairs.via)}
            >
              {stairs.label}
            </button>
          )}
        </div>
      )}
      {!view.encounter && !!offers?.length && (
        <details class="play__goals play__offers">
          <summary>Offers &amp; prices ({offers.length})</summary>
          {offers.map((quote) => {
            const name = view.creatures.find((c) => c.entityId === quote.npcId)?.name;
            const done = quote.status === 'settled';
            const accepted = quote.status === 'accepted';
            const status = done
              ? 'Settled'
              : accepted
                ? quote.canSettle
                  ? 'Ready to settle'
                  : 'Agreed · conditions pending'
                : quote.canHaggle
                  ? 'Negotiable'
                  : quote.status === 'improved'
                    ? 'Negotiated'
                    : 'Fixed';
            return (
              <section class="play__objective" key={quote.npcId + ':' + quote.label}>
                <span class="play__label">
                  {name} · {quote.scope === 'party' ? 'Party' : 'Individual'} · {status}
                </span>
                <strong>
                  {quote.label} · {quote.kind === 'reward' ? 'Reward' : 'Cost'} {offerPrice(quote)}
                </strong>
                <div>{quote.terms}</div>
                <div class="play__door">
                  {quote.canHaggle && (
                    <button
                      type="button"
                      class="button button--small"
                      disabled={!!play.blocked.value}
                      onClick={() => play.chooseOffer(quote, 'haggle')}
                    >
                      Haggle once
                    </button>
                  )}
                  {!done && !accepted && (
                    <button
                      type="button"
                      class="button button--small"
                      disabled={!!play.blocked.value}
                      onClick={() => play.chooseOffer(quote, 'accept')}
                    >
                      Accept {offerPrice(quote)}
                    </button>
                  )}
                  {quote.canSettle && (
                    <button
                      type="button"
                      class="button button--small"
                      disabled={!!play.blocked.value}
                      onClick={() => play.chooseOffer(quote, 'settle')}
                    >
                      Settle {offerPrice(quote)}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
          <small>Settlement records the agreement only. Coins and items stay in place.</small>
        </details>
      )}
      {!view.encounter && (
        <details class="play__goals">
          <summary>Objectives &amp; progress</summary>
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
        </details>
      )}
      {view.ending && (
        <p class="play__objective play__objective--done" role="status">
          {view.ending.text}
        </p>
      )}
      <Log
        play={play}
        actor={character?.name ?? 'your character'}
        readingPercent={ui.readingPercent.value}
      />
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
        <RollPanel
          key={play.rollPrompt.value.entryKey}
          play={play}
          prompt={play.rollPrompt.value}
        />
      ) : (
        <ActionEntry play={play} ui={ui} quiet={quiet} fighting={!!view.encounter} />
      )}
      {!view.encounter && (
        <NewGame
          newGame={newGame}
          adventures={ui.adventures.value}
          currentAdventureId={view.adventureId}
        />
      )}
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

function Log({
  play,
  actor,
  readingPercent,
}: {
  readonly play: PlayModel;
  readonly actor: string;
  readonly readingPercent: number;
}) {
  const log = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const [readingBack, setReadingBack] = useState(false);
  function follow(latest: boolean) {
    if (atEnd.current === latest) return;
    atEnd.current = latest;
    setReadingBack(!latest);
  }
  const entries = play.log.value;
  const last = entries[entries.length - 1];
  useLayoutEffect(() => {
    const list = log.current;
    if (!list) return;
    // A roll, a new turn or a different input method changes the height available
    // to the log even if the transcript is identical. Respect someone reading back.
    let height = list.clientHeight;
    const remember = () => {
      // A changing layout can clamp scrollTop and fire scroll before ResizeObserver.
      // Keep the reader's previous choice until the new height has settled.
      if (list.clientHeight !== height) return;
      follow(list.scrollHeight - list.clientHeight - list.scrollTop < 2);
    };
    const resize = new ResizeObserver(() => {
      height = list.clientHeight;
      if (list.scrollHeight <= height + 1) follow(true);
      if (atEnd.current) list.scrollTop = list.scrollHeight;
    });
    resize.observe(list);
    list.addEventListener('scroll', remember);
    return () => {
      resize.disconnect();
      list.removeEventListener('scroll', remember);
    };
  }, []);
  useLayoutEffect(() => {
    // Follow new entries inside the log without scrolling the player's controls away.
    const list = log.current;
    if (!list) return;
    if (list.scrollHeight <= list.clientHeight + 1) follow(true);
    if (atEnd.current) list.scrollTop = list.scrollHeight;
  }, [entries.length, last?.key, last?.text, readingPercent]);
  return (
    <>
      <ol
        ref={log}
        class="play__log"
        aria-label="What has happened"
        aria-live="polite"
        tabIndex={0}
        data-scroll-panel=""
      >
        {entries.length === 0 && (
          <li class="play__empty">
            Describe what {actor} does in your own words. The {TERMS.gameMaster} decides what
            happens.
          </li>
        )}
        {entries.map((entry) => (
          <li key={entry.key} class={`play__entry play__entry--${entry.kind}`}>
            {entry.private && <span class="badge">Only you</span>}
            {entry.title && <strong class="play__entry-title">{entry.title}. </strong>}
            {entry.text}
          </li>
        ))}
      </ol>
      {readingBack && (
        <button
          type="button"
          class="chip play__latest"
          data-scroll-panel=""
          onClick={() => {
            const list = log.current;
            if (!list) return;
            follow(true);
            list.scrollTop = list.scrollHeight;
            list.focus({ preventScroll: true });
          }}
        >
          Jump to latest
        </button>
      )}
    </>
  );
}

function ActionEntry({
  play,
  ui,
  quiet,
  fighting,
}: {
  readonly play: PlayModel;
  readonly ui: UiState;
  quiet?: (() => void) | undefined;
  readonly fighting: boolean;
}) {
  const question = play.clarification.value;
  const field = useRef<HTMLTextAreaElement>(null);
  const hasChoices =
    play.chosenRoute.value !== null ||
    play.chosenIntent.value !== null ||
    play.chosenTargets.value !== null;
  const blocked = question ? null : play.blocked.value;
  const send = (): void => (question ? play.answer() : play.declare());
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) send();
    }
  };
  const chosen = new Set(play.targetIds.value);
  const suggested = play.route.value;
  const route = suggested.kind;
  const order = !question && suggested.kind === 'combat' ? suggested : undefined;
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
      <Dictation play={play} ui={ui} disabled={blocked !== null} quiet={quiet} />
      <label class="play__sr" for="play-text">
        {question ? 'Your answer' : 'What do you do?'}
      </label>
      <textarea
        ref={field}
        id="play-text"
        class="play__text"
        rows={2}
        maxLength={500}
        placeholder={
          question
            ? 'Answer in your own words…'
            : fighting
              ? 'Try “I attack the nearest foe” or ask a question…'
              : 'Say something or describe an action…'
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
          <details class="play__intent">
            <summary>
              Action ·{' '}
              {suggested.kind === 'combat'
                ? suggested.label
                : route === 'intent'
                  ? INTENT_LABELS[play.intentType.value]
                  : route === 'look'
                    ? 'Look around'
                    : 'Move'}
            </summary>
            <div class="play__chips" role="group" aria-label="Kind of action">
              {hasChoices && (
                <button
                  type="button"
                  class="chip chip--engine"
                  disabled={blocked !== null}
                  onClick={() => {
                    play.resetChoices();
                    field.current?.focus();
                  }}
                >
                  Restore suggested action and targets
                </button>
              )}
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
          </details>
          {route === 'intent' &&
            (!fighting || play.draft.value.trim()) &&
            play.targets.value.length > 0 && (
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
      {order?.choices && (
        <div
          class="play__chips"
          role="group"
          aria-label={
            order.choices[0]?.command.type === 'CombatAction'
              ? 'Choose action target'
              : 'Choose attack target'
          }
        >
          {order.choices.map((target) => (
            <button
              type="button"
              key={target.slot}
              class="chip chip--target"
              title={target.problem}
              disabled={!!blocked || !!target.problem}
              onClick={() => play.declare(target)}
            >
              {target.name} · {target.slot}
              {target.feet !== undefined && ' · ' + target.feet + ' ft'}
              {target.problemLabel ? ' · ' + target.problemLabel : target.cover}
            </button>
          ))}
        </div>
      )}
      <div class="play__send">
        <span class="play__hint">
          {blocked ??
            (order?.choices
              ? 'Pick a target above or name its slot.'
              : 'Enter to send, Shift+Enter for a new line.')}
        </span>
        <button
          type="submit"
          class="button"
          disabled={
            blocked !== null || play.draft.value.trim() === '' || (!!order && !order.command)
          }
        >
          {question
            ? 'Answer'
            : order?.command?.type === 'CombatAttack'
              ? 'Attack'
              : order?.command?.type === 'CombatAction' && order.command.payload.action === 'cast'
                ? 'Cast'
                : 'Act'}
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
  const method = play.rollMethod;
  const manual = method.value === 'manual';
  const faces = play.manualValues;
  const bonus = play.tacticalDie;
  const values = faces.value;
  const current = () => play.rollPrompt.peek()?.entryKey === prompt.entryKey;
  const problem = play.manualProblem.value;
  const first = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (manual) first.current?.focus({ preventScroll: true });
    // A long combat roster or an open character sheet can push even the first
    // roll below the fold. Reveal it once per prompt or method, never on a timer tick.
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [manual, prompt.adjudicationId, prompt.combat?.characterId]);
  const total = prompt.modifiers.reduce((sum, m) => sum + m.value, 0);
  return (
    <section ref={panel} class="roll" aria-labelledby="roll-title">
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
            method.value = 'virtual';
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
            method.value = 'manual';
          }}
        >
          Enter my own dice
        </button>
      </div>
      {prompt.tacticalMind && (
        <label class="roll__help">
          <input
            type="checkbox"
            checked={play.useTacticalMind.value}
            onChange={(e) => {
              if (current()) play.setTacticalMind(e.currentTarget.checked);
            }}
          />
          Tactical Mind · Add 1d10 if I fail. Spend one Second Wind only if that turns failure into
          success.
        </label>
      )}
      {manual ? (
        <form
          class="roll__manual"
          onSubmit={(event) => {
            event.preventDefault();
            if (current()) play.submitManual();
          }}
        >
          <p class="roll__help">
            Roll your real dice and enter each one as it landed. The game adds the modifiers
            {prompt.advantage !== 'none' ? ' and keeps the right die' : ''}.
          </p>
          {prompt.savageSetSize && (
            <p class="roll__help">
              Savage Attacker · Enter set A first, then set B. The higher set counts.
              {prompt.slots.length > 2 * prompt.savageSetSize ? ' Enter extra dice once.' : ''}
            </p>
          )}
          {prompt.greatWeaponFighting && (
            <p class="roll__help">
              Great Weapon Fighting · Enter the faces you rolled. The game counts each 1 or 2 as a
              3.
            </p>
          )}
          <div class="roll__slots">
            {prompt.slots.map((sides, index) => {
              const value = values[index] ?? '';
              const n = prompt.savageSetSize;
              const group =
                prompt.bane && index === prompt.slots.length - 1
                  ? 'Bane'
                  : !n
                    ? ''
                    : index < n
                      ? 'Set A'
                      : index < 2 * n
                        ? 'Set B'
                        : 'Extra';
              const number = n && index < 2 * n ? (index % n) + 1 : index + 1 - 2 * (n ?? 0);
              return (
                <label
                  key={index}
                  class={`roll__slot ${value.trim() === '' ? 'roll__slot--empty' : ''}`}
                >
                  <span>
                    {group ? group + ' · ' : ''}d{sides}
                  </span>
                  <input
                    {...(index === 0 ? { ref: first } : {})}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={sides}
                    value={value}
                    aria-label={`${group ? group + ', die' : 'Die'} ${number}, a d${sides}`}
                    onInput={(event) => {
                      const next = [...faces.value];
                      while (next.length < prompt.slots.length) next.push('');
                      next[index] = event.currentTarget.value;
                      faces.value = next;
                    }}
                  />
                </label>
              );
            })}
            {play.useTacticalMind.value && (
              <label class="roll__slot">
                Tactical Mind d10
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10}
                  value={bonus.value}
                  onInput={(e) => {
                    bonus.value = e.currentTarget.value;
                  }}
                />
              </label>
            )}
          </div>
          <p class="roll__problem" aria-live="polite">
            {problem && values.some((v) => v.trim() !== '') ? problem : ''}
          </p>
          <button type="submit" class="button" disabled={problem !== null}>
            Confirm dice
          </button>
        </form>
      ) : (
        <div class="roll__methods">
          <button
            type="button"
            class="button roll__button"
            onClick={() => {
              if (current()) play.rollVirtual();
            }}
          >
            Roll {prompt.dice}
          </button>
          {play.rollOnGlass.value && (
            <ThrowButton submit={play.rollOnGlass.value} floor={play.rollOnFloor.value} />
          )}
        </div>
      )}
      <p class="roll__footer">
        {left !== null && <span>Rolls itself in {left} s.</span>}{' '}
        <label class="roll__default">
          Start new rolls with
          <select
            value={play.defaultMethod.value}
            onChange={(event) => {
              if (!current()) return;
              const next = event.currentTarget.value;
              if (next === 'manual' || next === 'virtual') play.setDefaultMethod(next);
            }}
          >
            <option value="virtual">Roll for me</option>
            <option value="manual">Enter my own dice</option>
          </select>
        </label>
      </p>
    </section>
  );
}

function CharacterCard({
  ui,
  sheet,
  play,
}: {
  readonly sheet: CharacterSheet;
  readonly ui: UiState;
  readonly play: PlayModel;
}) {
  const tracker = play.tracker.value;
  const inspected = ui.inspectedCreatureId.value === play.actorId.value;
  const details = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const drawer = details.current;
    if (!inspected || !drawer || drawer.open) return;
    drawer.open = true;
    return () => {
      drawer.open = false;
    };
  }, [inspected]);
  return (
    <details
      ref={details}
      class="play__drawer"
      onToggle={(event) => {
        if (!event.currentTarget.open && inspected) ui.inspectedCreatureId.value = null;
      }}
    >
      <summary>
        Character sheet · {sheet.name}
        {tracker && ` · ${tracker.hitPoints.remaining}/${tracker.hitPoints.maximum} HP`}
        {!!tracker?.temporaryHp && ` + ${tracker.temporaryHp} temp`}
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
