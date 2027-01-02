import { canUsePrimalKnowledge, rageAction, renewedRage } from '../rage';
import { ammunitionFor } from '../ammunition';
import { exchangeSlot } from './recovery';
import { preserveLifeChoices, divineSparkChoices, layOnHandsChoices } from '../combat-choices';
import { protectedMove } from './move-character';
import {
  abilityModifier,
  canManeuverAgainst,
  HIDE_DC,
  damageRequest,
  savingThrowModifiers,
} from '@btb/rules';
import type { CommandOf } from '@btb/protocol';
import {
  activity,
  combatActionDice,
  combatSkillCheck,
  halfSpeedFeet,
  effectOn,
  statsOf,
  save,
  unarmed,
} from '../combat-tools';
import {
  escapeGrapple,
  extraAttackCost,
  rollDeadline,
  canSpotInOpen,
  combatSpeed,
  findAttack,
  pushAway,
  reachProblem,
} from '../combat';
import { isCreatureVisibleToParty } from '../knowledge';
import { isConscious, hitPointsOf } from '../vitality';
import type { CreatureRecord } from '../state';
import { requireTemplate } from '../world';
import { accept, reject, type HandlerContext, type PendingEvent } from './types';

export function tactics(
  { world, state, at }: HandlerContext,
  actor: CreatureRecord,
  p: CommandOf<'CombatAction'>['payload'],
  features: {
    rages: number | undefined;
    innateSorcery: number;
    fontSlots: readonly number[] | undefined;
    magicSlots: readonly { level: number; gain: number }[] | undefined;
    handsPool: number | undefined;
    preserveLife: { level: number; uses: number } | undefined;
    divineSpark: { uses: number; dc: number; modifier: number; count: number } | undefined;
    secondWind: number;
    tacticalShift: boolean;
    remarkableAthlete: boolean;
    cunningWithdraw: boolean;
    actionSurge: number;
    steadyAim: boolean;
    cunningAction: boolean;
    shield: boolean;
    uncannyDodge: boolean;
  },
) {
  const { characterId: id, action, detail } = p;
  const encounter = state.encounter!,
    turn = encounter.turn!;
  const self = { creatureId: id, targetId: id, round: encounter.round };
  const on = (kind: Parameters<typeof effectOn>[2]) => effectOn(state, id, kind);
  const held = encounter.effects?.find((e) => e.kind === 'grapple' && e.creatureId === id);
  const invalid = (message: string) => reject('not-now', message);
  if (p.primalKnowledge) {
    const allowed = action === 'hide' || (action === 'escape' && detail === 'acrobatics');
    if (!allowed || !canUsePrimalKnowledge(world, state, actor))
      return invalid('Primal Knowledge requires Rage and a matching skill.');
  }
  switch (action) {
    case 'font-of-magic':
    case 'font-of-inspiration':
      if (p.fontSeq !== state.lastSeq) return invalid('Choose a current slot to exchange.');
      return exchangeSlot(actor, features, action, p.level);
    case 'innate-sorcery':
      if (!features.innateSorcery || turn.bonusUsed || on('innate-sorcery'))
        return invalid('Innate Sorcery needs a Bonus Action and an available use while inactive.');
      return accept(
        activity(state, id, 'activates Innate Sorcery · Bonus Action', {
          cost: 'bonus',
          use: action,
          effect: { ...self, kind: action, duration: 10 },
        }),
      );
    case 'rage':
    case 'extend-rage': {
      const offer = rageAction(world, state, actor, features.rages);
      if (!offer || action !== offer.action)
        return invalid(
          action === 'rage'
            ? 'Rage needs a Bonus Action, a use and no Heavy armor.'
            : 'Extend Rage on your next turn with an available Bonus Action.',
        );
      if (action === 'rage')
        return accept(
          activity(state, id, 'enters Rage · Bonus Action', {
            cost: 'bonus',
            use: 'rage',
            breakConcentration: true,
            effect: { ...self, kind: 'rage', duration: 100 },
          }),
        );
      const effect = renewedRage(encounter, id);
      if (!effect) return invalid('Rage cannot be extended.');
      return accept(activity(state, id, 'extends Rage · Bonus Action', { cost: 'bonus', effect }));
    }
    case 'action-surge':
      if (!features.actionSurge || !turn.actionUsed || turn.surged)
        return invalid('Action Surge requires an available use and a spent action.');
      return accept(
        activity(state, id, 'uses Action Surge · one extra action except Magic', { use: action }),
      );
    case 'lay-on-hands': {
      if (features.handsPool === undefined) return invalid('You do not have Lay On Hands.');
      const choice = layOnHandsChoices(world, state, actor, features.handsPool);
      if (choice.unavailable) return invalid(choice.unavailable);
      const target = choice.targets.find((t) => t.targetId === p.targetId);
      const heal = p.hands?.heal ?? 0;
      const cure = p.hands?.curePoison;
      const cost = heal + (cure ? 5 : 0);
      if (
        !target ||
        !Number.isInteger(heal) ||
        heal < 0 ||
        heal > target.limit ||
        cost <= 0 ||
        cost > choice.pool ||
        (cure && !target.poisoned)
      )
        return reject(
          'out-of-bounds',
          'Choose a party member within touch and stay within the remaining pool and missing HP.',
        );
      const actions = [
        ...(heal ? ['restores ' + heal + ' HP'] : []),
        ...(cure ? ['removes Poisoned'] : []),
      ];
      return accept(
        activity(
          state,
          id,
          'uses Lay On Hands · ' + actions.join(' and ') + ' · ' + cost + ' points',
          {
            cost: 'bonus',
            handsSpent: cost,
            targetId: target.targetId,
            ...(heal ? { restoredHP: heal } : {}),
            ...(cure ? { cure: 'poisoned' as const } : {}),
          },
        ),
      );
    }
    case 'preserve-life': {
      const feature = features.preserveLife;
      if (!feature?.level) return invalid('You do not have Preserve Life.');
      const choice = preserveLifeChoices(world, state, actor, feature);
      if (choice.unavailable) return invalid(choice.unavailable);
      const allocations = p.allocations;
      if (
        !allocations?.length ||
        new Set(allocations.map((a) => a.targetId)).size !== allocations.length ||
        allocations.reduce((n, a) => n + a.amount, 0) > choice.pool ||
        allocations.some(
          (a) =>
            !choice.targets.some(
              (t) =>
                t.targetId === a.targetId &&
                a.amount > 0 &&
                Number.isInteger(a.amount) &&
                a.amount <= t.limit,
            ),
        )
      )
        return reject(
          'out-of-bounds',
          'Choose eligible party members and stay within the healing limits.',
        );
      return accept(
        activity(state, id, 'uses Channel Divinity for Preserve Life', {
          use: 'channel-divinity',
          cost: 'action',
        }),
        ...allocations.map((a) =>
          activity(state, id, 'restores ' + a.amount + ' HP to', {
            targetId: a.targetId,
            restoredHP: a.amount,
          }),
        ),
      );
    }
    case 'divine-spark': {
      if (!features.divineSpark) return invalid('You do not have Divine Spark.');
      const choice = divineSparkChoices(world, state, actor, features.divineSpark);
      if (choice.unavailable) return invalid(choice.unavailable);
      const targetId = p.targetId;
      if (
        (detail !== 'heal' && detail !== 'radiant' && detail !== 'necrotic') ||
        !targetId ||
        !(detail === 'heal' ? choice.healing : choice.foes).includes(targetId)
      )
        return reject('out-of-bounds', 'Choose a visible Divine Spark target within 30 ft.');
      const request = damageRequest(
        { count: choice.count, die: 8 },
        [{ label: 'Wisdom', value: choice.modifier, provenance: 'srd-5.2.1' }],
        false,
      );
      if (detail === 'heal') request.purpose = 'healing';
      return accept(
        activity(state, id, 'uses Channel Divinity for Divine Spark · ' + detail + ' on', {
          use: 'channel-divinity',
          cost: 'action',
          targetId,
        }),
        {
          type: 'CombatRollRequested',
          audience: { kind: 'party' },
          payload: {
            encounterId: encounter.encounterId,
            creatureId: id,
            targetId,
            attackName: 'Divine Spark',
            kind: detail === 'heal' ? 'healing' : 'damage',
            request,
            deadlineAt: rollDeadline(world, state, at),
            ...(detail === 'heal' ? {} : { divineSpark: { type: detail, dc: choice.dc } }),
          },
        },
      );
    }
    case 'withdraw': {
      if (
        !features.cunningWithdraw ||
        !p.destination ||
        !turn.withdrawId ||
        p.withdrawId !== turn.withdrawId
      )
        return invalid('Withdraw requires the current Cunning Strike move.');
      const move = protectedMove(world, state, actor, p.destination, p.turnId, {
        kind: 'withdrawMove',
        feet: halfSpeedFeet(world, state, actor),
      });
      if (!move.ok) return move;
      return accept(activity(state, id, 'moves with Cunning Strike · Withdraw'), ...move.events);
    }
    case 'remarkable-athlete': {
      if (
        !features.remarkableAthlete ||
        !p.destination ||
        !turn.criticalMoveId ||
        p.criticalMoveId !== turn.criticalMoveId
      )
        return invalid('Remarkable Athlete is available only immediately after your critical hit.');
      const move = protectedMove(world, state, actor, p.destination, p.turnId, {
        kind: 'athleteMove',
        feet: halfSpeedFeet(world, state, actor),
      });
      if (!move.ok) return move;
      return accept(activity(state, id, 'moves with Remarkable Athlete'), ...move.events);
    }
    case 'second-wind': {
      const level = requireTemplate(world, actor.templateId).character?.classes.find(
        (c) => c.class === 'fighter',
      )?.level;
      if (!level || !features.secondWind || turn.bonusUsed)
        return invalid('Second Wind requires an available use and a free Bonus Action.');
      // Validate both parts before spending either the use or the Bonus Action.
      // A Fighter can still shift when there is nothing to heal.
      const movement: PendingEvent[] = [];
      if (p.destination) {
        if (!features.tacticalShift) return invalid('You do not have Tactical Shift.');
        const shift = protectedMove(world, state, actor, p.destination, p.turnId, {
          kind: 'tacticalShift',
          feet: halfSpeedFeet(world, state, actor),
        });
        if (!shift.ok) return shift;
        movement.push(...shift.events);
      }
      const use = activity(
        state,
        id,
        p.destination ? 'uses Second Wind and Tactical Shift' : 'uses Second Wind',
        { use: action, cost: 'bonus' },
      );
      if (!hitPointsOf(world, actor)?.lost)
        return p.destination
          ? accept(use, ...movement)
          : invalid('You already have full Hit Points.');
      const request = damageRequest(
        { count: 1, die: 10 },
        [{ value: level, label: 'Fighter level', provenance: 'srd-5.2.1' }],
        false,
      );
      return accept(use, ...movement, {
        type: 'CombatRollRequested',
        payload: {
          encounterId: encounter.encounterId,
          creatureId: id,
          kind: 'healing',
          targetId: id,
          attackName: 'Second Wind',
          request: { ...request, purpose: 'healing' },
          deadlineAt: rollDeadline(world, state, at),
        },
        audience: { kind: 'party' },
      });
    }
    case 'search':
    case 'study':
    case 'utilize':
    case 'influence':
    case 'cast':
    case 'dash':
    case 'dodge':
    case 'disengage':
    case 'help':
      return;
    case 'uncanny-auto':
      if (!features.uncannyDodge) return invalid('You do not have Uncanny Dodge.');
      return accept(
        activity(
          state,
          id,
          on('uncanny-auto')
            ? 'stops automatic Uncanny Dodge'
            : 'will use Uncanny Dodge on the first visible hit with a free Reaction',
          on('uncanny-auto')
            ? { remove: ['uncanny-auto'] }
            : { effect: { ...self, kind: 'uncanny-auto' } },
        ),
      );
    case 'shield-auto':
      if (!features.shield) return invalid('Shield must be prepared.');
      return accept(
        activity(
          state,
          id,
          on('shield-auto') ? 'stops automatic Shield' : 'will use Shield when it can block a hit',
          on('shield-auto')
            ? { remove: ['shield-auto'] }
            : { effect: { ...self, kind: 'shield-auto' } },
        ),
      );
    case 'drop-concentration':
      if (!encounter.effects?.some((e) => e.creatureId === id && e.concentration))
        return invalid('You are not concentrating.');
      return accept(activity(state, id, 'ends Concentration', { breakConcentration: true }));
    case 'release':
      if (!held) return invalid('You are not grappling a creature.');
      return accept(activity(state, id, 'releases the grapple', { remove: ['grapple'] }));
    case 'cancel-ready':
      if (!on('ready')) return invalid('No attack is readied.');
      return accept(activity(state, id, 'cancels the readied attack', { remove: ['ready'] }));
    // SRD 5.2.1 p. 14. Using up movement does not reduce Speed.
    case 'drop-prone':
      if (on('prone')) return invalid('You are already Prone.');
      if (!combatSpeed(world, state, actor)) return invalid('You cannot drop Prone with Speed 0.');
      return accept(activity(state, id, 'drops Prone', { effect: { ...self, kind: 'prone' } }));
    case 'stand': {
      const speed = combatSpeed(world, state, actor);
      if (!on('prone') || !speed || turn.movementLeftFeet < Math.floor(speed / 2))
        return invalid('Standing from Prone needs half your Speed available.');
      return accept(
        activity(state, id, 'stands up', {
          remove: ['prone'],
          movementFeet: turn.movementLeftFeet - Math.floor(speed / 2),
        }),
      );
    }
    case 'aim':
      if (!features.steadyAim || turn.moved || turn.bonusUsed)
        return invalid('Steady Aim needs a free Bonus Action and no movement this turn.');
      return accept(
        activity(state, id, 'uses Steady Aim · Advantage on next attack, Speed 0', {
          cost: 'bonus',
          movementFeet: 0,
          effect: { ...self, kind: 'aim' },
        }),
      );
  }
  const bonus = !!p.bonus;
  if (bonus && !(action === 'hide' && features.cunningAction))
    return invalid('That requires an action.');
  const attackAction =
    action === 'grapple' || action === 'shove' || action === 'trip'
      ? extraAttackCost(world, state, actor, 'unarmed-strike')
      : undefined;
  if (bonus ? turn.bonusUsed : turn.actionUsed && !attackAction)
    return invalid(bonus ? 'Bonus Action already spent.' : 'Action already spent.');
  if (action === 'escape') {
    const hold = on('grapple');
    if (!hold?.dc) return invalid('You are not held by an escapable grapple.');
    if (detail !== 'athletics' && detail !== 'acrobatics')
      return invalid('Choose Athletics or Acrobatics.');
    return accept(...escapeGrapple(world, state, actor, hold.dc, detail, p.primalKnowledge));
  }
  if (action === 'ready' || action === 'ready-counter') {
    const weapon = detail && findAttack(world, actor, detail, state);
    if (!weapon) return invalid('Choose a weapon for the readied attack.');
    if (ammunitionFor(world, actor, weapon.id)?.left === 0)
      return invalid('No matching ammunition left. Choose a different weapon.');
    if (encounter.effects?.some((e) => e.kind === 'reaction' && e.creatureId === id))
      return invalid('Your Reaction is spent.');
    return accept(
      activity(
        state,
        id,
        'readies ' +
          weapon.name +
          (action === 'ready-counter'
            ? ' after a foe attacks them'
            : ' for a foe moving into visible reach'),
        {
          cost: 'action',
          effect: {
            ...self,
            kind: 'ready',
            detail,
            ...(action === 'ready-counter' ? { source: 'counter' } : {}),
          },
        },
      ),
    );
  }
  const events: PendingEvent[] = [];
  const stats = statsOf(world, actor);
  if (action === 'hide') {
    if (
      encounter.combatants.some((c) => {
        const enemy = state.creatures[c.creatureId];
        return c.side === 'foes' && !c.fled && enemy && canSpotInOpen(world, state, enemy, actor);
      })
    )
      return invalid('Move behind total cover and out of enemy sight to Hide.');
    const request = combatSkillCheck(world, state, actor, 'stealth', undefined, p.primalKnowledge);
    const dice = combatActionDice(state, request, events);
    const { total } = dice;
    return accept(
      ...events,
      activity(
        state,
        id,
        (p.primalKnowledge
          ? 'tries to Hide · Primal Knowledge · Strength (Stealth) '
          : 'tries to Hide · Stealth ') +
          total +
          ' vs DC ' +
          HIDE_DC +
          (total >= HIDE_DC ? ' · hidden' : ' · failed'),
        {
          roll: { kind: 'check', dice },
          cost: bonus ? 'bonus' : 'action',
          ...(total >= HIDE_DC ? { effect: { ...self, kind: 'hidden', value: total } } : {}),
        },
      ),
    );
  }
  const target = p.targetId && state.creatures[p.targetId];
  if (
    !target ||
    !encounter.combatants.some(
      (c) => c.creatureId === target.entityId && c.side === 'foes' && !c.fled,
    ) ||
    !isConscious(world, target) ||
    !isCreatureVisibleToParty(world, state, target)
  )
    return invalid('Choose a visible enemy still fighting.');
  const problem = reachProblem(world, state, actor, target, unarmed(world, actor));
  if (problem) return reject('unreachable', problem);
  if (
    !canManeuverAgainst(
      requireTemplate(world, actor.templateId).size,
      requireTemplate(world, target.templateId).size,
    )
  )
    return invalid('The target is more than one size larger.');
  if (action === 'grapple' && (held || effectOn(state, target.entityId, 'grapple')))
    return invalid('Already grappling. Release the grapple first.');
  const dc = 8 + stats.proficiencyBonus + abilityModifier(stats.abilities?.strength ?? 10);
  const defense = statsOf(world, target);
  const mod = (ability: 'strength' | 'dexterity') =>
    savingThrowModifiers(defense, ability).reduce((n, m) => n + m.value, 0);
  const ability = mod('strength') >= mod('dexterity') ? 'strength' : 'dexterity';
  const result = save(world, state, target, ability, dc, events);
  const kind = action === 'trip' ? ('prone' as const) : ('grapple' as const);
  const label =
    'uses ' +
    (action === 'trip' ? 'Shove Prone' : action === 'grapple' ? 'Grapple' : 'Shove') +
    ' · ' +
    ability +
    ' save ' +
    result.total +
    ' vs DC ' +
    dc +
    (result.success ? ' succeeds' : ' fails');
  events.push(
    activity(state, id, label, {
      ...result.record,
      cost: 'action',
      ...(attackAction ? { attackAction } : {}),
      targetId: target.entityId,
      remove: ['hidden'],
      ...(!result.success && action !== 'shove'
        ? { effect: { ...self, kind, targetId: target.entityId, dc } }
        : {}),
    }),
  );
  const renewed = renewedRage(encounter, id);
  if (renewed)
    events.push(activity(state, id, 'extends Rage by forcing an enemy save', { effect: renewed }));
  if (!result.success && action === 'shove')
    events.push(...pushAway(world, state, actor, target, 1));
  return accept(...events);
}
