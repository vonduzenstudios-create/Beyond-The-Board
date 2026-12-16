# Beyond the Board | Claude implementation prompt 02

Improve the shared Phase 3 AI GM and session systems using the failures observed on 264e9f1 with Magnus and Haiku 5.5. Work offline with deterministic providers. Do not spend credits, change live saves or restart the server. Follow the project's existing authority model and approved scope.

## Scope and acceptance standard

The Old Crypt is a disposable test adventure. Leave its content alone for this task. Keep its names, IDs, map, dialogue, solutions, difficulty values and player utterances confined to regression fixtures. Do not add adventure-specific branches, prompt examples, vocabulary lists or response templates to production. Do not tune a solution to Magnus or Haiku.

Use existing structured adventure data for local facts and existing rules for what actions mean. The GM interprets natural language, proposes creative approaches and voices the world. The session validates proposed changes against the current state and the rules that apply to the action. The player owns their choices and speech.

Before implementing each fix, identify the reusable failure and the layer responsible. If a problem is solely an authoring issue, record it separately and move on. If enforcing a requirement needs data that currently exists only in prose, flag the gap and propose the smallest reusable representation. Avoid inferring mechanics from flavor text. Do not build a general scripting language, full inventory or future combat system for this slice.

## P0 · Protect state and player intent

1. Validate that proposed effects follow from the declared action, current facts and established consequences. Check possible outcomes before requesting dice and revalidate at commit, including direct no-roll resolutions. A schema-valid proposal can still be impossible. Preserve unexpected approaches with a legitimate causal explanation. If the target or method is unclear and the distinction matters, ask one concise question before a costly or irreversible action.
2. Distinguish changing custody, changing condition, discovering information and completing an objective. A request to acquire something does not itself authorize opening, damaging or bypassing prerequisites. Track supported transfers consistently across participants, scene descriptions, saves and reconnects. If an action cannot be represented, preserve state and explain the limitation honestly. Never substitute the closest available state change. Apply objective completion once when its authored conditions become true.
3. Distinguish knowledge from access. Check the acting entity, intended target, physical reach or communication path and any supported indirect mechanism. Sharing a location ID alone cannot prove access. Room boundaries alone cannot disprove it. Permit justified remote actions and NPC assistance. Invalid attempts must not impose unrelated rolls, attitude changes, alerts or persistent facts.
4. Preserve explicit player targeting and distinguish references, questions, requests and attempted actions. A named source need not be the recipient. Asking about a possible interaction must not execute it. Preserve nearby conversational follow-ups without carrying stale targets into new contexts. Verify automatic classification separately from manual overrides.

Inspect packages/session/src/adjudication/consequences.ts and packages/session/src/handlers/gm-stage.ts. The observed environment check accepts a changed state at the same location. Trace the full validation path. In packages/rules/src/adjudication.ts the condition enum cannot express possession. Keep custody independent of that enum.

## P1 · Rulings and retries

- Require meaningful uncertainty and a material difference between possible results. Information alone may be valuable. Empty mechanical outcome lists alone do not prove a roll is pointless. Give obvious details freely. Avoid identical rerolls without a changed approach, cost or circumstance.
- Keep visible dice, modifiers and total in chat once. Show success or failure for outcomes the player can clearly judge. For open-ended observations, let the information conveyed express the result. Choose by purpose rather than skill name. Preserve authorized DC visibility and hidden knowledge. A weak observation does not prove absence. Use graded evidence when supported. Flag larger rules changes separately.
- Explain rejected proposals with the actual constraint, current state, proposed change and a legal alternative where known. Differentiate a missing permission from an existing bound exceeded. Detect equivalent invalid proposals even when their prose changes. Keep retries bounded and validation strict. Avoid retry loops that blame the player's phrasing.
- Verify that effects apply to the intended entity and that both outcome branches agree with the fiction.

## P1 · Narration, chat and speech

- Start conversations with a meaningful reaction or NPC reply. Avoid replaying the player's words, supplying their feelings or inventing decisions. Narrate observable consequences. Preserve NPC capabilities, established positions, previous actions and objective status across both model stages. Leave room for personality and improvisation.
- Use the committed state for answers, including when nothing changed. Explain an already satisfied action or unsupported request clearly. Keep internal fields, generic ruling notices and third-person GM commentary out of the fiction.
- Inspect packages/gm/src/orchestrator.ts and packages/gm/src/narration.ts. Streaming can precede grounding checks. Exercise the rejected-stream path and ensure chat, replay and speech agree. Prevent discarded prose reaching speech. Retain diagnostic reasons outside player text. Measure any added latency. The exact rejection reason in the observed case was not recorded.
- Inspect apps/client/src/speech/script.ts. A sole name in preceding narration can be the recipient of a gesture. Prefer reliable speaker identity or explicit attribution. Use conversation context when unambiguous and a safe fallback otherwise. Test multiple speakers, pronouns, player references, interrupted streams and replay.
- Describe exits from the observer's side using known geometry and visible destinations. Avoid static directions that reverse meaning on return. If a particular description is wrong in content alone, flag it for authors. Preserve first-entry descriptions, quiet unchanged re-entry and requested looks.

## Regression evidence only

Event numbers refer to BTB-Playtest-Log-02.md. Use the log for precise utterances and expected state. Assert behavior and durable facts rather than matching generated prose.

| Run | Events | Regression to reproduce |
|---|---|---|
| 1 | 1–27, 29–39 | Ordinary greetings, player speech repeated, prior action replayed |
| 1 | 45–68, 71–75 | Successful discovery and deliberate operation, followed by lock bypass |
| 1 | 77–99 | Decline after completion, uncertain social intent, queued movement |
| 2 | 8–11 | Voice misattributed after a sentence naming the listener |
| 2 | 27–48 | Unrelated distant target chosen, false alert and remote state change |
| 2 | 50–81 | Return directions, correct free interaction, pickup bypassing a lock |
| 2 | 90–105 | Question routed to an NPC, failure effect applied to the wrong party |
| 2 | 107–144 | Excessive attitude change, missing fact permission, willingness versus transfer |
| 2 | 152–170 | Repeated empty search and unwarranted certainty |
| 2 | 172–201 | Source treated as target, wrong instructions, fallback text, internal terms, pickup causing damage |

## Prove the fix transfers

For each P0 failure, pair the recorded replay with a small independent test fixture using different entities, relationships and wording. Change one relevant fact while keeping the request identical and verify the ruling changes appropriately. Include a legitimate exception, such as a supported remote interaction. Exercise invalid model proposals directly, including paraphrases and conflicting narration. A fix that only passes the original transcript is incomplete.

Submit state integrity work separately from GM presentation and UI changes. Run pnpm check and the new offline tests. Report verified root causes, files changed, what generalizes, remaining authoring or data gaps and a brief manual retest plan. Leave live testing and model comparisons to the owner.
