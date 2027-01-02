import type { Camp, Companion, CommandOf, PlayerView } from '@btb/protocol';
import { useState } from 'preact/hooks';
import { RecoveryPanel } from './Recovery';
import { longRestChanges } from '../view-models/extended';
import type { CombatModel } from '../view-models/combat';
import { masteryNote } from '../view-models/character';

export function RestPanel({
  camp,
  combat,
  seq,
  gear,
  temporaryHp,
}: {
  camp: Camp;
  combat: CombatModel;
  seq: number;
  gear?: PlayerView['creatures'][number]['gear'];
  temporaryHp?: number | undefined;
}) {
  const [elapsed, confirm] = useState(false);
  const [restedHour, reportHour] = useState(false);
  const { characterId, pending, preparation, practice } = camp;
  const weaponsBase = JSON.stringify([characterId, pending?.restId, practice?.ids]);
  const [drills, practiceWith] = useState<{ base: string; ids: string[] }>();
  const weapons = drills?.base === weaponsBase ? drills.ids : (practice?.ids ?? []);
  const swaps = weapons.filter((id) => !practice?.ids.includes(id)).length;
  const carried =
    gear && new Set(gear.filter((g) => g.quantity > (g.spent ?? 0)).map((g) => g.item));
  // During a resumed Long Rest, Memorize Spell can change the host list
  // without changing the rest ID. Keep edits only for their original list.
  const base = JSON.stringify([characterId, pending?.restId, preparation?.key, preparation?.ids]);
  const [draft, choose] = useState<{ base: string; ids: string[] }>();
  const picks = draft?.base === base ? draft.ids : (preparation?.ids ?? []);
  const changes = picks.filter((id) => !preparation?.ids.includes(id)).length;
  const changed = changes > 0;
  const hours = (pending?.hours ?? camp.hours) + (pending?.interrupted ? 1 : 0);
  const extra = hours - camp.hours;
  const recovery = longRestChanges(camp, temporaryHp);
  return (
    <section class="extended-spell recovery" aria-label="Rest">
      {camp.recovery && (
        <RecoveryPanel key={camp.recovery.short} camp={camp} combat={combat} seq={seq} />
      )}
      <h3>
        Long Rest · {hours} hours {pending?.interrupted ? 'if resumed' : 'required'}
      </h3>
      {extra > 0 && (
        <p>
          {camp.hours} hours plus {extra} {extra === 1 ? 'hour' : 'hours'} for{' '}
          {extra === 1 ? 'one interruption' : extra + ' interruptions'}.
        </p>
      )}
      <p>
        {camp.hours === 4
          ? 'Spend four hours in an elven Trance.'
          : 'Sleep at least six hours. Keep light activity to two hours or less.'}{' '}
        Recover your HP, slots, feature uses and eligibility for Prayer of Healing. Spent materials
        stay spent.
      </p>
      {recovery && <p role="status">On completion · {recovery}</p>}
      {!pending ? (
        <>
          {camp.rested && (
            <label>
              <input
                type="checkbox"
                checked={elapsed}
                onChange={(e) => confirm(e.currentTarget.checked)}
              />{' '}
              At least 16 hours have passed since my last Long Rest.
            </label>
          )}
          <button
            type="button"
            class="chip"
            disabled={camp.recovery?.short === 'resting' || (camp.rested && !elapsed)}
            onClick={() => combat.rest({ characterId, seq, action: 'begin', elapsed16: elapsed })}
          >
            Begin Long Rest
          </button>
        </>
      ) : (
        <>
          <p>
            Confirm the full duration at the table. Combat, damage, a leveled spell or an hour of
            exertion interrupts rest. Moving or starting another action cancels this rest.
          </p>
          {pending.interrupted && (
            <p role="status">Your rest was interrupted. Resume immediately or cancel.</p>
          )}
          {practice && !pending.interrupted && (
            <details>
              <summary>
                Weapon Mastery · {swaps} of {practice.limit} changed
              </summary>
              <p>
                {practice.limit === 1
                  ? 'Change one weapon type.'
                  : 'Change one or both proficient weapon types.'}{' '}
                You keep your equipment. The choice takes effect when you finish this rest.
              </p>
              {weapons.map((weapon, i) => {
                const selected = practice.choices.find((item) => item.id === weapon);
                const hint = 'practice-note-' + i;
                return (
                  <label key={i} class="play__field">
                    Weapon {i + 1}
                    <select
                      class="hud__select"
                      aria-label={'Mastery weapon ' + (i + 1)}
                      aria-describedby={selected ? hint : undefined}
                      value={weapon}
                      onChange={(e) => {
                        const ids = [...weapons];
                        ids[i] = e.currentTarget.value;
                        practiceWith({ base: weaponsBase, ids });
                      }}
                    >
                      {practice.choices.map((item) => (
                        <option
                          key={item.id}
                          value={item.id}
                          disabled={
                            item.id !== weapon &&
                            (weapons.includes(item.id) ||
                              (swaps >= practice.limit &&
                                practice.ids.includes(weapon) &&
                                !practice.ids.includes(item.id)))
                          }
                        >
                          {item.name} · {item.mastery}
                          {carried?.has(item.id) ? ' · Carried' : ''}
                        </option>
                      ))}
                    </select>
                    {selected && (
                      <small id={hint} class="practice-note" aria-live="polite">
                        {carried && !carried.has(weapon) && (
                          <strong>Missing from your equipment. </strong>
                        )}
                        {masteryNote(selected.mastery)}
                      </small>
                    )}
                  </label>
                );
              })}
              {swaps > 0 && (
                <button type="button" class="chip" onClick={() => practiceWith(undefined)}>
                  Keep current training
                </button>
              )}
            </details>
          )}
          {preparation && !pending.interrupted && (
            <details>
              <summary>Prepare spells · {picks.length} choices</summary>
              <p>
                {preparation.limit
                  ? 'Change up to one spell per Long Rest.'
                  : 'Change one or more spells.'}{' '}
                Always-prepared spells stay available.
              </p>
              {picks.map((id, i) => (
                <label key={i}>
                  Spell {i + 1}{' '}
                  <select
                    value={id}
                    aria-label={'Prepared spell ' + (i + 1)}
                    onChange={(e) =>
                      choose({
                        base,
                        ids: picks.map((v, j) => (j === i ? e.currentTarget.value : v)),
                      })
                    }
                  >
                    {preparation.choices.map((s) => (
                      <option
                        key={s.id}
                        value={s.id}
                        disabled={
                          s.id !== id &&
                          (picks.includes(s.id) ||
                            (preparation.limit !== undefined &&
                              changes >= preparation.limit &&
                              preparation.ids.includes(id) &&
                              !preparation.ids.includes(s.id)))
                        }
                      >
                        {s.name}
                        {s.sheetOnly ? ' · Sheet only' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {changed && (
                <button type="button" class="chip" onClick={() => choose(undefined)}>
                  Keep current spells
                </button>
              )}
            </details>
          )}
          <div class="play__chips">
            <button
              type="button"
              class="button button--small"
              disabled={pending.interrupted}
              onClick={() =>
                combat.rest({
                  characterId,
                  seq,
                  action: 'finish',
                  restId: pending.restId,
                  ...(practice && swaps ? { masteryWeapons: weapons } : {}),
                  ...(changed && preparation
                    ? { preparation: { key: preparation.key, ids: picks } }
                    : {}),
                })
              }
            >
              Finish Long Rest
            </button>
            <button
              type="button"
              class="chip"
              onClick={() =>
                combat.rest({ characterId, seq, action: 'cancel', restId: pending.restId })
              }
            >
              Cancel rest
            </button>
          </div>
          <details open={!!pending.interrupted}>
            <summary>Resume after interruption</summary>
            <label>
              <input
                type="checkbox"
                checked={restedHour}
                onChange={(e) => reportHour(e.currentTarget.checked)}
              />{' '}
              I rested at least one hour before the interruption and qualify for Short Rest
              benefits.
            </label>
            <button
              class="chip"
              type="button"
              onClick={() =>
                combat.rest({
                  characterId,
                  seq,
                  action: 'extend',
                  restedHour,
                  restId: pending.restId,
                })
              }
            >
              Resume · add 1 hour
            </button>
          </details>
        </>
      )}
    </section>
  );
}

const compass = [
  'northwest',
  'north',
  'northeast',
  'west',
  null,
  'east',
  'southwest',
  'south',
  'southeast',
] as const;
export function SensesPanel({
  companion: c,
  combat,
  view,
}: {
  companion: Companion;
  combat: CombatModel;
  view: PlayerView;
}) {
  const s = c.senses;
  if (!s) return null;
  return (
    <div class="familiar-senses">
      <button
        class="chip"
        type="button"
        disabled={!!view.attention || (!s.active && !s.available)}
        onClick={() =>
          combat.familiar({
            characterId: c.characterId,
            seq: view.seq,
            action: s.active ? 'release-senses' : 'senses',
          })
        }
      >
        {s.active ? 'Return to own senses' : 'Share senses · Bonus Action'}
      </button>
      <small>
        {' '}
        {s.special} · {c.reactionReady ? 'Reaction ready for Touch' : 'Touch delivery unavailable'}
      </small>
      {s.active && (
        <div role="status">
          <strong>
            {c.familiar.form}
            {s.region ? ' · ' + s.region : ''} ·{' '}
            {view.encounter ? 'until your next turn' : 'until your next activity'}
          </strong>
          <p>
            In sight {s.canSee ? (s.visible?.length ? null : 'No creatures visible.') : 'Blinded'}
          </p>
          {s.canSee && !!s.visible?.length && (
            <ul>
              {s.visible.map((target, i) => (
                <li key={i}>{target}</li>
              ))}
            </ul>
          )}
          <p>
            Within earshot · {s.canHear ? s.earshot?.join(', ') || 'Nobody nearby.' : 'Deafened'}
          </p>
          {s.canSee && (
            <small>
              Press F for first person and use arrows to look around. Return to your own senses to
              walk.
            </small>
          )}
        </div>
      )}
    </div>
  );
}

export function CompanionPanel({
  companion: c,
  view,
  combat,
}: {
  companion: Companion;
  view: PlayerView;
  combat: CombatModel;
}) {
  const restrained =
    c.turn &&
    view.encounter?.combatants?.some(
      (member) => member.creatureId === c.entityId && member.conditions?.includes('restrained'),
    );
  const send = (
    action: CommandOf<'FamiliarOrder'>['payload']['action'],
    direction?: NonNullable<CommandOf<'FamiliarOrder'>['payload']['direction']>,
    targetId?: string,
  ) =>
    combat.familiar({
      characterId: c.characterId,
      seq: view.seq,
      action,
      ...(direction ? { direction } : {}),
      ...(targetId ? { targetId } : {}),
    });
  return (
    <section class="spirit-orders" aria-label="Familiar movement">
      {!c.turn && (
        <strong>
          {c.familiar.spirit} {c.familiar.form} ·{' '}
          {c.entityId ? c.feet + ' ft ' + (c.bearing ?? 'away') : 'dismissed'}
        </strong>
      )}
      {!c.entityId ? (
        <div>
          <p>
            Recall your {c.familiar.form} to an open space within 30 ft. No incense or spell slot
            needed.
          </p>
          <button type="button" class="chip" onClick={() => send('return')}>
            Recall familiar
          </button>
        </div>
      ) : (
        <>
          {!view.encounter && <SensesPanel companion={c} combat={combat} view={view} />}
          <div class="spirit-row">
            <div class="spirit-compass">
              {compass.map((d, i) => {
                if (!d) return <span key={i}>5 ft</span>;
                const price = c.stepCosts?.find((option) => option.direction === d)?.feet;
                const over = price !== undefined && price > (c.speed ?? 0);
                const label =
                  'Move familiar ' +
                  d +
                  ' 5 ft' +
                  (price === undefined
                    ? ''
                    : ' · costs ' + price + ' ft' + (over ? ' · not enough movement' : ''));
                return (
                  <button
                    key={d}
                    type="button"
                    class="chip"
                    title={label}
                    aria-label={label}
                    disabled={
                      over || !c.steps.includes(d) || !!view.attention || !!view.encounter?.roll
                    }
                    onClick={() => send('move', d)}
                  >
                    {'↖↑↗←·→↙↓↘'[i]}
                    {price !== undefined && <small>{price} ft</small>}
                  </button>
                );
              })}
            </div>
            <div>
              <strong>
                {c.speed} ft{' '}
                {c.turn ? 'left · ' + c.feet + ' ft ' + (c.bearing ?? 'away') : 'speed'}
              </strong>
              {!!c.stepCosts?.length && (
                <p>Each arrow moves 5 ft. Numbers show the movement cost.</p>
              )}
              {c.passages?.map(({ direction, distance, cost }) => {
                const d = compass.find((v) => v === direction);
                return (
                  d && (
                    <button
                      type="button"
                      class="chip"
                      key={direction}
                      disabled={!!view.attention || !!view.encounter?.roll || cost > (c.speed ?? 0)}
                      onClick={() =>
                        combat.familiar({
                          characterId: c.characterId,
                          seq: view.seq,
                          action: 'move',
                          direction: d,
                          feet: distance,
                        })
                      }
                    >
                      {'Pass allies · ' +
                        direction +
                        ' ' +
                        distance +
                        ' ft' +
                        (c.turn ? ' · costs ' + cost + ' ft' : '')}
                    </button>
                  )
                );
              })}
              {(!c.turn || (c.feet ?? 0) > 100) && (
                <p>
                  {(c.feet ?? 0) > 100
                    ? 'Move within 100 ft to give orders.'
                    : 'Move on explored ground within 100 ft. Familiars cannot attack.'}
                </p>
              )}
            </div>
          </div>
          {c.turn ? (
            <div class="play__chips">
              {(c.feet ?? 0) <= 100 &&
                !view.encounter?.turn?.actionUsed &&
                !view.encounter?.turn?.paralyzed &&
                (['dash', 'dodge', 'disengage'] as const)
                  .filter((a) => a === 'disengage' || !restrained)
                  .map((a) => (
                    <button class="chip" type="button" key={a} onClick={() => send(a)}>
                      {a[0]!.toUpperCase() + a.slice(1)}
                    </button>
                  ))}
              {combat.rows.value.map((row, index) =>
                c.helpTargets?.includes(row.creatureId) ? (
                  <button
                    type="button"
                    class="chip"
                    key={row.creatureId}
                    title={'Distract ' + row.name + ' for the next allied attack'}
                    onClick={() => send('help', undefined, row.creatureId)}
                  >
                    Help · {row.name} · {index + 1}
                  </button>
                ) : null,
              )}
              <button type="button" class="button button--small" onClick={() => send('end')}>
                End familiar turn
              </button>
            </div>
          ) : (
            <button type="button" class="chip" onClick={() => send('dismiss')}>
              Dismiss familiar
            </button>
          )}
        </>
      )}
    </section>
  );
}
