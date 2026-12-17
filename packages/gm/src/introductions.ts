import type { SessionHost } from '@btb/session';
import { creatureName, requireProfile } from './context';
import { introductionContext } from './introduction';
import { mockGreeting, mockIntroduction } from './mock/introduction';

/**
 * Sends each player the GM's greeting and portal introduction when a GM is chosen at a table
 * that has not begun (slice #95): nothing told yet, no adjudication made. Built by the mock GM
 * from player-safe facts for every GM model, so it costs nothing; a paid model's own
 * introduction is a later step. Presentation only: nothing is committed. Returns a stop
 * function.
 */
export function watchIntroductions(host: SessionHost): () => void {
  let generation = 0;
  return host.onCommitted((batches) => {
    const chosen = batches
      .flatMap((batch) => batch.events)
      .some(({ event }) => event.type === 'GameMasterSelected');
    if (!chosen) return;
    const selection = ++generation;
    // After the views that carry the choice have gone out.
    void Promise.resolve().then(() => {
      if (selection !== generation) return;
      const { world } = host.session;
      const state = host.session.getState();
      if (!state.gameMasterId || state.chronicle.length > 0 || state.adjudicationWatermark > 0)
        return;
      if (Object.keys(state.adjudications).length > 0) return;
      const profile = requireProfile(world, state);
      for (const player of Object.values(state.players)) {
        const actorId = player.characterIds[0];
        const actor = actorId ? state.creatures[actorId] : undefined;
        const name = actor ? creatureName(world, state, actor) : undefined;
        const text = [
          mockGreeting(profile, name),
          mockIntroduction(introductionContext(world, state, actorId)),
        ].join('\n\n');
        host.speak(player.playerId, {
          kind: 'introduction',
          gameMasterId: state.gameMasterId,
          text,
        });
      }
    });
  });
}
