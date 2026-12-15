import type { GameMasterProfile } from '@btb/content';
import { TERMS } from '@btb/core';
import type { UiState } from '../view-models/ui-state';

export interface HudActions {
  readonly changeGameMaster: () => void;
  readonly toggleGrid: () => void;
  readonly togglePerf: () => void;
  readonly toggleHelp: () => void;
  readonly resetBoard: () => void;
  readonly enterVr: () => void;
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
      {view && <span class="hud__location">{view.location.name}</span>}
      <span class="hud__gm">
        {gm ? (
          <>
            {TERMS.gameMaster}: <strong>{gm.name}</strong> {gm.title}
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
      <span class="hud__actions">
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
