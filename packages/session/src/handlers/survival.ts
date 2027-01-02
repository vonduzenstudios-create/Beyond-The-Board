import { healerKitUses } from '@btb/rules';
import { characterBuild } from '@btb/content';
import { equippedTemplate, gearOf, gearBusy } from '../gear';
import { expendedOf, resourceLimitsOf } from '../resources';
import { clearPath } from '../combat';
import { combatLoadout } from '../combat-magic';
import { activity, effectOn, combatSkillCheck, diceOf, virtualDice } from '../combat-tools';
import { isCreatureVisibleToParty } from '../knowledge';
import { recoveryHours, rollDeathSave, survivalEvent, survivalOf } from '../survival';
import { isConscious, hitPointsOf } from '../vitality';
import type { CreatureRecord, SessionState } from '../state';
import { requireTemplate, type SessionWorld } from '../world';
import { accept, reject, type CommandDefinition, type PendingEvent } from './types';

/** Shared with projection. Only adjacent, accessible allies can give first aid. */
export function canStabilize(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
  fastKit = false,
): boolean {
  if (
    actor.entityId === target.entityId ||
    actor.locationId !== target.locationId ||
    !isConscious(world, actor) ||
    state.casting ||
    state.attention ||
    actor.resting ||
    !isCreatureVisibleToParty(world, state, target) ||
    survivalOf(world, target)?.status !== 'dying'
  )
    return false;
  const encounter = state.encounter;
  if (
    encounter &&
    (encounter.roll ||
      encounter.turn?.creatureId !== actor.entityId ||
      (fastKit ? encounter.turn.bonusUsed : encounter.turn.actionUsed) ||
      effectOn(state, actor.entityId, 'paralyzed') ||
      !encounter.combatants.some(
        (c) => c.creatureId === target.entityId && c.side === 'party' && !c.fled,
      ))
  )
    return false;
  // SRD 5.2.1 pp. 64 and 97. This Bonus Action is specific to
  // the kit's Utilize action. It never pays for a Medicine check.
  if (
    fastKit &&
    (!encounter ||
      !gearOf(world, actor).some((e) => (healerKitUses(e) ?? 0) > 0) ||
      !characterBuild(equippedTemplate(world, actor), world.content)?.combatFeatures.has(
        'fast-hands-kit',
      ))
  )
    return false;
  return clearPath(world, state, actor, target, 'effect', 5);
}

/** SRD 5.2.1 pp. 53–54. The same pool pays for combat and exploration.
 * Outside initiative, include only party characters known to the player. */
export function healingTouch(world: SessionWorld, state: SessionState, actor: CreatureRecord) {
  if (
    gearBusy(state, actor) ||
    actor.faction !== 'party' ||
    !actor.controlledBy ||
    !requireTemplate(world, actor.templateId).character?.classes.some(
      (c) => c.class === 'paladin',
    ) ||
    !isConscious(world, actor) ||
    !characterBuild(equippedTemplate(world, actor), world.content)?.combatFeatures.has(
      'lay-on-hands',
    )
  )
    return;
  const max = resourceLimitsOf(world, actor)?.uses.find((r) => r.id === 'lay-on-hands')?.uses ?? 0;
  const pool = max - expendedOf(actor.expended, { kind: 'uses', resourceId: 'lay-on-hands' });
  if (pool <= 0) return;
  const targets = Object.values(state.creatures).flatMap((target) => {
    if (
      target.faction !== 'party' ||
      !target.controlledBy ||
      target.locationId !== actor.locationId ||
      target.vanished ||
      target.exhaustion === 6 ||
      target.survival?.status === 'dead' ||
      !isCreatureVisibleToParty(world, state, target) ||
      !clearPath(world, state, actor, target, 'effect', 5)
    )
      return [];
    const limit = Math.min(pool, hitPointsOf(world, target)?.lost ?? 0);
    return limit > 0 ? [{ targetId: target.entityId, limit }] : [];
  });
  return targets.length ? { pool, targets } : undefined;
}

/** SRD 5.2.1 p. 163. During initiative the caster must use CombatAction.
 * Use the same equipped spells and character-level range in First aid. */
export function canSpare(
  world: SessionWorld,
  state: SessionState,
  actor: CreatureRecord,
  target: CreatureRecord,
) {
  if (
    gearBusy(state, actor) ||
    actor.entityId === target.entityId ||
    actor.faction !== 'party' ||
    !actor.controlledBy ||
    actor.vanished ||
    target.vanished ||
    actor.locationId !== target.locationId ||
    !isConscious(world, actor) ||
    survivalOf(world, target)?.status !== 'dying' ||
    !isCreatureVisibleToParty(world, state, target)
  )
    return false;
  const spell = combatLoadout(world, actor).spells.find((s) => s.option.id === 'spare-the-dying');
  return !!spell && clearPath(world, state, actor, target, 'effect', spell.option.rangeFeet);
}

