# ADR 0024: Adventure modules: structured content, declared state and authored interactions

**Owner amendment, 2026-12-17 (#106).** For the public Pages playtest, The Ratcatcher,
its cast, its full 3D pack and recorded dialogue are published from the same sources as
the desktop game. This supersedes server-only delivery for this module. Players can inspect
downloaded assets. The local session retains normal discovery and uses the free mock GM.
The welcome, Aldric opening and Aldric skill prompts use existing recordings with browser
speech fallback. Other adventures designated private, custom roots, server projections,
credentials and live providers retain their existing restrictions.

Status: **Accepted** (owner, 2026-12-15). R2 (PR 18), R3 (PR 20), R4a (PR 23) and R4b (room-scoped
context, budget, primer, `contextRichness`, `authoringGap`, room lines, and four live playtest
corrections; PR 25), R5 (disguised creatures, PR 36) and R6 (escort, PR 39) are implemented; R7
(the module loader, handouts, the private content root and the adventure picker, PR 43) is
implemented; R8 (phase 3 step 5, `docs/ROADMAP.md`) is in private review, with its engine fixes
(below) awaiting independent review. Authoring standard: `docs/ADVENTURE_AUTHORING.md`.
**Amended 2026-12-17 (owner):** §6 item 1 and item 5 are replaced: there is no separate content
repository any more; the server-only content root is the tracked folder `content-private/` of this
repository (see "Amendment 2026-12-17" at the end of §6). Items 2 to 4 stand.
Date: 2026-12-15

## Context

The first professionally authored pilot module, The Ratcatcher, was reviewed against the engine on
2026-12-15. The review found that the module is a good test of a GM, but that it is written as prose
rules: dozens of conditionals (where an NPC goes when warned, which reward is paid once, which
changes persist) and a save checklist that is really a list of state variables. A GM, and a small
model such as Haiku in particular, will not apply that many conditionals reliably, and the engine
cannot enforce prose.

The current content format (`packages/content/src/adventure.ts`) already covers more than half of
what such a module needs: locations and grid maps with regions and secret doors, rooms with
first-entry text, objects with state descriptions, aliases and mechanisms, secret doors and lore
secrets that NPCs can tell, NPC placements with server-only notes, and (ADR 0023) portable items,
custody, access, action purpose and a once-only objective. What it cannot express:

- state that is not an object's open, closed, locked or broken (a rope cut, a gap plugged, a deal
  made, a fee paid);
- an authored check or outcome that every GM and model applies the same way;
- what an NPC knows, believes wrongly and does not know;
- a creature that looks like something else until discovered;
- several objectives and endings that depend on state;
- a willing NPC whom the party escorts, or who accompanies it for one adventure;
- a concealed feature or container (only doors can be concealed today).

Two further constraints: the repository is public and the GitHub Pages build bundles `content/`
into the client (ADR 0005 accepted this for development only), and the owner wants to test whether
richer authored context improves GM quality without changing the mechanics between runs.

## Decision

### 1. Five layers, kept apart

