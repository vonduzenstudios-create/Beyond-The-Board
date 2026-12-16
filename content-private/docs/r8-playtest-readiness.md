# The Ratcatcher: playtest readiness assessment and plan

Status: **assessment and proposal**, for independent review. Nothing here is implemented or
deployed by this document. No paid API calls, no R9 runs, no architecture changes.

Asked for by the owner on 2026-12-16 (19:07Z): verify the repositories, assess the escort and
mechanism issues, plan the PC refresh, list the requirements for a complete single-player
playtest with the five GM profiles, name the remaining blockers, and propose the R9 sequence.

Everything measured here was measured offline with the mock GM and the request builder. No
request was sent to any API.

## Summary

- **The repositories are in sync.** Public `main` is `17edaf2` (PR 50), private `main` is
  `6821ccf`, and its `ENGINE_COMMIT` is `17edaf2`. Both CI runs on `main` are green, and no
  pull request is open in either repository.
- **The PC is already refreshed.** At 18:49Z it was updated to protocol 14 with the private
  module, and the save was kept. What remains is a clean backup and a short check before each
  live session (section 3).
- **There is no technical blocker to a live single-player playtest with Haiku.** Three things
  need the owner first:
  - authorization to spend;
  - a fresh `ant` sign-in on the PC;
  - a choice of how far Sonnet goes (section 4.4).
- **The mock GM cannot play the Ratcatcher.** Under all five profiles it stalls at accepting the
  job, as designed: interaction words are an optimization, never required wording. A mock
  session is a smoke test of the setup only.
- **Two narrow engine fixes are recommended before human play.**
  - The escort fix (2.1) removes a real way for a player to get stuck on the stairs, the gap
    and the passages.
  - The mechanism fix (2.2) is generic hardening. Ratcatcher is not exposed to it today.

## 1. Repository synchronization and compatibility

| Check                                    | Result                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------- |
| Public `main`                            | `17edaf29ba9c4751da3959b28419b378d099e79c` (PR 50 merge), CI green, Pages deployed     |
| Commits on public `main` after `17edaf2` | none                                                                                   |
| Private `main`                           | `6821ccf4f1e4c914002319c50f880ad2e00a8fae` (PR 1 merge)                                |
| Private `ENGINE_COMMIT`                  | `17edaf29ba9c4751da3959b28419b378d099e79c`, which equals public `main`                 |
| Private CI on `main` (push of `6821ccf`) | run 49875960728, success                                                               |
| Private CI on the PR head `ac7165d`      | run 49875539971: content OK, 37 passed (5 GMs × full/lean), bundle clean (329 strings) |
| Open pull requests                       | none in either repository                                                              |
| Protocol                                 | 14 on public `main`, the Pages client and the PC server                                |
| Save format                              | unchanged (state version 3; `departed` is optional, no migration)                      |

Compatibility rule for later changes:

- Any engine PR that touches the session, the GM or content is checked against the private
  module before the private pin moves.
- The private suite runs locally against the engine branch, as was done for PR 50.
- The PC is refreshed only when the engine HEAD and the private `ENGINE_COMMIT` agree, or when
  the private suite passes against the engine HEAD.

## 2. Remaining engine findings and proposed narrow corrections

### 2.1 Escorted NPCs block, and are blocked in, one-square ways (recommended before playtest)

**What happens.**

- Movement through creatures uses `occupancyFor` (`packages/spatial/src/occupancy.ts`), which
  takes faction alone into account.
- An escorted NPC keeps its faction, `neutral`. The party character and the NPC are therefore
  not allies, and neither may pass the other (`canMoveThroughOccupant` allows allies only).
- The session (`handlers/move-character.ts` `obstacles`, `escort.ts` `followRoute`) and the
  client preview (`apps/client/src/interaction/board-interaction.ts`) share the same rule.

**Why it matters for the playtest.**

