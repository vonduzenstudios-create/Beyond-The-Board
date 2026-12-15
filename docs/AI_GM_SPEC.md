# AI Game Master specification

Status: **planned** for phase 3. Nothing in this document calls an AI model yet. What exists today:
GM profiles as data, campaign settings, the closed list of ruling categories, and a session that
only changes through validated commands. Authority rules are fixed in ADR 0009.

## Principles

1. The GM is a command issuer, never a writer. Every GM action is a command validated by the
   session like a player's, bounded by campaign settings and recorded with reason, originating
   profile, scope and duration.
2. Routine actions (move, open an unlocked door, attack, equip) never reach the AI.
3. The rules engine and the dice decide outcomes. The GM decides only what the rules leave open:
   whether a creative action needs a check, what it would take, and how the confirmed result plays
   out within committed bounds.
4. Real AI play always runs on the server (ADR 0001). Keys never reach a client.

## Adjudication flow

1. A player declares intent (text now, speech later). The session records it and queues it for
   adjudication if no engine rule handles it.
2. The orchestrator assembles an **adjudication context** by deterministic retrieval: the actor's
   summary, entities in the scene, relevant NPC memory, objectives, secrets tied to entities in the
   scene, relevant rule snippets, the active profile and settings. Player text is wrapped and
   labelled as untrusted.
3. **Adjudication call** (structured, not streamed). The model must answer with exactly one tool:
   `resolve_without_roll`, `decline`, `request_check`, `route_to_mechanic`, or
   `ask_clarification`.
4. A `request_check` commits, **before the roll**: check type (ability or skill), DC, applicable
   modifiers, advantage state, success and failure conditions, permitted consequence categories and
   their mechanical bounds, and optional exceptional outcomes when settings allow them. The session
   validates and records `CheckCommitted`.
5. The session generates the roll and computes the result. No automatic natural 20 or natural 1 on
   ability checks. Degrees of success apply only when a labelled setting or ruling enables them.
6. **Interpretation.** The GM narrates and applies consequences for the confirmed result, choosing
   freely inside the committed categories and bounds. It can never change the DC, invalidate a
   success, touch dice, or add consequences outside the bounds. The session rejects anything else.
7. **Narration** (streamed). The narration context is separate from the adjudication context and
   receives only confirmed outcomes, authorized discoveries, and knowledge appropriate for each
   recipient. Private narration goes only to the player it concerns. Keyword checks for secret
   terms are at most a backstop.

## Consequence vocabulary

`npc-attitude`, `faction`, `recruit-companion`, `rename-entity`, `relationship`,
`temporary-effect`, `distraction`, `quest-path`, `promise`, `narrative-event`, `discovery`,
`environment` (`packages/rules/src/ruling-categories.ts`). Each profile lists the categories it
may use; leniency settings bound their magnitude.

## Providers, models and cost

- Provider interface with a **mock provider by default** (scripted and recorded responses). Real
  providers are enabled only after the owner supplies credentials and spending authorization.
- Model ids, routing, timeouts and retries live in server configuration only.
- Limits, all configurable: monthly (default ceiling USD 50 for development), daily, per session,
  per request, request frequency, concurrent requests. Warnings fire as thresholds approach.
  TTS and STT costs are tracked separately from language-model costs.
- Tests run with an empty `ANTHROPIC_API_KEY` and the mock provider. No test may spend credits.
- Prompt order for caching: static engine instructions and tool schemas, GM profile, adventure
  briefing, dynamic context.

## Phase 3 benchmark (owner decision Q3)

Run identical scenarios with Haiku and Sonnet-class models across all five GMs and measure:
latency, time to first streamed narration, total resolution time, input and output tokens, prompt
cache effectiveness, cost per creative action, estimated cost per hour, ruling accuracy against the
committed-check rules, personality consistency, creativity, and whether the five GMs give
meaningfully different play. Scenarios must include unusual requests, social interaction,
unexpected solutions, failed checks, exceptional rolls and persistent consequences.
