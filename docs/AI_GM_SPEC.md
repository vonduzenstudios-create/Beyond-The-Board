# AI Game Master specification

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).
Earlier provider and profile descriptions below document existing code or past work only.

Status: **planned** for phase 3. Nothing in this document calls an AI model yet. What exists today:
GM profiles as data, campaign settings, the closed list of ruling categories, and a session that
only changes through validated commands. Authority rules are fixed in ADR 0009. How adjudication
runs while the world keeps moving (GM attention, the shared action queue, stale answers, timeouts,
retries, recovery) is fixed in ADR 0016; durability and spend accounting in ADR 0017. The
session side of ADR 0016 is **implemented** (phase 3 step 1): every GM command below exists and is
validated, tested with a scripted GM. The orchestrator, prompts, providers and spend ledger
(`packages/gm`) are **planned**.

## Character advice for Aldric (C5c)

Outside combat, Aldric receives the acting character’s derived statistics and feature limits
for non-dialogue rulings. The reference uses the session’s current preparation, tracked
balances and casting controls. A spell in a book may be unprepared. A prepared spell may lack
engine support. A tracked resource can exist even when the corresponding effect is unavailable.
The engine still validates the actual action, components, timing, checks and effects. A correction
made while a call is running can change balances. The reference never reserves or spends them.

A direct request for sheet advice resolves without a check or consequences. The narrator gets
the player’s reference and visible surroundings in a private reply. Stream and transcript use
the same recipient. Shared narration, NPC replies and combined interpretation omit this sheet.
An adjudicator given a sheet cannot supply a combined no-roll reply. Characters without origins
retain the earlier prompt format. Combat keeps its existing turn-specific controls.

Examples of intended guidance

- “Which of my skills could help with the crossing?” Give a relevant skill and its limits.
  The player chooses whether to attempt anything.
- “We’re stuck.” Point out one visible clue or possible next step. Leave the solution open.
- “I rub dust from the sill to see the carving.” Ordinary dust needs no catalog entry.
  Describe what is visible. Keep an actual lock, hidden detail or meaningful risk intact.

## Principles

1. The GM is a command issuer, never a writer. Every GM action is a command validated by the
   session like a player's, bounded by campaign settings and recorded with reason, originating
   profile, scope and duration.
2. Routine actions (move, open an unlocked door, attack, equip) never reach the AI.
3. The rules engine and the dice decide outcomes. The GM decides only what the rules leave open:
   whether a creative action needs a check, what it would take, and how the confirmed result plays
   out within committed bounds.
4. Real AI play always runs on the server (ADR 0001). Keys never reach a client.

## Adjudication flow

1. A player declares intent (text now, speech later). If no engine rule handles it, the session
   creates an adjudication record and the intent takes the **GM's attention**. If another
   adjudication already holds attention, the intent waits in the shared action queue with the other
   players' consequential actions and is revalidated when it reaches the front (ADR 0016). Players
   can still look around, inspect sheets and prepare actions while they wait; assistance, reactions
   and GM-requested participation go through explicit windows.
