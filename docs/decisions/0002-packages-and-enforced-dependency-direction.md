# ADR 0002: Packages and enforced dependency direction

Status: Accepted. Implemented and enforced.
Date: 2026-12-15

## Context

A monolith is the main maintainability risk the vision names. Boundaries are cheap only at the
start (review D13, amendment 6).

## Decision

- Workspace packages: `core`, `rules`, `spatial`, `content`, `protocol`, `session`, `rendering`,
  `input`, `ui`, plus `apps/client` and `tools`. The allowed-import matrix is in
  `docs/ARCHITECTURE.md` and enforced by `.dependency-cruiser.cjs` (`pnpm lint:boundaries`).
- `core`, `rules`, `spatial`, `content`, `protocol` and `session` are headless: `lib: ["ES2023"]`,
  no DOM or Node types, no Node built-ins, no three.js or Preact.
- Only `apps/client/src/local/` may import `@btb/session`.
- `spatial` was added during implementation (grid maps, pathfinding, visibility) because both the
  session (validation) and the client (move preview) need identical code. `gm` and `apps/server`
  are created in phase 3, not before.

## Notes

pnpm's isolated `node_modules` also rejects undeclared imports at resolve time. TypeScript
project references were not adopted: per-package `tsc --noEmit` is fast enough at this size.
Changing an allowed edge needs a new ADR.
