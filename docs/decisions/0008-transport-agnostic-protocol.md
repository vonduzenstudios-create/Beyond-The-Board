# ADR 0008: Transport-agnostic protocol

Status: Accepted. Local transport implemented; network planned.
Date: 2026-12-15

## Context

Coupling state sync to a networking framework would leak it into the headless core (review D8).

## Decision

`packages/protocol` defines versioned messages. The session host (`createSessionHost`) speaks
them over any `send`/`receive` pair. Colyseus or a thin `ws` server is evaluated in the
multiplayer phase for rooms and reconnection only.

## Notes

The two-simulated-client test runs over this host today (amendment 5).
