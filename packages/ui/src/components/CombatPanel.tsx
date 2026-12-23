import { signed } from '../view-models/character';
import type { CombatModel, CombatantRow } from '../view-models/combat';

const HEALTH: Readonly<Record<CombatantRow['health'], string>> = {
  unhurt: 'Unhurt',
  hurt: 'Hurt',
  bloodied: 'Bloodied',
  down: 'Down',
};

/**
 * The fight (ADR 0035): Initiative order with health, whose turn it is, and on your turn your
 * attacks, Dash and End turn. Rolls use the ordinary roll panel. Click a foe on the board, or a
 * name here, to attack it with the chosen attack.
 */
export function CombatPanel({ combat }: { readonly combat: CombatModel }) {
  const encounter = combat.encounter.value;
  if (!encounter) {
    if (!combat.canStart.value) return null;
    return (
      <section class="combat combat--idle" aria-label="Fight">
        <p class="combat__status">Hostile creatures are here.</p>
        <button type="button" class="button button--small" onClick={combat.start}>
          Start a fight (roll Initiative)
        </button>
      </section>
    );
  }
  const yourTurn = combat.yourTurn.value;
  const turn = encounter.turn;
  const chosen = combat.attackId.value;
  return (
    <section class="combat" aria-labelledby="combat-title">
      <h2 id="combat-title" class="combat__title">
        {encounter.name}
        {encounter.round > 0 && <span class="badge">Round {encounter.round}</span>}
      </h2>
      <p class="combat__status" role="status" aria-live="polite">
        {combat.status.value}
      </p>
      <ol class="combat__order" aria-label="Initiative order">
        {combat.rows.value.map((row, index) => (
          <li
            key={row.creatureId}
            class={[
              'combat__row',
              `combat__row--${row.side}`,
              row.active ? 'combat__row--active' : '',
              row.status !== 'fighting' ? 'combat__row--out' : '',
            ].join(' ')}
            aria-current={row.active ? 'true' : undefined}
          >
            <span class="combat__init" title="Initiative">
              {row.initiative ?? '–'}
            </span>
            <span class="combat__name">
              {row.name}
              {combat.rows.value.filter((r) => r.name === row.name).length > 1
                ? ' · ' + (index + 1)
                : ''}
              {row.yours && <span class="badge">You</span>}
            </span>
            <span class="combat__health">
              {row.status === 'fled'
                ? 'Fled'
                : row.hitPoints
                  ? `${row.hitPoints.current}/${row.hitPoints.maximum} HP`
                  : HEALTH[row.health]}
              {row.armorClass !== undefined && ` · AC ${row.armorClass}`}
            </span>
            {yourTurn && row.side === 'foes' && row.status === 'fighting' && (
              <button
                type="button"
                class="chip chip--target"
                disabled={turn?.actionUsed}
                aria-label={'Attack ' + row.name + ' in slot ' + (index + 1)}
                onClick={() => combat.attack(row.creatureId)}
              >
                Attack
              </button>
            )}
          </li>
        ))}
      </ol>
      {yourTurn && (
        <div class="combat__turn">
          {encounter.attacks.length > 0 && (
            <div class="play__chips" role="radiogroup" aria-label="Attack with">
              {encounter.attacks.map((attack) => (
                <button
                  key={attack.attackId}
                  type="button"
                  role="radio"
                  class="chip"
                  aria-checked={chosen === attack.attackId}
                  title={
                    attack.type === 'melee'
                      ? `Reach ${attack.reachFeet ?? 5} ft`
                      : `Range ${attack.range?.normal}/${attack.range?.long} ft`
                  }
                  onClick={() => combat.chooseAttack(attack.attackId)}
                >
                  {attack.name} {signed(attack.attackBonus)}, {attack.damage}
                </button>
              ))}
            </div>
          )}
          <p class="combat__hint">
            {turn?.actionUsed
              ? 'Action spent. Click a square to move or end your turn.'
              : 'Click a square to move. Choose Attack or type “I attack the nearest foe”, “Dash” or “End turn”.'}
          </p>
          <div class="combat__buttons">
            <button
              type="button"
              class="button button--small button--ghost"
              disabled={turn?.actionUsed}
              onClick={combat.dash}
              title="Use your action to double your movement this turn."
            >
              Dash
            </button>
            <button type="button" class="button button--small" onClick={combat.endTurn}>
              End turn
            </button>
          </div>
        </div>
      )}
      <div class="combat__footer">
        {combat.isHost.value && (
          <button
            type="button"
            class="button button--small button--ghost combat__stop"
            onClick={combat.stop}
          >
            Stop the fight
          </button>
        )}
        <p class="combat__rules">
          Mock combat: Attack and Dash only. No death saves, conditions, spells or reactions yet.
        </p>
      </div>
    </section>
  );
}
