import type { PlayerView } from '@btb/protocol';
import { currentRegion, type PlayModel } from '../view-models/play';
import { survivalText } from '../view-models/resources';

export function PartyPanel({ view, hp }: { view: PlayerView; hp: PlayModel['partyHp']['value'] }) {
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
            const health = [
              points ? points.remaining + '/' + points.maximum + ' HP' : undefined,
              member.temporaryHp ? member.temporaryHp + ' temporary HP' : undefined,
              member.exhaustion ? 'Exhaustion ' + member.exhaustion : undefined,
              member.survival ? survivalText(member.survival) : member.down ? 'Down' : undefined,
            ].filter(Boolean);
            return (
              <li key={member.entityId}>
                <strong>
                  {member.name}
                  {controller && ' · ' + controller}
                </strong>
                {area && <p>{area}</p>}
                {!!health.length && <p>{health.join(' · ')}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
