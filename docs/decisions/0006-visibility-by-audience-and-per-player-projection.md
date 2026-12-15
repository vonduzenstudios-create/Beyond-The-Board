# ADR 0006: Visibility by audience and per-player projection

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Leaks should be designed out, not patched out (review D6).

## Decision

- Every event carries an audience: everyone, party, specific players, or server only.
- Clients receive only `projectFor(player)` views and the events their audience allows.
- RNG state, hidden creatures and unrevealed regions never appear in a projection.

## Notes

Visibility is region-level for now (you see the room you are in and rooms through open
doorways). Line of sight is planned with the rules engine.
