# ADR 0014: UI: Preact on desktop, shared view-models

Status: Accepted. Desktop implemented; VR panels planned.
Date: 2026-12-15

## Context

Owner decision Q5.

## Decision

Desktop UI is Preact with signals. View-models (`packages/ui/src/view-models`) hold state and
actions with no rendering, so VR world-space panels can reuse them instead of re-implementing
the interface.

## Notes

In VR this milestone shows only the scene and a perf panel; the GM must be chosen on desktop
before entering VR.
