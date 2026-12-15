import { RuntimeIdSchema } from '@btb/core';
import { z } from 'zod';
import type { SessionState } from './state';

/**
 * Who issued a command. The host builds player issuers from authenticated connections only; the
 * GM issuer is reachable only from server code (the GM orchestrator), never from a client message.
 * The GM issuer carries no run id on purpose: GM command ids are derived from the adjudication
 * they belong to, so the command ledger key must stay the same across orchestrator restarts.
 */
export const IssuerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('player'), playerId: RuntimeIdSchema }),
  z.object({ kind: z.literal('gm') }),
  /** Timers and disconnect handling (ADR 0016 section 10). Reachable only from host code. */
  z.object({ kind: z.literal('system') }),
]);
export type Issuer = z.infer<typeof IssuerSchema>;
export type PlayerIssuer = Extract<Issuer, { kind: 'player' }>;

export const playerIssuer = (playerId: string): PlayerIssuer => ({ kind: 'player', playerId });
export const GM_ISSUER: Issuer = { kind: 'gm' };
export const SYSTEM_ISSUER: Issuer = { kind: 'system' };

/**
 * Which issuers a command accepts. Every handler declares one, and the session checks it before
 * the handler runs. Player and GM permissions are independent: being the host never grants GM
 * authority, and GM authority never depends on any player record.
 */
export interface IssuerPolicy {
  /** "host": only the campaign host. "any": every player in the session. Omitted: no player. */
  readonly player?: 'any' | 'host';
  /** Whether the GM may issue it. A GM command also needs a GM to be selected. */
  readonly gm?: boolean;
  /** Whether the system (timers, disconnect handling) may issue it. */
  readonly system?: boolean;
}

export type Authorization =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unknown-player' | 'not-permitted' | 'no-gm' };

export function authorizeIssuer(
  policy: IssuerPolicy,
  issuer: Issuer,
  state: SessionState,
): Authorization {
  switch (issuer.kind) {
    case 'player': {
      const record = state.players[issuer.playerId];
      if (!record) return { ok: false, reason: 'unknown-player' };
      if (policy.player === 'any') return { ok: true };
      if (policy.player === 'host' && record.isHost) return { ok: true };
      return { ok: false, reason: 'not-permitted' };
    }
    case 'gm':
      if (policy.gm !== true) return { ok: false, reason: 'not-permitted' };
      if (state.gameMasterId === null) return { ok: false, reason: 'no-gm' };
      return { ok: true };
    case 'system':
      return policy.system === true ? { ok: true } : { ok: false, reason: 'not-permitted' };
  }
}
