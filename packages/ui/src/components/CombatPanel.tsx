import { CompanionPanel, SensesPanel } from './Camp';
import { FontOfInspiration, FontOfMagic } from './Recovery';
import { useState } from 'preact/hooks';
import type { CommandOf, AttackOption } from '@btb/protocol';
import { describeDice, edgeOf, type DiceRequest } from '@btb/rules';
import { signed } from '../view-models/character';
import { nearbyBearing, type PlayModel } from '../view-models/play';
import type { UiState } from '../view-models/ui-state';
import { survivalText } from '../view-models/resources';
import {
  RELEASE_FIRST,
  reachHint,
  weaponBlocked,
  attackTargetHint,
  attackerHint,
  concentrationText,
  movementStatus,
  dashGain,
  masteryHint,
  masteryName,
  sneakText,
  type CombatModel,
  type CombatantRow,
} from '../view-models/combat';

function EscapeRoll({ check }: { check: DiceRequest | undefined }) {
  if (!check) return null;
  const edges = check.edges ?? [];
  const edge = edgeOf(edges);
  const total = check.modifiers.reduce((sum, m) => sum + m.value, 0);
  return (
    <small>
      {' · ' + describeDice(check) + ' ' + signed(total)}
      {edges.length > 0 &&
        ' · ' +
          (edge === 'none'
            ? 'Advantage and Disadvantage cancel'
            : edge === 'advantage'
              ? 'Advantage'
              : 'Disadvantage') +
          ' (' +
          edges.map((e) => e.label).join(', ') +
          ')'}
    </small>
  );
}