- The cellar stairs, the brick gap and the passages are one square wide.
- If the hero stops inside one with Hilda (or Edmund) behind, the hero cannot turn back. The
  only way out is forward, onto floor the party has already seen.
- The walkthroughs avoid this by stepping to the far end of each narrow way (`tests/route.ts`).
  A human player will not know to do that.

**Rule reference.** SRD 5.2.1 p. 14, "Moving around Other Creatures": a creature may pass
through the space of an ally, of a creature that has the Incapacitated condition, of a Tiny
creature, or of a creature two sizes larger or smaller. It may not willingly end a move in
another creature's space.

**Proposed correction (one small engine PR, no protocol change).**

- `Occupant` gains an optional `escortedBy`, the leader's id. An occupant **travels with the
  party** when it is a party character, or when it is escorted by a party character and is
  neither of `hostile` faction nor of `hostile` attitude. Two occupants that both travel with
  the party count as allies for movement. Every other pair keeps today's rule.
- The session passes `escortedBy` and the attitude from the creature record. The client passes
  `escortedBy` and the attitude from `CreatureView`, which already carries them, so the protocol
  stays 14.
- **Provenance:** SRD 5.2.1 (moving around other creatures), with an `implementation` note:
  "a willing NPC escorted by the party counts as the party's ally for movement". This is an
  interpretation of who is an ally, recorded in `RULES_COVERAGE.md`, not a new rule.
- **Not changed:**
  - ending a move in an occupied space (still refused);
  - non-escorted neutral NPCs (still block);
  - the size and Incapacitated exceptions (still not implemented, as today);
  - Difficult Terrain through non-ally spaces (not needed while those spaces stay impassable).
- **Known edge:** a disguised escorted NPC shows no attitude to the client. If such an NPC were
  hostile, the client preview could draw a path that the server refuses. The server stays
  authoritative and Ratcatcher has no such case.
- **Tests (public, neutral fixture):**
  - In a one-square corridor, the hero passes the escorted NPC both ways.
  - The following NPC passes the hero.
  - Neither may end its move on the other.
  - A non-escorted neutral still blocks.
  - An escorted NPC with hostile attitude, or one escorted because it is restrained, still
    blocks.
  - The client preview agrees with the server on the same view.
  - Save and restore are unaffected.
- **Private follow-up:** move the pin, then add a regression in which the hero turns back past
  Hilda on the cellar stairs and Edmund passes the hero in the gap. The comment in `route.ts`
  about stepping to the far end can be simplified, but the legs may stay as they are.
- **Decision for the owner:** should an NPC escorted because it is restrained (R6
  `restrainedWhen`) count as an ally? **Recommended: no**, as proposed above, because a prisoner
  is not an ally.

### 2.2 The local mechanism ruling can act on the wrong object (generic hardening)

**What happens.**

- `localRuling` step 2 (`packages/gm/src/local-rulings.ts`) walks the nearby objects in content
  order. It takes the **first** object with a mechanism whose words or aliases appear in the
  player's text together with a mechanism verb.
- An object the player aimed at (`targetIds`) does not take precedence over an earlier object
  whose words match. Two objects with shared words, such as "panel", "bar" or "thumb bar",
  resolve to whichever comes first.
- Reach is not checked there. The session then refuses an out-of-reach mechanism (consequence
  validation calls `objectReachProblem`), and the action fails instead of going to the GM.

**Exposure in the Ratcatcher today.**

- Three objects have mechanisms: the yard slab and the two panels. Since the passage spurs are
  separate regions, and the two panels stand 11 squares apart, no position has both panels
  "nearby" (same region, or within 15 feet).
- So this is latent for the Ratcatcher and a real risk for the next module. It is not a blocker.

**Proposed correction (same engine PR as 2.1, or its own).**

- Collect the candidate mechanisms first.
- If the action aims at one or more objects, only those aimed objects qualify.
- Otherwise, the ruling is made only when exactly one object matches. Two or more go to the GM,
  as the keyed unlock already does (`fits.length === 1`).
