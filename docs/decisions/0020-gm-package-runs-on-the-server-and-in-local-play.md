# ADR 0020: The GM package runs on the server and in local play

Status: Accepted. Implemented (phase 3 step 3).
Date: 2026-12-15

## Context

The GM orchestrator turns a declared action into GM commands: it builds the adjudication and
narration contexts, calls a provider, validates the answer, submits commands as the `gm` issuer,
streams narration, paces the presentation stage and keeps the spend ledger (ADR 0009, 0016, 0017).

The owner requires real AI play to run on a server (keys never reach a browser, ADR 0001), and also
requires mock, offline and local development play to work without a backend or keys. Phase 3 ends
with a scenario the owner plays locally with the mock GM first, then with Claude, without a second
gameplay implementation.

So the same orchestrator must run in Node (the server) and in the browser (local play).

## Decision

1. **`packages/gm` is headless.** It may import `content`, `core`, `protocol`, `rules`, `session`
   and `zod`, nothing else: no DOM, no Node built-ins, no SDKs, no network. dependency-cruiser
   enforces this like the other headless packages.
2. **Everything environmental is injected.** The provider (`GmProvider`), the clock (`GmClock`, so
   tests use a virtual clock and runtimes use timers), the spend store, the recorded-response store,
   and the port onto the session (`GmPort`: the server's or local host via `hostPort`, or a bare
   session via `sessionPort`).
3. **Real providers live with the runtime that holds the keys.** The Anthropic provider will be in
   `apps/server` (implemented in phase 3 step 4, ADR 0021; paid calls wait for the owner's
   authorization). `packages/gm` ships only the mock
   provider, which has no keys and costs nothing.
4. **In the client, only the local host may embed it.** The rule that kept `session` inside
   `apps/client/src/local/` now covers `gm` too. Local play wires the session host, the
   orchestrator and the mock provider there; the rest of the client talks to them through the
   protocol, exactly as it will talk to the server.
5. **`ui` may import `rules`.** The roll prompt describes dice and modifiers and validates manually
   entered dice before they are sent. It uses the same pure functions the session uses
   (`describeDice`, `diceSlots`, `manualDiceProblem`, ability and skill names), so the player sees
   the session's own rule, not a copy. `rules` is pure and headless; the session still validates
   every roll.

## Consequences

- The scenario plays identically with the mock GM in a browser and with any provider on the server.
- The browser bundle contains the mock GM's phrase banks and rules (a few kilobytes). The
  adventure's secrets are already in local-play bundles (ADR 0005); production server builds will
  bundle public content only.
- A provider that needs Node or a secret can never be imported into the client by accident.