export function WeaponChoices({
  combat,
  weapon,
  book = false,
}: {
  combat: CombatModel;
  weapon: AttackOption;
  book?: boolean;
}) {
  if (
    !weapon.cleaveTargets &&
    !weapon.pushTargets &&
    !weapon.twoHandedDamage &&
    !weapon.savageAttacker &&
    !weapon.greatWeaponFighting &&
    !weapon.sneak?.trip &&
    !weapon.sneak?.poisonDc &&
    !weapon.sneak?.withdrawFeet
  )
    return null;
  const style = book ? 'play__small' : 'combat__mastery';
  return (
    <>
      {weapon.cleaveTargets && (
        <label class={style}>
          <select
            class="hud__select"
            aria-label={(book ? 'Cleave with ' : 'Next attack · Cleave with ') + weapon.name}
            disabled={!weapon.cleaveTargets.length}
            value={combat.cleaveTarget(weapon.attackId)}
            onChange={(e) => combat.chooseCleave(weapon.attackId, e.currentTarget.value)}
          >
            <option value="">No Cleave</option>
            {weapon.cleaveTargets.map(({ second, first }) => {
              const rows = combat.rows.value;
              const index = rows.findIndex((r) => r.creatureId === second);
              if (index < 0) return null;
              const slots = rows.flatMap((r, i) => (first.includes(r.creatureId) ? [i + 1] : []));
              return (
                <option key={second} value={second}>
                  {rows[index]!.name} · {index + 1} after {slots.join(' or ')}
                </option>
              );
            })}
          </select>
          <span>
            {weapon.cleaveTargets.length
              ? 'Cleave · Pick the second foe, then attack a listed first slot. A hit gives one extra swing without a positive ability bonus to damage.'
              : 'Cleave needs two foes in reach within 5 ft of each other.'}
          </span>
        </label>
      )}
      {weapon.pushTargets && (
        <label class={style}>
          <select
            class="hud__select"
            aria-label={(book ? 'Push with ' : 'Next attack · Push with ') + weapon.name}
            disabled={!weapon.pushTargets.length}
            value={String(combat.pushDistance(weapon.attackId))}
            onChange={(e) =>
              combat.choosePush(
                weapon.attackId,
                e.currentTarget.value === '5' ? 5 : e.currentTarget.value === '10' ? 10 : 0,
              )
            }
          >
            <option value="0">No Push</option>
            <option value="5">Push 5 ft</option>
            <option value="10">Push 10 ft</option>
          </select>
          <span>
            {weapon.pushTargets.length
              ? 'Push on a hit, space permitting. Eligible slots · ' +
                combat.rows.value
                  .flatMap((r, i) => (weapon.pushTargets!.includes(r.creatureId) ? [i + 1] : []))
                  .join(', ')
              : 'Push requires a Large or smaller foe in reach on a straight grid line.'}
          </span>
        </label>
      )}
      {weapon.twoHandedDamage && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book ? 'Use two hands with ' : 'Next attack · Two hands with ') + weapon.name
            }
            checked={combat.gripId.value === weapon.attackId}
            onChange={(e) =>
              combat.chooseGrip(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Two hands · {weapon.twoHandedDamage} (one hand · {weapon.damage})
          </span>
        </label>
      )}
      {weapon.greatWeaponFighting && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book
                ? 'Use Great Weapon Fighting with '
                : 'Next attack · Great Weapon Fighting with ') + weapon.name
            }
            disabled={!!weapon.twoHandedDamage && combat.gripId.value !== weapon.attackId}
            checked={combat.greatId.value === weapon.attackId}
            onChange={(e) =>
              combat.chooseGreat(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Great Weapon Fighting · Count damage dice showing 1 or 2 as 3.
            {weapon.twoHandedDamage && combat.gripId.value !== weapon.attackId
              ? ' Choose two hands first.'
              : ''}
          </span>
        </label>
      )}
      {weapon.sneak?.trip && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book ? 'Use Cunning Strike Trip with ' : 'Next attack · Cunning Strike Trip with ') +
              weapon.name
            }
            checked={combat.tripId.value === weapon.attackId}
            onChange={(e) =>
              combat.chooseTrip(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Cunning Strike · Trade 1d6 for Trip on a marked Sneak Attack. Dexterity save DC{' '}
            {weapon.sneak.trip.dc} or Prone.
          </span>
        </label>
      )}
      {!!weapon.sneak?.poisonDc && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book
                ? 'Use Cunning Strike Poison with '
                : 'Next attack · Cunning Strike Poison with ') + weapon.name
            }
            checked={combat.poisonId.value === weapon.attackId}
            onChange={(e) =>
              combat.choosePoison(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Cunning Strike · Trade 1d6 for Poison on a Sneak Attack. Constitution save DC{' '}
            {weapon.sneak.poisonDc} or Poisoned for up to 1 minute. Repeat the save at the end of
            each turn.
          </span>
        </label>
      )}
      {!!weapon.sneak?.withdrawFeet && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book
                ? 'Use Cunning Strike Withdraw with '
                : 'Next attack · Cunning Strike Withdraw with ') + weapon.name
            }
            checked={combat.withdrawId.value === weapon.attackId}
            onChange={(e) =>
              combat.chooseWithdraw(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Cunning Strike · Trade 1d6 for Withdraw on a Sneak Attack. After damage, move up to{' '}
            {weapon.sneak.withdrawFeet} ft without provoking Opportunity Attacks.
          </span>
        </label>
      )}
      {weapon.savageAttacker && (
        <label class={style}>
          <input
            type="checkbox"
            aria-label={
              (book ? 'Use Savage Attacker with ' : 'Next attack · Savage Attacker with ') +
              weapon.name
            }
            checked={combat.savageId.value === weapon.attackId}
            onChange={(e) =>
              combat.chooseSavage(e.currentTarget.checked ? weapon.attackId : undefined)
            }
          />
          <span>
            Savage Attacker · On a hit, roll weapon dice twice and keep the higher set. Once per
            turn.
          </span>
        </label>
      )}
    </>
  );
}
function LayOnHands({ combat }: { combat: CombatModel }) {
  const turn = combat.encounter.value!.turn!;
  const choice = turn.layOnHands!;
  const [id, setId] = useState(choice.targets[0]?.targetId ?? '');
  const [amount, setAmount] = useState('');
  const [cure, setCure] = useState(false);
  const target = choice.targets.find((t) => t.targetId === id);
  const heal = Number(amount);
  const total = heal + (cure ? 5 : 0);
  const max = target ? Math.min(target.limit, choice.pool - (cure ? 5 : 0)) : 0;
  const valid =
    !!target &&
    Number.isInteger(heal) &&
    heal >= 0 &&
    heal <= max &&
    total > 0 &&
    total <= choice.pool &&
    (!cure || target.poisoned);
  return (
    <details class="combat__preserve">
      <summary>Lay On Hands · {choice.pool} points</summary>
      {choice.unavailable ? (
        <p class="play__small">{choice.unavailable}</p>
      ) : (
        <>
          <p class="play__small">Bonus Action · Touch · Long Rest refills the pool.</p>
          <label>
            Recipient
            <select
              aria-label="Lay On Hands recipient"
              value={id}
              onChange={(e) => {
                setId(e.currentTarget.value);
                setAmount('');
                setCure(false);
              }}
            >
              {choice.targets.map((t) => (
                <option key={t.targetId} value={t.targetId}>
                  {combat.rows.value.find((r) => r.creatureId === t.targetId)?.name ?? 'Ally'}
                </option>
              ))}
            </select>
          </label>
          {target?.poisoned && (
            <label>
              <input
                type="checkbox"
                checked={cure}
                disabled={choice.pool < 5}
                onChange={(e) => setCure(e.currentTarget.checked)}
              />
              Remove Poisoned · 5 points
            </label>
          )}
          <label>
            Restore up to {max} HP
            <input
              type="number"
              aria-label="Lay On Hands HP"
              min="0"
              max={max}
              step="1"
              placeholder="0"
              value={amount}
              onInput={(e) => setAmount(e.currentTarget.value)}
            />
          </label>
          <button
            type="button"
            class="chip"
            disabled={!valid}
            onClick={() => {
              if (!valid) return;
              combat.act({
                type: 'CombatAction',
                payload: {
                  turnId: turn.turnId,
                  characterId: turn.creatureId,
                  action: 'lay-on-hands',
                  targetId: id,
                  hands: { heal, ...(cure ? { curePoison: true as const } : {}) },
                },
              });
            }}
          >
            Spend {total} points · Lay On Hands
          </button>
        </>
      )}
    </details>
  );
}