- The chosen object must pass `objectReachProblem`, as the keyed unlock already does. If it
  doesn't, the GM rules.
- This adds no word lists and no adventure vocabulary, and the recognizer stays conservative, as
  the owner asked in the R3 reviews.
- **Tests (neutral fixture with two mechanisms that share a word):**
  - The aimed object opens.
  - An unaimed, ambiguous phrase goes to the GM.
  - Text naming the other object's words, while the player aims at one, still opens the aimed
    one.
  - An out-of-reach mechanism goes to the GM, with no session rejection.
  - The Old Crypt replay and the mock playthrough still pass.

### 2.3 Not proposed

- GM-directed NPC departure, which the owner deferred.
- Combat, the clock, alarm triggers from movement, and movement between locations. These are out
  of the D4 scope.

## 3. PC server

**Done (18:49Z, under the owner's standing rule):**

- engine `17edaf2` (protocol 14);
- `content-private` cloned with the owner's existing git sign-in, at `6821ccf`;
- `validate:content` OK (2 adventures, 1 private, 6 handouts);
- free preflight: adjudication 14,936, interpretation 9,214, narration 2,784,
  interpret-and-narrate 8,479 tokens;
- "default" save recovered (56 entries), cap `monthlyUsd` 10 kept;
- `serve:live` on `ws://127.0.0.1:8787`;
- backup `%TEMP%\btb-backup-20261216-114715`.

**Remaining, for the next refresh or before the first live Ratcatcher session:**

1. **A clean backup.** The 18:49 backup of `.data` was taken while the previous server was
   still running. Stop `serve:live`, then copy `.data` and `gm.json`, then restart. No reset.
2. **Refresh procedure (repeatable):**
   1. Back up with the server stopped.
   2. `git pull --ff-only` on `main`, keeping the local `gm.json`.
   3. `git -C content-private pull --ff-only`.
   4. Check that the engine HEAD equals the private `ENGINE_COMMIT`. If they differ, run the
      private suite on the PC first: `pnpm exec vitest run --config content-private/vitest.config.ts`,
      which uses the mock GM only and never spends.
   5. `pnpm install`, then `pnpm validate:content`.
   6. Restart `serve:live` with no `--reset`, `--adventure` or `--player`.
   7. Report the SHAs, protocol, preflight and save.
3. **Starting the Ratcatcher keeps the old save.** "New game", with the Ratcatcher picked, moves
   the current "default" session aside (renamed, never deleted; `setSessionAside`). Replaying
   with another GM works the same way. Each playthrough stays on disk for later review.
4. **Sign-in.** The `ant` sign-in lasts about 8 hours. The owner signs in shortly before
   playing; Claude does not sign in on the owner's behalf.
5. **After the fixes in section 2 merge,** the PC is refreshed by the standing rule. That
   refresh changes only the server and client, with no protocol change.

## 4. Requirements for a complete single-player playtest with the five GM profiles

### 4.1 What is verified offline

- Walkthroughs 1, 2, 3, 5, 5b, 7, 8, 9a, 9b and 10, plus the rulings and module checks: 37 tests.
  Each runs under all five GM profiles (Aldric, Grimble, Magnus, Morvane, Seraphina), with full
  and lean context, and the mechanics come out identical. The GM's choices are scripted, so this
  proves the engine and content, not a model's judgment.
- The client never receives private content (`check:bundle`). Handouts reach the journal only
  once their secret is known. Objectives and endings record once, and recovery survives a reload.

### 4.2 What a human session needs

| Need                                   | State                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| PC server with engine + module         | done (protocol 14)                                                                 |
| Pages client at protocol 14            | done (deployed from `17edaf2`)                                                     |
| Adventure picker offers the Ratcatcher | yes (R7); "New game" sets the old save aside                                       |
| GM profile choice                      | in the client (`SelectGameMaster`), one per playthrough                            |
| Test character                         | Tamsin Reed (public `test-rogue`, level 3, thieves' tools)                         |
| Live model                             | Haiku or Sonnet via `serve:live --live`; **needs owner authorization and sign-in** |
| Dice                                   | Roll button or manual entry (Phase 3)                                              |
| Mock GM                                | smoke test only (see 4.3)                                                          |

### 4.3 The mock GM

I played walkthrough 1's opening with the plain mock GM, with nothing scripted, under all five
profiles:

- The notice, the hatch and the moves work.
- "I tell Mabel I will bring Edmund home" and "I accept the job" resolve, but the job stays open.
- The bait for the rats asks for clarification, and play stops there.

This is by design. Interaction words are an optimization, never required wording, and the
conservative recognizer only takes plainly affirmative, single-clause actions on a named
subject. A mock session therefore checks the setup (picker, board, journal, moves, doors), not
the adventure.

### 4.4 Prompt size and cost (offline measurement)

**Method.** Requests were built exactly as the Anthropic provider sends them, for walkthrough 1
up to the deal with Oswald: 7 adjudications and 9 narrations per run. They are priced with
`estimate.ts`. The Old Crypt sample's adjudication request is 44,465 characters against 14,936
counted tokens, about 2.98 characters a token. That ratio is used below. No request was sent.

| Request (Ratcatcher) | full: average / largest | lean: average / largest | About tokens (full) |
| -------------------- | ----------------------: | ----------------------: | ------------------: |
| adjudication         |   59,500 / 66,200 chars |   57,200 / 62,700 chars |     20,000 / 22,200 |
| narration            |   10,000 / 12,200 chars |    9,850 / 12,100 chars |       3,400 / 4,100 |

- An adjudication is about a third larger than the Old Crypt's (14,936). Lean context saves only
  about 4% of characters here, so the full-versus-lean question in R9 is about quality and
  acceptance, not cost.
- **Expected spend for this segment (16 requests),** corrected by the token ratio: Haiku about
  $0.01, Sonnet about $0.18.
  - The worst case is $0.08 for Haiku and $1.53 for Sonnet.
  - The largest Sonnet reservation for one request is $0.19, under the $0.25 request limit.
- **Per playthrough,** assuming 60 to 120 actions the GM handles, with interpretation calls and
  retries on top:
  - Haiku: about $0.10 to $0.30, so five GMs come to about $0.50 to $1.50.
  - Sonnet: about $1.50 to $4, so five GMs come to about $8 to $20.
  - These are estimates, not measurements. Only a live run measures real spend.
- **Limits that apply.**
  - The PC's monthly cap is $10, with $0.10 spent so far.
  - Defaults: `sessionUsd` $2 and `dailyUsd` $5.
  - A long Sonnet playthrough can reach the $2 session limit, and five Sonnet playthroughs exceed
    the monthly cap.
  - **Owner decision:** a Haiku five-GM series is affordable under the current limits. Sonnet
    needs either fewer playthroughs (for example two GMs) or limits raised for that session.

### 4.5 Proposed playtest protocol

1. **Smoke test with the mock GM (free).**
   - Start a new Ratcatcher game and check the picker, the board, Tamsin and the journal.
   - Open the hatch and walk the cellar stairs with Hilda. This repeats once 2.1 is merged.
2. **One Haiku playthrough with one GM, to an ending.** This needs the owner's authorization and
   sign-in. Collect `gm-responses.jsonl`, the spend ledger and the transcript.
3. **The remaining four GMs on Haiku,** one new game each.
4. **Sonnet** within the budget the owner sets, with the same GMs for comparison.
5. **What to record per run:**
   - the ending reached;
   - objectives;
   - handouts unlocked;
   - escorts (Hilda, Edmund);
   - Oswald's outcome;
   - checks rolled;
   - rulings refused or retried;
   - clarifications;
   - give-ups;
   - the narrative findings from `GM_EVALUATION_PLAN.md` (repeated gestures, repeated
     information, invented hazards, unsupported threats, atmosphere versus fact);
   - time to first token and total time;
   - cost.

## 5. Remaining blockers before human testing

| #   | Item                                                                         | Kind              | Owner of the step              |
| --- | ---------------------------------------------------------------------------- | ----------------- | ------------------------------ |
| 1   | Spend authorization for live play (Haiku five-GM series; Sonnet scope)       | authorization     | owner                          |
| 2   | Fresh `ant` sign-in on the PC before playing                                 | owner action      | owner                          |
| 3   | Escort blocking in narrow ways (2.1)                                         | recommended fix   | engine PR, then the PC refresh |
| 4   | Clean backup before the first live Ratcatcher session                        | operations        | Claude, via Remote Control     |
| 5   | Roadmap and ADR 0024 still say R8 and the engine fixes are "awaiting review" | docs (no blocker) | docs PR                        |

Accepted limitations, which are not blockers (D4):

- no combat (walkthrough 4) and no clock (walkthrough 6);
- violence is ruled as a bounded complication;
- the alarm cord does not fire from movement;
- one flattened location;
- handouts as text;
- Oswald's surrender or flight in a fight waits for combat;
- the test character's name is a placeholder.

How well a model chooses authored interactions, especially those without words, such as the
plans offered to Oswald and the brass hens, is unknown until live play. This is what the playtest
and R9 measure.

## 6. Recommended R9 sequence (no runs authorized yet)

`docs/GM_EVALUATION_PLAN.md` defines the arms. Proposed order:

1. **R9.0, free (planning and offline work only):**
   - Build the probe set. Neutral probes go in the public repository, on the neutral fixtures;
     Ratcatcher probes go in the private repository. Each probe is labelled before any run with
     its expected purpose, whether state should change, and the interaction expected.
   - Run the probes dry with the mock GM.
   - Price them with `pnpm bench:gm --estimate`.
   - Take a free `count_tokens` reading of a Ratcatcher sample on the PC. That reading runs on
     the PC, so it needs the owner's go, even though it costs nothing.
2. **R9.1, Haiku:** context richness, full against lean, on the Ratcatcher probes, under all five
   GMs. Expected cost is under about $1, with a worst case of a few dollars.
3. **R9.2, Haiku:** lighter checks tier A (PR 33 parent against `main`), on the neutral probes.
4. **R9.3, Sonnet,** on a subset of two GMs, full and lean, inside a budget the owner sets.
   This doubles as the Haiku-versus-Sonnet comparison the Phase 3 acceptance asks for.
5. **R9.4:** tier B (ADR 0030) and the compact answer format, only if the owner approves
   building them. Each runs behind one configuration value and is measured against the previous
   arm.

The human Haiku playtest (4.5, steps 1 to 3) is best done **before** R9.1. It shows which
failures matter, so the probes can be labelled around them.

## 7. Proposed implementation plan (for approval)

1. **Engine PR A:** escort movement (2.1) and mechanism targeting (2.2). These are generic, with
   neutral fixtures and no protocol change. Then `pnpm check`, independent review, and merge by
   Codex.
2. **Private PR:** move `ENGINE_COMMIT` to PR A's merge. Add the stairs and gap regressions under
   five GMs × full/lean, then private CI.
3. **Docs PR (public, no private content):** mark R8 and the engine fixes as done in `ROADMAP.md`
   and the ADR 0024 note, and point to this assessment's public-safe parts. This can go with
   PR A.
4. **PC refresh** by the standing rule after steps 1 and 2: clean backup, then the steps in 3.2.
5. **Owner-authorized live playtest** (4.5), then **R9** (section 6) under a separate
   authorization.

Each step stops for review before the next. Nothing in this plan changes the architecture, the
protocol or the save format.
