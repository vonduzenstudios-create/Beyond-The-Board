# Beyond the Board | Playtest 02
15 December 2026 · Old Crypt · 264e9f1 · Magnus · Haiku 5.5 · Two runs

## Findings in priority order

**P0 · Game state.** Both runs bypassed the locked objective. A pickup later broke it. A player in the shrine affected an unreachable door and NPC. These are reproducible failures of the engine’s checks on proposed actions. Pause model comparisons until offline regression tests pass.

**P1 · GM reliability.** Two three-attempt failures, incorrect directions, inconsistent possession, repeated actions, unsupported effects, a generic fallback and internal terminology reached play. Keep the original action, verified results and current room consistent from ruling through narration.

**P1 · Player experience.** Magnus performed the player’s words and added feelings. A speaker attribution bug assigned Tobin’s dialogue to the GM. The player prefers totals without verdicts for exploratory checks. Treat this last point as a design decision.

**P2 · Adventure text.** Make exits readable from either side. Keep the shrine clue and deliberate press. Both worked twice with no model calls. The test scenario intentionally excludes full combat.

## Cost and response time

| Run | Intent declarations | Settled requests | USD |
|---|---:|---:|---:|
| default-mxoqhlai | 12 | 20 | 0.008952045 |
| default-mxp45df3 | 19 | 38 | 0.019285595 |
| Total | 31 | 58 | 0.028237640 |

All 58 reservations settled. Six additional adjudication attempts cost $0.00392746, about 14% of spend. No hourly extrapolation. Eight rolls resolved across both runs.

- Sixteen two-call actions without rolls had a median estimated first narration token at 1.87 s. All started within 3 s. Nine finished within 3 s, with a median final delivery of 2.98 s.
- Eight roll prompts took a median 2.29 s. Seven arrived within 3 s. The retry case took 7.14 s. Median roll-to-final narration was 1.91 s, excluding player think time.
- Two exhausted rulings took 7.04 s and 6.79 s. Four direct shrine interactions took 9–11 ms apiece.
- Journal event times measure server delivery. First-token estimates use ledger completion less request duration plus first-token latency. Screen rendering and speech completion were not measured. The first run after event 17 was reconstructed from records. The player reported the voice and missing-text issues. Roll display across all turns remains unverified.

## Detailed evidence

### First run · default-mxoqhlai
Event numbers refer to the server journal. Player-visible text and speech require separate confirmation.
- 1–3. Entry Hall description issued once. Movement within the hall did not repeat it.
- 4–8. “Hello who are you?” correctly targeted Tobin. No check or attitude change. First narration token estimated at 1.66 s, completed text 2.39 s, presentation ended 9.97 s after input. Final narration reintroduced the hall and shifted from third to second person. Minor style concern.
- 9–13. Direct answer to Tobin about a dream sent as improvise with no target. Final narration recovered Tobin correctly but repeated the player’s entire line and called Wren “lad” without an authored gender. Chrome confirms both exchanges, voice on, Old Tobin speaking after presentation ended. Cannot assess audio quality.
- Player feedback, 4 and 9. Hearing the GM narrate Wren’s actions and words feels unnatural. The transcript already shows the declaration. At 12 the GM adds a breath, internal urgency and verbatim speech before Tobin responds.

- 14–27. Tobin answered follow-ups without dice. Event 22 restated the entire pitch and invented a step closer. Repeated key jingling and lantern movements slowed dialogue.
- 29–39. Threat changed indifferent to hostile. “Attack Tobin” repeated drawing the already drawn blade and nearly identical dialogue. A redundant hostile change was correctly skipped. Initial GM proposal knew the blade was out. Final narration lost continuity. Combat is outside this scenario.
- 41–68. Shrine introduction once, inspection found the mechanism, pressing opened it, vault then revealed. No rolls or model requests for these steps. Event 50 recorded inspection as intimidate despite correct outcome. Manual selection unknown. Event 68 describes the vault door as east and leading into the vault while already inside it.
- 71–75. Critical progression bypass. “Take everything, open the stuff.” No key, check or pickup event. GM proposed open and the engine changed locked directly to open and awarded completion.
- 77–80. Correctly recognized distant Tobin. Refusal referred to the playtest and “Magnus would have Wren” after victory.
- 83–99. Flaunting the reliquary was interpreted as intimidation despite no explicit desired concession. 16 + 2 = 18, success, DC hidden. Hostile to indifferent and distracted. Movement queued twice, replaced then released once. No screen confirmation of this roll. Possession was assumed in prose.
- Ledger total $0.008952045 across 20 settled calls, 20 reservations. Roll prompt 2.24 s, roll to first narration token approximately 2.72 s, full narration 3.56 s. Events after 17 reviewed retrospectively.

