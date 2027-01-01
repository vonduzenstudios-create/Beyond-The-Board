import { healerKitUses, resolveRoll } from '@btb/rules';
import { characterBuild } from '@btb/content';
import { equippedTemplate, gearOf } from '../gear';
import { clearPath } from '../combat';
import { activity, effectOn, combatSkillCheck, virtualDice } from '../combat-tools';
import { isCreatureVisibleToParty } from '../knowledge';
import { recoveryHours, rollDeathSave, survivalEvent, survivalOf } from '../survival';
import { isConscious } from '../vitality';
import type { CreatureRecord, SessionState } from '../state';
import type { SessionWorld } from '../world';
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

export const survivalAction: CommandDefinition<'SurvivalAction'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players can resolve a character’s death saves.',
  handle: ({ world, state, issuer }, { payload: p }) => {
    const actor = state.creatures[p.characterId];
    if (issuer.kind !== 'player' || actor?.controlledBy !== issuer.playerId)
      return reject('not-authorized', 'Choose your own character.');
    if (p.seq !== state.lastSeq || state.attention || state.casting || !state.gameMasterId)
      return reject('not-now', 'Check the current situation before acting.');
    const events: PendingEvent[] = [];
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
      const total = resolveRoll(request, virtualDice(state, request, events)).total;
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
          total >= 10 ? { status: 'stable', hours: recoveryHours(state, events) } : track,
          'First aid · Medicine ' + total + ' vs DC 10',
        ),
      );
      return accept(...events);
    }
    if (state.encounter || p.targetId)
      return reject('not-now', 'Death saves happen automatically on your turn.');
    const track = survivalOf(world, actor);
    if (track?.status === 'dying' && p.action === 'death-save') {
      rollDeathSave(state, actor, track, events);
      return accept(...events);
    }
    if (track?.status === 'stable' && p.action === 'wake')
      return accept(survivalEvent(actor, 'recover', 'After ' + track.hours + ' h of recovery'));
    return reject('not-now', 'That recovery is no longer available.');
  },
};
