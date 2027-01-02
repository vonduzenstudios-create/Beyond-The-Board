import type { ComponentChildren } from 'preact';
import type { UiState } from '../view-models/ui-state';
import type { PlayerView } from '@btb/protocol';
import { currentRegion, nearbyGuide, type PlayModel } from '../view-models/play';
import { survivalText } from '../view-models/resources';
import { concentrationText } from '../view-models/combat';

const rollLabels = {
  initiative: 'Initiative roll pending',
  attack: 'Attack roll pending',
  damage: 'Damage roll pending',
  healing: 'Healing roll pending',
};

export function PartyPanel({
  view,
  hp,
  actor,
  facing,
  pinControl,
}: {
  view: PlayerView;
  hp: PlayModel['partyHp']['value'];
  actor: string | undefined;
  facing: UiState['walkFacing'] | undefined;
  pinControl: (member: PlayerView['creatures'][number]) => ComponentChildren;
}) {
  const compass = facing?.value;
  const guide = actor
    ? nearbyGuide(view, actor, compass?.actor === actor ? compass.heading : undefined)
    : undefined;
  const party = view.creatures.filter((c) => c.faction === 'party');
  return (
    <section aria-label="Party on this map">
      <h3>Party on this map</h3>
      {!party.length ? (
        <p>No party members in view.</p>
      ) : (
        <ul class="event-review__entries">
          {party.map((member) => {
            const controller =
              member.controlledBy === view.you.playerId
                ? 'You'
                : view.players.find((p) => p.playerId === member.controlledBy)?.displayName;
            const regionId = currentRegion(view, member.entityId);
            const area = regionId && view.location.map.regions.find((r) => r.id === regionId)?.name;
            const points = hp.get(member.entityId);
            const combatant = view.encounter?.combatants.find(
              (c) => c.side === 'party' && c.creatureId === member.entityId,
            );
            const active = !!combatant && view.encounter?.turn?.creatureId === member.entityId;
            const own =
              member.controlledBy === view.you.playerId && combatant?.status === 'fighting'
                ? combatant
                : undefined;
            const roll = view.encounter?.roll;
            const pending =
              combatant && roll?.creatureId === member.entityId ? rollLabels[roll.kind] : undefined;
            const conditions = combatant?.conditions?.filter(
              (label) => !member.exhaustion || label !== 'Exhaustion ' + member.exhaustion,
            );
            const self = member.entityId === actor;
            const bearing = !self && area ? guide?.(member) : undefined;
            const health = [
              points ? points.remaining + '/' + points.maximum + ' HP' : undefined,
              member.temporaryHp ? member.temporaryHp + ' temporary HP' : undefined,
              member.exhaustion ? 'Exhaustion ' + member.exhaustion : undefined,
              member.survival ? survivalText(member.survival) : member.down ? 'Down' : undefined,
            ].filter(Boolean);
            return (
              <li key={member.entityId} aria-current={active ? 'true' : undefined}>
                <strong>
                  {member.name}
                  {controller && ' · ' + controller}
                  {self && ' · Your position'}
                </strong>
                {(active || pending) && (
                  <p>{[active && 'Current turn', pending].filter(Boolean).join(' · ')}</p>
                )}
                {own?.concentrationDetail && <p>Concentrating on {concentrationText(own)}</p>}
                {own?.reactionSpent && <p>Reaction spent until your next turn</p>}
                {area && (
                  <p>
                    {area}
                    {bearing && <span class="nearby__bearing"> · {bearing}</span>}
                  </p>
                )}
                {!!health.length && <p>{health.join(' · ')}</p>}
                {combatant?.armorClass !== undefined && <p>Armor Class {combatant.armorClass}</p>}
                {!!conditions?.length && <p>{conditions.join(' · ')}</p>}
                {bearing && pinControl(member)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
