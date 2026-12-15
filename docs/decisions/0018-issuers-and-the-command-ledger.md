# ADR 0018: Issuers and the command ledger

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

The phase 1 and 2 audit (`docs/audits/2026-12-15-phase-1-2-architecture-audit.md`, F1, F2, F3,
F10) found that duplicate detection lived in a closure that did not survive save, load or recovery;
that command ids were global rather than per issuer; that a duplicate did not tell the sender what
happened the first time; that the only possible issuer was a player; and that a failure inside a
multi-event command could commit part of it. Phase 3 adds GM commands with deterministic ids and
retries after restarts, so all of these must hold before it starts.

## Decision

- **Issuers.** `Issuer = { kind: 'player', playerId } | { kind: 'gm' }`
  (`packages/session/src/issuer.ts`). The session host builds player issuers from connections only;
  no client message can name an issuer. The GM issuer is reachable only from server code (the GM
  orchestrator). It carries no run id: GM command ids are derived from the adjudication they belong
  to (ADR 0016), so the ledger key must not change when the orchestrator restarts. A `system` kind
  is added when timers first issue commands.
- **Issuer policies.** Every command definition declares which issuers it accepts
  (`{ player?: 'any' | 'host', gm?: boolean }`), and the session authorizes before the handler runs.
  Player and GM permissions are independent: being the host never grants GM authority, and the GM
  issuer is accepted only while a GM is selected. Today every command is player-only; GM commands
  arrive in phase 3.
- **Command ledger.** Every handled command is recorded per issuer as
  `{ commandId, fingerprint, outcome }` (`packages/session/src/ledger.ts`), where the outcome is
  either accepted with its event range `(afterSeq, lastSeq]` or the rejection. The last 256 entries
  per issuer are kept. Rejections are recorded as well, so a resend gets the same answer even if
  the state has since changed.
  - Same issuer, same id, same command (type and payload, compared as canonical JSON): the
    original outcome is replayed (`replayed: true` on the wire) and nothing is applied again.
  - Same issuer, same id, different command: rejected with `command-id-conflict`; not recorded,
    so the original entry stands.
  - Different issuers never collide.
  - System commands (timers, disconnects) are recorded only when accepted. Their ids are
    deterministic and retried on every tick, so a recorded rejection would turn every later tick
    into a `duplicate` and the timer would never fire; handlers already ignore records that moved
    on, so a repeated system id is safe.
- **The ledger sits beside the state, not inside it.** Reducers neither read nor write it, and
  replaying the event log reproduces `SessionState` alone. It is committed together with state and
  log and saved with them (save format version 2; version 1 saves load with an empty ledger).
  Restore refuses a ledger that names unknown players, repeats an id or points past `lastSeq`.
- **Atomic submission.** The session applies a command's events to a local copy and assigns state,
  log and ledger together only after every event has applied. A throwing handler or reducer
  commits nothing and records nothing, so the command can be retried. The host catches the error,
  reports it through its required `onInternalError` callback, answers `internal-error`, and keeps
  serving.
- **`causedBy` is private to the issuer.** Events sent to a client keep `causedBy` only when the
  recipient issued the command, so other players never see someone else's ids or a GM's derived ids.

## Consequences

- Protocol version 2: the `duplicate` outcome is gone; a duplicate is answered with its original
  `accepted` or `rejected` outcome and `replayed: true`. New rejection codes `command-id-conflict`
  and `internal-error`.
- A resend older than the last 256 commands from the same issuer is handled as new. Clients only
  resend recent, unacknowledged commands, so this bound is generous.
- When the server journal lands (ADR 0017), each journal entry must carry the ledger change with
  the events, rejections included, so a command refused before a crash is not accepted on resend
  after it.
- Later outcome kinds (for example a queued command) extend the outcome union; a resend replays the
  current outcome.
