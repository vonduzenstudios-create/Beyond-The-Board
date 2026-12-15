# CLAUDE.md

Durable instructions for every development session on Beyond the Board.

## Read first

1. **`PROJECT_VISION.md`** (repo root) is the original product specification and the source of
   truth for intent. Read the sections that bear on your task before you design or change anything.
   It was written as an opening prompt: its section 23 ("Initial development assignment" ending in
   "Begin.") describes the *first* milestone only. Do not treat it as an instruction to restart
   the project. Current status lives in `docs/ROADMAP.md` once it exists.
2. **`docs/ARCHITECTURE_REVIEW.md`** holds the reviewed architecture, the decisions that are
   expensive to reverse, and the phased plan. Where it deliberately departs from the vision, the
   review explains why; follow the review unless the owner has said otherwise.
3. Architectural decisions are recorded in `docs/decisions/` (ADRs). Add one when you make or
   change a decision that would be costly to reverse.

## Status

The architecture review is awaiting owner approval. Until `docs/ARCHITECTURE_REVIEW.md` is marked
**Approved**, do not write implementation code.

## Non-negotiables (summary; details in the vision and the review)

- The authoritative session is pure TypeScript with no three.js, DOM or Node-only APIs. It must
  run headless under Vitest.
- Every consequential change goes command → validation → event(s) → reducer. The renderer only
  observes. The AI GM is just another command issuer with a restricted, validated command set.
- Randomness is injected and owned by the session. Its seed and state never reach clients.
- Secret campaign content never ships to a client bundle or a client projection.
- Rules: SRD 5.2.1 is the source of truth (CC-BY-4.0, attribution required). Label every
  mechanic as SRD, optional, campaign-specific, AI ruling, homebrew or temporary Rule of Cool.
  Never silently invent mechanics. Keep `docs/RULES_COVERAGE.md` current.
- Validate all external JSON, saves, network messages and AI output at runtime (Zod).
- No model ids hardcoded outside configuration. Provider keys stay on the server.
- Do not claim VR hardware verification unless it was performed on a headset.
- Never claim a performance improvement without a before/after measurement.
- Keep docs in sync with code and mark planned versus implemented features clearly.

## Before finishing any phase or significant change

Run type checking, lint (including import-boundary rules), the test suite and the production
build. Report real results. Update the docs that the change affects.

## Recommended session settings (owner's guidance)

| Task | Model | Effort |
| --- | --- | --- |
| Initial architecture, initial implementation | Opus 5.5 | Extra high |
| SRD rules engine | Opus 5.5 | Extra high |
| AI GM architecture | Opus 5.5 | Extra high |
| Multiplayer architecture | Opus 5.5 | Extra high |
| Performance optimization | Opus 5.5 | Extra high |
| WebXR implementation | Opus 5.5 | High |
| Major architectural audits | Opus 5.5 | High |
| UI development | Sonnet 5.5 | High |
| Routine feature additions | Sonnet 5.5 | High |
| Adding models and assets | Sonnet 5.5 | Medium |
| Simple bug fixes | Sonnet 5.5 | Medium |

If a task clearly falls in a heavier row than the current session is running, say so before
starting.