function PreserveLife({ combat }: { combat: CombatModel }) {
  const [input, setInput] = useState<Record<string, string>>({});
  const turn = combat.encounter.value!.turn!;
  const choice = turn.preserveLife!;
  const entries = choice.targets.map((t) => ({ ...t, amount: Number(input[t.targetId] || 0) }));
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  const valid =
    total > 0 &&
    total <= choice.pool &&
    entries.every((e) => Number.isInteger(e.amount) && e.amount >= 0 && e.amount <= e.limit);
  const send = () => {
    if (!valid) return;
    combat.act({
      type: 'CombatAction',
      payload: {
        characterId: turn.creatureId,
        turnId: turn.turnId,
        action: 'preserve-life',
        allocations: entries
          .filter((e) => e.amount > 0)
          .map(({ targetId, amount }) => ({ targetId, amount })),
      },
    });
  };
  return (
    <details class="combat__preserve">
      <summary>Preserve Life · {choice.pool} HP</summary>
      <p class="play__small">Magic action · Channel Divinity × {choice.uses}</p>
      {choice.unavailable ? (
        <p class="play__small">{choice.unavailable}</p>
      ) : (
        <>
          <p class="play__small">
            Divide healing within 30 ft. Each ally can reach half their maximum HP.
          </p>
          {entries.map(({ targetId, limit }) => {
            const name = combat.rows.value.find((r) => r.creatureId === targetId)?.name ?? 'Ally';
            return (
              <label key={targetId}>
                <span>
                  {name} · up to {limit} HP
                </span>
                <input
                  type="number"
                  min="0"
                  max={limit}
                  step="1"
                  aria-label={'Restore HP to ' + name}
                  placeholder="0"
                  value={input[targetId] ?? ''}
                  onInput={(e) => setInput({ ...input, [targetId]: e.currentTarget.value })}
                />
              </label>
            );
          })}
          <p class="play__small" role="status">
            {total > choice.pool
              ? 'Over the healing limit by ' + (total - choice.pool) + ' HP'
              : !valid && total !== 0
                ? 'Use whole HP within the listed limits.'
                : choice.pool - total + ' HP left to assign'}
          </p>
          <button type="button" class="chip" disabled={!valid} onClick={send}>
            Spend 1 use · restore {total} HP
          </button>
        </>
      )}
    </details>
  );
}
function DivineSpark({ combat }: { combat: CombatModel }) {
  const turn = combat.encounter.value!.turn!,
    spark = turn.divineSpark!;
  const name = (id: string) => combat.rows.value.find((r) => r.creatureId === id)?.name ?? 'Target';
  const use = (targetId: string, detail: 'heal' | 'radiant' | 'necrotic') =>
    combat.act({
      type: 'CombatAction',
      payload: {
        characterId: turn.creatureId,
        turnId: turn.turnId,
        action: 'divine-spark',
        targetId,
        detail,
      },
    });
  return (
    <details class="combat__preserve">
      <summary>
        Divine Spark · {spark.count}d8 {signed(spark.modifier)}
      </summary>
      <p class="play__small">Magic action · Channel Divinity × {spark.uses} · 30 ft</p>
      {spark.unavailable && <p class="play__small">{spark.unavailable}</p>}
      {spark.healing.map((id) => (
        <button type="button" class="chip" key={id} onClick={() => use(id, 'heal')}>
          Heal {name(id)}
        </button>
      ))}
      {!!spark.foes.length && (
        <p class="play__small">Constitution save DC {spark.dc} for half damage</p>
      )}
      {spark.foes.map((id) => {
        const label =
          name(id) + ' · ' + (combat.rows.value.findIndex((r) => r.creatureId === id) + 1);
        return (
          <div key={id} class="play__chips">
            <span>{label}</span>
            <button
              type="button"
              class="chip"
              aria-label={'Radiant damage to ' + label}
              onClick={() => use(id, 'radiant')}
            >
              Radiant
            </button>
            <button
              type="button"
              class="chip"
              aria-label={'Necrotic damage to ' + label}
              onClick={() => use(id, 'necrotic')}
            >
              Necrotic
            </button>
          </div>
        );
      })}
    </details>
  );
}

