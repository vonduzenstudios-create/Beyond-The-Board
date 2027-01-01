import type { GameMasterProfile } from '@btb/content';
import { TERMS } from '@btb/core';
import type { UiState } from '../view-models/ui-state';

export interface HudActions {
  readonly focusCharacter?: (id: string) => void;
  readonly changeGameMaster: () => void;
  readonly toggleGrid: () => void;
  readonly togglePerf: () => void;
  readonly setPaused?: (paused: boolean) => void;
  readonly toggleHelp: () => void;
  readonly resetBoard: () => void;
  readonly enterVr: () => void;
  /** On a game server: switch the GM's model (host only). */
  readonly selectGmModel?: (profile: string) => void;
}

/** A slim top bar. Most information is contextual, not permanent HUD (PROJECT_VISION.md §15). */
export function Hud({
  ui,
  gm,
  actions,
}: {
  readonly ui: UiState;
  readonly gm: GameMasterProfile | undefined;
  readonly actions: HudActions;
}) {
  const view = ui.view.value;
  const busy = !!(
    view?.attention ||
    view?.queue.length ||
    view?.locations.some((board) => board.encounter?.roll)
  );
  const characters =
    view?.locations?.flatMap((board) =>
      board.creatures
        .filter(
          (c) => c.controlledBy === view.you.playerId && view.you.characterIds.includes(c.entityId),
        )
        .map((c) => ({ id: c.entityId, name: c.name, location: board.location.name })),
    ) ?? [];
  // Only the controller's other boards can request a change of focus.
  // A pending roll takes precedence over the character whose turn it is.
  const otherBoard =
    characters.length > 1 && actions.focusCharacter && view && !view.attention
      ? view.locations.find((board) => board.location.id !== view.location.id && board.encounter)
      : undefined;
  const waiting = otherBoard?.encounter;
  const prompt = waiting?.roll ?? waiting?.turn;
  const next = prompt?.yours
    ? otherBoard?.creatures.find(
        (c) =>
          c.entityId === prompt.creatureId &&
          c.controlledBy === view?.you.playerId &&
          view?.you.characterIds.includes(c.entityId),
      )
    : undefined;
  const notice =
    next && otherBoard
      ? (waiting?.roll ? 'Roll waiting for ' : 'Turn waiting for ') +
        next.name +
        ' · ' +
        otherBoard.location.name
      : undefined;
  const xr = ui.xrStatus.value;
  const vrLabel =
    xr === 'supported'
      ? 'Enter VR'
      : xr === 'active'
        ? 'In VR'
        : xr === 'insecure-context'
          ? 'VR needs HTTPS'
          : xr === 'checking'
            ? 'Checking VR…'
            : 'VR not available';
  return (
    <header class="hud">
      <span class="hud__brand">{TERMS.productName}</span>
      {view &&
        (characters.length > 1 && actions.focusCharacter ? (
          <>
            <label class="hud__location hud__focus">
              Play as
              <select
                class="hud__select"
                aria-describedby={notice ? 'hud-other-board' : undefined}
                value={view.you.characterIds[0]}
                onChange={(event) => actions.focusCharacter?.(event.currentTarget.value)}
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.location}
                  </option>
                ))}
              </select>
            </label>
            <span role="status" id="hud-other-board" class="hud__next">
              {notice}
            </span>
          </>
        ) : (
          <span class="hud__location">{view.location.name}</span>
        ))}
      <span class="hud__gm">
        {gm ? (
          <>
            {characters.length > 1 ? TERMS.gameMasterShort : TERMS.gameMaster}:{' '}
            <strong>{gm.name}</strong>
            {characters.length < 2 && gm.title}
          </>
        ) : (
          `No ${TERMS.gameMaster} chosen`
        )}
        {view?.you.isHost && (
          <button
            type="button"
            class="button button--small button--ghost"
            onClick={actions.changeGameMaster}
          >
            Change
          </button>
        )}
      </span>
      {!ui.server.value && <span class="hud__model">Free · Scripted GM</span>}
      {ui.server.value && (
        <GmModel
          ui={ui}
          isHost={view?.you.isHost ?? false}
          {...(actions.selectGmModel ? { select: actions.selectGmModel } : {})}
        />
      )}
      <span class="hud__actions">
        {view?.you.isHost && view.gameMasterId && actions.setPaused && !ui.arriving.value && (
          <button
            type="button"
            class="button button--small button--ghost"
            disabled={busy}
            title={busy ? 'Wait for the pending roll or ruling.' : 'Pause the game for everyone.'}
            onClick={() => actions.setPaused?.(true)}
          >
            Pause game
          </button>
        )}
        <button
          type="button"
          class="button button--small button--ghost"
          aria-pressed={ui.gridVisible.value}
          onClick={actions.toggleGrid}
        >
          Grid
        </button>
        <button
          type="button"
          class="button button--small button--ghost"
          onClick={actions.resetBoard}
        >
          Reset board
        </button>
        <button
          type="button"
          class="button button--small button--ghost"
          aria-pressed={ui.perfVisible.value}
          onClick={actions.togglePerf}
        >
          Perf
        </button>
        <button
          type="button"
          class="button button--small button--ghost"
          aria-pressed={ui.helpOpen.value}
          onClick={actions.toggleHelp}
        >
          Help
        </button>
        <button
          type="button"
          class="button button--small"
          disabled={xr !== 'supported'}
          onClick={actions.enterVr}
        >
          {vrLabel}
        </button>
      </span>
    </header>
  );
}

function usd(value: number): string {
  return `$${value < 10 ? value.toFixed(2) : value.toFixed(0)}`;
}

/** Which model the GM runs on (server play), and what the AI has cost so far. */
function GmModel({
  ui,
  isHost,
  select,
}: {
  readonly ui: UiState;
  readonly isHost: boolean;
  readonly select?: (profile: string) => void;
}) {
  const info = ui.server.value;
  if (!info) return null;
  const { gm, spend } = info;
  const spendTitle = !('dayUsd' in spend)
    ? 'Cost of this game. The host manages the shared playtest budget.'
    : `This session ${usd(spend.sessionUsd)} of ${usd(spend.sessionLimitUsd)}, ` +
      `today ${usd(spend.dayUsd)} of ${usd(spend.dailyLimitUsd)}, ` +
      `this month ${usd(spend.monthUsd)} of ${usd(spend.monthlyLimitUsd)}` +
      (spend.unknownUsd > 0 ? `, ${usd(spend.unknownUsd)} with unknown outcome` : '');
  return (
    <span class="hud__model">
      <label>
        {TERMS.gameMasterShort} model{' '}
        {isHost && select ? (
          <select
            class="hud__select"
            value={gm.profile}
            onChange={(event) => select(event.currentTarget.value)}
          >
            {gm.choices.map((choice) => (
              <option
                key={choice.profile}
                value={choice.profile}
                disabled={choice.unavailable !== undefined}
                title={choice.unavailable}
              >
                {choice.label}
                {choice.unavailable !== undefined ? ' (unavailable)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <strong>{gm.label}</strong>
        )}
      </label>
      {gm.paid && (
        <span class="hud__spend" title={spendTitle}>
          {'dayUsd' in spend
            ? `AI today ${usd(spend.dayUsd)} / ${usd(spend.dailyLimitUsd)}`
            : `AI this game ${usd(spend.sessionUsd)}`}
        </span>
      )}
    </span>
  );
}
