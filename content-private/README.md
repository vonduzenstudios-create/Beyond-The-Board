# Server-only content

Adventure content that the game server reads and no client bundles: the conventional private
content root of [Beyond the Board](../README.md) (ADR 0024 §6). Until 2026-12-17 this was the
separate repository `beyond-the-board-content`; the owner merged it into this repository with its
history (ADR 0024 §6, amendment). "Private" means server-only: none of it may reach a client
build or a player view before discovery. While this repository is public its files are readable
here, which the owner accepted; keep issue and pull request text about its secrets generic.

| Path                     | What                                                                     |
| ------------------------ | ------------------------------------------------------------------------ |
| `manuscripts/`           | Source manuscripts, as supplied (Ratcatcher playtest edition 1.1)        |
| `adventures/ratcatcher/` | The Ratcatcher, converted to the engine's module layout (schema v2, R7)  |
| `creatures/`             | The module's NPC and creature templates                                  |
| `worlds/`                | World packs for the 3D renderer (ADR 0034), served by the game server    |
| `evaluations/`           | The R9 probe set and its baseline pin (`docs/GM_EVALUATION_PLAN.md`)     |
| `tests/`                 | Offline walkthroughs and module checks (mock Game Master, no paid calls) |
| `creative/`              | Codex's creative references (BTB 06 to 11), kept byte for byte           |
| `docs/`                  | Notes about this content (the R8 playtest readiness assessment)          |

## Checks

All of these run in this repository's `pnpm check`, in CI and before every Pages deploy:

```sh
pnpm validate:content          # content/ and content-private/ against the schemas
pnpm test:content              # the walkthroughs, under every GM, full and lean context
pnpm build && pnpm check:bundle  # the client build carries none of this folder's text
```

`pnpm typecheck` and `pnpm lint` cover `tests/`; `creative/`, `manuscripts/` and the world
exporters are left as delivered (not linted or formatted). `node content-private/creative/verify.cjs`
checks the creative snapshot's checksums. The notes inside `creative/` (its README and HANDOFF)
still speak of the old repository and branch `coordination/creative-references-20261216`; they
are checksummed, so they are left unchanged: new creative work goes in this folder on a branch of
this repository.

To play, start the game server (`pnpm play` with the mock GM); the adventure picker lists "The
Ratcatcher". Live models need the owner's credentials and authorization as usual; nothing here
calls a paid API.

## The Ratcatcher (R8)

Converted from manuscript v1.1 ("Complete playtest edition 1.1", 15 December 2026) within the
owner's R8 scope: text play only, simplified solo Hilda and a generic escort, no combat, clock or
3D (D4). Manuscript errata are the owner's and design partner's to fix (D5): where v1.1 is unclear
the conversion keeps its words and records the gap in `gmNotes`. Authored DCs are as written; only
campaign difficulty shifts them (D6). The solo hero in the tests is the engine's level 3 test
character, Tamsin Reed (D7), not the manuscript's own preset on page 23.

### Conversion choices

- **One flattened map.** The inn sheet and the dungeon sheet are one location (`copper-hen`),
  joined by the cellar stairs; the culvert is laid out as a run beside the vaults. Cells are
  derived from the manuscript's grid references (dungeon `L+n` → `[n+5, L]`, inn `L+n` →
  `[n, 21+L]`); the 1.0 "DRAFT 01" map was used only as a layout reference.
- **The passage spurs are their own regions** (page 10: C14–D14 and C25–D25), so each concealed
  panel is found and worked from its own spur.
- **Declared state for what the engine does not simulate**: the fees, the rats, the chest's
  hoard, the warning line and Oswald's terms are state variables with authored interactions.
  Payments are one-way (`unpaid` → `paid`), so nothing is paid twice.
- **Two rats are figures, for the slice's mock combat (engine ADR 0035).** The two giant rats of
  the cask cellar (O4 and P6, page 14) are placed as hostile figures with a homebrew combat stat
  block (`creatures/giant-cellar-rat.json`, page 14), and the encounter `cellar-rats-fight` runs
  them: Hilda fights on the hero's side with her card's AC, HP and strike, survivors flee east once
  half are down, and a won or fled fight sets `cellar-rats` to `fled`. Hilda's heal and damage
  reduction, and every other fight, are still out of scope. The rest of the swarm lives in state
  and room lines.
- **The module's prose is its own.** On the owner's request (2026-12-23) the room text, NPC lines
  and manner, clues, outcome texts and closing images were rewritten for voice and flavour, so
  they no longer quote the manuscript. Facts, clues, checks, fees and conditions are the
  manuscript's. The player slips in `handouts/` stay word for word (a test checks them). In room
  and NPC text, avoid the names of things not yet found ("stone", "line", "ring", "coins"): the
  engine's grounding check cuts Game Master prose that repeats them.
- **The alarm cord does not fire from board movement.** Stepping on it is a matter for the GM's
  next ruling (no trap triggers in the engine yet).

