import type { Holder } from '@btb/protocol';
import { GM_ISSUER, type GameSession, type SessionHost } from '@btb/session';
import type { GmClock } from './clock';
import type { GmPort } from './orchestrator';

/** The orchestrator's port onto a session host: the server and local play. */
export function hostPort(host: SessionHost): GmPort {
  return {
    world: host.session.world,
    state: () => host.session.getState(),
    eventLog: () => host.session.getEventLog(),
    submit: (command) => host.submitAs(GM_ISSUER, command),
    streamNarration: (adjudicationId, holder, delta, done) =>
      host.streamNarration(adjudicationId, holder, delta, done),
  };
}

export interface NarrationChunk {
  readonly adjudicationId: number;
  readonly holder: Holder;
  readonly delta: string;
  readonly done: boolean;
}

/** A port straight onto a session, for tests and the benchmark: no transport, a given clock. */
export function sessionPort(
  session: GameSession,
  clock: GmClock,
  onNarration: (chunk: NarrationChunk) => void = () => undefined,
): GmPort {
  return {
    world: session.world,
    state: () => session.getState(),
    eventLog: () => session.getEventLog(),
    submit: (command) => session.submit(GM_ISSUER, command, clock.now()),
    streamNarration: (adjudicationId, holder, delta, done) =>
      onNarration({ adjudicationId, holder, delta, done }),
  };
}
