import type { Camp, PlayerView, CommandOf } from '@btb/protocol';
import { useState } from 'preact/hooks';
import { hitDiePreview } from '../view-models/extended';
import type { CombatModel } from '../view-models/combat';

function penalty(level: number) {
  return level === 6
    ? 'Dead'
    : level
      ? '−' + 2 * level + ' on D20 Tests · Speed −' + 5 * level + ' ft'
      : 'No penalty';
}

export function FontOfInspiration({
  levels,
  spend,
}: {
  levels: readonly number[];
  spend: (level: number) => void;
}) {
  return (
    <fieldset class="play__chips">
      <legend>Font of Inspiration · Restore one Bardic Inspiration</legend>
      <small>Spend one slot. No action or spell cast.</small>
      {levels.map((level) => (
        <button key={level} class="chip" type="button" onClick={() => spend(level)}>
          Spend level {level} slot
        </button>
      ))}
    </fieldset>
  );
}

export function FontOfMagic({
  slots,
  spend,
}: {
  slots: readonly { level: number; gain: number }[];
  spend: (level: number) => void;
}) {
  return (
    <fieldset class="play__chips">
      <legend>Font of Magic · Regain Sorcery Points</legend>
      <small>No action or spell cast. Gains stop at your maximum.</small>
      {slots.map(({ level, gain }) => (
        <button key={level} class="chip" type="button" onClick={() => spend(level)}>
          Spend level {level} slot · +{gain} {gain === 1 ? 'Sorcery Point' : 'Sorcery Points'}
        </button>
      ))}
    </fieldset>
  );
}