### Walkthroughs

`tests/walkthroughs.test.ts` plays the Start-Here packet's paper walkthroughs (adapted to v1.1)
under all five GM profiles and both context richness settings (D2), and requires the same
mechanical outcome in all ten runs. The GM's choice of interaction is scripted where a model would
make it; everything else goes through the engine's own rules and the mock GM.

| #   | Walkthrough                               | Status                                       |
| --- | ----------------------------------------- | -------------------------------------------- |
| 1   | Solo direct                               | Covered                                      |
| 2   | Optional loop (badge, hens, key, box)     | Covered                                      |
| 3   | Outside first (yard, culvert)             | Covered                                      |
| 4   | Lost informant (Oswald killed)            | Out of scope: needs combat (D4)              |
| 5   | Failed puzzle or lock                     | Covered (failed pick; forcing warns Oswald)  |
| 6   | Split group (alarm while another watches) | Out of scope: needs the clock and two heroes |
| 7   | Save and return                           | Covered (save file round trip, no replays)   |
| 8   | Early seal                                | Covered                                      |
| 9   | No deal (counteroffer, escape)            | Covered                                      |
| 10  | Companion limits                          | Partly: what Hilda knows and does not        |

### Rulings the tests pin down

`tests/rulings.test.ts` covers the module's own rules where play branches (review rounds 1 and 2):

- **The workshop pry bar.** Forcing the box (even jammed) or breaking the counting room panel needs
  the party to hold the bar; both stay usable once Oswald is alerted, and the first noise warns him.
  Any other tool is the GM's own ruling, never these outcomes.
- **Oswald's departure.** Driven off, he leaves through the strongroom panel in sight: the panel
  is found and open, can be shut again, and nothing he says or does follows (no bargains, no answer
  to the bells).
- **Contact with the chest.** Feeding releases its grip without a roll and drops the one key; the
  player takes it. A deal struck once the chest is exposed brings an offer of a distraction, not
  the warning, and Oswald feeds it only when asked: before any feeding his portion drops the key,
  after one feeding it is the chest's second portion, which draws the chest away from the wall
  (pages 12 and 13). Fed twice before the deal, Oswald offers no distraction at all, and no deal's
  text puts the chest back against the wall.
- **The letter.** Read only from an open (or forced) box, by the reader alone; slip and record
  survive a reload.
- **Pay and closing images.** Fees are earned by the work, whether or not the job was formally
  accepted, and each is paid once (also across a reload). Stopping the thefts (an honored recall,
  or the gap sealed with no raiders left) is separate from proving it to Mabel: an honored recall
  with the gap still open earns the 5 gp only once Oswald has shown her the recall at the hatch
  (page 16). The closing image follows what happened (thefts stopped or
  not, truce, Oswald gone, panel open or shut), never which fee was collected; the truce morning
  is shown only if the party stays the night.

### Engine fixes and remaining findings

Three engine defects found here were fixed generically in the public engine (PR 50), and
`tests/rulings.test.ts` ("Engine fixes: ...") now asserts the correct behaviour under every GM:

- **Oswald's departure.** `cast.json` gives Oswald `departsWhen` on `oswald-whereabouts` = `fled`:
  once driven off he is off the board, out of the player views, the GM's context and the interaction
  targets, also after a reload. Departure stays an authored consequence (owner, 2026-12-16): the GM
  may select the authored intimidation, but cannot remove him on its own, so `oswald-whereabouts`
  is `setBy: authored`. Flight or surrender in a fight waits for combat (D4).
- **The letter is found on the letter.** `iven-letter-read` is `foundOn: iven-letter`: a search
  finds nothing while the box is shut (locked or not), and only the reader learns it.
- **Reach to a carried object** is measured from its carrier, so the letter can be read in another
  room by whoever carries it, and nobody else.
- **Clues on portable objects.** The badge (`guild-badge-face`, slip 1) and the ledger's last page
  (`ledger-last-page`, slip 3) are `foundOn` their objects too: taking one reveals nothing, the
  carrier can examine it in any room and gets the slip (kept across a reload), and nobody reads it
  in its original room while somebody else carries it. Examining either in place works as before.

Fixed in the engine by PR 52 (Engine PR A, pinned at d1b7437) and asserted in
`tests/rulings.test.ts` ("Engine fixes (PR 52): ..."):

- **Escorted NPCs in narrow ways.** An escorted NPC is the party's ally for movement (SRD 5.2.1
  p. 14): in the one-square gap Hilda passes the hero and the hero passes her, both ways, though
  neither ends a move on the other. The walkthrough legs still step to the far end of each narrow
  way because a hero moves only onto floor the party has seen.
- **Mechanism targeting.** The local mechanism ruling acts only on one plain affirmative action on
  the aimed mechanism (or one the words name, within reach). A negated or cued action, or one on
  something else ("my ear to the panel"), goes to the GM. The spur regions remain as authored.