export const survivalAction: CommandDefinition<'SurvivalAction'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players can resolve a character’s death saves.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    if (p.seq !== state.lastSeq || state.attention || state.casting || !state.gameMasterId)
      return reject('not-now', 'Check the current situation before acting.');
    if (p.action === 'lay-on-hands') {
      const option = healingTouch(world, state, actor);
      if (!option)
        return reject(
          'not-now',
          'Lay On Hands needs a free Paladin and an injured party member within touch outside combat.',
        );
      const target = option.targets.find((t) => t.targetId === p.targetId);
      if (!target || !p.heal || !Number.isInteger(p.heal) || p.heal < 1 || p.heal > target.limit)
        return reject(
          'out-of-bounds',
          'Choose a listed recipient and spend only the points needed.',
        );
      return accept({
        type: 'LayOnHandsUsed',
        audience: { kind: 'party' },
        payload: { characterId: p.characterId, targetId: target.targetId, points: p.heal },
      });
    }
    if (p.heal !== undefined)
      return reject('out-of-bounds', 'Choose Lay On Hands to spend healing points.');
    const events: PendingEvent[] = [];
    if (p.action === 'spare-the-dying') {
      const target = p.targetId && state.creatures[p.targetId];
      if (!target || !canSpare(world, state, actor, target))
        return reject('not-now', 'Choose a dying ally in range of Spare the Dying outside combat.');
      const hours = recoveryHours(state, events);
      events.push(
        survivalEvent(target, { status: 'stable', hours }, 'First aid · Spare the Dying'),
      );
      return accept(...events);
    }
    const fastKit = p.action === 'fast-kit';
    if (p.action === 'stabilize' || p.action === 'use-kit' || fastKit) {
      const target = p.targetId && state.creatures[p.targetId];
      if (!target || !canStabilize(world, state, actor, target, fastKit))
        return reject('not-now', 'Choose a dying ally within reach while you can act.');
      if (p.action === 'use-kit' || fastKit) {
        const carried = gearOf(world, actor);
        const kit = carried.find((e) => (healerKitUses(e) ?? 0) > 0);
        if (!kit) return reject('not-now', 'No Healer’s Kit uses left.');
        events.push({
          type: 'EquipmentChanged',
          audience: { kind: 'party' },
          payload: {
            characterId: actor.entityId,
            endsSpell: false,
            label: 'Spends one Healer’s Kit use',
            gear: carried.map((e) => (e === kit ? { ...e, kitSpent: (e.kitSpent ?? 0) + 1 } : e)),
          },
        });
        if (state.encounter)
          events.push(
            activity(
              state,
              actor.entityId,
              fastKit
                ? 'uses Fast Hands and a Healer’s Kit to stabilize'
                : 'uses a Healer’s Kit to stabilize',
              {
                cost: fastKit ? 'bonus' : 'action',
                targetId: target.entityId,
              },
            ),
          );
        const hours = recoveryHours(state, events);
        events.push(survivalEvent(target, { status: 'stable', hours }, 'First aid · Healer’s Kit'));
        return accept(...events);
      }
      const request = combatSkillCheck(world, state, actor, 'medicine');
      const { natural: _face, ...dice } = diceOf(
        request,
        virtualDice(state, request, events),
        'virtual',
        'player',
      );
      if (state.encounter)
        events.push(
          activity(state, actor.entityId, 'uses Help to stabilize', {
            cost: 'action',
            targetId: target.entityId,
          }),
        );
      const track = survivalOf(world, target)!;
      events.push(
        survivalEvent(
          target,
          dice.total >= 10 ? { status: 'stable', hours: recoveryHours(state, events) } : track,
          'First aid · Medicine ' + dice.total + ' vs DC 10',
          { kind: 'medicine', rescuerId: actor.entityId, dice },
        ),
      );
      return accept(...events);
    }
    if (state.encounter || p.targetId)
      return reject('not-now', 'Death saves happen automatically on your turn.');
    const track = survivalOf(world, actor);
    if (track?.status === 'dying' && p.action === 'death-save') {
      rollDeathSave(state, actor, track, 'player', events);
      return accept(...events);
    }
    if (track?.status === 'stable' && p.action === 'wake')
      return accept(survivalEvent(actor, 'recover', 'After ' + track.hours + ' h of recovery'));
    return reject('not-now', 'That recovery is no longer available.');
  },
};