const maneuvers = {
  search: 'Search for signs of danger',
  study: 'Study a detail or recall lore',
  utilize: 'Utilize a nearby object',
  influence: 'Influence a creature',
} as const;
type Maneuver = keyof typeof maneuvers;
function TacticalChoice({ combat }: { combat: CombatModel }) {
  const [action, setAction] = useState<Maneuver>('search');
  const [detail, setDetail] = useState('');
  const [target, setTarget] = useState('');
  const turn = combat.encounter.value!.turn!;
  const targets =
    action === 'influence'
      ? combat.rows.value.flatMap((r, i) =>
          r.side === 'foes' && r.status === 'fighting'
            ? [{ id: r.creatureId, name: r.name + ' · ' + (i + 1) }]
            : [],
        )
      : action === 'utilize'
        ? combat.objects.value
        : [];
  const needsTarget = action === 'utilize' || action === 'influence';
  return (
    <div class="play__chips">
      <select
        aria-label="Tactical action"
        value={action}
        onChange={(e) => {
          setAction(e.currentTarget.value as Maneuver);
          setTarget('');
          setDetail('');
        }}
      >
        {Object.entries(maneuvers).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {needsTarget && (
        <select
          aria-label="Action target"
          value={target}
          onChange={(e) => setTarget(e.currentTarget.value)}
        >
          <option value="">{targets.length ? 'Choose target' : 'No visible target'}</option>
          {targets.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
      <input
        aria-label="Describe your action"
        placeholder="What do you try?"
        value={detail}
        onInput={(e) => setDetail(e.currentTarget.value)}
        maxLength={120}
      />
      <button
        type="button"
        class="chip"
        disabled={!detail.trim() || (needsTarget && !targets.some((t) => t.id === target))}
        onClick={() =>
          combat.act({
            type: 'CombatAction',
            payload: {
              characterId: turn.creatureId,
              turnId: turn.turnId,
              action,
              detail: detail.trim(),
              ...(needsTarget ? { targetId: target } : {}),
            },
          })
        }
      >
        Ask Aldric · 1 action
      </button>
    </div>
  );
}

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
export function CombatPanel({
  combat,
  play,
  facing,
}: {
  readonly facing?: UiState['walkFacing'];
  readonly combat: CombatModel;
  readonly play: PlayModel;
}) {
  const encounter = combat.encounter.value;
  const view = combat.tableView?.value;
  const spirit = view?.companions?.find((c) => c.turn);
  const linked = view?.companions?.find((c) => c.senses?.active || c.senses?.available);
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
  const compass = facing?.value;
  const look = compass?.actor === yourTurn ? compass?.face : undefined;
  const guide =
    look && view && yourTurn && !view.pausedByHost && view.you.characterIds[0] === yourTurn
      ? nearbyBearing(view, yourTurn, compass?.heading)
      : undefined;
  const turn = encounter.turn;
  const motion = turn && movementStatus(turn);
  const standFeet = Math.floor((turn?.speedFeet ?? 0) / 2);
  const reactionSpent =
    yourTurn && combat.rows.value.some((row) => row.active && row.yours && row.reactionSpent);
  const outOfTouch = (r: { feet: number | undefined; creatureId: string }) =>
    (r.feet ?? 0) > 5 || !!turn?.blockedAdjacentTargets?.includes(r.creatureId);
  const route = play.route.value;
  const order = route.kind === 'combat' ? route : undefined;
  const attack = order?.command?.type === 'CombatAttack' ? order.command : undefined;
  const chosen = order?.fixedWeapon ?? combat.attackId.value;
  const weapon = encounter.attacks.find((a) => a.attackId === chosen);
  const actionOrder =
    order?.command?.type === 'CombatAction' || order?.choices?.[0]?.command.type === 'CombatAction';
  const selectedCommand = order?.command ?? order?.choices?.[0]?.command;
  const actionKind =
    selectedCommand?.type === 'CombatAction' ? selectedCommand.payload.action : undefined;
  const canAttack =
    !!yourTurn && (!turn?.actionUsed || !!weapon?.extraAttack || !!weapon?.offhand) && !actionOrder;
  const tactic = (
    action: CommandOf<'CombatAction'>['payload']['action'],
    bonus = false,
    targetId?: string,
    detail?: string,
  ) => {
    if (turn)
      combat.act({
        type: 'CombatAction',
        payload: {
          characterId: turn.creatureId,
          turnId: turn.turnId,
          action,
          ...(bonus ? { bonus: true } : {}),
          ...(targetId !== undefined ? { targetId } : {}),
          ...(detail !== undefined ? { detail } : {}),
        },
      });
  };
  const primalCheck = (action: 'hide' | 'escape') => {
    if (turn?.primalKnowledge)
      combat.act({
        type: 'CombatAction',
        payload: {
          characterId: turn.creatureId,
          turnId: turn.turnId,
          action,
          primalKnowledge: true,
          ...(action === 'escape' ? { detail: 'acrobatics' } : {}),
        },
      });
  };
  const unarmedOptions = turn && (!turn.actionUsed || !!turn.extraAttacks) && (
    <>
      <small>
        Unarmed strikes require a clear path within 5 ft. Knockouts use the melee weapon’s reach.
        Grapple needs a free hand.
        {turn.grappling && ' ' + RELEASE_FIRST}
      </small>
      {combat.rows.value.map(
        (r, i) =>
          r.side === 'foes' &&
          r.status === 'fighting' && (
            <fieldset key={r.creatureId} class="play__chips">
              <legend>
                {r.name} · {i + 1} {r.feet !== undefined ? ' · ' + r.feet + ' ft' : ''}
                {turn.blockedAdjacentTargets?.includes(r.creatureId) && ' · Unarmed blocked'}
                {r.maneuverProblem && ' · ' + r.maneuverProblem}
              </legend>
              <button
                type="button"
                class="chip"
                disabled={outOfTouch(r)}
                onClick={() => combat.attack(r.creatureId, 'unarmed-strike')}
              >
                Punch
              </button>
              <button
                type="button"
                class="chip"
                disabled={outOfTouch(r) || !!r.maneuverProblem}
                onClick={() => tactic('shove', false, r.creatureId)}
              >
                Shove
              </button>
              <button
                type="button"
                class="chip"
                disabled={outOfTouch(r) || !!r.maneuverProblem}
                onClick={() => tactic('trip', false, r.creatureId)}
              >
                Trip
              </button>
              <button
                type="button"
                class="chip"
                disabled={outOfTouch(r) || !!r.maneuverProblem || !!turn.grappling}
                onClick={() => tactic('grapple', false, r.creatureId)}
              >
                Grapple
              </button>
              {weapon?.type === 'melee' && (
                <button
                  type="button"
                  class="chip"
                  disabled={!!reachHint(weapon, r.feet, r.creatureId)}
                  title={reachHint(weapon, r.feet, r.creatureId)}
                  onClick={() => combat.attack(r.creatureId, weapon.attackId, true)}
                >
                  Knock out · {weapon.name}
                </button>
              )}
            </fieldset>
          ),
      )}
    </>
  );
  return (
    <>
      <section class="combat combat--active" aria-labelledby="combat-title">
        <h2 id="combat-title" class="combat__title" title={encounter.name}>
          Initiative
          <span class="combat__round">
            {encounter.round > 0 ? 'Round ' + encounter.round : 'Rolling'}
          </span>
          <span class="combat__who" role="status">
            {encounter.roll || view?.attention
              ? combat.status.value
              : yourTurn
                ? 'Your turn'
                : turn && combat.rows.value.find((c) => c.active)?.name}
          </span>
        </h2>
        {spirit && view && !encounter.roll && !view.attention && (
          <CompanionPanel companion={spirit} view={view} combat={combat} />
        )}
        {yourTurn && (
          <p class="combat__status" role="status" aria-live="polite">
            <strong>{turn?.movementLeftFeet} ft left</strong> ·{' '}
            {turn?.paralyzed
              ? 'Paralyzed · unable to act'
              : turn?.actionUsed
                ? 'Action spent'
                : 'Action ready'}
            {!!turn?.extraAttacks && (
              <strong>
                {' '}
                · Extra Attack ready{turn.extraAttacks > 1 ? ' × ' + turn.extraAttacks : ''}
              </strong>
            )}
            {turn?.bonusUsed ? ' · Bonus spent' : ''}
            {turn?.concentration && ' · Concentrating on ' + concentrationText(turn)}
            {motion && !turn?.paralyzed && ' · ' + motion}
            {weapon?.offhand && (weapon.nick ? ' · Nick' : ' · Light bonus attack')}
            {turn?.disengaged ? ' · Disengaged' : ''}
            {canAttack && weapon ? ' · ' + weapon.name + attackerHint(encounter) : ''}
            {weapon?.ammunition && ' · Ammo ' + weapon.ammunition.left}
            {canAttack &&
              weapon?.sap &&
              ' · Sap on hit. Disadvantage on the target’s next attack before your next turn.'}
          </p>
        )}
        {canAttack && weapon && masteryHint(weapon) && (
          <label class="combat__mastery">
            <input
              type="checkbox"
              aria-label={'Next attack · ' + masteryName(weapon) + ' with ' + weapon.name}
              checked={combat.masteryId.value === weapon.attackId}
              onChange={(e) =>
                combat.chooseMastery(e.currentTarget.checked ? weapon.attackId : undefined)
              }
            />
            <span>{masteryHint(weapon)}</span>
          </label>
        )}
        {canAttack && weapon && <WeaponChoices combat={combat} weapon={weapon} />}
        {canAttack && turn?.canReckless && (
          <label class="combat__mastery">
            <input
              type="checkbox"
              aria-label="Declare Reckless Attack"
              checked={combat.reckless.value}
              onChange={(e) => combat.chooseReckless(e.currentTarget.checked)}
            />
            <span>
              Reckless Attack · Until your next turn, your Strength attacks have Advantage. Attacks
              against you also have Advantage.
            </span>
          </label>
        )}
        <ol class="combat__order" aria-label="Initiative order">
          {combat.rows.value.map((row, index) => {
            // Keep the initiative row's own footprint distance. Here we
            // use only the direction to the visible miniature's square.
            const target =
              guide &&
              !row.active &&
              row.status === 'fighting' &&
              !row.conditions?.includes('hidden')
                ? view?.creatures.find((c) => c.entityId === row.creatureId)
                : undefined;
            const bearing = target && guide?.(target);
            const heading = bearing?.heading;
            const survival =
              row.side === 'party' && row.status === 'down'
                ? view?.creatures.find((c) => c.entityId === row.creatureId)?.survival
                : undefined;
            const choice = order?.choices?.find(
              (t) => t.command.payload.targetId === row.creatureId,
            );
            const mismatch =
              (order?.choices && !choice) || (attack && attack.payload.targetId !== row.creatureId);
            const problem = weapon && reachHint(weapon, row.feet, row.creatureId);
            const blocked = weapon && weaponBlocked(weapon, row.creatureId);
            const cover =
              weapon && !problem && canAttack && row.side === 'foes' && row.status === 'fighting'
                ? attackTargetHint(weapon, row)
                : '';
            return (
              <li
                key={row.creatureId}
                class={[
                  'combat__row',
                  `combat__row--${row.side}`,
                  row.active ? 'combat__row--active' : '',
                  row.status !== 'fighting' && !survival ? 'combat__row--out' : '',
                ].join(' ')}
                aria-current={row.active ? 'true' : undefined}
              >
                <span class="combat__init" title="Initiative">
                  {row.active && <span aria-hidden="true">▸ </span>}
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
                  {row.hitPoints?.temporary && ` + ${row.hitPoints.temporary} temp`}
                  {row.feet !== undefined && row.status === 'fighting' && ' · ' + row.feet + ' ft'}
                  {cover && <strong>{cover}</strong>}
                  {canAttack && weapon?.sneak?.targets.includes(row.creatureId) && (
                    <strong class="combat__sneak">
                      {sneakText(
                        weapon,
                        row.creatureId,
                        combat.tripId.value,
                        combat.withdrawId.value,
                        combat.poisonId.value,
                      )}
                    </strong>
                  )}
                  {row.armorClass !== undefined && ` · AC ${row.armorClass}`}
                </span>
                {yourTurn &&
                  actionOrder &&
                  (choice ||
                    (order?.command?.type === 'CombatAction' &&
                      order.command.payload.targetId === row.creatureId)) && (
                    <button
                      type="button"
                      class="chip chip--target"
                      disabled={!!choice?.problem}
                      title={choice?.problem}
                      onClick={() => play.declare(choice)}
                    >
                      {choice?.problem
                        ? choice.tooLarge
                          ? 'Too large'
                          : choice.blockedPath
                            ? 'Blocked'
                            : 'Too far'
                        : actionKind === 'cast'
                          ? 'Cast'
                          : actionKind === 'help'
                            ? 'Help'
                            : actionKind}
                    </button>
                  )}
                {yourTurn &&
                  !turn?.paralyzed &&
                  !actionOrder &&
                  row.side === 'foes' &&
                  row.status === 'fighting' && (
                    <button
                      type="button"
                      class="chip chip--target"
                      disabled={!canAttack || !!mismatch || !weapon || !!problem}
                      title={problem ?? weapon?.name}
                      aria-label={
                        'Attack ' +
                        row.name +
                        ' in slot ' +
                        (index + 1) +
                        ' with ' +
                        (weapon?.name ?? 'weapon') +
                        (weapon?.ammunition?.left === 0
                          ? ' · No ammo'
                          : blocked
                            ? ' · Blocked'
                            : problem
                              ? ' · Out of reach'
                              : cover)
                      }
                      onClick={() => play.attackFoe(row.creatureId)}
                    >
                      {weapon?.ammunition?.left === 0
                        ? 'No ammo'
                        : blocked
                          ? 'Blocked'
                          : problem
                            ? 'Too far'
                            : 'Attack'}
                    </button>
                  )}
                {survival && (
                  <strong class="combat__conditions combat__survival">
                    {survivalText(survival)}
                  </strong>
                )}
                {view && yourTurn && look && heading && bearing?.relative && (
                  <span class="combat__conditions">
                    <button
                      type="button"
                      class="chip"
                      title="Turn toward this combatant without moving"
                      aria-label={
                        'Face ' +
                        row.name +
                        ' · ' +
                        (index + 1) +
                        ' · ' +
                        heading +
                        ' · ' +
                        bearing.relative
                      }
                      onClick={() => {
                        if (
                          facing?.peek() === compass &&
                          combat.tableView.peek() === view &&
                          combat.yourTurn.peek() === yourTurn
                        )
                          look(view, yourTurn, heading);
                      }}
                    >
                      Face {heading} · {bearing.relative}
                    </button>
                  </span>
                )}
                {row.yours && row.reactionSpent && (
                  <span class="combat__conditions">Reaction spent until your next turn</span>
                )}
                {!!row.conditions?.length && (
                  <span class="combat__conditions">{row.conditions.join(' · ')}</span>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      {yourTurn && turn?.paralyzed && (
        <button type="button" class="button button--small" onClick={combat.endTurn}>
          End turn
        </button>
      )}
      {yourTurn && !turn?.paralyzed && (
        <div class="combat__turn">
          {canAttack && encounter.attacks.length > 0 && (
            <div class="play__chips" role="radiogroup" aria-label="Attack with">
              {encounter.attacks
                .filter((a) => !turn?.actionUsed || a.extraAttack || a.offhand)
                .map((attack) => (
                  <button
                    key={attack.attackId}
                    type="button"
                    role="radio"
                    class="chip"
                    aria-checked={chosen === attack.attackId}
                    disabled={!!order?.fixedWeapon && chosen !== attack.attackId}
                    title={
                      attack.type === 'melee'
                        ? `Reach ${attack.reachFeet ?? 5} ft`
                        : `Range ${attack.range?.normal}/${attack.range?.long} ft`
                    }
                    onClick={() => combat.chooseAttack(attack.attackId)}
                  >
                    {attack.name} {signed(attack.attackBonus)}
                    {attack.sap && ' · Sap'}
                  </button>
                ))}
            </div>
          )}
          {turn && (
            <div class="play__chips" role="group" aria-label="Combat actions">
              {turn.layOnHands && (
                <LayOnHands key={'hands-' + turn.turnId + '-' + view?.seq} combat={combat} />
              )}
              {turn.preserveLife && (
                <PreserveLife key={turn.turnId + '-' + view?.seq} combat={combat} />
              )}
              {turn.divineSpark && <DivineSpark combat={combat} />}
              {turn.magicSlots && view && (
                <FontOfMagic
                  slots={turn.magicSlots}
                  spend={(level) =>
                    combat.act({
                      type: 'CombatAction',
                      payload: {
                        characterId: turn.creatureId,
                        turnId: turn.turnId,
                        action: 'font-of-magic',
                        level,
                        fontSeq: view.seq,
                      },
                    })
                  }
                />
              )}
              {turn.fontSlots && view && (
                <FontOfInspiration
                  levels={turn.fontSlots}
                  spend={(level) =>
                    combat.act({
                      type: 'CombatAction',
                      payload: {
                        characterId: turn.creatureId,
                        turnId: turn.turnId,
                        action: 'font-of-inspiration',
                        level,
                        fontSeq: view.seq,
                      },
                    })
                  }
                />
              )}

              {turn.innateSorcery && !turn.bonusUsed && (
                <button
                  type="button"
                  class="chip"
                  title="One minute of Advantage on Sorcerer spell attacks and +1 to their save DC."
                  onClick={() => tactic('innate-sorcery')}
                >
                  {'Innate Sorcery · ' + turn.innateSorcery + ' left · Bonus Action'}
                </button>
              )}
              {turn.rage && !turn.bonusUsed && (
                <button
                  type="button"
                  class="chip"
                  title={
                    turn.rage.action === 'rage'
                      ? 'Ends Concentration and prevents spells. +2 Strength attack damage, Advantage on Strength checks and saves, Resistance to Bludgeoning, Piercing and Slashing.'
                      : 'Extends through your next turn without another use. An attack against a foe or forcing an enemy save can also extend Rage.'
                  }
                  onClick={() => tactic(turn.rage!.action)}
                >
                  {turn.rage.action === 'rage'
                    ? 'Rage · ' + turn.rage.left + ' left · Bonus Action'
                    : 'Extend Rage · Bonus Action'}
                </button>
              )}
              {!!turn.actionSurge && turn.actionUsed && !turn.surged && (
                <button
                  type="button"
                  class="chip"
                  title="Gain another action except Magic"
                  onClick={() => tactic('action-surge')}
                >
                  Action Surge · {turn.actionSurge}
                </button>
              )}
              {!!turn.secondWind && !turn.bonusUsed && (
                <button
                  type="button"
                  class="chip"
                  title="Bonus Action · recover 1d10 + Fighter level HP"
                  onClick={() => tactic('second-wind')}
                >
                  Second Wind · {turn.secondWind}
                </button>
              )}
              {turn.withdraw && (
                <div>
                  <button
                    type="button"
                    class="chip"
                    aria-pressed={combat.shifting.value === 'withdraw'}
                    onClick={() =>
                      combat.chooseShift(combat.shifting.value === 'withdraw' ? false : 'withdraw')
                    }
                  >
                    {combat.shifting.value === 'withdraw'
                      ? 'Cancel Withdraw'
                      : 'Withdraw · ' + turn.withdraw.feet + ' ft'}
                  </button>
                  <p class="play__small">
                    {combat.shifting.value === 'withdraw'
                      ? 'Click a space or drag your miniature now. No Opportunity Attacks.'
                      : 'Move now without spending movement. Another action or ordinary movement ends this choice.'}
                  </p>
                </div>
              )}
              {turn.criticalMove && (
                <div>
                  <button
                    class="chip"
                    type="button"
                    aria-pressed={combat.shifting.value === 'remarkable-athlete'}
                    onClick={() =>
                      combat.chooseShift(
                        combat.shifting.value === 'remarkable-athlete'
                          ? false
                          : 'remarkable-athlete',
                      )
                    }
                  >
                    {combat.shifting.value === 'remarkable-athlete'
                      ? 'Cancel Remarkable Athlete'
                      : 'Remarkable Athlete · ' + turn.criticalMove.feet + ' ft'}
                  </button>
                  <p class="play__small">
                    {combat.shifting.value === 'remarkable-athlete'
                      ? 'Click a space or drag your miniature now. No Opportunity Attacks or Second Wind cost.'
                      : 'Move now without spending movement. Moving normally or taking another action ends this choice.'}
                  </p>
                </div>
              )}
              {!!turn.tacticalShiftFeet && (
                <div>
                  <button
                    type="button"
                    class="chip"
                    aria-pressed={combat.shifting.value === 'second-wind'}
                    onClick={() =>
                      combat.chooseShift(
                        combat.shifting.value === 'second-wind' ? false : 'second-wind',
                      )
                    }
                  >
                    {combat.shifting.value === 'second-wind'
                      ? 'Cancel Tactical Shift'
                      : 'Tactical Shift · ' + turn.tacticalShiftFeet + ' ft'}
                  </button>
                  <p class="play__small">
                    {combat.shifting.value === 'second-wind'
                      ? 'Click a space or drag your miniature on the board to spend Second Wind. No Opportunity Attacks.'
                      : 'Move with Second Wind without spending regular movement.'}
                  </p>
                </div>
              )}
              {turn.canAim && !turn.actionUsed && (
                <button
                  type="button"
                  class="chip"
                  title="Spend your Bonus Action. Speed becomes 0 and your next attack has Advantage."
                  onClick={() => tactic('aim')}
                >
                  Steady Aim{weapon?.afterAim?.length ? ' · Sneak Attack' : ''}
                </button>
              )}
              {turn.grappling && (
                <small>
                  Move to drag your target. Release the grapple to free a hand for weapons.
                </small>
              )}
              {turn.grappling && (
                <button type="button" class="chip" onClick={() => tactic('release')}>
                  Release
                </button>
              )}
              {turn.prone ? (
                <button
                  type="button"
                  class="chip"
                  onClick={() => tactic('stand')}
                  disabled={!turn.speedFeet || turn.movementLeftFeet < standFeet}
                >
                  {turn.speedFeet
                    ? 'Stand up · ' +
                      standFeet +
                      ' ft' +
                      (turn.movementLeftFeet < standFeet ? ' · insufficient movement' : '')
                    : 'Cannot stand · Speed 0'}
                </button>
              ) : (
                !!turn.speedFeet && (
                  <button
                    type="button"
                    class="chip"
                    onClick={() => tactic('drop-prone')}
                    title={
                      'No cost to drop. Crawl or spend ' +
                      standFeet +
                      ' ft to stand. Your attacks have Disadvantage. Attacks against you have Advantage within 5 ft and Disadvantage farther away.'
                    }
                  >
                    Drop Prone
                  </button>
                )
              )}
              {turn.ready && (
                <button type="button" class="chip" onClick={() => tactic('cancel-ready')}>
                  Cancel Ready
                </button>
              )}
              {turn.concentration && (
                <button type="button" class="chip" onClick={() => tactic('drop-concentration')}>
                  End Concentration
                </button>
              )}
              {turn.actionUsed && !!turn.extraAttacks && (
                <details class="combat__extras">
                  <summary>More attacks</summary>
                  {unarmedOptions}
                </details>
              )}
              {!turn.actionUsed && (
                <>
                  <button
                    type="button"
                    class="chip"
                    disabled={turn.speedFeet === 0}
                    title="Visible attackers have Disadvantage until your next turn"
                    onClick={() => tactic('dodge')}
                  >
                    Dodge
                  </button>
                  {!turn.disengaged && (
                    <button
                      type="button"
                      class="chip"
                      title="Move without provoking Opportunity Attacks this turn"
                      onClick={() => tactic('disengage')}
                    >
                      Disengage
                    </button>
                  )}
                  <details class="combat__extras">
                    <summary>More actions</summary>
                    <TacticalChoice key={turn.turnId} combat={combat} />
                    {turn.escapeChecks && (
                      <p>Escape the grapple · Choose one check for your action.</p>
                    )}
                    {turn.primalKnowledge && (
                      <fieldset class="play__chips">
                        <legend>Primal Knowledge · Use Strength during Rage</legend>
                        <button type="button" class="chip" onClick={() => primalCheck('hide')}>
                          Hide · Strength (Stealth)
                        </button>
                        {turn.canEscape && (
                          <button type="button" class="chip" onClick={() => primalCheck('escape')}>
                            Escape · Strength (Acrobatics)
                            <EscapeRoll check={turn.escapeChecks?.primalAcrobatics} />
                          </button>
                        )}
                      </fieldset>
                    )}
                    {turn.canEscape &&
                      (['athletics', 'acrobatics'] as const).map((skill) => (
                        <button
                          type="button"
                          class="chip"
                          key={skill}
                          onClick={() => tactic('escape', false, undefined, skill)}
                        >
                          Escape · {skill}
                          <EscapeRoll check={turn.escapeChecks?.[skill]} />
                        </button>
                      ))}
                    <div class="play__chips">
                      <button type="button" class="chip" onClick={() => tactic('hide')}>
                        Hide behind cover
                      </button>
                      {weapon && (
                        <button
                          type="button"
                          class="chip"
                          title={reactionSpent ? 'Your Reaction is spent.' : undefined}
                          disabled={reactionSpent || weapon.ammunition?.left === 0}
                          onClick={() => tactic('ready-counter', false, undefined, weapon.attackId)}
                        >
                          Ready {weapon.name} after I’m attacked
                        </button>
                      )}
                      {weapon && (
                        <button
                          type="button"
                          class="chip"
                          title={reactionSpent ? 'Your Reaction is spent.' : undefined}
                          disabled={reactionSpent || weapon.ammunition?.left === 0}
                          onClick={() => tactic('ready', false, undefined, weapon.attackId)}
                        >
                          Ready {weapon.name} for a visible approach
                        </button>
                      )}
                    </div>
                    {unarmedOptions}
                  </details>
                  {turn.hasAttackAlly && (
                    <details>
                      <summary>Help</summary>
                      <p>Distract a foe within 5 ft for an ally’s next attack.</p>
                      {combat.rows.value.map(
                        (r, i) =>
                          r.side === 'foes' &&
                          r.status === 'fighting' && (
                            <button
                              type="button"
                              class="chip"
                              key={r.creatureId}
                              disabled={outOfTouch(r)}
                              onClick={() => tactic('help', false, r.creatureId)}
                            >
                              {r.name} · {i + 1}
                              {turn.blockedAdjacentTargets?.includes(r.creatureId) && ' · Blocked'}
                            </button>
                          ),
                      )}
                    </details>
                  )}
                </>
              )}
              {turn.uncannyAuto !== undefined && (
                <div>
                  <button
                    class="chip"
                    type="button"
                    aria-pressed={turn.uncannyAuto}
                    onClick={() => tactic('uncanny-auto')}
                  >
                    {turn.uncannyAuto ? 'Disable Uncanny Dodge' : 'Enable Uncanny Dodge'}
                  </button>
                  <p class="play__small">
                    While enabled this fight, spend your Reaction on the first hit you can see to
                    halve its damage.
                  </p>
                </div>
              )}
              {turn.cunningAction && !turn.bonusUsed && (
                <>
                  <button
                    type="button"
                    class="chip"
                    disabled={turn.speedFeet === 0}
                    onClick={() => tactic('dash', true)}
                  >
                    Bonus Dash{dashGain(turn, true)}
                  </button>
                  <button type="button" class="chip" onClick={() => tactic('hide', true)}>
                    Bonus Hide
                  </button>
                  {!turn.disengaged && (
                    <button type="button" class="chip" onClick={() => tactic('disengage', true)}>
                      Bonus Disengage
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          <div class="combat__buttons">
            <p class="combat__hint">
              {weapon?.offhand
                ? weapon.nick
                  ? 'Nick · Extra Light attack, no bonus cost.'
                  : 'Bonus attack with a different Light weapon.'
                : turn?.extraAttacks && !actionOrder
                  ? 'Extra Attack · Choose an eligible weapon or strike unarmed. You can move first.'
                  : turn?.canAim && weapon?.afterAim?.length
                    ? 'Steady Aim grants Advantage but leaves 0 ft.'
                    : actionOrder
                      ? order?.label
                      : encounter.spells?.some(
                            (s) =>
                              !s.unavailable &&
                              (s.bonus
                                ? !turn?.bonusUsed && (!s.level || s.repeat || !turn?.slotUsed)
                                : !turn?.actionUsed),
                          )
                        ? 'Open Spellbook or type “I cast … on …”.'
                        : turn?.actionUsed
                          ? turn.movementLeftFeet > 0
                            ? 'Move or end your turn.'
                            : turn.cunningAction && !turn.bonusUsed && turn.speedFeet
                              ? 'Bonus Dash to move, or end your turn.'
                              : 'No movement left. End your turn when ready.'
                          : order?.fixedWeapon
                            ? 'Edit your order to change weapons.'
                            : 'Pick a weapon, then Attack beside a foe.'}
            </p>
            <button
              type="button"
              class="button button--small button--ghost"
              disabled={turn?.actionUsed || turn?.speedFeet === 0 || turn?.aimed}
              onClick={combat.dash}
              title="Use your action to add your current Speed to the movement left this turn."
            >
              Dash{dashGain(turn ?? undefined)}
            </button>
            <button type="button" class="button button--small" onClick={combat.endTurn}>
              End turn
            </button>
          </div>
        </div>
      )}
      {linked && view && !encounter.roll && !view.attention && (
        <SensesPanel companion={linked} combat={combat} view={view} />
      )}
      {combat.isHost.value && (
        <details class="combat__footer">
          <summary>Combat rules &amp; host controls</summary>
          {turn && !encounter.roll && !view?.attention && (
            <ConditionEditor combat={combat} key={turn.turnId} />
          )}
          <p class="combat__rules">
            Use the Spellbook for attacks and available spells. Leaving melee reach can provoke an
            Opportunity Attack. Disengage to move safely. Dying characters roll death saves
            automatically at the start of their turns. See First aid for ways to stabilize an ally.
          </p>
          <button
            type="button"
            class="button button--small button--ghost combat__stop"
            onClick={combat.stop}
          >
            Stop the fight
          </button>
        </details>
      )}
    </>
  );
}

function ConditionEditor({ combat }: { combat: CombatModel }) {
  const [id, select] = useState('');
  const rows = combat.rows.value;
  const row = rows.find((r) => r.creatureId === id && r.status === 'fighting');
  return (
    <details>
      <summary>Correct a condition</summary>
      <p>
        Use for a table ruling. Conditions last until removed or combat ends. Paralysis immediately
        breaks concentration and releases held grapples. Restrained sets Speed to zero and gives
        Disadvantage on attacks and Dexterity saves. Attacks against a restrained target have
        Advantage.
      </p>
      <select
        aria-label="Condition target"
        value={row?.creatureId ?? ''}
        onChange={(e) => select(e.currentTarget.value)}
      >
        <option value="">Choose a combatant</option>
        {rows.map(
          (r, i) =>
            r.status === 'fighting' && (
              <option value={r.creatureId}>
                {r.name} · {i + 1}
              </option>
            ),
        )}
      </select>
      {row && (
        <div class="play__chips">
          {(['blinded', 'deafened', 'paralyzed', 'poisoned', 'restrained'] as const).map((kind) => {
            const active = !!row.conditions?.includes(kind);
            return (
              <button
                type="button"
                class="chip"
                onClick={() => combat.setCondition(id, kind, !active)}
              >
                {active ? 'Remove ' : 'Apply '}
                {kind}
              </button>
            );
          })}
        </div>
      )}
    </details>
  );
}
