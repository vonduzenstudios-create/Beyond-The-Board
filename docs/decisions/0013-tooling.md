# ADR 0013: Tooling

Status: Accepted. Implemented.
Date: 2026-12-15

## Context

Review D13.

## Decision

pnpm workspaces, TypeScript strict (with `noUncheckedIndexedAccess` and
`exactOptionalPropertyTypes`), ESLint with type-aware rules, dependency-cruiser for boundaries,
Prettier, Vitest, Vite. `pnpm check` runs all of them plus content validation and the build;
GitHub Actions runs `pnpm check`.

## Notes

typescript-eslint 8.76 requires TypeScript below 6.1, so TypeScript is pinned at 6.0.3.
