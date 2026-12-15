# ADR 0009: AI authority: the GM issues commands, never writes state

Status: Accepted. Planned (phase 3).
Date: 2026-12-15

## Context

Safety, fairness and replay depend on the AI having no direct write access (review D9 and
the owner's adjudication amendment).

## Decision

- The AI GM acts only through a closed vocabulary of GM commands, validated like player
  commands and bounded by campaign settings.
- Before a roll the GM commits DC, check type, modifiers, advantage state, success and failure
  conditions, permitted consequence categories with mechanical bounds, and optional exceptional
  outcomes. After the roll it interprets creatively within those bounds and can never change the
  DC, invalidate a success, touch dice or exceed the bounds.
- No automatic natural 20 or natural 1 on ability checks. Degrees of success only through
  labelled settings or rulings.
- Adjudication context and narration context are separate; narration sees only confirmed
  outcomes and what its recipients may know.

## Notes

Details in `docs/AI_GM_SPEC.md`. How GM commands relate to work in flight, other players' actions,
stale answers, timeouts, retries and recovery is decided in ADR 0016; spend and billing recovery in
ADR 0017. The GM issuer itself is ADR 0018.