export function RecoveryPanel({
  camp,
  combat,
  seq,
}: {
  camp: Camp;
  combat: CombatModel;
  seq: number;
}) {
  const { dice, short, constitution, missing, exhaustion, arcane, sorcery } = camp.recovery!;
  const [manual, enter] = useState('');
  const [from, replace] = useState('');
  const [to, learn] = useState('');
  const book = camp.recovery?.memorize ? camp.preparation : undefined;
  const swapReady =
    book?.ids.includes(from) && !book.ids.includes(to) && book.choices.some((s) => s.id === to);
  const base = { characterId: camp.characterId, seq };
  function change(action: 'begin' | 'finish' | 'cancel' | 'done') {
    combat.recover({ ...base, action });
  }
  const canRoll = missing > 0 && dice.some((d) => d.left);
  return (
    <>
      {camp.recovery?.magicSlots && !short && !camp.pending && (
        <FontOfMagic
          slots={camp.recovery.magicSlots}
          spend={(level) => combat.recover({ ...base, action: 'font-of-magic', slots: [level] })}
        />
      )}
      {camp.recovery?.fontSlots && !short && !camp.pending && (
        <FontOfInspiration
          levels={camp.recovery.fontSlots}
          spend={(level) =>
            combat.recover({ ...base, action: 'font-of-inspiration', slots: [level] })
          }
        />
      )}

      {camp.recovery?.cunning && !short && !camp.pending && (
        <section aria-label="Magical Cunning">
          <h3>Magical Cunning · 1 minute</h3>
          {camp.recovery.cunning.unavailable ? (
            <p>{camp.recovery.cunning.unavailable}</p>
          ) : (
            <>
              <p>
                Once per Long Rest. Confirm after completing the rite to regain{' '}
                {camp.recovery.cunning.count} level {camp.recovery.cunning.level} Pact Magic{' '}
                {camp.recovery.cunning.count === 1 ? 'slot' : 'slots'}.
              </p>
              <button
                class="chip"
                type="button"
                onClick={() => combat.recover({ ...base, action: 'cunning' })}
              >
                Confirm one-minute rite
              </button>
            </>
          )}
        </section>
      )}
      <h3>Short Rest · 1 hour</h3>
      <p>
        Hit Dice · {dice.map((d) => d.left + '/' + d.count + ' d' + d.die).join(' · ')} ·{' '}
        {missing ? missing + ' HP missing' : 'Full HP'}
      </p>
      <p>
        Exhaustion {exhaustion} · {penalty(exhaustion)}
        {exhaustion > 0 ? ' · Long Rest removes one level.' : ''}
      </p>
      {!short && !camp.pending && (
        <button class="chip" type="button" onClick={() => change('begin')}>
          Begin Short Rest
        </button>
      )}
      {short === 'resting' && (
        <>
          <p>
            Finish after an hour of light activity. Cancel for damage, initiative or a spell other
            than a cantrip.
          </p>
          <div class="play__chips">
            <button class="button button--small" type="button" onClick={() => change('finish')}>
              Finish Short Rest · 1 hour
            </button>
            <button class="chip" type="button" onClick={() => change('cancel')}>
              Cancel Short Rest
            </button>
          </div>
        </>
      )}
      {short === 'spending' && (
        <>
          {sorcery && (
            <section aria-label="Sorcerous Restoration">
              <strong>Sorcerous Restoration</strong>
              {sorcery.unavailable ? (
                <p>{sorcery.unavailable}</p>
              ) : (
                <>
                  <p>Once per Long Rest. Finish recovery without using it to save it for later.</p>
                  <button
                    class="chip"
                    type="button"
                    onClick={() => combat.recover({ ...base, action: 'restore-sorcery' })}
                  >
                    Regain {sorcery.count} Sorcery {sorcery.count === 1 ? 'Point' : 'Points'}
                  </button>
                </>
              )}
            </section>
          )}
          {arcane && (
            <section aria-label="Arcane Recovery">
              <strong>Arcane Recovery</strong>
              {arcane.unavailable ? (
                <p>{arcane.unavailable}</p>
              ) : (
                <>
                  <p>
                    Study your spellbook and choose one combination of spent slots. Combined level
                    up to {arcane.budget}. Once per Long Rest.
                  </p>
                  <div class="play__chips">
                    {arcane.options.map((slots) => (
                      <button
                        key={slots.join('-')}
                        type="button"
                        class="chip"
                        onClick={() => combat.recover({ ...base, action: 'arcane', slots })}
                      >
                        Restore {slots.map((n) => 'level ' + n).join(' + ')}
                      </button>
                    ))}
                  </div>
                  <p>Finish recovery to skip this choice and keep the use.</p>
                </>
              )}
            </section>
          )}
          {canRoll ? (
            <>
              <p>
                Roll one die at a time · Constitution {constitution >= 0 ? '+' : ''}
                {constitution} · restore at least 1 HP per die. Leaving to act ends recovery.
              </p>
              <label>
                Own roll (optional){' '}
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Virtual"
                  value={manual}
                  onInput={(e) => enter(e.currentTarget.value)}
                />
              </label>
              <div class="play__chips">
                {dice.map(({ die, left }) => {
                  if (die !== 6 && die !== 8 && die !== 10 && die !== 12) return null;
                  const preview = hitDiePreview({ constitution, missing }, die, manual);
                  const hint = 'hit-die-' + die;
                  return (
                    <div key={die}>
                      <button
                        type="button"
                        class="chip"
                        aria-describedby={hint}
                        disabled={!left || !preview}
                        onClick={() => {
                          if (!left || !preview) return;
                          combat.recover({
                            ...base,
                            action: 'spend',
                            die,
                            ...(preview.manual !== undefined ? { manual: preview.manual } : {}),
                          });
                          enter('');
                        }}
                      >
                        Spend 1d{die} · {left} left
                      </button>
                      <div id={hint} role="status">
                        {!left
                          ? 'No dice left'
                          : (preview?.label ??
                            'Enter a whole number from 1 to ' +
                              die +
                              ' or clear for a virtual roll.')}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p>{missing ? 'No Hit Dice left.' : 'No healing needed.'}</p>
          )}
          {book && (
            <section aria-label="Memorize Spell">
              <strong>Memorize Spell</strong>
              <p>
                Study your spellbook to replace one prepared spell. Sheet only means the game cannot
                cast that spell yet.
              </p>
              <label>
                Replace{' '}
                <select
                  aria-label="Prepared spell to replace"
                  value={from}
                  onChange={(e) => replace(e.currentTarget.value)}
                >
                  <option value="">Choose a prepared spell</option>
                  {book.choices
                    .filter((s) => book.ids.includes(s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.sheetOnly ? ' · Sheet only' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                With{' '}
                <select
                  aria-label="Replacement from spellbook"
                  value={to}
                  onChange={(e) => learn(e.currentTarget.value)}
                >
                  <option value="">Choose from spellbook</option>
                  {book.choices
                    .filter((s) => !book.ids.includes(s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.sheetOnly ? ' · Sheet only' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <p>Spend Hit Dice or use Arcane Recovery before finishing.</p>
              <button
                class="chip"
                type="button"
                disabled={!swapReady}
                onClick={() => combat.recover({ ...base, action: 'done', memorize: { from, to } })}
              >
                Replace spell and finish recovery
              </button>
            </section>
          )}
          <button type="button" class="chip" onClick={() => change('done')}>
            {book
              ? 'Done with Hit Dice · Finish without changing spells'
              : arcane || sorcery
                ? 'Done with Hit Dice · Finish recovery'
                : 'Done with Hit Dice'}
          </button>
        </>
      )}
      <p>A Long Rest restores all Hit Dice.</p>
    </>
  );
}

export function ExhaustionPanel({ view, combat }: { view: PlayerView; combat: CombatModel }) {
  return (
    <details class="extended-spell">
      <summary>Host · Record Exhaustion</summary>
      <p>Record a hazard or correct a level agreed at the table. Level 6 causes death.</p>
      {view.creatures
        .filter((c) => c.controlledBy)
        .map((c) => (
          <Level
            key={c.entityId + '-' + (c.exhaustion ?? 0)}
            name={c.name}
            current={c.exhaustion ?? 0}
            submit={(extra) =>
              combat.exhaustion({ characterId: c.entityId, seq: view.seq, ...extra })
            }
          />
        ))}
    </details>
  );
}
function Level({
  name,
  current,
  submit,
}: {
  name: string;
  current: number;
  submit: (p: Pick<CommandOf<'SetExhaustion'>['payload'], 'level' | 'confirmDeath'>) => void;
}) {
  const [level, choose] = useState(current);
  const [confirmed, confirm] = useState(false);
  return (
    <div>
      <label>
        {name} · Level {current}{' '}
        <select
          aria-label={'Exhaustion for ' + name}
          value={level}
          onChange={(e) => {
            choose(Number(e.currentTarget.value));
            confirm(false);
          }}
        >
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n} · {penalty(n)}
            </option>
          ))}
        </select>
      </label>
      {level === 6 && current !== 6 && (
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => confirm(e.currentTarget.checked)}
          />{' '}
          Confirm death at level 6
        </label>
      )}
      <button
        type="button"
        class="chip"
        disabled={level === current || (level === 6 && !confirmed)}
        onClick={() => submit({ level, ...(confirmed ? { confirmDeath: true } : {}) })}
      >
        Record Exhaustion
      </button>
    </div>
  );
}
