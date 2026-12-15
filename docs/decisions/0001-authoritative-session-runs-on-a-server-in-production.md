# ADR 0001: Authoritative session runs on a server in production

Status: Accepted. Local host implemented; server planned (phase 3).
Date: 2026-12-15

## Context

The vision allows a fully local single-player mode, but AI keys, secret content, saves and
fairness all need one trusted place. Owner decision Q1 (2026-12-15).

## Decision

- Production play with a real AI GM, single player included, always runs the session on a
  backend (`apps/server`, phase 3).
- Development, automated tests, offline mechanical play and the mock GM run the same session
  in the browser through `apps/client/src/local/`, with no backend and no credentials.
- Both paths use the same protocol messages, encoded and validated on every hop.

## Notes

Local mode is not a security boundary: it bundles secret content into the client (see
ADR 0005). It exists for development only.
