# Beyond the Board | Claude implementation prompt 02

Fix the Old Crypt regressions observed on 264e9f1 with Magnus and Haiku 5.5. Use existing architecture and product decisions. Work offline with deterministic providers. Do not spend credits or change live saves. Event numbers below refer to the two runs in BTB-Playtest-Log-02.md. Start with the state integrity fixes and submit them for review separately from narration and UI changes.

## P0 · Separate taking from opening and breaking

The most damaging example is second run 197–201. With the reliquary already open, “reach out and take the damn silver reliquary” produced a no-roll environment change to broken, while the model’s own prose described lifting it. Event 199 applied damage and 201 announced victory again. Previous requests at 77, 185 and 191 had alternately opened the lock or attempted an unchanged open state.

packages/rules/src/adjudication.ts models open, closed, locked and broken. None expresses possession. Keep physical condition separate from custody. Use the smallest supported authoritative way to track pickup and key handover, including save, reconnect, room text and GM context. If a transfer cannot be supported yet, give a truthful explanation and leave state intact. Avoid a full inventory project. Preserve the approved objective semantics and flag any proposed design change separately.

Test locked, closed, open, broken and already carried cases. A pickup alone never changes the lock or damages an item. Reject invalid model proposals independently of wording or model. Ensure no duplicate victory on subsequent actions.

## Critical — enforce locked object prerequisites
Replay 71–75 from the vault without the key. “Take everything, open the stuff.” elicited resolve_without_roll with an environment change to open. Session validation in packages/session/src/adjudication/consequences.ts checks existence, location and change but lacks a lock prerequisite in that branch. Validate authored transitions at the authority boundary across no-roll and rolled paths. Reject invalid proposals with useful alternatives. Preserve a legitimate key opening, DC 18 Sleight of Hand or DC 16 Athletics with breakage per adventure data. Check completion only on legitimate success. Avoid inventing pickup or possession. Test generic and explicitly targeted commands, failure and reconnect.

## Critical — prevent remote physical actions before rolling
Replay second run 27 and 38 in collapsed shrine with undiscovered door. Reject the proposed DC 17 check against iron-door before dice or persistent facts. Clarify the intended surface without leaking the secret. Reject an unaddressed demand for keys resolving against a distant NPC without established contact. Neither branch should change attitude, guardian facts or door. Compare to nearby interaction and explicit calling out. Validate both prospective outcomes and resolved consequences. Same locationId spans the entire crypt. See packages/session/src/adjudication/consequences.ts environment validation and packages/session/src/handlers/gm-stage.ts check guards. Use room, reach, actor and authorized NPC action where applicable. Allow a local NPC with a key to help when justified. Do not equate a key request with walking through a distant door.

## High priority — narration replacement and internal terminology
Inspect packages/gm/src/orchestrator.ts narrate and streamFromProvider plus packages/gm/src/narration.ts deterministicSummary. Event 185 had a completed separate narration call, then only the generic notice persisted. Replay a rejected stream with no applied effects. Ensure accepted chat, spoken content and replay agree. Prevent discarded prose being spoken. Retain a diagnostic reason for fallback. Provide useful state-specific wording and avoid spending on an obvious no-op. Event 191 leaked “the outcomes list is empty.” Test that no protocol language reaches players. Resolve pickup or explain the actual limitation without instructing the player to repeat it.

## Roll presentation and degrees of information
Refine the prior blanket verdict requirement. Preserve one immediate roll line, actor, skill, dice, modifiers and total. For open-ended observation show e.g. “Wren Ashford · Perception · 4 + 1 = 5” and let narration convey what was learned. Avoid exposing hidden thresholds or indicating whether a secret exists. Retain verdicts for observable binary outcomes. Decide by purpose, not a fixed skill list. Keep authoritative resolution separate from presentation. Respect existing DC visibility rules and flag any policy change separately.
Test 152 and 162. A weak result can give obvious details, a middling result a supported hint, a strong result an earned discovery. Do not invent clues in empty rooms. Do not confirm absence on weak evidence or direct the player to move on. Avoid rerolling identical searches without new approach or stakes. Preserve mandatory clues and guaranteed authored interactions. Separate UI changes from any larger rules proposal.

## Repeat failures and low-value rolls
- Events 127–144. Retry feedback must identify the missing narrative-event permission explicitly. Test identical invalid categories across altered prose. Verify that “willing to part with” and “handed over” remain distinct. Persist any transfer consistently with available session mechanics, including subsequent key use. Keep the guardian nonverbal.
- Events 152–160. Reject a purposeless check when “Inspect the area” in an empty cellar has no meaningful stakes. No roll for obvious surroundings. A failed search cannot prove absence of secrets. Test that a meaningful information-only check remains possible even if both mechanical consequence lists are empty.

