# ADR 0003: State model: commands, events, pure reducers, snapshots

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Every consequential change must be validated, replayable and attributable (review D2).

## Decision

- Clients and the GM submit commands with an id chosen by the issuer. Handlers validate and return
  events or a typed rejection; pure reducers apply events. A command commits all of its events or
  none. Ids are scoped to their issuer and recorded in a command ledger that replays the original
  outcome to a resend (ADR 0018).
- Every event records an audience (ADR 0006), its issuer and the command that caused it.
- Saves are a versioned snapshot, the event log and the command ledger, validated with Zod on load.
  This is not full event sourcing: schema migrations apply to snapshots, not to replays.

## Notes

The session is synchronous and pure; AI calls happen outside it (ADR 0009).