2. The orchestrator assembles an **adjudication context** by deterministic retrieval, keyed to the
   **acting character** and its location, not to the player (audit F9): the actor's summary and
   what the actor knows (its own knowledge plus its party's, audit F8), entities in the scene,
   relevant NPC memory, objectives, secrets tied to entities in the scene, relevant rule snippets,
   the active profile and settings, and the **recent conversation** (the last six party exchanges:
   who acted, their words, what the party heard). Player text is wrapped and labelled as
   untrusted. The orchestrator records the revisions of what it read (the basis) with
   `StartAdjudicationAttempt`.
3. **Adjudication call** (structured, not streamed). The model must answer with exactly one tool:
   `resolve_without_roll`, `decline`, `request_check`, `route_to_mechanic`, or
   `ask_clarification`.
4. A `request_check` commits, **before the roll**: check type (ability or skill), DC, applicable
   modifiers, advantage state, success and failure conditions, permitted consequence categories and
   their mechanical bounds, optional exceptional outcomes when settings allow them, and a default
   outcome for success and for failure that applies if interpretation cannot be obtained, and the
   dice request (which dice, how many, advantage or disadvantage). The session validates and
   records `CheckCommitted`, and the adjudication waits for the roll. Nothing has been rolled yet.
5. **The player rolls.** The player is prompted and chooses virtual dice (a Roll button in phase 3,
   physical virtual dice in phase 5) or manual entry of real dice rolled at the table (ADR 0019).
   The session takes the raw dice from its RNG or from the validated entry and resolves them with
   the same rules. No automatic natural 20 or natural 1 on ability checks. Degrees of success apply
   only when a labelled setting or ruling enables them. Refusing to roll or disconnecting does not
   avoid the check: after a configurable timeout the system rolls virtually. A repeated roll
   request cannot produce a second result.
6. **Interpretation.** The GM narrates and applies consequences for the confirmed result, choosing
   freely inside the committed categories and bounds. It can never change the DC, invalidate a
   success, touch dice, or add consequences outside the bounds. The session rejects anything else.
   Every GM answer is checked at commit time against the basis and the declared preconditions; an
   answer whose preconditions no longer hold is recorded as stale and applies nothing (before the
   roll) or only what still holds (after it). A check's own (model-written) preconditions must name
   things that exist and must hold when it is committed: one that names an unknown entity or
   location (for example a region id where a location id belongs) is rejected as malformed, and so
   is one that is already false while nothing it names changed since the basis; the GM then gets
   another attempt. Only a change to what it names makes it stale. The adjudication context gives
   `scene.locationId` so the model has the canonical id, and the orchestrator reads a region of the
   actor's own location as that location. See ADR 0016 for the lifecycle, timeouts,
   cancellation and retries.
7. **Narration** (streamed). The narration context is separate from the adjudication context and
   receives only confirmed outcomes, authorized discoveries, and knowledge appropriate for each
   recipient. Narration goes to the whole table by default, even for what one character alone learns
   (ADR 0027); only outcomes marked `private` are narrated to their player alone. Keyword checks for secret
   terms are at most a backstop. Narration happens in a **presentation stage** that keeps the GM's
   attention, so the next queued action does not interrupt it. It ends when the stream finishes
   and a configurable pacing allowance has passed, when the host skips, or on timeout; no client
   has to acknowledge it, and a failed narration falls back to a deterministic summary. The
   mechanical outcome is already committed and stands either way. Attention then moves to the next
   player (ADR 0016 section 7).

## Conversation and intent labels (implemented 2026-12-15)

Owner direction after the first live playtest: talk should flow like talk at a real table.

- **The intent type is a label, not a ruling.** The desktop interface suggests one (`suggestIntent`
  in `packages/ui`) and the player may change it; the session uses it only for engine
  preconditions (range, conscious targets). The GM rules on the player's words and the recent
  conversation; the prompts say so. The suggestion follows the conversation: words that address
  someone ("you", "sir", a greeting, a question) with no one named continue with the creature the
  player last spoke to, or the nearest one within earshot; an intent verb counts only where the
  character does it ("I search", "Then I open"), so "my sister disappeared while searching" is not
  a search.
- **`talk`** (protocol version 5) is conversation. Most of it needs no dice: the GM answers with
  `resolve_without_roll` and the narration gives the NPC's reply as direct speech, framed by the
  persona's narration. A check is for changing a mind or getting what the NPC would not freely
  give, when success and failure both matter (SRD 5.2.1 Influence). What the NPC shares that
  matters later is a consequence (a discovery it can tell, or a remembered fact), so the
  narration, which never sees GM notes or secrets, voices only what was ruled.
- **Quoted speech is a contract with the voices.** Creature replies stay direct speech in
  quotation marks, and the sentence names who speaks (`"Take it," Tobin says.`). The browser's
  spoken narration (ADR 0022) reads quotes in a creature's voice only when they name or imply the
  speaker, and everything else in the GM's voice. Do not move creature speech into unmarked prose.
- **Attitudes move for reasons**: courtesy is expected, not rewarded. A greeting or polite words
  never by themselves make an NPC friendly or trusting; one exchange without a check moves an
  attitude at most one step.
- **Personas keep their freedom.** The rules above are defaults; each GM's profile still decides
  how generous, strict, funny or dark the answer is. Nothing in the prompts names an adventure,
  NPC or place.
- The mock GM follows the same rules: talk resolves without dice, a friendly NPC shares one thing
  per ruling, and its narration gives the NPC a line in each GM's voice. Asked again about a topic
  the asker already heard, it repeats the NPC's authored words with no check, no `tell`, no
  knowledge event and no state change (Engine PR A). The narration repeats the topic the
  adjudication matched, kept by the mock provider itself; it never rereads the question, so a
  question about something the NPC does not know is not answered with a near topic. It works the
  same whether the NPC was picked on the board or named in the words. Eligibility is that exact
  telling, by NPC and topic: one the actor alone heard in private (`heardInPrivate` in the NPC's
  mind) is repeated only in a private narration, never at the table, even if another NPC said the
  same words to the party; the words must also be among what the narration's audience knows.
  Another character's question is an ordinary first telling. In `lean` contexts the
  mock has no authored words and uses its generic lines. Narration contexts carry spoken words
  only, never the topic keys they are filed under.

## Grounding, authored interactions and retries (implemented 2026-12-15)

After the post-PR 10 Haiku playtest, which lost track of the room, rerolled a known discovery and
broke the altar while looking around.

- **Known words and visible things** (2026-12-16, slice issue #95). A hidden object is not
  "named" by a word it shares with something the party can see (an alias "board" on a hidden box
  while a notice board hangs in view), nor by a whole sentence the audience already knows word for word
  (an NPC's told line or a found clue that mentions gold in passing). Before this, any narration
  repeating such a line was cut and replaced by the deterministic summary.
- **Room grounding.** Adjudication and narration contexts carry the acting character's room (its
  authored description), which creatures and objects are in it (`inRoom`), each object's authored
  `stateDescriptions` (`looksLike`), and what the party already knows (`known`: discovered secrets
  by title and clue). Undiscovered concealed objects never appear. Prompts say that engine facts
  outrank earlier prose, that NPCs elsewhere stay where they are, and that the GM never speaks of
  itself in the third person.
- **Local rulings** (`local-rulings.ts`). Before any model call, the orchestrator checks whether
  adventure data and engine state already settle the action, and if so rules with no call and no
  roll: a question about the surroundings (the room description), using a known authored
  `mechanism` ("press the worn square": the door opens, every time; only for one plain affirmative
  action using its verb, never a negated, conditional, cued or compound one, acting on a mechanism
  or on nothing in particular ("I pull it", never "my hand away from the ring"), and only when the
  ruling can tell which: the object the player aimed at, or else exactly one that the action names,
  within the actor's reach, Engine PR A), "I open the door" (task #86: the door the player aimed
  at, else the doors of the actor's room narrowed by what the words say of their visible name,
  description, state or distance, else the one shut door among open ones; several still fitting
  are asked about by visible name, then open or shut or distance (never whether one is locked), and a door picked on the board with the answer wins (optional `targetIds` on `AnswerClarification`, additive, no protocol bump); a cue that fits no door, an answer that changes the action or names anything else, a pick of something that is not a door, words that contradict a board pick, and a door placed by another thing ("the door beside the iron door": the landmark is never the target, even when suggested; several fitting are asked about, one goes to the model) all go to the model, and only a request whose every word fits the door opens it on the spot; before anything moves or changes; none
  is said so, never invented; one shut, unlocked, plain door is walked to and opened with no roll,
  while a locked one, another verb, a mechanism or authored interaction, scenery, a hostile
  creature in sight during the walk, or a second unclear answer goes to the model; a walk with no
  clear way is said so and nothing changes), opening or forcing a door that already stands open,
  inspecting a secret's telltale named in
  `revealedByInspecting` (found, with its clue, no roll), and walking into a room (movement
  advice, naming only rooms the party already knows), and an authored interaction plainly taken (ADR 0024 R3: one affirmative action whose
  main verb is one of its words and acts on its object or NPC; examining, discussing, weighing,
  negating or asking about it goes to the model; cited by id). Everything else goes to the model as
  before.
- **Engine guards** (session, so they hold for every GM and provider): no check to discover a
  secret the party already knows, no check whose success only repeats an object's current state,
  no check to open a door a known mechanism opens for free, no `environment` change to `fixed`
  scenery, and no `environment` consequence from a plain search. An `environment` change the actor
  makes to something across its room walks the actor up to it first (`session/src/approach.ts`,
  task #86): grid movement within its own room, shown and saved as a move, and checked again after
  the walk; with no clear way it does not apply and the actor does not move. An authored outcome
  (an interaction's effect with no `by`) never walks the actor. A target, declared or picked with
  an answer, must be an object the party can see, or one previously seen inside a now-shut
  visible container ("the letter in the box": the action stands and the ruling meets the shut lid); anything else
  is refused exactly as an unknown id, and access refusals name only rooms the party knows.
- **Grounding check** (`grounding.ts`). Narration that names an undiscovered concealed object,
  says a door opened that did not, calls a known door hidden, moves an NPC from another room into
  this one, names what a disguised creature really is before its listeners have seen through it
  (ADR 0024 R5), names the GM persona or "the GM", or uses the engine's words (outcome lists,
  schemas, field names) is not shown; the deterministic summary of what was ruled is shown instead.
  Outcomes stand either way.
- **Sentence-gated streaming** (2026-12-15, log 02). Streamed narration is released one complete
  sentence at a time, each only after the text so far passes the grounding check
  (`SentenceGate` in `orchestrator.ts`). Prose that fails it, and anything after it, never reaches
  chat or speech; the summary follows what was already shown, and the committed text is exactly
  what was streamed, so chat, replay and speech agree. The reason is logged, never shown. Cost:
  the first sentence waits for its terminator; `firstShownMs` beside `firstTokenMs` in the call
  metrics measures it (in offline tests the gap is the time to the first full stop).
- **Nothing changed.** The summary for a ruling with no outcome says how the things the action
  aimed at stand now ("The iron door is locked. Nothing else changes.") instead of a generic
  notice. The narration prompt asks for a reaction first, no retelling of the player's words or
  invented feelings, and plain answers from current facts when nothing changed.
- **Retries.** A rejected answer's concise reason (schema path, the consequence outside its
  bounds, the known secret) goes into the next attempt's context (`retry.problems`). An answer
  identical to one already rejected is not submitted again. When attempts run out, the message
  says whether it was a technical problem or the GM could not settle on a valid ruling, and never
  blames the player's wording; an unclear action gets a clarifying question instead.
- **NPC speech** stays in quotation marks with the speaker named in the sentence (browser voices
  rely on it).

## Execution paths: stages are distinct, calls need not be

Adjudication, interpretation and narration remain separate stages with separate contexts, but a
stage that can be resolved mechanically or from committed outcomes does not need its own paid call.
Phase 3 implements and benchmarks these paths (ADR 0016 section 9):

- **A. Full:** three calls (adjudicate, interpret, narrate).
- **B. Committed outcomes:** the check commits outcomes per result; the engine applies the one the
  roll selects; one narration call. Two calls.
- **C. Interpret and narrate together:** one call for both after the roll, using only a
  narration-safe context; the text is buffered until the consequences are committed. Two calls.
- **D. No roll:** the adjudication answer resolves the action; narration is a second call, or part
  of the same answer when its context is narration-safe. One or two calls.
- **E. Routine or declined:** templates or one short call.

The benchmark compares latency, cost and creative quality per path and GM. A cheaper path is the
default only where quality is comparable; integrity rules (validated consequences before narration,
separate secret-bearing contexts) apply on every path.

## Implementation (phase 3, `packages/gm`)

**Implemented** with the mock provider; a real provider is step 4 and needs the owner's
authorization. The package is headless and runs on the server and in local play (ADR 0020).

- **Orchestrator** (`GmOrchestrator`). Watches the session through a `GmPort` and runs one stage at
  a time for the adjudication that holds attention: adjudicate, interpret (when the check left it
  to the GM), narrate. Every answer is Zod-validated (`decisions.ts`) and becomes ordinary GM
  commands; the session decides what applies. Up to `maxAttemptsPerStage` attempts per stage, each
  with a stage timeout; after that the action is declined with a plain explanation or the committed
  default outcome stands. A late answer is still recorded and its cost settled, never applied.
- **Paths.** The roll path is configuration: `A`, `B` or `C` (default `C` until the benchmark with a
  real model says otherwise). C writes narration from a narration-safe context and uses it only if
  every consequence applied; otherwise it falls back to a narration call. D (narration with a
  no-roll ruling) is used only when the adjudication context is narration-safe. E: declined,
  clarification-timeout and other non-resolved endings use a template.
- **Contexts.** The adjudication context carries GM notes, NPC knowledge and who holds which key;
  `narrationSafe()` strips all of that, plus every secret the check did not permit, before any
  narration-bearing call. The narration context holds only applied outcomes and what the recipients may know. The roll is
  shown once by the engine in the chat transcript (DC only when the campaign shows it), so the
  narration does not repeat it (2026-12-15).
- **Presentation.** Narration streams to its holders as it is written, is committed once with
  `DeliverNarration`, then the presentation stays for a reading-time allowance (`pacing`) unless
  the host skips. If narration fails the deterministic summary is delivered; outcomes stand.
- **Spend.** Every call reserves its maximum cost first (`SpendLedger`, all ADR 0017 limits), then
  settles or releases. Unknown outcomes after a crash are never resent unless
  `resendUnknownOutcomes` allows it; recorded responses are reused after a restart.
- **Mock GM.** A rule book (`mock/brain.ts`) and five phrase banks (`mock/voices.ts`). It reads
  DCs from the adventure's GM notes when present, otherwise SRD-typical DCs 10/15/20 shifted by
  campaign difficulty, with rule-of-cool discounts for generous GMs. Social checks move an NPC one
  attitude step; a newly friendly NPC offers one thing per ruling (a key, then a secret). Grimble
  renames things, Morvane alone allows violence (with consequences), Aldric always shows the DC.
  These are labelled AI rulings, not SRD rules.
- **Mock GM for the first playable slice** (issue #95, part S5; implemented 2026-12-16). So the
  mock alone can carry a session from the table to the first fight:
  - _Greeting and portal introduction_ (`mockGreeting`, `introductionContext`,
    `mockIntroduction`). Before a GM is chosen the table welcomes the player; afterwards the GM's
    authored `campaignIntroduction`. The introduction is built only from narration-safe data: the
    adventure's title and player-facing summary, the starting room as the party sees it
    (`sceneRoom`) and the party's open objectives, framed by the GM's `portal` and `handoff`
    lines. Never the primer's premise, rules or off-map policy, GM notes, secrets or GM-only
    state. Delivery (subtitles, speech, server message) belongs to the arrival flow (S2).
  - _Taking a job._ An NPC's authored interaction counts the nouns of its label as what it is
    about ("Take the miller's errand": "take the errand"), an address by name is not a second clause ("I
    accept the errand, Wren."), and a short plain assent said to that NPC ("Deal.", "I'm in.", "I'll
    bring her back.") takes the one interaction on that NPC whose words say accept or agree.
  - _Greeting an NPC._ A greeting or open invitation ("Hello.", "What's going on?") draws out the
    first topic, in authored order, that the NPC tells freely and has not told yet: never one the
    author withholds or puts behind a check, never a guarded truth unless friendly, never a secret
    while hostile. A question about something in particular is answered on that topic or not at
    all.
  - _After the slice browser run_ (2026-12-17, revised in review of PR 101): an acceptance
    followed by more sentences takes the one NPC interaction only when every other sentence is
    recognised as a restatement of the goal (a future promise whose clauses start with a goal
    verb: "I'll find the thief and deal with your goblin.") or a plain acknowledgment ("Count on
    me."). A second action ("I cast a spell."), a demand ("Pay me ten coins."), a condition, a
    hold-back or a question leaves the whole for the GM. A promise or remark to an NPC is
    acknowledged in the GM's voice (`acknowledge`) instead of being answered, even when it names a
    topic the NPC holds: only a question, an invitation or an explicit request ("I ask about…",
    "Tell me about…") asks about a topic. Climbing and going down or up are routine movement only
    along a way that is there: the client routes them as a move only when the words say which
    known room the way leads to ("down the ladder into the cellar"), and the session checks the
    route; the local ruling answers them only for a door, hatch or ladder in the scene or a known
    room the words lead to, and never promises more than that. Climbing something ("I climb up the
    wall beside the gallery.") or a way that is not there stays an attempt for the GM. Going
    through a door that is shut is answered with "open it first", never with success.
  - _Questions about the surroundings_ ("Is there a way down?", "What is that board?") are
    answered from what the party can see: a named object's visible description, the doors in
    view, who is here, or the room. "Can I ..." questions keep the usual rulings.
  - _Combat narration hooks_ (`mockCombatLine`): one line in the GM's voice for a committed beat
    (initiative order, a turn, an attack with its hit, damage and drop, a retreat, the end). Engine
    numbers are said plainly and nothing is added; the encounter itself is the session's (S4).
    All of this is presentation or reading of player words (provenance: implementation); a model
    reads meaning where this mock reads a few plain forms.
- **Benchmark.** `runBenchmark` plays the phase 3 scenarios (persuasion, an odd request, search,
  a failed intimidation, an exceptional roll, persistent consequences, a locked door) for every GM
  and path and reports time to the roll prompt, roll to text, share within 3 s, calls, tokens and
  cost per action, refusals and persona overlap. `pnpm bench:gm` runs it with the mock (simulated
  latency, so its timings say nothing about real models).

## Validating proposed effects (implemented 2026-12-15, ADR 0023)

After playtest log 02, where schema-valid proposals opened locked doors from rooms away, turned
"take the reliquary" into breaking it, and raised alerts for checks nobody could make.

- Every check and no-roll ruling declares its **purpose** (`converse`, `question`, `acquire`,
  `give`, `operate`, `force`, `search`, `other`). A question, conversation or search changes no
  object and moves no item; acquiring or giving changes no object state; operating never breaks.
  An item changes hands only under `acquire`, `give` or `force` (since the PR 28 review: a
  handover labelled `operate` or `other` is refused, so a request to do something cannot become
  an unrequested transfer). Authored interactions keep their own outcomes.
- **Access**, **transitions** and **custody** are checked by the session (ADR 0023). The context
  tells the GM what is `withinReach`, who `canHear`, which keys the actor holds (`keysTo`), what
  it carries, and which objects are `portable`.
- A no-roll ruling is accepted whole or not at all. A check's bounds and both outcome lists are
  simulated before any dice; a refused check leaves no roll, alert or fact.
- Rejections are labelled: "Not permitted", "Exceeds a bound", "Does not follow from the
  action", "Not possible now", "Repeats a settled check". Retries are compared without prose, so
  rewording the same proposal counts as a repeat. An identical failed check is refused until the
  approach or circumstance changes. A changed approach or cost is shown in the check itself
  (another skill, a situational modifier, advantage, other stakes); a changed circumstance is read
  from the world: what the check is about (an NPC's attitude, an object's state, who holds or
  knows what) differs from when the failed check was committed. Unrelated changes do not count.

## Requests in dialogue and provider output (implemented 2026-12-16, after R4b)

From two recorded live adjudications in which every model answer was lost.

- **Purpose is the aim, not the delivery.** Words spoken to an NPC can still ask for something.
  "Where did you get the key?" is `converse`; "Could that key open the door?" is `question`;
  "Please lend me the key" is `acquire`; "I'll give you this gold" is `give`; "Please unlock the
  door for me" is `operate` with an environment consequence whose `by` is that NPC; "What would
  convince you to lend me the key?" is negotiation (`converse`, no change). Asking an NPC to do
  something is never answered by handing over their key instead; the NPC may offer it in
  dialogue. The NPC keeps its discretion: it may refuse, bargain or need a check. The session's
  rules are unchanged: `converse` and `question` still change nothing physical.
- **Rejection feedback names the alternatives.** A `converse` or `question` proposal with a
  custody or environment change is rejected with what the valid purposes would be, so the retry
  can fix it. A `purpose` written beside a check instead of inside it is moved into the check.
- **Null for an absent optional field** (`interactionId: null`, `tool: null`) is read as absent
  at the provider boundary (`parseDecision`, `packages/gm/src/decisions.ts`), for every decision
  type, without another model call. Only a null at a path the schema rejects, on an optional
  property, is dropped, and the whole answer must then validate; a null where a value is
  required, an unknown id, or a malformed consequence still fails. The session validates
  everything as before. The prompted-JSON format also asks the model to leave such fields out.
- **Unreadable answers are diagnosed.** The provider finds the first top-level JSON object among
  prose; an answer it still cannot read keeps up to 8000 characters of its text and its stop
  reason in a `provider-output` diagnostic (`missing`), as do invalid and normalized answers. The
  diagnostic holds the model's output only, never credentials.
- **A lock outside the room.** When the action addresses an NPC who holds a key, what that key
  opens is in the adjudication context wherever it is (unless concealed), marked `unseen` if the
  party cannot see it now, with `reachableBy` listing the NPCs here who can reach it. NPCs do not
  follow the party or run errands yet, so one who cannot reach it explains, clarifies or offers
  another way; nothing moves. `unseen` objects never reach a narration-safe context, and a context
  holding one is not narration-safe.
- **When every answer is invalid** for an action addressed to someone, the orchestrator asks the
  player once, in plain words, what they hope that person will say or do, with the attempts the
  session still allows (`MAX_ATTEMPTS_PER_STAGE`). It invents no outcome, grants no
  knowledge and changes no state. Otherwise, or a second time, the action ends as before. The
  rejection reasons and the proposals already refused are kept for the attempts after the
  answer (live regression of 2026-12-16): the answer says what the player wants, not what the
  engine allows, so the model must still know what was refused.
- The mock GM follows the same reading: an item request must name something the NPC holds (a
  carried object by name, a key by its lock, or "the key" when they hold only one; several keys
  and none named gets a question), operate requests use `by` only when the NPC can reach the
  object, and questions, negotiation and plain talk hand nothing over.
- When the GM ends an action with no ruling, the session notice is neutral ("The action does not
  go ahead, and nothing changes."); the narration says whether the GM ruled it out or could not
  reach a ruling.
- What the engine guarantees and what it cannot: the session checks that every change follows
  from the stated purpose, the world and the rules (reach, keys, custody, bounds, purpose). Which
  purpose the player's words express is the model's reading; the prompt and the rejection
  feedback guide it, and no engine rule second-guesses it.

## Prompt principle: constrain consequences, encourage improvisation (implemented 2026-12-16)

Owner decision after the AI GM restriction assessment. The engine constrains consequences (custody,
access, secrecy, authored interactions, committed checks, persistent state); the prompts give the
GM room for everything else. NPCs may agree, refuse, bargain, counteroffer, ask back, show feeling,
propose another way or simply keep talking, with no mechanical change or roll. Rules the session
enforces appear in the prompts only as short reminders, kept where they prevent rejected rulings.
The decision schemas and validation are unchanged.

Stage instruction sizes (`apps/server/src/gm/prompts.ts`, characters, measured before and after):
adjudication 20,708 to about 14,700, interpretation 12,180 to about 9,100, interpret-and-narrate
13,889 to about 10,500, narration 5,475 to about 4,200. A test keeps each under a ceiling. Token
savings are estimates until the free preflight counts them.

## Model-facing answer schema (tier A, implemented 2026-12-16)

The JSON Schema the model sees (`toApiSchema`, `apps/server/src/gm/output-schema.ts`) is generated
from the input side of the same Zod schemas that validate answers. A field with a default is
optional for the model and filled in by validation: a check's `advantage` ("none"), `revealDc`
(false), `interpretation` (set from configuration anyway) and `preconditions` ([]); a consequence's
`private` (false), `apply` (true) and a fact's `subjectIds` ([]). `knownBy` stays required for the
model: who learns something in the world is the GM's decision every time (ADR 0027). Required
fields stay required, and validation, the session, the protocol and recovery are unchanged; full
answers in the old form still validate to the same decision. The adjudication schema text shrank
only slightly (14,979 to 14,770 characters): the gain is fewer fields the model must write. Deriving
fields (tier B) is proposed in ADR 0030; a compact format description is a separate experiment
(`docs/GM_EVALUATION_PLAN.md`).

## Authored modules (ADR 0024: R2 to R4b implemented, the rest planned)

Implemented (R2): the ruling context lists the adventure's declared state (`setBy`, `visibility`,
values, transitions), objectives and endings with the persona, and what is true now (`progress`)
with the turn. Every GM may answer with `set-state` for `setBy: gm` state within its declared values
and transitions, bound it in a check and require it with a `state-is` precondition. Narration sees
only party-visible state changes, completed party objectives and the ending reached. Combined
calls stay narration-safe: path C strips GM-only state, hidden objectives, conditions naming
anything out of view and all endings, and falls back to separate interpretation and narration when
the check itself names GM-only state; path D keeps a combined narration only while the adventure
declares nothing hidden, including an authored primer or GM briefing, which are GM information
(ADR 0024, implementation notes).

Authored interactions (implemented, R3). The adjudication context lists the interactions available
to the actor now (`scene.interactions`: id, label, what it is on, no roll or the authored check with
its DC as it stands, and whether it is done), never their requirements, outcomes or texts. The GM
answers with the existing decisions carrying an `interactionId` when one fits, in whatever words
the player used; the session substitutes the authored check and outcomes and rejects any change
to them (authored DCs move only with the campaign `difficulty` setting; rule of cool is for
improvised checks). A GM's own check that uses an available interaction's ability with its skill
or tool to bring about what that interaction's success brings about is rejected with the id to
cite; the same skill on the same object for another purpose (climbing a winch rather than freeing
it) stays the GM's ruling (limits in ADR 0024, R3 notes). Interaction `words` only speed up
obvious matches in local rulings, and only for one plainly affirmative, unconditional action whose
verb is one of them; any other phrasing, a question, a negation, a condition, examining or
discussing the thing, words naming something other than the selected target, or more than one fit
still reaches the GM.
Narration receives `interactionText`, the authored text of the result that happened, and nothing
of the other result; a context listing interactions is not narration-safe (no path D combined
narration, and path C contexts carry none). A discovery never opens, moves or operates what it
reveals: a found container is closed and full until someone opens it.

NPC knowledge (implemented, R4a). An NPC's `mind` in the adjudication context lists the topics it
can tell, each with what it says and whether it is a fact, a sincere belief or a lie, and whether
the party already heard it (and `heardInPrivate` when only the actor heard it, in private, so it
is repeated to that character alone; ADR 0027), plus what it does not know, its goals, limits, what moves it and voice
lines. The GM shares a topic with a `tell` consequence (an engine category): with no roll in
ordinary conversation, behind a persuasion check when the NPC would not freely give it. The
session refuses a topic the NPC does not hold; a heard topic is repeated with no roll. Narration
receives only the authored text of what was told and what the recipients heard before, never the
mind itself, and never which texts are false.

Possessions and other mutable facts (implemented, R4a). Descriptions and GM notes say how things
stood when the adventure began. Every adjudication and narration context lists, per creature,
what it visibly carries now and what it was seen to hand over (with who has it), read from the one
ownership record; narration also gets each creature's effects. These outrank descriptions and
earlier prose; grounding refuses a narration that has a creature still holding what it handed
over. See ADR 0024, R4a notes, for the live regression that led to it.

Room-scoped context, budget and richness (implemented, R4b). The adjudication context holds the
acting character's room, the doors on its edges, who the action involves or names, who can hear it,
and objects carried, in reach or named; known discoveries and told topics stay in `known` from any
room. Retrieval is deterministic. The per-turn part is capped by `contextBudgetTokens` (server
config, default 3000 estimated tokens): over budget, descriptive fields go farthest first and
every omission is recorded in the call's metric; mechanical facts and the action's targets never
go. `contextRichness` (`full` or `lean`) varies descriptive content only: the session validates
both identically. The adventure `primer` (premise, tone, module rules, off-map policy) is cached
with the persona. Rooms may add conditional `lines`; server-only room `gmNotes` and `searchFinds`
reach adjudication only. GM answers may carry an `authoringGap` note: the server logs it with every
context and narration in `<sessionDir>/gm-diagnostics.jsonl`; players never see it.

Dialogue presentation (implemented, R4b, from live play). Every persona follows one principle: an
introduction establishes how an NPC looks; once the party has dealt with it (`introduced`), the
narration context omits its description and the NPC simply speaks; dialogue alone is a complete
answer; gestures and details only when they mean something; never paraphrase the player; length
follows significance, with verbosity as a ceiling; atmosphere is for room entry, discoveries and
dramatic turns. Disclosure: an NPC shares a topic only when it answers what was asked and the NPC
is willing now; the session refuses a no-roll `tell` of a secret-revealing topic from a hostile NPC,
and the same disclosure as a `discovery`. A discovery has two sources, kept apart: looking (a
secret findable from the actor's room, never through conversation) and a willing NPC the action
is aimed at, within earshot. A hostile NPC reveals only through a check.
Authored disclosure conditions (implemented, task #74): a topic may carry server-only `about`,
`shareWhen` and `guarded`. The adjudicating GM sees `about` and the topic's `disclosure` now
(`free`, `check` or `withheld`, in full and lean contexts alike; absent when the author set
neither condition field). The session refuses a no-roll `tell` (or a discovery by talking) of a
topic that is not `free`, any `tell` of a `withheld` one, and a `tell` in a failed check's outcome
or interpretation; an authored interaction's outcome is not held back. Narration never sees the
fields.

Locks and keys (implemented, R4b). "Unlock" plainly said, for a reachable lock whose key the actor
holds, is a local ruling with no model call: the lock opens to `closed`. A method the player names
("with my lockpicks", "using a bent nail", "by force") goes to the GM; "with the key" does not. The session refuses a check
that exists only to unlock what the actor's held key unlocks, whether in its committed success or
in its interpretation bounds, unless its purpose is `force` (the player chose to pick or force it);
a check that also decides anything else stands.

Escort (implemented, R6). `escort` and `end-escort` are engine categories like `custody`: every
GM may use them, within the adventure. The session refuses an escort as a whole when the NPC is
unwilling (its placement's `willingWhen`, or friendly), held (`restrainedWhen`), knocked out, out
of reach, or has no way the party knows to the leader's room. A ruling may make an NPC friendly
and start the escort together. Scene creatures carry `following` (the leader) in every context;
the adjudication context alone carries `wouldGo` (whether the NPC would go now, for placements
with escort settings), and a context holding it is never narration-safe. The engine, not the GM,
walks a following NPC after its leader, and ends the escort when the NPC stops being willing, is
held or knocked out, or an ending is reached (ADR 0024, R6).

Custody and departure (implemented, R8 engine fixes). A scene secret is `searchableHere` only when
the actor could find it by looking now: for lore `foundOn` an object, that object must be found,
out of any shut container, and carried by the actor or within reach, wherever it is; the session
refuses a `discovery` on the same terms, and the local inspection ruling uses the same test. Reach
to a carried object is measured from its carrier. An NPC whose placement `departsWhen` holds is
taken off the board: it is in no context, no view and no interaction, and the narration of the
action that sent it away says it leaves when the table could see it.

## Consequence vocabulary

`npc-attitude`, `faction`, `recruit-companion`, `rename-entity`, `relationship`,
`temporary-effect`, `distraction`, `quest-path`, `promise`, `narrative-event`, `discovery`,
`environment` (`packages/rules/src/ruling-categories.ts`). Each profile lists the categories it
may use; leniency settings bound their magnitude.

Executable today (`ConsequenceSchema` in `packages/rules/src/adjudication.ts`): `npc-attitude`,
`discovery` (a secret, to a holder), `environment` (an object's state), `temporary-effect`,
`rename-entity`, and the fact categories (`promise`, `narrative-event`, `relationship`, `faction`,
`quest-path`, `distraction`) recorded as facts known to a holder and remembered by the NPCs they
concern. `custody` moves a portable object or a key
between creatures (always allowed; it is a fact of the world, not a ruling style), and
`environment` may name a helper (`by`) who acts for the actor. `set-state` sets one of the
adventure's declared state values (ADR 0024); like `custody` every GM may use it, within the
adventure's declarations. `escort` and `end-escort` (R6) make an NPC go with a party character
and stop. Facts have no mechanical effect yet; `recruit-companion` is not executable yet. A GM
command whose consequences the profile does not allow, or that exceed the bounds committed with the
check, is rejected `out-of-bounds` with nothing changed. A consequence that no longer applies when
the answer arrives (the door is already open, nobody here could reveal that secret) is recorded as
not applied; the rest apply. A consequence that is impossible (out of reach, against the
transition rules, an item that cannot be carried) rejects the whole ruling (ADR 0023).

## Providers, models and cost

- Provider interface with a **mock provider by default** (scripted and recorded responses). The
  Claude provider (Haiku 5.5, Sonnet 5.5) is **implemented** on the server (ADR 0021) and enabled
  only with `--live`, after the owner supplies credentials and spending authorization. Setup and
  commands: `docs/LIVE_AI_SETUP.md`.
- Model ids, prices, `max_tokens` per stage, thinking, effort, cache lifetime, timeouts and limits
  live in server configuration only (`apps/server/config/gm.json`). A paid profile without a full
  price table fails closed.
- Each request reserves an upper bound of its cost: every request byte as a token plus a fixed
  overhead, at the dearest input rate, plus `max_tokens` of output. A free preflight (token
  counting) checks the bound against the API's own count before a paid profile is offered.
- Every request records input, cache-read, cache-write and output tokens, cost, total time, time to
  first token and stop reason in the durable ledger and in one server log line.
- Limits, all configurable: monthly (default ceiling USD 50 for development), daily, per session,
  per request, request frequency, concurrent requests. Warnings fire as thresholds approach.
  TTS and STT costs are tracked separately from language-model costs.
- Every billable request writes a durable spend reservation (its maximum cost) before it is sent,
  and its response and actual usage before any GM command built from it is submitted. Limits count
  settled costs, open reservations and unknown outcomes. After a crash, a reservation without a
  response is an **unknown** outcome, counted at the reserved amount and not resent automatically;
  application idempotency is not assumed to stop a provider from billing twice (ADR 0017).
- Tests run with an empty `ANTHROPIC_API_KEY` and the mock provider. No test may spend credits.
- Prompt order for caching: static stage instructions (and the schema when it is in the prompt),
  then GM profile, campaign settings and adventure briefing, each cached, then the action as JSON
  with sorted keys. No tools: structured answers use structured outputs (Sonnet 5.5 refuses forced
  tool use).

## Phase 3 measurements for Aldric on Haiku

**Latency target (owner, 2026-12-15):** routine GM responses should eventually take **1 to 3
seconds**, with streamed narration starting as early as possible. This is a target to benchmark in
phase 3, not a measured result. It matters more because other players wait while one player has the
GM's attention (ADR 0016). For Aldric on Haiku, report the share of routine responses within 3 s and
the time to first narration token. Measure the time from the player's action to the roll prompt and
from the roll to the first narration token separately, since the player's own roll sits between
them, and compare execution paths A to E above.

Use only verified live Aldric-on-Haiku turns from authorized play for GM measurements.
Record the build, GM, provider and outcome. Separate scripted introductions and fallbacks.
Assess unusual requests, social interaction, unexpected solutions, failed checks and lasting
consequences in The Ratcatcher (#71, held). The context experiment (#72) remains separate
and on hold. Prior comparisons and mock outputs have no evidentiary role.
