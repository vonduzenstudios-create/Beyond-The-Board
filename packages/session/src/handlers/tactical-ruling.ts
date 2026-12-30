import { adventureAt } from '../world';
import type { CombatChoice, CommandOf } from '@btb/protocol';
import type { IntentType } from '@btb/rules';
import { objectCellsNow, pathFeet } from '../access';
import { targetVisible } from '../adjudication/common';
import { activity, effectOn } from '../combat-tools';
import { creatureFootprint, currentMap } from '../knowledge';
import type { AdjudicationRecord, CreatureRecord, SessionState } from '../state';
import { declare } from './intent';
import { accept, reject, type HandlerContext, type PendingEvent } from './types';

/** SRD 5.2.1 Actions. The GM may request a check or rule without one.
 * Attention reserves the turn. Only a committed check or accepted ruling pays. */
const intent: Record<CombatChoice, IntentType> = {
  search: 'search',
  study: 'improvise',
  utilize: 'interact',
  influence: 'persuade',
  light: 'improvise',
  'minor-illusion': 'improvise',
  'mage-hand': 'improvise',
  thaumaturgy: 'improvise',
};
export function tacticalRuling(
  context: HandlerContext,
  actor: CreatureRecord,
  choice: CombatChoice,
  p: CommandOf<'CombatAction'>['payload'],
) {
  const { world, state } = context;
  const actorId = actor.entityId;
  const { targetId } = p;
  const text = p.detail?.trim();
  if (!text || p.targets || p.destination || p.repeat)
    return reject('not-now', 'Describe one action and what you want to accomplish.');
  if (choice === 'search' && !targetId) {
    const missing =
      effectOn(state, actorId, 'deafened') && /^(?:i )?(?:listen|try to hear)\b/i.test(text)
        ? 'hearing'
        : effectOn(state, actorId, 'blinded') &&
            /^(?:i )?(?:look for|read|watch|try to see)\b/i.test(text)
          ? 'sight'
          : undefined;
    if (missing)
      return accept(
        activity(state, actorId, 'fails a Search requiring ' + missing + ' (no roll)', {
          cost: 'action',
        }),
      );
  }
  if (targetId && !targetVisible(world, state, targetId, actor.locationId))
    return reject('unknown-target', 'Choose a visible target.');
  if (
    choice === 'influence' &&
    (!targetId || !state.creatures[targetId] || state.creatures[targetId]?.faction === 'party')
  )
    return reject('unknown-target', 'Choose a visible creature to influence.');
  if (choice === 'utilize' || (targetId && choice !== 'influence')) {
    const object = adventureAt(world, actor.locationId).objects.find((o) => o.id === targetId);
    if (
      !object ||
      (state.objects[object.id]?.carriedBy && state.objects[object.id]?.carriedBy !== actorId)
    )
      return reject('unknown-target', 'Choose a visible object you can use.');
    const here = objectCellsNow(world, state, object);
    const range = choice === 'utilize' || choice === 'light' ? 5 : 30;
    if (
      here.locationId !== actor.locationId ||
      pathFeet(
        currentMap(world, state, actor.locationId),
        creatureFootprint(world, actor),
        here.cells,
        range,
      ) === undefined
    )
      return reject('unreachable', 'Choose an object within ' + range + ' ft.');
    if (choice === 'utilize' && object.mechanism?.at)
      return reject('not-now', 'A separate mechanism controls this object.');
  }
  return declare(
    context,
    { actorId, intentType: intent[choice], targetIds: targetId ? [targetId] : [], text },
    choice,
  );
}

export function payTactic(state: SessionState, record: AdjudicationRecord): PendingEvent[] {
  const choice = record.combatChoice;
  if (!choice) return [];
  const magic = intent[choice] === 'improvise' && choice !== 'study';
  const name = choice
    .split('-')
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
  return [
    activity(state, record.actorId, (magic ? 'casts ' : 'uses ') + name, {
      cost: 'action',
      ...(magic ? { casting: true } : {}),
    }),
  ];
}
