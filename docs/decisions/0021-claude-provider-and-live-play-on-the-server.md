# ADR 0021: The Claude provider and live play on the server

Status: Accepted. Implemented (phase 3 step 4) without any paid call: everything below is tested
against a stand-in for the API. Paid calls wait for the owner's credentials and authorization.
Date: 2026-12-15

## Context

Phase 3 step 4 connects the five GMs to the Claude API (Haiku 5.5 and Sonnet 5.5) so the owner can
playtest them and benchmark the models. The owner set these conditions before any spending:

- real providers need explicit prices and fail closed without them;
- a reservation covers the whole request (system prompts, schemas, caching, maximum output);
- spend records survive sessions and restarts;
- credentials never reach the browser or GitHub Pages;
- every request records tokens, cost, time to first token and total time;
- the mock provider stays for tests, and switching models is easy.

## Decision

1. **The provider lives in `apps/server` only** (`src/gm/anthropic-provider.ts`, ADR 0020). Only
   the server may import `@anthropic-ai/sdk` (dependency-cruiser rule `claude-api-server-only`).
   The browser talks to the server over the protocol and never sees a credential; the GitHub Pages
   build contains no provider and plays locally with the mock.
2. **Credentials come from the SDK's own resolution**, on the machine that runs the server:
   `ant auth login` (a Console sign-in, no key to handle) or `ANTHROPIC_API_KEY` set for the server
   process only. Nothing is read from or written to the repository or `.data`.
3. **Paid play is opt-in per run.** `pnpm game-server` without `--live` never creates a client;
   paid profiles show as unavailable. With `--live` the server first runs a **free preflight**: for
   one real request per stage it calls the token-counting endpoint (no charge), which checks the
   credential, that the API accepts the request as built, and that the API's own token count is
   within the reservation's input bound. A profile that fails stays unavailable.
4. **Configuration, not code** (`apps/server/config/gm.json`, Zod-validated, strict): profiles
   (`mock`, `haiku`, `sonnet`) with model id, the full price table with the date it was checked and
   its source, `max_tokens` per stage, thinking, effort, cache lifetime, structured outputs and the
   request overhead; the spending limits; the orchestrator settings. A paid profile without a
   complete, positive price table, or with an unknown key, makes the file invalid and the server
   does not start. The default profile is the mock.
5. **Reservations bound the whole request.** The bound is every byte of the request body as one
   token (no tokenizer produces more tokens than UTF-8 bytes), plus `requestOverheadTokens` for
   what the API adds (2,000 by default), priced at the dearest input rate (cache write, or the
   long-context rate above its threshold), plus `max_tokens` at the output price. The body includes
   both system blocks, the output schema and the turn. Requests above `limits.requestUsd` are
   refused before they are sent.
6. **Requests.** Two cached system blocks (stage instructions with the schema when prompted, then
   the GM persona, campaign settings and adventure briefing) and one user turn with the action as
   JSON with sorted keys, so the prefix caches across actions. Haiku runs with thinking
   `disabled`, Sonnet 5.5 with `between_tools` (it refuses `disabled`), both at effort `medium`.
   Structured answers use structured outputs (`output_config.format`); Sonnet 5.5 refuses forced
   tool use, so no tools are used. `structuredOutput` is set per stage: adjudication runs with
   the schema in the prompt, because the API refused its schema as too large to compile (HTTP 400
   "compiled grammar is too large", first live Haiku playtest, 2026-12-15); interpretation and
   interpret-and-narrate keep structured outputs. If the API refuses a schema anyway, that stage
   falls back to the schema in the prompt; the answer is Zod-validated either way. Every call streams: narration deltas reach
   players as they arrive, and structured calls record time to first token.
7. **Accounting.** The SDK's retries are off (`maxRetries: 0`): one call, one reservation. An
   HTTP 400, 401, 403, 404, 413, 422 or 429 means the API refused the request before any model
   work, so it is unbilled: the reservation is released and the orchestrator tries the same action
   again (up to `maxAttemptsPerStage`). Every other SDK error (5xx, overload, timeout, a stream cut
   short) is a possibly billed outcome: the reservation stays counted as unknown and the call is
   never resent (ADR 0017). Until 2026-12-15 every error counted as possibly billed, so the first
   live 400 ended the player's action instead of retrying it. A refusal (`stop_reason: refusal`) is a settled call whose answer the
   orchestrator rejects.
8. **Durable spend ledger.** One append-only file for the whole server
   (`<data-dir>/spend/ledger.jsonl`), outside every session directory, so it survives new games,
   `--reset` and restarts, and the limits span sessions. Each line is CRC-checked and flushed
   before the call is sent; a torn last line is dropped, a corrupt line elsewhere stops the server.
   A lock file lets one process hold it. Reservations record stage, model and price reference
   (`model@date`); settlements record tokens (input, cache read, cache write, output), cost, total
   time, time to first token and stop reason. Recorded GM responses stay per session.
9. **Session ids are unique per playthrough** (`<session>-<time>`), because spend records and
   recorded responses are keyed by them.
10. **Live play.** The client connects with `?server=ws://127.0.0.1:8787`; without it, it plays
    locally as before. The host picks the model in the top bar; the switch applies from the next
    action and is refused while the GM is working on one. The top bar shows today's spend against
    the daily limit, with the session and month on hover; warnings appear as notices. New game asks
    the server to set the session aside and start a fresh one for everyone. Control messages
    (`new-game`, `select-gm-model`) and `server-info` are protocol version 4. (Version 5 adds the `talk` intent; version 6 the chat transcript, `EnterRegion` and `LookAround`.)
11. **Benchmark.** `pnpm bench:gm` runs the mock (free). `--estimate` records every request a run
    makes with the mock, builds each one exactly as the provider would send it, and prices it
    (worst case and expected), with no network. A live run needs `--live --confirm-spend` and one
    `--profile`, prints the estimate first, and uses the server's durable ledger and limits.

## Consequences

- The owner can play all five GMs on Haiku and Sonnet from one page and switch between actions.
- No test, build or CI run can spend: tests use a fake `fetch`, vitest clears `ANTHROPIC_API_KEY`,
  and nothing reaches the API without `--live`.
- The reservation bound is deliberately pessimistic (about 3.5 times the expected input); the
  limits count settled cost, so it only delays a request near a limit.
- The expected-cost estimate rests on assumptions (characters per token, answer lengths); the first
  live run replaces it with measurements.
- Not yet: player authentication (the server listens on loopback only), batch pricing, a
  provider-side idempotency guarantee (none is assumed).
