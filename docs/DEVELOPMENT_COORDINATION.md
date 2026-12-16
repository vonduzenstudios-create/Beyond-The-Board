# Development coordination

Status: in effect from 2026-12-16 (owner instruction). Organizational only: it changes no
architecture, gameplay, authorization or review rule.

The owner runs Beyond the Board development through 11 Codex conversations, each overseeing
one area. Claude sessions label every substantive development report with the conversation
that should receive it, so the owner can forward it without rewriting.

Codex's own coordination procedure is in `docs/coordination/COORDINATOR.md`, and its review
and merge workflow in `AGENTS.md`. This document covers how Claude routes reports to the
departments below.

## Department directory

| No. | Department       | Owns                                                                                                                                                                                                                                                                                                                                                          | Route here when                                                                                                                                                      |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | Coordinator      | Overall coordination; sequencing and priorities; roadmap and milestones; cross-department dependencies; architectural decisions affecting several systems; conflicting instructions or ownership; project-wide readiness and integration                                                                                                                      | Responsibility spans departments with no clear primary owner, or the decision affects the project's overall direction                                                |
| 02  | Game Master AI   | GM behavior; player intent interpretation; adjudication and consequence proposals; NPC dialogue; narration and storytelling delivery; GM personalities and profiles; AI context and memory; model selection, benchmarking, latency, cost; provider integration and safeguards                                                                                 | How the AI understands, interprets, responds to or narrates player actions                                                                                           |
| 03  | Rules Engine     | SRD 5.2.1 mechanics; character mechanics and derived statistics; classes, species, backgrounds, feats; spellcasting and resources; inventory and equipment mechanics; checks, modifiers, saves; combat and conditions; authoritative calculations; rules coverage and regression tests                                                                        | How mechanics work, what is mechanically permitted, how results are calculated                                                                                       |
| 04  | Adventure Design | Adventure manuscripts and structured content; The Ratcatcher and Traditions; worldbuilding and narrative structure; NPC identities, motivations and authored knowledge; objectives, quests, alternative outcomes; puzzles, clues, secrets; item locations and authored interactions; encounter composition and difficulty; authored checks, DCs, consequences | What exists in an adventure, what characters know, the intended narrative or authored outcome. Private-content protections still apply                               |
| 05  | Playtest & QA    | Human playtesting; player experience; defect reproduction; acceptance criteria and verification; regression scenarios; usability; playtest reports and issue priority; integrated build readiness                                                                                                                                                             | A build needs human testing, a defect needs reproduction, or a milestone needs experiential validation. Implementation and PR review stay with the owning department |
| 06  | Art: 3D          | Characters, NPCs, creatures; GM avatars; miniatures and bases; taverns, towns, interiors; terrain; furniture and props; materials, textures, lighting; Blender and GLB production; 3D art direction; optimization, LOD, rendering budgets                                                                                                                     | Appearance, creation, selection, preparation or performance of 3D assets                                                                                             |
| 07  | Art: UI          | Interface design and visual language; the magical Glass interface; character sheets; inventory and equipment presentation; spell and action menus; journals and quest tracking; conversation history and subtitles; dice history and combat logs; settings and accessibility; desktop and VR UI; icons, typography, 2D assets                                 | How information is displayed and how players interact with interface elements                                                                                        |
| 08  | Dice             | Physical virtual dice; geometry and appearance; throwing physics; grab, release, settle; dice cameras and interaction; desktop and VR dice controls; dice on the Glass surface; physical result presentation; dice performance and reliability                                                                                                                | The physical or visual dice experience. Authoritative random results and calculations stay with rules and session                                                    |
| 09  | Voice            | Text-to-speech and speech-to-text; ElevenLabs and other providers; GM and NPC voice identities; voice profiles and casting; speech queues and playback; interruption and cancellation; speech latency, caching, cost; speech lifecycle events; browser voice fallback                                                                                         | Spoken dialogue, speech recognition, voice generation. Game Master AI owns the words; Voice owns their delivery                                                      |
| 10  | Audio: SFX       | Sound effects; dice impacts; spell and ability sounds; UI sounds; footsteps and movement; ambience; spatial audio; variation and triggering; SFX sourcing and licensing; SFX mixing and playback                                                                                                                                                              | Non-musical, non-dialogue audio                                                                                                                                      |
| 11  | Audio: Music     | Musical direction; soundtrack selection and licensing; town, tavern, exploration, combat music; dynamic music; transitions, crossfades, looping; intensity and scene changes; ducking during speech; music mixing and playback                                                                                                                                | Musical composition, selection, behavior and integration                                                                                                             |