| Layer                         | What it is                                                                                       | Where it lives                                            | Who sees it                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------- |
| Adventure manuscript          | The human-readable book: prose, maps, handouts, design notes                                     | Outside the engine (the author's files)                   | The author and human GMs                    |
| Structured adventure content  | Validated data converted from the manuscript: maps, rooms, objects, cast, interactions, state    | `content/adventures/<id>/` or a private content root (§6) | The server; clients only through projection |
| Authoritative session state   | Everything that changed: positions, object states, declared state, custody, knowledge, attitudes | Session state, journal and saves                          | The server; clients only through projection |
| GM adjudication context       | A room-scoped slice of content and state, including GM notes and undiscovered secrets            | Built per call by `packages/gm`                           | The model, on the server; never a client    |
| Player-safe narration context | Ruled outcomes, the visible scene, what the recipients know, text an NPC was ruled to tell       | Built per call by `packages/gm`                           | The model, then players after grounding     |

Content is immutable. Everything that happens is session state, written only by commands, events
and reducers (ADR 0003). Save and resume, "no reset, no respawn, no second payout" and private
knowledge all follow from that, with no adventure-specific code.

The manuscript is the author's source of truth for intent; the structured content is the game's
source of truth for play. Corrections go into the manuscript first and are then converted, so the
two do not drift.

### 2. Schema version 2: six concepts, closed vocabularies

`AdventureSchema` gains `schemaVersion: 2`. Version 1 files keep loading unchanged; the Old Crypt
stays at version 1. Every new field is used by the engine when it lands; nothing is added ahead of
the system that reads it.

1. **Declared state** (R2). `state: [{ id, label, values, initial, visibility, setBy, transitions? }]`.
   `visibility` is `party` (projected) or `gm` (server-only). `setBy` is `authored` (only an
   authored interaction may set it) or `gm` (a GM ruling may set it too). A new consequence,
   `{ category: 'set-state', id, value }`, sets a declared value; anything undeclared, unlisted or
   against `transitions` is rejected "Not possible now" (ADR 0023 wording). State variables carry
   revisions, enter the basis and get a `state-is` precondition, like objects (ADR 0016).
2. **Conditions** (R2). One closed type used by interactions, objectives, endings, conditional room
   lines and NPC knowledge: `all`, `any`, `not`, `state-is`, `object-state`, `holds-item`,
   `knows-secret`, `attitude-at-least`, `present-in-region`, `objective-done`. No arithmetic, no
   variables, no loops. A module that needs more needs a new generic engine feature and an ADR.
3. **Authored interactions** (R3). On an object, an NPC or a room:
   `{ id, label, words?, requires?, resolution, success, failure?, text?, provenance }`, where
   `resolution` is `no-roll` or an authored check (ability, optional skill or tool, DC) and the
   outcomes use the existing consequence vocabulary plus `set-state`. The GM answers with the
   existing decisions (`resolve_without_roll`, `request_check`) carrying an `interactionId`; the
   session checks `requires` and substitutes the authored check and outcomes, rejecting any
   mismatch. `mechanism` stays as shorthand for a no-roll interaction.
   **Words are an optimization, never a requirement.** `words` let local rulings
   (`local-rulings.ts`) recognize an obvious action with no model call, as they do mechanisms
   today. Players never have to guess wording: any phrasing that the local match does not
   recognize goes to the GM as usual, and the GM may still cite the equivalent authored interaction.
   A failed word match never refuses an action and never makes an interaction unavailable.
   **Authored DCs are fixed**, adjusted only by the approved campaign `difficulty` setting; a
   persona's rule-of-cool reduction applies only to improvised checks (owner decision D6). Every
   other GM profile commitment and ADR 0009 authority stays as it is.
4. **NPC knowledge** (R4). On an NPC placement: `knows: [{ topic, text, secretId? }]`, `believes`,
   `doesNotKnow`, `goals` (in priority order), `limits`, `movedBy` and `voice`. Today's `knows`
   (secret ids) becomes topics with a `secretId`. A new consequence, `{ category: 'tell', npcId,
topic, knownBy }`, records the topic as knowledge of its holder and is the only way the topic's
   text reaches narration. The session refuses a `tell` or `discovery` the NPC does not hold.
5. **Disguise** (R5). `disguise: { name, description, revealedBy }` on a placement, where
   `revealedBy` is a secret. Until that secret is known, projections, room descriptions, narration
   contexts and grounding use only the disguise.
6. **Objectives and endings** (R2). `objectives: [{ id, text, visibility, optional, completeWhen }]`
   with a `Condition`, each recorded once (generalizing ADR 0023 §7); the existing single
   `objective` stays as shorthand. `endings: [{ id, when, text }]` give the closing narration the
   authored outcome that holds.

### Discovering is not interacting

Discovery and interaction stay separate steps, as they are today for secret doors (PR 12, ADR 0023).
A `discovery` consequence, a telltale found by inspection or an NPC's `tell` makes something known:
the party learns it exists and reads its clue. It never changes an object's state, never moves an
item and never triggers an interaction's outcomes. Opening a found compartment, taking what is in
it or operating a found mechanism is a separate action the player chooses, resolved by its own
mechanism, interaction or ruling. `concealedBy` extends from doors to features and containers
(R3), with the same rule: finding the compartment reveals it, closed, with its contents still
inside. Purpose checks (ADR 0023) already forbid a search from changing objects or custody; the
session enforces the same for every discovery.

### Smaller records

Two smaller records complete the set:

- **Handouts** (R7): `handouts/<id>.md` with a title, player-facing text, an optional image and the
  secret that reveals it. The journal shows a handout to the holder who knows that secret.
- **Escort** (R6): `{ category: 'escort', npcId, leaderId }` and `{ category: 'end-escort', npcId }`.
  The session moves an escorted NPC when its leader changes region, over legal paths and through
  ways the party can use, into free cells. Escort is an **engine category**, available under every
  GM profile like `custody`, because leaving a rescued NPC stranded is not a matter of GM style
  (owner, 2026-12-15). It never overrides the world: the session refuses it honestly when the NPC
  is unwilling, unconscious, restrained by declared state (still tied up), out of reach, or when
  the way is shut, unknown or impassable. Willingness comes from content: an optional
  `escort: { willingWhen }` condition on the placement, otherwise the NPC is willing only when
  friendly. The same record covers an authored ally who accompanies the party for one adventure
  (a simplified solo companion, owner decision D4), joined by an authored interaction.
  **Escort is not recruitment.** `recruit-companion` stays a GM profile category for a permanent
  adventuring companion with its own sheet, loyalty and tactics, planned for phase 8; escort
  carries none of that and ends with the adventure. For movement an escort under way counts as
  its leader's ally (Engine PR A, after SRD 5.2.1 p. 14): party characters pass through its space
  and it through theirs, nobody ends a move on it, and the client's preview uses the same rule as
  the session. A restrained, unwilling or unconscious NPC is never under escort (the escort lapses
  first), so the restraint restrictions above are unchanged.

Room records gain conditional lines (`lines: [{ when, text }]`), server-only `gmNotes`, and an
authored `searchFinds` text for a general search. Portable objects gain an optional `valueCp`
(value in copper pieces, an integer); quantities and coins as currency wait for phase 6.

### 3. GM context: room-scoped, budgeted, two richness profiles

Retrieval (R4) stays deterministic and keyed to the acting character (audit F9), but is scoped to
the actor's room, the doors on its edges, what the action names, and NPCs addressed or in earshot,
instead of every visible object in the location. A token budget caps the slice; anything dropped
is dropped farthest first and recorded in the GM metrics. The adventure primer (premise, tone,
module rules, off-map policy, at most about 600 tokens) joins the persona in the cached prefix
(ADR 0021 ordering). Prompts still never name an adventure, NPC or place.

A server configuration value, `contextRichness: full | lean`, selects how much **descriptive**
content goes to the model: primer detail, room GM notes, NPC goals, voice, beliefs and stated
ignorance, and the text of canon facts. It never changes the **mechanical** surface: maps, objects,
ids, states, interactions with their conditions and checks, secrets and who can find or tell them,
custody, access and validation are identical in both. Narration contexts stay player-safe in both.

GM answers may carry an `authoringGap` note: a consequential fact the content did not supply. The
server logs it for the author; players never see it.

### 4. What stays out

- No scripting language, triggers or timelines in content. An in-game clock and scheduled events
  need their own ADR (proposed for phase 7 or 8); until then, timing stays in GM notes as prose and
  is not enforced.
- No combat statistics in adventure data until the rules engine (phase 6) and encounters (phase 7).
  Stat blocks stay in GM notes with their provenance.
- No movement between locations until phase 4 (with audit F9). A module whose sheets are separate
  maps is represented as one location for the text slice.
- No per-GM content hooks. Content is persona-neutral; all five GMs share the same facts.
- No adventure-specific production code. Tests use independent fixture adventures, as ADR 0023's
  did.

### 5. Comparative test (owner decision D2)

The Ratcatcher text scenario runs twice with one set of content, one engine and identical world
state, varying only `contextRichness` (`full`, `lean`). The Old Crypt stays unchanged as a
regression scenario. The same scripted probe set runs through `pnpm bench:gm` for each GM: the mock
provider in CI, live models only after the owner authorizes spending. Scored: invented and ignored
consequential facts (human review aided by `authoringGap`), rejections and retries, grounding cuts,
DC and outcome consistency across GMs, share of actions resolved locally, time to first token,
total time, tokens and cost per action.

### 6. Content secrecy (refines ADR 0005)

Unpublished adventure content, GM-only information, secrets, solutions and hidden state stay out of
the public repository and the public client bundle (owner decision D1). The minimum work:

1. **A private content repository** (owner, 2026-12-15). Authored adventures live in a separate
   private GitHub repository, not yet created, holding only content: `adventures/<id>/` folders in
   the module layout, their handouts and their walkthrough tests. The server takes it as a second
   content root (for example `--content-private <dir>`, a local clone such as the one beside the
   engine on the owner's PC), merges it with `content/` and validates it with the same schemas. The
   engine repository never depends on it: public CI, the public build and local play work without
   it. A `.gitignore` entry for a conventional in-tree clone path guards against accidental commits.
   The private repository's own CI checks out the public engine at a pinned commit and runs
   `validate:content` and its walkthrough tests against it.
2. **No adventure content in the client.** The client already renders the map from the projected
   player view (`PlayerView.location.map`), not from content. What remains is in
   `apps/client/src/app/bootstrap.ts`: the hard-coded adventure id and the hero placement and
   template read from bundled content. These move to the server's existing `server-info` message
   (adventure list and public metadata) and to creature views (name and miniature).
3. **Private adventures play only through the server.** In-browser local play keeps public content
   only (the Old Crypt). The Pages build plays a private adventure against the server on the owner's
   PC, with the mock GM at no cost or a live model when authorized.
4. **Guards.** A build test fails if any client chunk contains a canary string planted in a private
   fixture, and projection tests extend to every new server-only field (declared `gm` state, NPC
   knowledge, disguises, interactions' outcomes, room GM notes).
5. **Private tests stay private.** Walkthrough tests that use a private adventure live with that
   content, in the private repository's CI. Public CI tests only neutral fixtures.

This is one PR (planned R7, together with the loader, handouts and the adventure picker). The
public/secret field split that ADR 0005 plans for shipping builds remains future work; the private
root covers development until then.

#### Amendment 2026-12-17: one repository (owner)

The owner decided that two repositories are not worth it: The Ratcatcher is his own work, he is
not worried about its secrets being readable in this repository, and he will make this repository
private later. Implemented in the PR that moved the content:

- **Item 1 is replaced.** The separate content repository (`beyond-the-board-content`) was merged
  into this one with its history, under `content-private/`. The folder is tracked, no longer
  git-ignored, and stays the conventional server-only content root: the server,
  `pnpm validate:content` and `pnpm check:bundle` read it by default, `--content-private <dir>`
  still points elsewhere and `--public-only` still turns it off. "Private" now means
  server-only (never bundled into a client, never in a player view before discovery), not
  unpublished. There is no `ENGINE_COMMIT` pin any more: the content moves with the engine.
- **Item 5 is replaced.** The module's walkthrough tests run in this repository's CI as
  `pnpm test:content` (part of `pnpm check`), and `pnpm typecheck` covers them.
- **Items 2 to 4 stand.** The client still reads no adventure content in server play, private
  adventures still play only through the server, and `pnpm check:bundle` now checks every build
  (CI and Pages) against the real module's texts as well as the canary fixture. Secrets reaching a
  player before discovery is still a defect, whatever the repository's visibility.
- **While this repository is public**, everything under `content-private/` (including the
  manuscript, the world packs and Codex's creative references in `content-private/creative/`) is
  readable by anyone. That is the owner's accepted trade-off until he makes it private.

## Consequences

- Adding an adventure becomes content work plus tests. A missing capability shows up as a generic
  feature with its own ADR, not as an adventure branch in the engine.
- The GM's task narrows from "write a ruling" to "pick the authored interaction that fits, or
  improvise within declared facts", which suits smaller models; validation keeps a wrong pick
  harmless.
- Saves, protocol and the GM vocabulary change in R2 to R6; each PR bumps versions and loads old
  saves with content defaults, as ADR 0023 did.
- Authors must declare state and knowledge up front (`docs/ADVENTURE_AUTHORING.md`). That is more
  work per module than prose, and it is the point.

## Resolved points (owner, 2026-12-15)

1. **Escort is an engine category** available to every GM profile, bounded by NPC willingness,
   world state, access and physical feasibility, and distinct from recruiting a permanent companion
   (§2, "Escort").
2. **Traditions.** The demonstration adventure is renamed from The Hollow Bell to Traditions, with
   a revised premise; `PROJECT_VISION.md` §16 and Appendix A are amended. Unpublished details stay
   in the private content repository.
3. **Private content repository.** A separate private GitHub repository holds authored adventures
   (§6). R7 implements the engine side (the server's private content root) and documents the
   repository; the repository itself is not created yet (it holds content, so it is created with
   R8 or when the owner asks).
4. **Phase placement.** Minimal escort and the simplified solo companion are in phase 3 step 5
   (owner decision D4); permanent companions and their behaviour stay in phase 8.
5. **Interaction words** help recognize obvious actions and never limit what players may say
   (§2, item 3). **Discovery and interaction stay separate** (§2, "Discovering is not interacting").

## Implementation notes

**R2 (implemented, PR 18).** Declared state, conditions, objectives and
endings, with these choices made while building it:

- Conditions are written as one-key objects (`{ "state-is": ["bell", "rung"] }`), closed with
  `strictObject` (`packages/content/src/conditions.ts`). `holds-item` and `present-in-region` name a
  placement or `party` (any party character); `knows-secret` holds for party knowledge or any party
  character's private knowledge. The loader rejects references to anything undeclared and an
  objective that waits on itself.
- `set-state` joins `custody` in `ENGINE_CATEGORIES`: every GM may use it, and the adventure's
  declarations are its limits. A ruling naming undeclared state, an undeclared value or
  `setBy: authored` state is rejected whole as not permitted; a value against `transitions` is
  "Not possible now"; the current value is "no change". Until R3, nothing sets authored state.
- State lives in `SessionState.adventureState` (value and revision per id). `AdventureStateChanged`
  is a party event for `party` state and a server event for `gm` state. The basis gains optional
  `state` revisions; GM contexts read every declared value into it for now (R4 scopes it). A changed
  value is reported as `state:<id>` among changed basis keys and never reaches a client.
- Objectives and the first ending are evaluated after every accepted command (`session.ts`) as
  well as inside the consequence batch, and recorded once (`ObjectiveCompleted` with
  `objectiveId`, `EndingReached`). The version 1 `objective` is normalized to an objective with id
  `objective`; old `ObjectiveCompleted` events without an id mean it. Saves keep
  `SESSION_STATE_VERSION` 2 and missing declared state takes its initial value. Recorded progress
  is restored exactly and never re-derived: an objective or ending that holds but was not recorded
  is recorded, with its events and in order, by the next accepted command. Only saves from before
  this change (no list) are migrated: the old `objectiveComplete` flag, or the version 1 shorthand
  holding on load as before ADR 0023's flag, becomes `objectivesCompleted: ["objective"]`.
- Protocol 8: `PlayerView.objective` becomes `objectives`, plus party-visible `adventureState` and
  the `ending` reached. GM-only objectives and state are never projected.
- The ruling prompt caches declarations with the persona; the values now (`progress`) travel with
  the turn. Narration receives party-visible state changes, completed party objectives and the
  ending text, never GM-only state.
- Combined calls (review of PR 18). Path C's narration-safe context keeps party objectives (with
  their conditions only where every part is in view), party state by name, no possible values,
  no endings and party progress only; a check whose bounds, outcomes or preconditions name GM-only
  state is interpreted alone and narrated separately. Path D keeps a no-roll answer's narration
  only while the adventure declares nothing hidden (no GM-only state or objectives, no endings, and
  party objective conditions that name only what the party has found: objects whose place it has
  seen, or that it sees or holds now, as projections show them; the version 1 `objective`'s own
  object, which its text discloses; found secrets, seen creatures and revealed regions); otherwise
  narration is a separate call. The mock narrator previews a completion only when it can prove it (three-valued
  conditions); the engine's recorded events stay the authority.

**R3 (implemented, PR 20).** Authored interactions and concealed features,
with these choices made while building it:

- Interactions are a version 2 top-level list (`packages/content/src/adventure.ts`):
  `{ id, on, label, words, requires?, purpose, resolution, success, failure, text, provenance }`.
  `on` is `{ "object": id }`, `{ "npc": id }` or `{ "room": { locationId, regionId } }`.
  `resolution` is `"no-roll"` or `{ "check": { ability, skill?, tool?, dc } }`. `purpose` (ADR
  0023, never `question`, default `other`) is an addition to the ADR's list: it is the action's
  purpose on the committed check and in the record. Outcomes use the consequence vocabulary; a
  custody `to` or temporary-effect `targetId` of `actor` means the acting character, and no
  placement may then be called `actor`. The loader checks every reference, as for R2 conditions.
- The GM cites an interaction by id on the existing decisions and commands: `resolve_without_roll`
  / `ResolveWithoutRoll` and `request_check` / `CommitCheck` gain an optional `interactionId`;
  `CommitCheck.check` becomes optional when it is given. The session
  (`packages/session/src/interactions.ts`, `handlers/gm-stage.ts`) checks the interaction exists,
  matches the decision's kind, is not answered as a question, is available (its object found and
  within the room-level reach of ADR 0023, or its NPC dealt with, or the actor in its room, and its
  `requires` holding), and for a check that it has not already succeeded. It then applies exactly
  the authored outcomes. A no-roll answer's own consequences must be empty or exactly the authored
  ones; a check sent along must match the authored ability, skill, tool and DC, with no advantage,
  modifier, precondition or other outcomes. Anything else is rejected and never adjusted.
- Authored checks are committed with `interpretation: committed` (path B): the authored outcome for
  the result applies with the roll, and no interpretation follows, so they commit no interpretation
  bounds. Their DC is the authored DC shifted only by the campaign `difficulty`
  (`difficultyAdjustedDc` in `packages/rules`, the same shift the GM prompt already used, now one
  shared table). A GM's own check is an authored check in disguise, and is rejected naming the
  interaction to cite, when it uses the same ability with the same skill or tool as an available,
  not yet accomplished authored check **and** its success would bring about something that authored
  success brings about: the same object state, NPC attitude, secret, item, declared state or
  effect, through its outcomes or through the bounds interpretation may use (revised after the R3
  review). The purpose comes from the consequences, not from the GM's label: climbing onto a winch
  to reach a ledge is Strength (Athletics) on the authored "force the winch" object, but it frees
  nothing, so it stays the GM's own ruling at the GM's DC, and the authored check stays available.
  Known limits, chosen to keep player agency where equivalence cannot be shown: a different skill
  or ability reaching the same effect is treated as a different approach (declared state is how an
  author makes an effect reachable only through interactions); persuading an NPC to the authored
  attitude with the authored skill counts as the authored check whatever means the player
  describes, since the engine cannot tell a bribe from flattery; and an authored success with only
  facts has no effect to compare, so then the old test applies (the same check aimed at its object
  or NPC). Authored state still changes only through interactions.
- Authored outcomes are checked whole against the world before they apply, like any ruling, but as
  the author's: GM category permissions and purpose limits do not apply, an object's change does
  not need the actor's hand on it or a key (a lever may lift a distant gate), nothing broken mends
  and locking still needs a key. The action's own type still limits them (a search never moves or
  changes objects).
- `InteractionResolved` (server event) records the interaction and its result on the record
  (`AdjudicationRecord.interactionId`); successes are kept in `SessionState.interactionsSucceeded`
  and stay accomplished across save and restore (state version unchanged; older saves start with
  none). A succeeded check is never rolled again; a no-roll interaction may be repeated, and its
  outcomes are then usually no change.
- Narration receives `interactionText`, the authored text for the result that actually happened,
  only once the engine applied it; the committed check's own texts are neutral, so the other
  result's text never reaches a narration context. Adjudication contexts list only interactions
  available now, with label, target, resolution (DC as it stands) and whether it is done; never the
  requirement, the outcomes or the text. Narration-safe contexts carry none, and a context that
  lists any is not narration-safe, so path D's combined narration is not used there.
- Local rulings (`packages/gm/src/local-rulings.ts`) run an available interaction only on an
  unambiguous affirmative action (revised after two R3 reviews; `packages/gm/src/affirmative.ts`):
  one clause, not a question, no negation, no condition or contingency ("if", "when", "once",
  "unless", "as long as" and the like), its main verb first after the speaker ("I", "let me", an
  adverb, "try to"), that verb one of the interaction's words (inflected), not a phrasal verb
  ("pick up", "look around"), and what the verb acts on naming the object or NPC, or naming
  nothing ("it", "them", nothing at all) while that target is selected on the board. A board
  target gives context and never overrides words that name something else: "I oil the hinges on
  the nearby cabinet" with the winch selected goes to the GM. A room's interaction needs the phrase
  bare or naming the room. Exactly one interaction may fit. "I inspect the winch for traces of
  oil", "I consider whether to force the winch", "I oil the winch if the guard gives me permission"
  and "I pick up my belongings beside the strongbox" therefore go to the GM, while "I oil the
  winch", "I oil it" (winch selected), "carefully, I heave on the crank" and "let me try to pick
  the strongbox's lock" stay local. Plain grammar only, no adventure vocabulary and no full
  parser: a reference like "the lock" with the strongbox selected also goes to the GM, which may
  cite the same interaction in any words. The mock GM uses the same reading (the interaction's words or its
  label's verb) and never picks one by a shared object name; it takes up an interaction a shadow
  rejection names only for a hands-on attempt whose verb acts on that object or NPC (named, or bare
  and selected), never for talk, insight or a search, and otherwise rules on something else.
- Tools (SRD 5.2.1): a closed list in `packages/rules`, `toolProficiencies` on creature templates
  and an optional `tool` on any check. Tool proficiency adds the proficiency bonus (once, not again
  for the skill); proficiency with both the tool and the check's skill also gives advantage.
  Whether the character has the tool in hand is not tracked until phase 6.
- Concealment and containers: a feature can be `concealedBy` a new secret kind, `hidden-object`
  (a physical fact the whole party learns), and a portable feature can lie `inside` a fixed-place
  feature on the same cell. Until someone takes it, it is seen and reached only while its container
  is found and open or broken. Finding a container reveals it as it is, closed and full; opening it
  and taking what is inside are separate actions, refused while it is unfound or shut. The save
  migration that opened found secret doors applies to doors only.
- Protocol 9: the optional `interactionId` fields, `InteractionResolved`, and an optional `tool` on
  `RollRequested`, the roll prompt and the transcript's roll entry.

**R4a (implemented, PR 23).** NPC knowledge, `tell`, and possessions read
from the ownership record. R4 was split because it changes both game rules and what the GM sees;
R4b (room-scoped retrieval, budget, primer caching, `contextRichness`, `authoringGap`, room
`lines`, `gmNotes` and `searchFinds`) follows as its own PR. Choices made while building R4a:

- NPC placements gain `knows` entries `{ topic, text?, secretId? }` (a version 1 bare secret id
  still loads and reads as a topic named by that id, whose text is the secret's clue), `believes`
  `{ topic, text, sincere }` (`sincere: false` is deliberate misinformation), `doesNotKnow`,
  `goals` (most important first), `limits`, `movedBy` and `voice`. A topic is unique per NPC and
  cannot be both held and unknown. These fields need `schemaVersion: 2`; all are server-only.
- `{ category: 'tell', npcId, topic, knownBy }` is an engine category (every GM may use it, like
  `custody`): what an NPC knows is content, not GM style. The session refuses a topic the NPC does
  not hold (another NPC's, the GM's, one in `doesNotKnow`), an NPC the actor is not dealing with,
  and a knocked-out NPC. It records `TopicTold` with the authored text for the holder (`party`, or
  the actor alone, such as a whisper) in `KnowledgeRecord.told`; a topic with a `secretId` also
  discovers that secret. A topic the holder already heard is "no change", so asking again needs
  no roll. The bound `{ category: 'tell', npcId, topics }` lets a persuasion check commit what
  success may reveal. Whether a told text is true never leaves the server.
- The adjudication context gives each NPC a `mind` (topics with `truth`: `fact`, `belief` or
  `lie`, and `heard`; `doesNotKnow`, goals, limits, `movedBy`, voice). Narration receives only
  told texts (a `told` outcome from `TopicTold`, and what the recipients heard before in `known`).
  A context with any NPC mind is not narration-safe, and a check whose bounds or outcomes name a
  `tell` is interpreted and narrated separately (path C), since the topic's text is not in a
  narration-safe context.
- Protocol 10: `TopicTold`, and journal entries of kind `told` (title: the NPC's name).
- **Review corrections (2026-12-16).** Who learns a topic is apart from who hears the narration
  (ADR 0027). A tell to the actor alone is narrated to the whole table by default, and only that
  character learns it. `private: true` narrates it to its player alone, and is accepted only for
  knowledge the actor alone keeps.

**Possessions and other mutable facts (R4a, from a live regression, 2026-12-16).** In the Old
Crypt a character took a key from an NPC; a later narration had the NPC still clutching it. Root
cause, from the session journal on the owner's PC: the custody was applied correctly (the session
refused a second transfer), but neither the adjudication nor the narration context said who held
the key afterwards. Both still read the NPC's static description ("a heavy ring of keys") and GM
notes ("He carries the key"), so both models described a possession the ownership record no longer
held. A transfer also did not bump the creatures' revisions, so a ruling read before a handover
could not be stale after it. The generic correction, for every adventure and creature:

- **One ownership record.** Who holds what is only objects' `carriedBy` and the key holders in
  `keys` (`packages/session/src/possessions.ts` reads it: `itemsHeldBy`, `holdersOfItem`,
  `visiblePossessions`). No second inventory, and no description decides possession.
- **Enduring definition, mutable state, knowledge.** Content describes how someone looks when the
  adventure begins; state holds what changes (possessions, attitude, effects, position, object
  states); knowledge holds what someone saw or was told. The party's knowledge gains `handovers`
  (who gave what to whom, for transfers a party character took part in): a memory of events, not
  an inventory, from which an NPC's `handedOver` items are derived. An NPC may remember a theft,
  stay angry (its attitude is state) and demand the item back, while never being described holding
  it.
- **Every context carries the facts.** Adjudication and narration contexts list, per creature,
  `carrying` (what it holds now that the party can know: a party character's items, an NPC's items
  the party last saw it receive, or, with no handover seen, what its authored `carrying`
  describes) and `handedOver` (what it was last seen to give up, with those holders the party can
  know of); narration also gets each creature's `effects`. Visibility is judged per holder and
  item, never per item alone: several creatures may hold copies of one key, and seeing one copy
  change hands discloses no other holder (review correction, 2026-12-16). Unseen NPC holdings
  stay adjudication-only (`carriesKeyTo`). The owner approved both `npc.carrying` and keeping
  unseen holdings to authorized adjudication contexts (2026-12-16). Prompts state that these facts
  outrank descriptions, GM notes and earlier prose, with no named items or characters.
- **Authoring convention.** An NPC's `description` is enduring appearance and manner, never
  possessions or condition. An optional `carrying: [{ item, looks }]` describes what it visibly
  starts with ("a heavy ring of keys at his belt") and is shown only while the record says it still
  holds the item; the loader checks a described key is one the NPC holds. Authors who write
  nothing get the same behaviour: possessions come from the record either way. The Old Crypt was
  brought in line (descriptions and notes say "starts with"), as an example of the convention.
- **Checks.** `ItemTransferred` bumps the revisions of both creatures. Grounding refuses a
  narration that has a creature still holding an item the party saw it hand over (a narrow
  safety net; the context is the fix).
- **For R4b.** `carrying`, `handedOver`, effects, attitudes and told topics are authoritative
  facts: the budget never trims them and `lean` keeps them, like the rest of the mechanical
  surface. The server should also log the narration context per call (the regression could not
  be replayed exactly because only adjudication answers are logged).
- **Not yet.** Quantities, coins, equipment slots, encumbrance, item instances, loot tables and
  trading are not built. The record above is the base they extend (`docs/ROADMAP.md`, "Items and
  ownership").

**R4b (implemented, awaiting independent review).** Room-scoped context, the budget, the primer,
`contextRichness`, room lines, `authoringGap` and server diagnostics. Choices made while building
it:

- **Schema (version 2).** Rooms gain `lines: [{ when: Condition, text }]` (at most 8, read in
  order while their condition holds), server-only `gmNotes` and `searchFinds`. Adventures gain an
  optional `primer: { premise, tone?, rules[] (at most 8), offMap? }`, at most 2,400 characters
  (about 600 tokens, checked by the loader); without one, `gmBriefing` (or the summary) is the
  premise. Line conditions are validated like any other condition.
- **Room lines and revisits.** A room is described on first entry: description, then the lines
  that hold, then objects, exits and occupants. The party's knowledge keeps which lines held
  (`describedLines`); a return visit reports only lines that newly hold and objects whose state
  changed, so an authored description never repeats over a change the engine made. Lines say what
  the room looks like now, never what it looked like once.
- **Retrieval.** The adjudication context holds the actor's room, every door on its edges,
  creatures the action targets or involves, creatures in the room, and visible creatures within
  earshot or named in the player's words (whole-word match on names). Objects: carried, targeted,
  in the room, within reach, or named, wherever the party found them. Known secrets, told topics
  and facts stay in `known` whatever room they came from. Retrieval is deterministic: the same
  state gives the same context byte for byte (tested).
- **Budget (`contextBudgetTokens`, default 3000, server config).** Only the per-turn part is
  measured (the cached part is the persona, settings and adventure without progress, ADR 0021).
  Over budget, descriptive fields go in a fixed order: descriptions of the farthest creatures and
  objects, then NPC manner (voice, goals, limits, `movedBy`, topic texts of untold topics), then
  exchanges older than the last two, then nearer descriptions, farthest first and then by id.
  Targets are never trimmed, nor is anything mechanical (ids, states, possessions, handovers,
  effects, attitudes, topics with truth and `heard`, interactions, secrets, keys). A turn still
  over budget is sent whole and reported `overBudget`. Each call's metric records richness,
  estimated tokens, budget pressure and omissions.
- **Richness (`contextRichness: full | lean`, default `full`).** `lean` drops the primer's tone,
  room `gmNotes`, NPC `voice`, `goals`, `limits`, `movedBy`, `doesNotKnow` and topic texts, and the
  narration persona's adventure tone. Everything the session validates is identical, and a full
  and a lean playtest of the same actions produce the same events apart from narration text
  (tested). This prepares R9's comparison; no paid evaluation has been run.
- **`authoringGap`.** Optional on every GM answer (at most 280 characters): a consequential fact
  the content did not supply. The orchestrator reports it as a diagnostic; the server logs it to
  the session's `gm-diagnostics.jsonl` and the console. It never enters events, views or prose.
- **Diagnostics.** `apps/server` appends one JSON line per GM call to
  `<sessionDir>/gm-diagnostics.jsonl`: the exact context given to the provider with its report,
  and for narration the narration context (outcomes, scene, knowledge, audience), the shown text
  and its source (`model`, `held` or `template`). No credentials or request headers. Room
  `gmNotes` and `searchFinds` are adjudication-only and stripped from narration-safe contexts.

**Live playtest corrections (R4b, owner findings 2026-12-16).** Four systemic problems from a
live session (adjudications 55, 62, 67 and 83), each fixed generically on neutral fixtures:

1. **Repetitive dialogue.** Root cause: the narration prompt required every NPC reply to be
   "framed by a line or two of narration", verbosity was stated as a sentence range (normal: 2 to
   4), and every narration context carried the NPC's full description, so each reply re-described
   the NPC, its possessions and the room, and `recent` gave the model its own earlier images to
   echo. Correction: a dialogue presentation principle shared by every persona (an introduction
   establishes appearance; an introduced NPC speaks and acts without re-description; dialogue
   alone is a complete answer; gestures only when they mean something; no paraphrase of the
   player; length follows significance and verbosity is a ceiling; atmosphere for room entry,
   discoveries and drama). The party's knowledge records `introduced` creatures (those an ended
   turn dealt with), and narration omits their description. Prompt wording effect needs live
   evaluation.
2. **Ownership contradiction.** The custody record was right (one handover, never reversed), but
   (a) the NPC's authored `carrying.looks` described a ring of keys while `handedOver` named only
   "the key to the …", so the model concluded a ring with other keys remained; (b) grounding
   matched only sentences naming the NPC and only the item's own name, so "He tightens his grip on
   the ring of keys" passed; (c) earlier narrations that had the NPC holding the keys stayed in
   `recent`, and the model repeated them; (d) the GM briefing said the NPC "starts with the keys".
   Corrections: `handedOver` carries `lookedLike` (the authored look, now known to be gone whole);
   a shared check (`gm/src/possession-prose.ts`) reads creature names, pronouns referring back to
   the last named creature, the item's name and the words of its authored look, and is used both
   by grounding and to drop contradicted sentences from `recent`. No item, character or phrase
   list beyond the existing holding verbs.
3. **Unnecessary lock check.** The hero held the matching key and said "I attempt to unlock the
   iron door"; the GM asked for a Sleight of Hand check with improvised tools. Corrections: a
   local ruling unlocks (to `closed`, never opened) when one plainly affirmative action's verb is
   "unlock", it names or aims at a reachable locked object, and the actor holds its key; no model
   call. The session refuses a committed check whose success unlocks or opens a lock the actor
   holds the key to and can reach, unless its purpose is `force` (the player chose to pick or
   force it). Unlocking and opening stay separate. Provenance `implementation`, after SRD 5.2.1
   (a lock yields to its key).
4. **Disclosure.** "Do you remember what happened?" made a hostile NPC volunteer a guarded topic
   with no roll, and the session accepted it. Corrections: prompts say an NPC shares a topic only
   when it answers what was asked and the NPC is willing now; availability is never a reason to
   disclose. The session refuses a no-roll `tell` of a topic that reveals a secret from a
   **hostile** NPC (a check whose success permits it is still allowed). Provenance
   `implementation`, after SRD 5.2.1 Influence. Disclosure conditions were later approved by
   the owner (2026-12-16) and implemented in task #74: optional server-only `about`, `shareWhen`
   and `guarded` on a topic (`docs/ADVENTURE_AUTHORING.md` §4.8, "Disclosure conditions").

Regression tests: `packages/gm/test/room-context.test.ts` (scoping, named references, primer,
determinism, budget, possessions under trimming, full and lean equivalence, revisits with changed
lines, notes never narrated, save and restore, authoring gaps, diagnostics, five GMs) and
`packages/gm/test/playtest-findings.test.ts` (pronouns and authored looks, stale lines in
`recent`, introduced NPCs, unlock with possession, transfer, return, wrong key, missing key, out of
reach, refused check, chosen force, hostile and willing disclosure, persuasion, five GMs).

Needs live-model evaluation later (no paid calls made): whether the dialogue principle shortens
replies without flattening personas; whether `lookedLike` and the filtered `recent` stop the
ownership contradiction at the source (grounding is the safety net); how often the GM still
proposes a redundant lock check (now refused and retried); disclosure behaviour for indifferent
and unfriendly NPCs, which the engine leaves to GM judgement until disclosure conditions exist;
and full versus lean quality (R9).

**R4b review corrections (owner review of PR 25, 2026-12-16).**

- **Disclosure through `discovery`.** The `tell` restriction could be bypassed with a `discovery`
  of the same secret, which the session accepted from any targeted NPC who knew it (`toldBy`) or
  whenever the secret was findable from the room. A discovery now has two sources kept apart, and
  the action's purpose (passed to validation and resolution) says which applies: **the
  environment**, a secret findable from the actor's room, only for an action that looks (any
  purpose but `converse` or `question`); and **an NPC**, aimed at, conscious, within earshot and
  willing, where a hostile NPC reveals only through a check. An independent search still finds a
  secret an unwilling NPC also knows.
- **Named methods.** The local unlock ruling ignored a method phrase the recognizer drops ("using
  my lockpicks", "with an improvised tool"). A named method other than the key now goes to the GM.
  The session's refusal of a redundant lock check now also counts the check's `permitted` bounds,
  so interpretation cannot carry the unlock, and refuses only a check that does nothing else.
- **Primer and combined narration.** Path D's narration is written by the adjudication call, which
  saw the primer (premise, module rules, off-map policy) or the GM briefing. Path D is therefore
  used only when the adventure authors neither, so the premise is the public summary
  (`primerIsPublic`); otherwise narration is a separate, narration-safe call. Adjudication keeps
  the primer and its cached prefix. Cost: adventures with a primer or briefing, the Old Crypt
  included, now make a separate narration call for no-roll rulings. A player-safe part of the
  primer that could keep path D would be a schema change and needs owner approval.

Regression tests (`packages/gm/test/playtest-findings.test.ts`, "review:"): a hostile NPC's
discovery refused where the secret is also findable; conversation alone not finding a hidden
thing; an independent search finding it; a persuasion check carrying it; named methods going to
the GM and "with my key" not; a check refused through its bounds alone and one that also decides
something else standing; primer canaries never in narration when a scene otherwise qualifies for
path D, and path D kept with only the public summary.

**After R4b (live regression, 2026-12-16).** Room-scoped retrieval also holds what a key held by
the NPC the action addresses opens, wherever it is, marked `unseen` when out of the party's view
and with `reachableBy` (the NPCs here who can reach it); narration-safe contexts drop such
objects. Actions addressed to no key holder keep the room scope. See `docs/AI_GM_SPEC.md`,
"Requests in dialogue and provider output".

**R5 (implemented, awaiting independent review).** Disguised creatures, with these choices made
while building it:

- **Schema.** A placement's optional `disguise: { name, description, revealedBy }`
  (`DisguiseSchema`, strict, version 2 only). The loader requires `revealedBy` to be a `lore` or
  `hidden-object` secret in the creature's own location (a secret door opens a wall, not a mask; a
  `hidden-object` secret may now unmask a creature instead of concealing an object), and refuses a
  disguise on a party character. Several creatures may share one secret.
- **Who is fooled is knowledge.** The disguise holds for a set of knowledge holders until one of
  them has discovered `revealedBy` (`packages/session/src/disguise.ts`: `disguiseHolds`,
  `shownName`, `shownDescription`). No new state, event or save field: revealing is an ordinary
  secret discovery (a search where the secret is `discoverableFrom`, a telltale in
  `revealedByInspecting`, an NPC who `knows` it), so save, restore and replay need nothing new.
  A `lore` secret may be one character's (`knownBy: actor`); then only that character's player
  sees through it, and the table keeps the disguise.
- **Projection** (per player: the party and the player's own characters). While disguised, a
  creature view carries the disguise's name and description, faction `neutral`, its true size,
  position and effects, and no `templateId`, `speedFeet` or `attitude` (protocol 11 makes
  `templateId` and `speedFeet` optional). The client draws a plain grey miniature and keys the
  voice by entity id. The journal titles told topics with the shown name.
- **What stays true for everyone.** Where it stands, its size and the effects on it are physical
  and shared. Movement is unchanged: only allies can be passed (SRD 5.2.1), so a disguised creature
  blocks the board exactly as it does once revealed, and a refused path tells nothing.
- **What it hides.** An attitude change of a disguised creature is a server event, and the
  projection drops `NpcAttitudeChanged` and `EntityRenamed` for a player it still fools. A
  `rename-entity` of a disguised creature is refused as not possible now, naming it by its
  disguise: the new name would tell the table what it is. Every reason the table may read (access, consequences, stage rejections),
  room descriptions and the fallback clarification name it by its disguise.
- **GM contexts.** The adjudication context names the creature as the party knows it and adds,
  adjudication only, `disguise: { trueName, trueDescription, revealedBy, actorKnows? }`. A context
  with a disguise is not narration-safe (no path D), and `narrationSafe` drops it (path C).
  Narration contexts use the narration audience's knowledge: the party, plus the actor for a
  private narration. A creature seen through in the narrated turn is described anew, even if
  already introduced. Local rulings match an NPC interaction on the shown name; retrieval also
  widens to a creature named by its true name.
- **Grounding.** Prose naming a disguised creature's true name or its template's name, as whole
  words, while the disguise fools the narration's audience is not shown (the orchestrator falls
  back to narration built from the facts). Words the disguise itself uses never count. Grounding
  now takes the narration's audience.
- **Known limits.** A disguised creature is still a creature in the view, not an object: a player
  reading the network traffic can tell that the "chest" is in the creature list. Keeping that from
  a client would need a creature projected as an object, a larger change left until a module needs
  it. Entity ids reach clients, so an author must not give one away (`figure`, not `mimic`).

**R5 review corrections (owner review of PR 36, 2026-12-16).**

- **Miniatures follow identity.** The board built a miniature only for a new entity, so a revealed
  creature kept its plain figure. A miniature now has an identity (template, faction, size); when
  the view changes it, in either direction, the miniature is replaced in place, carrying its
  position and any move in progress, and the old one is disposed. Identical updates rebuild
  nothing; selection stays on the entity.
- **Attitude is part of the disguise everywhere.** Narration contexts give a creature's attitude
  only when the disguise no longer fools the narration audience, and a narration-safe copy of a
  ruling context (path C) drops it for a disguised creature. A committed check whose bounds,
  outcomes or preconditions name a disguised creature's attitude is interpreted alone and narrated
  separately. Narration outcomes come from the server log, which keeps every attitude change: an
  `NpcAttitudeChanged` the audience is still fooled about no longer becomes an outcome, so neither
  the model nor the fallback summary can announce it. Refusal reasons the table may read name no
  disguised attitude, and the mock GM's insight reads a disguised creature by trying to see
  through it, never by stating its attitude.

**Second review (PR 36, 2026-12-16): check prose.** A GM's committed check may name the truth
in its own success or failure text ("the Stone Watcher stirs"). That stays valid for ruling and is
kept on the record, but the narration context and the fallback summary read it. Now the session's
`proseUnmasks` (the same name test grounding uses: the creature's true or template name as whole
words, minus words of the disguise) decides per narration audience: a check text that unmasks for
that audience reaches narration, and so the fallback, as a neutral "It works." or "It does not
work."; a decline reason that does is left out. A check with such prose is never interpreted in a
combined narrating call (path C splits). Once the audience knows the secret, the GM's words pass
unchanged.

**Third review (PR 36, 2026-12-16): recorded facts.** A GM's recorded fact (`narrative-event`,
`promise` and the other fact categories) is its own words, kept in the journal and narrated. The
session now refuses, as not possible now and with the whole ruling, a fact whose text
`proseUnmasks` for its readers: the party for a fact the table hears (shared, or the actor's but
not private), the party and the actor for a private one. The refusal names the creature by its
disguise. Neutral facts, a private fact for a character who has seen through it, and any fact
after the party has, are recorded as before.

Regression tests: `packages/content/test/disguise.test.ts` (loader rules),
`packages/session/test/disguise.test.ts` (projection, room description, party and private reveal,
hidden attitude, refused rename, board, save and restore; facts naming the truth refused whole,
private against shared readers, neutral and post-reveal facts kept) and `packages/gm/test/disguise.test.ts`
(contexts under five GMs, narration-safe copies, grounding for the table and for a private
listener, a creature described anew when unmasked; attitude hidden before a reveal, from the
table after a private one, and narrated normally after a party reveal; the fallback summary; a
check on a disguised attitude split from narration; check prose naming the truth neutralised for
narration, fallback and table, split from path C, kept after a party reveal in the same roll, and
neutralised for the table after a private reveal) and `packages/rendering/test/board-view.test.ts`
(miniature replaced on reveal and on a disguising snapshot, kept on identical updates). Neutral
fixture `disguiseAdventureData`.

**R6 (implemented, PR 39).** Escort and the simplified solo companion (§2,
"Escort"; owner decision D4), with these choices made while building it:

- **Vocabulary.** `{ category: 'escort', npcId, leaderId }` and `{ category: 'end-escort', npcId }`
  join `ENGINE_CATEGORIES` (`packages/rules/src/adjudication.ts`): every GM may use them, whatever
  its profile lists, as for `custody`. Bounds for a check: `{ category: 'escort', npcId,
leaderIds }` and `{ category: 'end-escort', npcId }`. Purposes: a `question` or a `search` never
  starts or ends an escort; a spoken request may (the aim is the NPC coming along).
- **State.** The record is one optional field, `CreatureRecord.escortedBy` (the leader's id).
  `EscortStarted` sets it, `EscortEnded { reason }` clears it, both party events that also write a
  transcript line; `EscortLeftBehind` writes only the line. Saves from before escort have no field
  and load with no one escorted; `SESSION_STATE_VERSION` stays 2. Invariants: only an NPC is
  escorted, by a party character in its own location. The log replays to the same escorts and
  positions. Protocol 12: the three events, `CreatureView.escortedBy` and the transcript item of
  kind `escort` (ids only; the table names creatures as it knows them, a disguise included).
- **Willingness and restraint come from content.** A placement may carry
  `escort: { willingWhen?, restrainedWhen? }` (schema version 2, server-only, `strictObject`),
  both ordinary conditions. `restrainedWhen` is an addition to the ADR's wording, which lists
  "restrained by declared state (still tied up)" as a refusal but named no field for it: without
  it the refusal could only say "unwilling". Without `willingWhen` the NPC is willing only while
  friendly. A roll never makes anyone willing: a check's attitude outcome applies first, and the
  escort then follows from the world as it stands, in the same batch.
- **Starting refuses honestly** (ADR 0023 wording "Not possible now", the whole ruling with
  nothing applied): not an NPC; a leader who is not a party character, or is knocked out; the NPC
  knocked out, restrained, unwilling, or not someone the actor is dealing with (its room, or
  addressed and within earshot); no walk to the leader's room on the map the party knows (a shut,
  undiscovered or impassable way is a wall), or no free space there; the adventure's ending
  reached. The same NPC with the same leader is "no change".
- **Following.** After a party character's move (board click or "enter the room") that changes
  its room, each NPC going with it walks, in id order, to the free space in the leader's new room
  nearest the leader, by the same path finding as players' moves on the party's known map, past
  creatures as movement allows: one `CreatureMoved` with its path, never a jump. It follows only if
  it heard the leader go (same room, or within earshot before the move); otherwise it stays,
  silently, as already left behind. With no way or no space it stays and the table reads "cannot
  follow"; the escort goes on, and it catches up the next time the leader changes room within its
  hearing and a way is open. Moves inside one room never move it.
- **Ending.** After every accepted command (and inside a ruling's own batch, so narration hears
  of it), an escort ends by itself, recorded with its reason, when the NPC is knocked out
  (`unconscious`), restrained, no longer willing, or when the adventure's ending has been reached
  (`adventure-ended`): escort ends with the adventure. `end-escort` ends it as `released`; the NPC
  stays where it is.
- **The solo companion** is the same record joined through an authored interaction: an
  interaction's outcome `{ "category": "escort", "npcId": "scout", "leaderId": "actor" }` names
  the acting character as leader, as `actor` already does for custody and effects. Nothing else:
  no sheet, loyalty, tactics or inventory (phase 8), and it ends with the adventure.
- **GM contexts.** Ruling contexts give an NPC going with someone `following` (the leader's id),
  and, for an NPC whose placement has escort settings, `wouldGo` (whether it would go now). `wouldGo`
  is adjudication only: authored willingness may rest on what the party does not know, so a
  narration-safe copy drops it and a context carrying it is not narration-safe (path D). Narration
  contexts give `following` by name and an `escort` outcome (started or ended, with the reason);
  the fallback summary says "X goes with Y." or "X no longer goes with Y". The ruling prompt gains
  the two consequences and bounds and one sentence under "Reach"; the input-side answer schema
  grows by about 1,550 characters and stays smaller than the output side.
- **Mock GM.** Asked in plain words to come along, a willing NPC (`wouldGo`, else friendly) comes
  with no roll; one the adventure says will not go answers in dialogue; anyone else takes a
  Persuasion check whose success makes them one step friendlier and, if that makes them friendly,
  brings them along. Asked to wait, an NPC going with someone stops. "Plain words" is read as
  conservatively as authored interactions (`plainRequest` in `packages/gm/src/affirmative.ts`,
  grammar only): an imperative, a polite question or tag ("Could you come with me?", "Come with
  me, will you?"), a report of asking ("I ask the guard to follow me"), a wish or an offer. A
  negated, conditional or asked-about phrase ("Please do not follow me", "Follow me if the way is
  clear", "What happens if you follow me?", "Don't stay here") changes nothing and starts no
  check: the NPC answers in dialogue. Each phrase names who leads: the person spoken to comes
  with the speaker ("come with me", "come along"), or the speaker offers ("let me take you home");
  reversed roles ("Can I come with you?", "I will follow you", "I will wait here") and other
  leaders ("Could you come with the scout?") are answered in dialogue too. Asking never hands an
  NPC already going with someone to another leader, and only its own leader's "wait here"
  releases it. Live models read meaning themselves; no prompt rule was added.
- **Known limits.** Escort is within one location (no movement between locations until phase 4).
  An escorted NPC does not follow on a GM ruling that moves a character, since no ruling moves
  creatures yet. Following is not timed: it happens in the same batch as the leader's move.

Regression tests: `packages/content/test/escort.test.ts` (loader rules: version 2, NPCs only,
condition references, closed fields, escort outcomes with a party leader or `actor`),
`packages/session/test/escort.test.ts` (refusals applied whole, friendly in the same ruling,
projection and transcript for both players, following room to room by legal steps into free
space, left behind with no space or through a shut gate, no start across a shut gate, restrained
until an authored interaction frees them, the solo ally joined by an authored interaction with the
actor as leader, ending when unwilling or knocked out, the rescue objective and ending ending the
escort, release, non-party leaders, another party character leading, a GM profile that lists no
escort, escort as a check's bound and refused under a question, save and restore, replay, legacy
saves, broken saves rejected) and `packages/gm/test/escort.test.ts` (ask, follow and wait under all
five GMs with the mock GM, negated, conditional, asked-about and role-reversed requests and other
leaders changing nothing for friendly and indifferent NPCs in both directions under all five GMs,
no reassignment of an escort by asking, a persuasion check bringing
an indifferent NPC along, `wouldGo` kept
from narration, the hiring interaction through the GM, the fallback summary). Neutral fixture
`escortAdventureData`.

**R8 engine fixes (implemented, awaiting independent review).** Three defects the private module's
review found, fixed generically (owner authorization, 2026-12-16). Protocol version 14; saves keep
schema version 3 (one optional state field).

- **Lore found on an object.** A `lore` secret may name `foundOn`, a feature in its location,
  instead of `discoverableFrom` regions (schema version 2). Finding it by looking needs access to
  that object as it is now: found, out of any shut container, and carried by the actor or within
  reach; never while someone else carries it. One function (`lookingProblem`,
  `packages/session/src/access.ts`) answers for validation, the GM's `searchableHere` and the local
  inspection ruling, so a search can no longer reveal what a shut box holds. This extends
  "Discovering is not interacting": what is written inside a closed container is not seen.
- **Custody decides reach.** Intent preconditions measure reach to a carried object from its
  carrier (`objectCellsNow`), as the access checks already did, so the carrier can use it in
  another room and someone left behind cannot.
- **Departure.** A placement may name `departsWhen`, a condition (schema version 2, NPCs only).
  After every accepted command, once it holds, the session emits `NpcDeparted` (a party event
  when the NPC was in view, else server-only; an escort under way ends first with reason
  `departed`), and the reducer moves the creature record from `creatures` to `departed`. The NPC is
  then absent from occupancy, projections, GM contexts, targets and interactions; what it carries
  and the keys it holds go with it (out of sight and reach; `keyHoldersOf` leaves them out). A
  condition, not a new GM category: a ruling sends an NPC away by setting the state the author
  tied to it, so every GM has the same power and nothing new enters the answer schema.

Regression tests: `packages/session/test/custody-and-departure.test.ts`,
`packages/gm/test/custody-and-departure.test.ts` (all five GM profiles) and
`packages/content/test/custody.test.ts`, on the neutral fixture `custodyAdventureData`.

**R7 (implemented, PR 43).** The module loader, handouts, the private content
root (§6) and the adventure picker. Protocol version 13; saves unchanged (handouts derive from
knowledge).

- **Module layout.** One folder per adventure: `adventure.json` (required), `cast.json`
  (`placements`), `objects.json` (`objects`, `secrets`, `interactions`), `locations/<id>.json` (a
  location and its `rooms`, which take the location's id) and `handouts/<id>.md`
  (`packages/content/src/module.ts`). Each key lives in exactly one file, each part is checked
  against its own strict schema so a problem names the file it is in, and the assembled document
  is validated by `AdventureSchema` as before. A single `adventure.json` (the Old Crypt) loads
  unchanged. A file id must match its file name.
- **Handouts.** Front matter `id`, `title`, `revealedBy` (a secret of the same adventure), then
  plain text (paragraphs split at blank lines). Schema version 2 only. A handout reaches a player
  once a knowledge holder whose knowledge reaches them (the party, or their own character) knows
  that secret: the party's discovery shows it to the table, a character's private discovery to
  its player alone (`private: true`), the same rule as the journal (ADR 0027). Text only (owner
  decision D4): the optional **image** that §2 mentions is deferred until something can serve
  files to a client; the loader rejects an `image` field rather than ignore it. GM contexts are
  unchanged: a handout is player-facing text that adds nothing the secret's clue does not.
- **Private content root.** The server (`pnpm game-server`, `serve`, `serve:live`) and
  `pnpm validate:content` read a second root with `--content-private <dir>`, or the conventional
  in-tree folder `content-private/` when it exists (a git-ignored clone until 2026-12-17, tracked
  since; see the amendment in §6); `--public-only` turns it off.
  It holds `adventures/` and `creatures/` only (GM profiles and the SRD catalog stay public, since
  the client bundles them). Its files are marked private; problems name them `[private]/...`. Ids
  must be unique across both roots. Two loader rules keep the client working without private
  content: a public adventure places only public creatures, and every party character uses a
  public template (the client reads the character card from it).
- **No adventure content in the client.** `apps/client/src/app/bootstrap.ts` no longer reads the
  adventure: in server play the adventure list comes from `server-info` (`adventures`: id and
  title only, sorted by title), miniatures from creature views (`CreatureView.miniature`, absent
  while a disguise holds, like `templateId`), and the character card from the public template the
  view names. The figure schema moved from `content` to `core` so the protocol can carry it.
  Local play still bundles public adventures only, in the same module layout.
- **Adventure picker.** New game offers the playable adventures (at least one party character)
  by title when there is more than one. On the server the host sends `new-game` with an
  `adventureId`; the server builds the new session in memory first and refuses an unknown or
  unplayable adventure, a setup in which no player controls a party character (observers beside
  a player are fine), or one whose characters do not fit its players (`--player` names them; a
  host given none plays every party character, whatever its id), leaving the current game
  untouched: no new welcome, no session change, nothing set aside. The host gets a generic
  refusal; the reason, which can name an unmet NPC and its faction, stays in the server console
  (review of PR 43). Locally the page reloads with `?adventure=<id>`, and only playable bundled
  adventures are offered or accepted. At startup, `--adventure` and `--player` apply only to a
  new game: a saved session is recovered with its own adventure and controllers, and `--reset`
  builds and checks the replacement before the save is set aside (a `SetupError` leaves it in
  place).
- **Guard.** `pnpm check:bundle` (last step of `pnpm check`, so also of the Pages build) fails if
  any file of the client build contains the canary `PRIVATE-CANARY-7Q4Z` from the neutral private
  fixture (`tools/fixtures/private-content`), any of its long texts, titles or adventure ids, or
  those of a private content root present on the machine. It names files, never the text found.
- **Private repository (superseded 2026-12-17: now the tracked `content-private/` folder).** Layout: `adventures/<id>/` in the module
  layout, `creatures/` for the NPCs they place, and walkthrough tests. Its CI checks out the
  engine at a pinned commit and runs `pnpm validate:content --content-private <checkout>` and its
  tests. On the owner's PC it is cloned as `content-private/` beside the engine.

Regression tests: `packages/content/test/module.test.ts` (layout, split equals single file, one
key one file, problems named by part file, location file names and room locations, handouts and
their front matter, version 2, the private root's limits, template origins, ids unique across
roots), `packages/session/test/handouts.test.ts` (nothing before the secret, a party discovery to
the table, a private discovery to its player only, miniatures and disguises),
`apps/server/test/private-content.test.ts` (merging the fixture root, the adventure list without
any private text, picking an adventure, refusing an unknown one or one the server cannot host
with the game kept, the build guard's matching) and `packages/ui/test/adventure.test.ts`
(handout notices, the card's template, paragraphs).

### Authored agreements (#232)

The owner authorized optional bargaining with an author-set limit and DC. The module owns
the original monetary terms, separately from catalog costs and spoken text. Each component
belongs to one speaker and a party or an individual. The session derives a scoped interaction
from a current, explicit player declaration, validates at resolution, and journals the effective
terms with the outcome. The `terms-` interaction prefix is reserved in modules using offers.
The player view and speaker receive only currently public terms. Author limits and condition
expressions remain server-side. Existing DC visibility and campaign difficulty apply.

The percentage, single attempt and rounding policy are homebrew. See
[the authoring example](../ADVENTURE_AUTHORING.md#410a-offers-and-prices). Acceptance and
settlement are separate commands. Settlement records fulfillment without a currency or
inventory transfer. Legacy adventures and saves can omit all of these fields.