## Additional fixtures
- Event 77 “Take the goodies” was a second lock bypass without even requesting open. A take-only intent must preserve the lock.
- Events 90–105. Treat “Why is there a skeleton here” as a GM question unless explicitly addressed. Preserve the mute NPC. Failure to take the key should not hinder the guardian absent an established reason. Validate target and narrative correspondence.
- Events 107 and 114. Replay “Wait, im actually married to a skeelton we are like family. Let me go, give me the key.” with hostile bones. Script an empty discovery list then a one-step bound with success friendly. Existing out-of-bounds message suggests adding a bound already present. Explain current attitude, proposed distance and valid adjacent value indifferent. Omit unused discovery bounds. Reject repeated invalid outcomes without weakening validation. Verify an appropriate success states what changed and whether the guardian retains the key.

## High priority — preserve player authorship
For ordinary dialogue start with the NPC’s response or a meaningful observable reaction. Do not replay, paraphrase or perform the PC’s words, assign feelings, or invent gestures. Narrate consequences of actions and necessary mechanical outcomes. Apply this to combined replies and separate narration. Test greeting and dream exchanges in text and speech. Expected opening could be “Tobin narrows his eyes. ‘Called, eh? Dreams.’” Keep NPC speech and never suppress the original player chat entry.

## High priority — wrong voice on Tobin’s retort
Replay default-mxp45df3 event 11 via apps/client/src/speech/script.ts plan with party Wren Ashford, NPC Old Tobin and aimedAt warden. “He lifts his lantern higher, the heavy keys at his belt clinking as he shifts his weight, and gives Wren a long, unimpressed stare. \"Beat me silly, will you? Hah! I've had sharper threats from rats with better manners,\" he says, sniffing and turning half away.”
speakerOf treats a sole name in the previous sentence as the speaker even when merely the recipient of a stare. A party match returns null before aimedAt. Distinguish explicit speaker tags from mentions. Both Tobin quotes should use warden, prose and tags use GM. Verify streamed splits, final and replay. Test explicit Wren attribution, multiple NPCs and ambiguous dialogue. Avoid assigning all quotes to the target.

## Resolve questions from authoritative world facts
Replay events 172–189. “from mr bones” indicates source, not target. A key-use question should not dispatch use or talk. Preserve known key-to-lock relationships through both GM stages. The key fits the already open reliquary, the square operates the stone door. Do not relocate the NPC, reset the win or redirect to another lock. On “Open the caskets” when already open, answer “The silver casket is already open.” Avoid generic “The GM has ruled.” Ensure pickup and subsequent room descriptions agree.

## Continuity and grounding
- Events 29–39. Compare adjudication and final narration. Carry forward the drawn blade and hostility, avoid replaying the same speech and action. Respect the no-combat scope and give a clear outcome. For 77–80 avoid GM self-reference and stale objectives on declines.
- Events 45–68. Keep the successful zero-call sequence. Describe the open door from the viewer’s side. Inside the vault it leads west to the shrine. Check event 50 “Inspect the room near the clean strip of stone.” Default intent should be search. Inspect manual override persistence before changing anything.
- Event 83. Distinguish display from an attempt to influence a hostile NPC. Require a meaningful stake for a roll. Keep neutral roleplay possible. Verify a single visible result and one queued move after replacement.

## Exit wording
Player asked what “Ways on: the Stair Down to the north” meant. packages/session/src/rooms.ts uses a static region name from adventure.json. Provide direction-aware natural language, e.g. “Stairs to the north lead back up to the Entry Hall.” Test both stair approaches, both door sides, unchanged re-entry and requested look. Do not reveal an undiscovered destination.

## Preserve working behavior
Preserve no-roll greetings, direct NPC dialogue, and first-entry descriptions. Regression fixture for events 1–8: select Magnus, move within Entry Hall, ask “Hello who are you?” Expect one room introduction, an in-character reply and no check. Avoid restaging entry during the greeting.
- Event 9. Reproduce a declarative answer to Tobin’s question with “I was called down here, something in a dream... Something said I needed to help.” Verify the nearby speaker remains available for conversation without capturing unrelated actions. Avoid repeating player dialogue in narration or assigning unsupported gender. Check voice output skips the player quote.

## Acceptance
Run pnpm check and the scripted two-run regression suite. Include deliberately hostile or contradictory model replies. Verify journal state, player view, speech plan and saved state together. Report changed files, the verified root causes, remaining limitations and a short manual retest sequence for Magnus. Leave live calls and model comparisons to the owner.


