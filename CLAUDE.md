# CLAUDE.md

Beyond the Board: a WebXR and desktop tabletop fantasy RPG with Aldric as Game Master.
Keep this file short. Read the linked docs only when your task touches them.

Push each working update promptly and open its PR to main for Codex review.
The official playtest is the root GitHub Pages URL. See AGENTS.md for release verification.

## GM scope and evidence

Build for **Aldric on live Claude Haiku only**. Other GMs are outside the plan. Do not
schedule, build, tune, compare or require them for acceptance. Never use offline, mock,
scripted or other-model GM output to draw conclusions, file GM findings, set priorities
or judge the player experience. Without verified Aldric-on-Haiku evidence, report GM
behavior as unverified. Automated tests stay free and can verify software mechanics only.
See `PROJECT_VISION.md` Appendix A. Existing holds and spending limits still apply.

## Where things are

| Need                                                                 | Read                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| Product intent (long-term vision, approved amendments in Appendix A) | `PROJECT_VISION.md`                                     |
| What is built, what is next                                          | `docs/ROADMAP.md`                                       |
| Package boundaries, data flow, coordinates                           | `docs/ARCHITECTURE.md`                                  |
| Why a decision was made                                              | `docs/decisions/` (ADRs), `docs/ARCHITECTURE_REVIEW.md` |
| Rules status and SRD labelling                                       | `docs/RULES_COVERAGE.md`                                |
| AI GM design and GM profiles                                         | `docs/AI_GM_SPEC.md`, `docs/GM_PROFILES.md`             |
| Writing or converting an adventure module                            | `docs/ADVENTURE_AUTHORING.md`                           |
| Tests, headset testing                                               | `docs/TESTING.md`                                       |
| Frame budgets and baselines                                          | `docs/PERFORMANCE_BUDGET.md`                            |
| Codex departments, task list, handoffs and merges                    | `docs/DEVELOPMENT_COORDINATION.md`                      |

## Commands

`pnpm install`, `pnpm dev`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm format`,
`pnpm check` (all of them plus format and content checks). Run `pnpm check` before finishing a change.

## Rules that always apply

- `core`, `rules`, `spatial`, `content`, `protocol` and `session` are headless: no three.js, DOM
  or Node APIs. Allowed imports are enforced by `.dependency-cruiser.cjs`; change the rule only
  with an ADR.
- Consequential changes go command → validation → events → reducer inside `packages/session`.
  Rendering and UI only observe views and events. The AI GM is a command issuer, never a writer.
- Randomness belongs to the session; its state never reaches clients. Secret content never
  reaches a client projection.
- Follow "Theater of the mind and tactical combat" in `PROJECT_VISION.md` Appendix A. In roleplay,
  allow plausible improvisation and assume routine movement. Use exact positioning when the stakes
  depend on it. Keep combat precise and validate mechanical consequences in the session.
- Positions are fixed-point integers (120 units per foot); grid cells are derived.
- Validate all external data (content, saves, messages, AI output) with Zod.
- Say "Game Master" / "GM"; display strings come from `packages/core/src/terminology.ts`.
- Label every mechanic's provenance (SRD 5.2.1, optional, campaign, AI ruling, homebrew). Never
  invent rules silently.
- Model ids live only in configuration. No paid API calls unless the owner has provided
  credentials and authorization; tests must never spend credits.
- Don't claim headset verification or performance gains without having measured them.
- Packages and abstractions must earn their place. No placeholder infrastructure.
- Update the docs your change affects; mark planned versus implemented.

## Session settings (owner's guidance)

Opus 5.5 **high**: architecture, initial implementation, rules engine, AI GM, multiplayer,
performance. Opus 5.5 **medium**: WebXR, architectural audits. Sonnet 5.5 **high**: UI, routine
features. Sonnet 5.5 **medium**: models and assets, simple bug fixes. If a task belongs to a
heavier row than the current session, say so before starting.
