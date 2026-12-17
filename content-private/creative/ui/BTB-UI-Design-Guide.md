# Beyond the Board · Enchanted Glass
Desktop UI design guide · Edition 02 · December 15, 2026

**Scope** — Working design reference for BTB-Glass-02.html and BTB-Glass-03.html. Production engineering, new game rules and final art require separate review. The prototype runs offline with sample data and a painted board. Launch the downloaded file in Chrome.

## Desktop walkthrough · New in 03

BTB-Glass-03.html is one offline file. Download and open it in Chrome. The new screens are proposals for review. The 02 desktop design remains the baseline.

### Where to start

- **Take a seat → The Missing Keys** opens the complete scripted encounter. On a return visit, choose **Continue** or **New game**.
- **Workshop skirmish** skips the conversation and starts the same encounter. Starting either path in the workshop replaces one local checkpoint.
- **Interface lab** returns to the open-ended 02 workshop study. Use Aa → Try 12 participants to test crowding. The extra seven participants exist only in this tracker. N advances the lab manually.
- **Settings** controls scale, log text, contrast and reduced motion. The default 95% remains a test value. Settings and progress use browser storage. Moving a downloaded file or switching browsers can give it a fresh storage area.

### One complete pass

1. Pick Wren or Alden. Inspect a sheet before committing. Look for the choice that explains the difference between a close approach and a longer reach.
2. Talk to Mira. Ask about the rats or look for tracks. Inspect the check and compare a browser roll with a manually entered result from 1 to 20. Both success and failure continue the story. Closing the prompt leaves a way to reopen it.
3. Recover two keys within three rounds. Select a rat to preview its distance. Select **Move**, then a highlighted tile. Confirm the cost or cancel. Select **Lure rat** when in range. End the turn to let the other participants act.
4. Try the Log while waiting. Open a character sheet with C, rotate the tracker with T and toggle the sidebar with L. In the guided encounter N ends your own turn. Open the menu and continue to test recovery.
5. Review the result, read the log or play again. A new run starts a fresh encounter. Notes and layout preferences persist separately.

### What the study can establish

| Question | What to look for |
| --- | --- |
| Is character selection useful? | Can a first-time player explain the two options without opening a sheet? |
| Does the check communicate its consequence? | The player should know what a miss costs before rolling. |
| Is the board legible? | Check whether a target, cost or destination falls under the tracker at the preferred scale. |
| Is turn order trustworthy? | The player acts first in the walkthrough. Recovered rats leave the order. Remaining actors continue in sequence. |
| Can a player recover from interruption? | Check a reload on the result screen, during another turn and after the recap. |
| Is the text comfortable? | Compare 85%, 95% and 120% with Log open, then adjust Log text independently. |

### Boundaries for production

The ratcatcher, keys and workshop are temporary test content. The sample distances, automatic companion turns, simplified tile movement, three-round timer, visible target number and lure action are local UI fixtures. They establish no rules for Traditions. The floor is illustrated with movable 2D portrait pieces. There is no 3D collision, pathfinding, live GM, speech, multiplayer or VR. Typed declarations are local log entries. The sample spellbook and inventory are interface studies, separate from encounter resolution.

The prototype has one offline checkpoint. Production persistence, checks, turn transitions, actor visibility and action costs must come from validated session data. Do not port the offline turn controller into the game. Future work should test the same screens with real content, live player projections, camera framing and the project's physical dice interaction.



## Decisions Matthew has made

| Area | Direction |
| --- | --- |
| Look | Continue with Enchanted Glass. Use the denser second Overview as the reference. |
| Density | Favor smaller, sharp desktop text with more content visible. Offer larger settings. Exact default pending testing. |
| Character sheet | Keep the player and navigation recognizable across pages. Show relevant statistics where they are useful. |
| Equipment | C layout with worn items around the miniature, backpack in the center and B’s simpler comparison on the right. Offer grid and list. |
| During play | Keep a collapsible right sidebar for the chronological log and switchable gameplay views. |
| Initiative | Movable, resizable vertical order by default. Allow horizontal orientation. Help each player anticipate their turn. |
| Platforms | Refine desktop first. Keep Quest interaction possible. No headset verification yet. |

## Visual language

Pair warm Hearthcarved scenery and painted miniatures with dark glass surfaces. Use narrow brass edges, clipped corners and a quiet reading area. Let the wood and the octagonal portal belong to the table. Use highlights sparingly.

| Token | Prototype value | Use |
| --- | --- | --- |
| Deep glass | `#06171B` | Reading surface over busy scenery |
| Warm ivory | `#F6ECD8` | Body and numbers |
| Brass | `#EFC57D` | Headings, active combatant and important totals |
| Turquoise | `#76EFE4` | Selection, personal marker and focus |
| Secondary | `#BDCDC6` | Supporting text |