## Report header

Retired by the owner on 2026-12-16: reports no longer use these headers or status tags. The
text below is kept for reference.

Begin every substantive development report (a question, an authorization request, a
milestone, a blocker, a PR for review, anything the owner must act on or forward) with:

```text
[BTB 03 - Rules Engine]
[STATUS: READY FOR REVIEW]
```

Statuses: `IN PROGRESS`, `READY FOR REVIEW`, `DECISION REQUIRED`, `AUTHORIZATION REQUIRED`,
`BLOCKED`, `CORRECTIONS COMPLETE`, `READY FOR PLAYTEST`, `MILESTONE COMPLETE`,
`INFORMATION ONLY`.

Then include whichever of these apply, and leave out empty ones: milestone or task id; PR
number and link; what was completed; what was tested; what remains; recommendation; the exact
action or decision needed; whether you are continuing or waiting. Keep routine updates short.

## Waiting on the owner

Whenever a report waits for the owner's authorization, decision or playtest, add these lines
under the header:

```text
[BTB 05 - Playtest & QA]
[STATUS: READY FOR PLAYTEST]
[ACTION REQUIRED]
[WORK CONTINUING: YES]
```

- `WORK CONTINUING: YES`: carry on with all authorized work that doesn't depend on the answer.
- `WORK CONTINUING: NO`: say exactly what is blocked and give a copy-ready recommendation the
  owner can forward to the responsible department as written.

## Several departments

Name one primary owner, who coordinates the response, and list the others:

```text
[BTB 09 - Voice]
[STATUS: DECISION REQUIRED]
[ALSO RELEVANT: BTB 11 - Audio: Music]
```

Don't ask several departments for the same approval. When unrelated decisions belong to
different departments, write one labelled section per department so each can be forwarded on
its own. Use BTB 01 - Coordinator only when ownership is genuinely unclear or the decision
affects overall architecture, roadmap or priorities.

## Self-contained handoffs

Decisions, blockers, milestone completions and review requests must make sense to a Codex
conversation that has none of your history. Include the context, repository references
(files, PRs, ADRs, commits), existing decisions, constraints, your recommendation, the exact
action needed and whether you continue or wait.

Never include credentials, private keys or unpublished adventure secrets (content from the
private content repository or `content-private/`) in a general-purpose handoff.

## Inboxes

Each department has one open GitHub issue as its inbox. Claude posts routed handoffs there as
comments, and the department's Codex conversation replies in the same issue. PR reviews stay on
the PR. The ChatGPT conversation for 03 is named "BTB 03 - Rules and Characters".

