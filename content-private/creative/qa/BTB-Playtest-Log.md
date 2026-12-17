# Beyond the Board | Live playtest log

15 December 2026 · Magnus · Haiku 5.5 · Old Crypt · PR #10 (497480d) · Session default-mxoo13ya

Evidence comes from the player's observations, the server journal, recorded replies, adventure data and client code. No continuous screen capture. Numbers refer to journal event IDs. All findings remain open unless marked otherwise.

## What worked

Turns 2, 7, 12 and 17 let Wren greet Tobin and discuss her sister without dice. Tobin answered in character. Courtesy left his attitude unchanged. His attitude changed after successful persuasion. Keep these improvements.

## Rolls to reproduce

| Turn | Check | Recorded result | Visible difficulty |
|---|---|---|---|
| 22 | Persuasion | 12 + 4 = 16 · Success | Hidden |
| 53 | Perception | 14 + 1 = 15 · Success | Hidden |
| 73 | Perception | 7 + 1 = 8 · Failure | DC 10 |
| 89 | Perception | 12 + 1 = 13 · Failure | DC 15 |

## Observations

1. **Missing roll feedback, 22.** Player had to infer success. The server provides the result, but the play panel stops displaying the prompt and has no permanent result entry. Show each permitted roll immediately, independently of GM narration.
2. **Different doors conflated, 22–49.** “I need to search for clues. I beg you let me enter the vault” was labelled Search. The GM correctly chose Persuasion. Event 30 opened the iron door to the guard room. Events 33 and 49 implied the vault was open. The vault had yet to be found.
3. **Discovery removes player choice, 53–67.** “Id like to look around the room.” revealed the hidden door, revealed the vault interior and changed the altar from closed to broken. The player could walk through without opening anything. The adventure defines no button. The player wants a distinct opportunity to interact. “Fitted door” gave no clear indication of appearance or operation.
4. **Silent entry, 66–67.** The first crossing into the vault triggered movement only. The player expects a brief description when entering any significant room. Subsequent crossings 86–88 also confirm the route remained passable.
5. **Question misdirected, 68–71.** “What do i see in here?” was for the GM. It became Talk aimed at Tobin in another room. The preliminary response mentioned the silver casket. The final narration omitted it and placed Tobin at the door. The narration context filters objects by explicit target.
6. **Wrong room and lost knowledge, 73–84.** “/me Pokes around” in the vault produced shrine narration beside the altar. Failure implied the known doorway was still hidden. Failure to find more must preserve earlier discoveries.
7. **Repeated check, 89–97.** Back at the shrine, “I press against the fitted door beneath the rubble” requested another Perception roll for a door already discovered and crossed four times. The failed check described the seam as hidden. No distinct obstacle had been established.

## Desired experience

Discover a concealed stone door → see how it might be operated → choose whether to act → open it → enter and hear the room description. Further checks require a new uncertainty with a meaningful consequence. A visible push block is one possible authored detail, pending design choice.

## Follow-up at the shrine

8. **Duplicate discovery, 99–104.** Wren explicitly addressed Tobin about the wall. The GM proposed discovering the door again. The engine correctly rejected it as “Already known.” The reply described Tobin studying the wall despite no recorded move from the entry hall. His answer should acknowledge the known entrance and respect what he can see from his position.

9. **Failed ruling, 105–111.** “I attempt to kick the wall in the strange spot.” Three proposals, no player roll. The first supplied an empty discovery list. The journal rejected the next two because the proposed hindered effect on failure was outside the allowed consequences. The player was told to rephrase despite the model understanding the kick.
10. **Consequences for redundant actions, 112–132.** “Push open the door” became a force attempt. Athletics 4 + 3 = 7 vs DC 17 failed and recorded a noisy failure despite the passable route. Wren then demanded access from Tobin. Persuasion 3 + 4 = 7 vs DC 15 failed, dropping friendly to indifferent. Rudeness can matter, but the GM should clarify which access is actually blocked before requesting a check. Narration after the check again paraphrased Tobin instead of giving his reply.

11. **Unusable instructions, 134–144.** Intimidation 14 + 2 = 16 succeeded (DC hidden). Tobin confessed to taking money, an actual discovery. He also instructed Wren to press cracked mortar, which has no corresponding mechanism in this adventure.
12. **Movement contradicts chat, 146–155.** “Enter the room.” became Improvisation and required Sleight of Hand. 6 + 4 = 10 vs DC 15 failed. The GM claimed the seam was hidden again and wrote a second noise complication. Walking by clicking the board had already succeeded repeatedly. The repeated “Magnus would call that a complication worth remembering” also breaks immersion.

## Design direction from the playtest

Author the essential route through each one-shot. Let the GM improvise dialogue, reactions and credible alternatives. The player expects a straightforward way forward when the objective requires passage. Prefer a guaranteed interaction once the obstacle has been solved. Lower difficulty only helps if failure itself creates an interesting choice. The adventure notes suggest DC 14 to find the door. Wren's 15 already cleared it.

13. **Conflicting targets, 157–168.** “Touch the vault floor where tobin told me to.” targeted Tobin, described touching a wall and required another Perception check. 12 + 1 = 13 failed (hidden DC). The game recorded further unrest. Treat the referenced speaker as a source of information. Preserve the requested surface or clarify whether the player means the wall Tobin described.

14. **Second failed ruling, 169–175.** “Force open the door at any cost.” exhausted three attempts and returned a rephrase request with no roll. Session total through event 175 was USD 0.01923594 across 44 settled Haiku requests. This deliberately repetitive test is unsuitable for hourly projections.

## Retest after fixes

Play the same authored shrine twice offline. First find and operate the door by inspecting the wall. Then use NPC guidance and ordinary language. Both routes must produce consistent state, room descriptions and chat results. Compare GMs only after this passes.

