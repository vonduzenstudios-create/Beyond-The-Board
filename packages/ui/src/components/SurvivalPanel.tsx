import type { PlayerView } from '@btb/protocol';
import { useState } from 'preact/hooks';
import { healerKitUses } from '@btb/rules';
import type { CombatModel } from '../view-models/combat';
import { RollPreview } from './RollPreview';

function TouchChoice({
  label,
  limit,
  spend,
}: {
  label: string;
  limit: number;
  spend: (points: number) => void;
}) {
  const [amount, choose] = useState(1);
  return (
    <div class="play__chips">
      <label>
        {label}{' '}
        <select
          aria-label={'Lay On Hands HP for ' + label}
          value={amount}
          onChange={(e) => choose(Number(e.currentTarget.value))}
        >
          {Array.from({ length: limit }, (_, i) => (
            <option value={i + 1} key={i}>
              {i + 1} HP
            </option>
          ))}
        </select>
      </label>
      <button type="button" class="button button--small" onClick={() => spend(amount)}>
        Spend {amount} {amount === 1 ? 'point' : 'points'} · Heal {label}
      </button>
    </div>
  );
}

export function SurvivalPanel({
  view,
  combat,
}: {
  view: PlayerView;
  combat: Pick<CombatModel, 'survival'>;
}) {
  const fallen = view.creatures.filter((c) => c.survival);
  const helpers = view.encounter
    ? []
    : view.creatures.filter((c) => c.healingTouch && c.controlledBy === view.you.playerId);
  if (!fallen.length && !helpers.length) return null;
  const seq = view.seq;

  return (
    <section class="play__drawer" aria-label="First aid">
      {helpers.map((helper) => {
        const choice = helper.healingTouch!;
        return (
          <details key={helper.entityId}>
            <summary>
              {helper.name} · Lay On Hands · {choice.pool} {choice.pool === 1 ? 'point' : 'points'}{' '}
              left
            </summary>
            {choice.targets.map(({ targetId, limit }) => {
              const recipient = view.creatures.find((t) => t.entityId === targetId);
              return (
                recipient && (
                  <TouchChoice
                    key={seq + '-' + targetId}
                    label={recipient.name}
                    limit={limit}
                    spend={(heal) =>
                      combat.survival({
                        seq,
                        characterId: helper.entityId,
                        action: 'lay-on-hands',
                        targetId,
                        heal,
                      })
                    }
                  />
                )
              );
            })}
          </details>
        );
      })}
      {fallen.map((c) => {
        const s = c.survival!;
        const free = c.canResolveSurvival && c.controlledBy === view.you.playerId;
        const characterId = c.entityId;
        return (
          <div key={characterId}>
            <strong>{c.name} · 0 HP</strong>
            {s.status === 'dead' ? (
              <p>Dead. Ordinary healing cannot revive this character.</p>
            ) : s.status === 'stable' ? (
              <>
                <p>
                  Stable and unconscious. Regain 1 HP after {s.hours}{' '}
                  {s.hours === 1 ? 'hour' : 'hours'} without further damage.
                </p>
                {free && (
                  <button
                    class="button button--small"
                    type="button"
                    onClick={() => combat.survival({ seq, characterId, action: 'wake' })}
                  >
                    Confirm {s.hours} h passed · Wake
                  </button>
                )}
              </>
            ) : (
              <>
                <p role="status">
                  Death saves · {s.successes}/3 successes · {s.failures}/3 failures
                </p>
                {view.encounter && (
                  <small>Rolls automatically at the start of the character’s turn.</small>
                )}
                {free && (
                  <button
                    class="button button--small"
                    type="button"
                    onClick={() => combat.survival({ seq, characterId, action: 'death-save' })}
                  >
                    Roll next death save · DC 10
                    <RollPreview check={c.deathSave} firstAid="death-save" />
                  </button>
                )}
                {free && <small>Natural 1 counts as two failures. Natural 20 restores 1 HP.</small>}
                {[
                  ...(c.rescuers ?? []).map((id) => ({ id, fast: false })),
                  ...(c.fastKitRescuers ?? []).map((id) => ({ id, fast: true })),
                ].map(({ id, fast }) => {
                  const helper = view.creatures.find((other) => other.entityId === id);
                  const uses =
                    helper?.gear?.reduce((sum, e) => sum + (healerKitUses(e) ?? 0), 0) ?? 0;
                  return uses > 0 ? (
                    <button
                      key={(fast ? 'fast-' : 'kit-') + id}
                      class="button button--small"
                      type="button"
                      onClick={() =>
                        combat.survival({
                          seq,
                          characterId: id,
                          action: fast ? 'fast-kit' : 'use-kit',
                          targetId: characterId,
                        })
                      }
                    >
                      {helper?.name} · Stabilize · Healer’s Kit ({uses} left) · No check
                      {fast
                        ? ' · Fast Hands · Bonus Action'
                        : view.encounter
                          ? ' · Utilize action'
                          : ''}
                    </button>
                  ) : null;
                })}
                {!view.encounter &&
                  c.spareRescuers?.map((id) => {
                    const helper = view.creatures.find(
                      (other) => other.entityId === id && other.controlledBy === view.you.playerId,
                    );
                    return helper ? (
                      <button
                        key={'spare-' + id}
                        class="button button--small"
                        type="button"
                        onClick={() =>
                          combat.survival({
                            seq,
                            characterId: id,
                            action: 'spare-the-dying',
                            targetId: characterId,
                          })
                        }
                      >
                        {helper.name} · Spare the Dying · Stabilize at 0 HP
                      </button>
                    ) : null;
                  })}
                {c.rescuers?.map((id) => (
                  <button
                    key={id}
                    class="button button--small"
                    type="button"
                    onClick={() =>
                      combat.survival({
                        seq,
                        characterId: id,
                        action: 'stabilize',
                        targetId: characterId,
                      })
                    }
                  >
                    {view.creatures.find((other) => other.entityId === id)?.name} · Stabilize ·
                    Medicine DC 10{view.encounter ? ' · Action' : ''}
                    <RollPreview
                      check={c.medicineChecks?.find((m) => m.rescuerId === id)?.request}
                      firstAid="medicine"
                    />
                  </button>
                ))}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