| No. | Department       | Inbox                                                                       |
| --- | ---------------- | --------------------------------------------------------------------------- |
| 01  | Coordinator      | [#54](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/54) |
| 02  | Game Master AI   | [#55](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/55) |
| 03  | Rules Engine     | [#56](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/56) |
| 04  | Adventure Design | [#57](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/57) |
| 05  | Playtest & QA    | [#58](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/58) |
| 06  | Art: 3D          | [#59](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/59) |
| 07  | Art: UI          | [#60](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/60) |
| 08  | Dice             | [#61](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/61) |
| 09  | Voice            | [#62](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/62) |
| 10  | Audio: SFX       | [#63](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/63) |
| 11  | Audio: Music     | [#64](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues/64) |

This repository is public: inbox comments follow the same rule as any handoff (no credentials,
no unpublished adventure secrets; Adventure Design detail stays in the private content
repository or generic). A post in an inbox is not authorization and does not mean the
department has read it.

## Task loop

Status: in effect from 2026-12-16 (owner approval). It moves the "done, please review" and "what
next" messages onto GitHub so nobody has to carry them between conversations.

- **The task list is the source of truth.** Every milestone is an issue labelled `task`
  ([open tasks](https://github.com/vonduzenstudios-create/Beyond-The-Board/issues?q=is%3Aissue+is%3Aopen+label%3Atask)).
  Each names its department (`[BTB NN]` in the title), an execution order (`Order: N`), the
  issues it depends on (`Depends on: #X`), what it needs from the owner and when it is done
  (`Done when`). Before selecting a task, Claude re-reads the list; it never works from a
  remembered copy.
- **Labels.** `approved`: authorized. `needs-owner`: waiting for Matthew (decision,
  authorization, spending or playtest). `in-progress`: being worked on, PR or evidence linked in
  the issue. `done`: the issue's `Done when` criteria are met. `hold`: stop; nothing on that
  issue or PR proceeds or merges until whoever added it removes it.
- **Who may change the list.** Codex may add, edit, reorder and approve tasks within an approved
  plan, `PROJECT_VISION.md` and the ADRs. Anything beyond that (new scope, creative or gameplay
  design, vision, spending, architecture, milestones reserved for the owner) is labelled
  `needs-owner`, and only Matthew approves it. No label or comment overrides an owner gate, and a
  finished dependency never authorizes the task that depends on it.
- **Selecting the next task.** Claude selects the open issue with the lowest `Order` that is
  labelled `task` and `approved`, is not labelled `in-progress`, `done`, `needs-owner` or `hold`,
  and whose `Depends on` issues are all `done`. On starting it, Claude adds `in-progress`. If
  nothing qualifies, Claude waits and reports what the list is waiting for. Claude selects again
  after each verified completion. Codex keeps orders and dependencies current when it changes
  the list.
- **Completing a task.** A task is `done` only when every `Done when` criterion is met,
  including any merge, follow-up step or evidence it names (a merged PR alone is not enough if
  the issue asks for more). Tasks without a PR, such as a playtest or a decision, finish on the
  evidence their `Done when` names. Claude then labels the issue `done`, removes `in-progress`
  and `approved`, links the evidence and closes it.
- **Review trigger.** Every Claude PR gets a comment `@codex review` after it opens and after each
  push of fixes, so Codex's GitHub reviewer runs without anyone forwarding a message. Claude answers
  every review on the PR, from the reviewer or from a Codex conversation, as before.
- **Suggestions beyond bugs.** Reviews follow "Review guidelines" in `AGENTS.md`, which asks for
  design and quality suggestions marked **Non-blocking suggestion:** and owner questions marked
  **Needs owner review:**. Non-blocking suggestions don't hold the merge; after the merge the PR's
  Claude thread sends them to the Claude coordinator, which proposes them as new tasks or raises
  them with Matthew. A **Needs owner review:** item goes to Matthew before the merge.
- **Merging** is unchanged and follows `AGENTS.md`: the assigned Codex reviewer merges, after
  independent approval of the exact head, with every check passing, pinned to the reviewed SHA.
  Claude never merges its own PR. A PR with no assigned reviewer, even with a clean automated
  review and passing checks, goes to the Codex coordinator (BTB 01) for independent review. If
  the head changes after approval, the new head needs review and checks again. A clean report from Codex's GitHub reviewer is one input to
  that review; it never clears another reviewer's open findings or a `hold`. Changing who merges
  needs Matthew's explicit policy change recorded in `AGENTS.md`.
- **Next task.** The merge is the signal. When a PR merges, its Claude thread checks the issue's
  `Done when` criteria: if all are met, it completes the issue as above; if more is needed (a
  follow-up step or evidence), it does or requests that first. Once the issue is `done`, the
  thread tells the Claude coordinator, which selects the next task by the rule above and starts
  it in a new thread. No message from Matthew is needed.
- **Owner attention.** Only `needs-owner` items, and blockers, reach Matthew, in the Claude
  project chat in plain language (no routing header).

## Authority is unchanged

- `PROJECT_VISION.md` with Appendix A, `CLAUDE.md` and the ADRs still govern.
- Approved milestone boundaries, explicit holds and approval requirements still apply.
  Continue authorized work without extra pauses; add no new approval checkpoints.
- The GitHub PR workflow is unchanged: Codex reviews and merges, Claude never merges its own
  PR, keeps PR monitoring active and answers review findings.
- Major creative, architectural and vision decisions, new scope and spending stay with the
  owner.
- A routing label is never authorization, and labelling a message does not mean it reached
  that conversation.
- Avoid duplicate tasks and conflicting implementations across departments.
