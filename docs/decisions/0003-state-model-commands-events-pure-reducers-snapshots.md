# ADR 0003: State model: commands, events, pure reducers, snapshots

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Every consequential change must be validated, replayable and attributable (review D2).

## Decision

- Clients and the GM submit commands with a client-generated id. Handlers validate and return
  events or a typed rejection; pure reducers apply events. Duplicate ids within the last 1024
  commands are reported as duplicates and change nothing.
- Every event records an audience (ADR 0006) and the command that caused it.
- Saves are a versioned snapshot plus the event log, validated with Zod on load. This is not full
  event sourcing: schema migrations apply to snapshots, not to replays.

## Notes

The session is synchronous and pure; AI calls happen outside it (ADR 0009).