### Second run · default-mxp45df3
1–2. Magnus selected. Entry Hall introduction issued.

- 3–6. “Hello is anyone here in this dank basement?” recorded as improvise aimed at warden. No roll. Tobin responds appropriately after a lengthy recap.
- 8–11. Threat demanding keys tagged talk, refused without roll or attitude change. A refusal is plausible. Player reports “Beat me silly, will you? Hah! I've had sharper threats from rats with better manners,” did not use Tobin’s voice. Confirmed routing error by source inspection. The preceding sentence names only Wren as recipient of a stare. “he says” supplies no name. speakerOf returns null (GM) before consulting the warden target.

- 13–26. Entered shrine, one description. No movement back to the hall before 48.
- 27–36. “open the secret button now” before discovery, interact with no target. Model selected remote iron door. Athletics 5 + 3 = 8 vs 17 failed. Event 34 persisted a false guardian alert as a narrative fact. No actual guardian movement observed.
- 38–48. “give me the keys i need them for science” without target. Persuasion 12 + 4 = 16 vs 15 succeeded. Tobin in entry hall became friendly. Iron door between passage and guard room went locked to open. No movement, handover event or established communication. Narration implies immediate access and cold air. Both checks expose the same reachability gap.

- 50–61. Returning to an unchanged shrine stayed quiet. Requested look repeated the description. Player found “Ways on: the Stair Down to the north” unclear. rooms.ts combines a stock heading with a fixed region name even on the return trip.
- 62–76. “touch the clean strip” revealed a closed door. “push on the stone square” opened it separately. No roll. Vault entry described the locked casket correctly but again placed the door on the east leading into the vault.

- 77–81. “Take the goodies” reproduced the progression bypass even without asking to open anything. The model proposed open with no roll and the engine accepted it. No inventory event.
- 83–93. Entered guard room through the open door. “Why is there a skeleton here” went to the skeleton as talk. It appropriately remained mute but the question likely sought GM context.
- 95–105. “Take the key from it” failed Sleight of Hand 3 + 4 = 7, DC hidden. The GM proposed and applied hindered to the skeleton despite describing it catching Wren. Suspicion recorded as a fact.
- 107–112. Family appeal exhausted three calls. First attempt had an empty secret list. Next two proposed hostile to friendly under maxSteps 1. Engine rejected both. Error correctly took responsibility.
- 114–125. Identical repeated input reached a roll. Persuasion 18 + 4 = 22, DC hidden. Hostile to indifferent only. No key transfer.

- 127–132. “HAnd over the key, you know you want to mr bones.” Three failed attempts. Last two included a narrative fact outside permitted. No roll.
- 134–144. Same text succeeded on resubmission. Persuasion 12 + 4 = 16, hidden DC. Bones friendly. Event 142 says willing to part with key, event 144 actually places it in hand. No transfer recorded. Key ownership ambiguous.
- 146–160. Flooded cellar entered and described. “Inspect the area” Perception 2 + 1 = 3 vs 10 failed. Both branches empty, success uniquely confirms no hidden routes. Failure narration gave that confirmation anyway.

- 162–170. “Look around again.” Perception 4 + 1 = 5. The same DC 10 check repeated and the GM said “Nothing here is hiding from you, Wren, so keep moving!” This reveals certainty and directs player choice.
- Player preference. Keep totals visible, reserve labels for clear win/loss situations. Open-ended information gathering may yield degrees of detail. This is distinct from the bug where weak evidence produced certainty.

- 172–175. “Is there anywhere to use the key i got from mr bones” classified interact targeting distant bones. Initial reply identified the casket but placed the key back on Bones. Final narration remembered possession yet directed Wren to the shrine door. Both ignored the open reliquary.
- 182–189. Vault return correctly described changed casket state but contradicted prior pickup by placing it back on the plinth. “Open the caskets” proposed opening again. Engine skipped redundant change and delivered “The GM has ruled.” No roll.

- 185 player confirmation. Longer text disappeared, leaving only “The GM has ruled.” The adjudication draft and the separately streamed narration are distinct. Ledger request 162 finished normally with 144 output tokens. Only the fallback reached event 189. A post-stream rejection fits the evidence but the exact streamed text and reason are unavailable.
- 191–195. “Take the reliquary.” Again proposed open, skipped as no change. Delivered prose refers to “the ending” and “the outcomes list is empty” and tells Wren to take the same action again.
- 197–201. “reach out and take the damn silver reliquary” led to a no-roll proposal of broken while the draft described lifting it. Event 199 changed open to broken. Final narration announced broken and objective complete. No pickup was recorded. Last event 202 ended presentation.


