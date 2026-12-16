# Beyond the Board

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

For Codex reviews triggered on GitHub (`@codex review` or automatic reviews):

- Check the change against `PROJECT_VISION.md` (with Appendix A), `CLAUDE.md` and the ADRs in
  `docs/decisions/`, and against the task issue the PR names.
- Flag boundary violations (three.js, DOM or Node APIs in the headless packages), consequential
  changes outside command → validation → events → reducer, secret content reaching a client,
  unlabelled rule provenance, missing regression tests and any paid API call in tests.
- Flag adventure secrets or private content in this public repository.
- The task list and its rules are in `docs/DEVELOPMENT_COORDINATION.md`, "Task loop".
