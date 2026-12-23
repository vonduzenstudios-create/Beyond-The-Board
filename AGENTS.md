# Beyond the Board

## GM scope and evidence

Build for **Aldric on live Claude Haiku only**. Other GMs are outside the plan. Do not
schedule, build, tune, compare or require them for acceptance. Never use offline, mock,
scripted or other-model GM output to draw conclusions, file GM findings, set priorities
or judge the player experience. Without verified Aldric-on-Haiku evidence, report GM
behavior as unverified. Automated tests stay free and can verify software mechanics only.
See `PROJECT_VISION.md` Appendix A. Existing holds and spending limits still apply.

## One official playtest

The owner wants each working update pushed promptly to GitHub and released at
https://vonduzenstudios-create.github.io/Beyond-The-Board/. Open a PR to main and
follow review and required checks through the pinned merge without waiting for a
separate request. Respect holds. Follow the Pages workflow for the resulting commit
and check the live game before reporting that an update is live. Local previews are
development aids only. Never commit credentials, personal settings or unrelated files.

## Pull request reviews

For reviews in `vonduzenstudios-create/Beyond-The-Board`, the owner has authorized the
following workflow across conversations.

- Independently review the latest changes against the codebase, `PROJECT_VISION.md`
  including Appendix A, and the relevant architecture decisions. Check regression
  coverage, CI, conflicts and outstanding review findings.
- Once you approve the current revision and checks pass, merge it into the intended
  base branch without asking for another confirmation or playtest. Respect GitHub's
  required checks and approvals. Pin the merge to the reviewed head SHA. If that
  SHA changes, review the new changes and check CI again.
- If CI is still running, follow it through completion. If a fix is needed, give
  the owner an exact, copy-ready correction prompt for Claude. Leave major
  architectural or creative decisions and changes to the approved vision to the
  owner.
- Verify the merge on GitHub, report the result and provide the next development
  instructions. Follow any explicit request to hold a PR or review only.

## Codex coordination

Use `docs/coordination/COORDINATOR.md` for project coordination and handoffs.
For independent parallel checks, delegate to temporary read-only specialists as useful.
Only the assigned coordinator or review owner posts findings or merges. Respect existing
assignments. Post actionable corrections directly on GitHub and give the owner the same
prompt. Treat acknowledgments as pending until the revised code and checks are verified.

## Review guidelines

For Codex reviews triggered on GitHub (`@codex review` or automatic reviews). Review beyond bugs:
the owner relies on these reviews for design and quality advice, not only defects.

- Check the change against `PROJECT_VISION.md` (with Appendix A), `CLAUDE.md`, the relevant ADRs
  in `docs/decisions/`, and the task issue the PR names: its scope, its `Done when` criteria and
  the approved plan it belongs to. Flag work outside that scope.
- Review player-facing changes against "Theater of the mind and tactical combat" in Appendix A.
  Flag unnecessary rolls, precise positioning or dependence on modeled props that would obstruct
  plausible roleplay. Preserve meaningful obstacles, resource costs and tactical combat rules.
- Check regression coverage: each behaviour change needs a test that would fail without it.
- Flag boundary violations (three.js, DOM or Node APIs in the headless packages), consequential
  changes outside command → validation → events → reducer, secret content reaching a client,
  unlabelled rule provenance, any paid API call in tests, and adventure secrets in public
  content (`content/`) or in comments. Server-only content lives in `content-private/` (ADR 0024
  §6, amended 2026-12-17).
- Also suggest design, architecture, player-experience and code-quality improvements. Mark each
  one **Non-blocking suggestion:** so it does not hold the merge. Claude collects them after the
  merge and the Claude coordinator proposes them as new tasks or raises them with the owner.
- If anything needs the owner's decision (new scope, creative or gameplay design, vision,
  architecture, spending), say so under **Needs owner review:** and recommend adding the `hold`
  label.
- The task list and its rules are in `docs/DEVELOPMENT_COORDINATION.md`, "Task loop".