Keep text live and selectable where practical. Pair color with words and shapes. The initiative pointer says **Now**, your row says **You**, and completed turns have a check. Preserve usable focus and click areas at smaller text sizes.

## How the player moves through the interface

1. **Quick view** shows a portrait, HP and AC. Clicking the portrait or pressing C opens the sheet. The declaration field stays accessible without opening a menu.
2. **Gameplay** uses the right sidebar. Log opens first. Actions offers contextual choices. Party links to characters. Journal holds objectives and notes. Keep the selected tab and reading position when collapsing. Avoid taking focus from someone reading older events.
3. **Full sheet** supports inspection without committing an action. Escape returns to the board. Let players prepare between turns. Keep the current turn and any pending decisions discoverable when the sheet is open in future builds.

The illustrated board is a stand-in. Tokens and the strongbox have clickable areas. Production should use actual scene selection and preserve each player's independent framing.

## What belongs on each page

| Page | Left side | Main area | Selection |
| --- | --- | --- | --- |
| Overview | Identity, proficiency and passive awareness | Vitals, six ability modifiers with scores, saves and top skills | Show contributing parts |
| Skills | Proficiency and passive statistics | All 18 skills with named proficiency legend | Explain the ability and any doubled proficiency |
| Features | Relevant resources | Features with timing | Separate cost, trigger, uses and recovery |
| Equipment | Worn items, load and coins | Backpack with grid/list switch | Replacement and changed totals only. Use “No stat changes” when applicable. |
| Spellbook | Spell save DC and attack bonus | Prepared, all spells, cantrips. Group by level and show remaining slots. | Effect, cost and next step |
| Story | Background | Wide reading panel with backstory, people, discoveries and notes | Avoid a redundant inspector |

Reserve scrollbar space before content overflows. Keep filters available while lists scroll. Preserve selection when switching inventory layouts. For long spells, keep the inspector independently scrollable. Treat equipment slots as shortcuts to actual items. They cannot impose extra rules on legal equipment.

## Initiative and history

Keep the tracker independent of the sidebar. Drag the header, resize the lower right corner, or press T to switch orientation. Remember each layout separately. Let the current actor stay in view with upcoming turns visible wherever space permits. At the round boundary, reset completed markers. In a future build, consider a next-round preview for the final actor.

Use one ordered history with filters for narration, dialogue, rolls and combat. Keep relevant rolls near the triggering action. Show the die and modifier separately. Preserve the declaration field even when the sidebar is hidden. Keep spoken input and private messages in the long-term design.

## Integration boundaries

- Follow PROJECT_VISION.md including Appendix A and ADR 0014. Desktop Preact and future world-space VR panels should share presentation data and intents. Prototype JavaScript is disposable.
- Follow ADR 0028. Display authoritative rule breakdowns and provenance. The prototype's hard-coded values, sample rolls and turn controls are illustrative only.
- Follow ADRs 0006 and 0027. Use player-visible data only. Narration heard by players and facts learned by characters can differ. Avoid revealing unknown participants, identities or conditions through countdowns, portraits, logs or tooltips.
- Follow ADR 0019. Inspecting a skill must not bypass adjudication or commit a roll. Production actions go through session validation. Never let the player advance other actors through the demo's Next turn control.
- Keep text, keyboard access and click alternatives for hover and drag. In VR, test stable repositionable panels, controller scrolling, seated reach and readable scale. Avoid forcing players to hold an arm up to read.

## Prototype 02 review

95% is a trial default. Use **Aa** for interface scale and independent log text. The 12-participant setting adds seven tracker entries only. Press N to advance a sample turn. The artwork does not simulate movement. Wren and Alden, their statistics and their histories are samples. Notes and settings are local to the browser and file. Production rules, multiplayer, speech and VR are outside this build.

| Try | Check |
| --- | --- |
| Compare 85%, 95% and 120% with the Log open | Can you read a long exchange without losing the board? |
| Try 12 participants, then advance across a round boundary | Can you identify the current actor and the one before you? |
| Resize, rotate and minimize the tracker | Can you recover your preferred position and see when you are next? |
| Scroll back in the Log, close and reopen the sidebar | Does the same passage remain easy to find? |
| Open Wren’s Equipment and change from grid to list | Does the selected item stay clear? |
| Open Party → Alden → All spells | Can you scroll through levels and keep the selected spell readable? |

## References

Art direction guide · Overview 2 · Equipment C · Spellbook · Vertical order · Horizontal order

