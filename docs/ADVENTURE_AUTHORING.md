# Adventure authoring standard

Write for Aldric on live Claude Haiku only. Keep adventure-specific logic out of the engine.
Offline GM output cannot establish how an adventure plays. See [Appendix A](../PROJECT_VISION.md).
The format is decided in ADR 0024 (accepted 2026-12-15; implemented step by step, R2 to R7 so far).

Status of what this guide describes:

- **Implemented** today: locations and grid maps, regions, doorways and secret doors, rooms with
  first-entry text, objects (state, state descriptions, aliases, `fixed`, `portable`, key holders,
  mechanisms), secrets (secret doors and lore), NPC placements (attitude, public description, GM
  notes, secrets they can tell), custody, and (schema version 2, R2) declared state, conditions,
  the `set-state` consequence and `state-is` precondition, several objectives and endings.
- **Implemented** since (phase 3 step 5, R3 to R7): authored interactions, NPC knowledge and
  `tell`, concealed features, conditional room lines, disguises, escort, and (R7) the module
  layout and loader, handouts and the server's private content root.
- **Not scheduled**: item values (`valueCp`): nothing reads a value yet, so the field waits for a
  system that does (phase 6 inventory and coin). Handout images wait for a way to serve files.
- **Implemented**: server-only content in `content-private/` (a separate repository from R8,
  merged into this one on 2026-12-17, see section 5).
- **Later phases**: combat statistics (6, 7), an in-game clock (needs an ADR), movement between
  locations (4), companion tactics (8).

Examples use a neutral illustrative adventure, _The Stopped Clock_: a town clock tower whose
pendulum weight was stolen, a nervous warden, a hidden stair and a jammed winch. It is not a real
module. Field names marked _planned_ follow ADR 0024 (accepted) and may still change during
implementation.

## Difficult ground

An optional `"difficultTerrain": [[2, 3], [3, 3]]` on a map labels floor by logical
column and row. Use unique integer pairs with the same coordinates as placements.
Negative columns are valid on maps extending west. A split plan can mark its surface
or lower layer independently. Marks on the original map follow their original region.
Unknown floor, rock and duplicate entries fail validation. Only revealed marks reach
the player. The tactical grid draws amber hatching. Free walking remains unchanged.

## 1. Five layers

Keep each piece of information in exactly one layer.

| Layer                         | Holds                                                                                          | Changes during play? | Who sees it                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------- |
| Adventure manuscript          | The book: premise, read-aloud prose, GM advice, maps, handouts, walkthroughs                   | No                   | Author, human GMs                           |
| Structured adventure content  | The same adventure as validated data: maps, rooms, objects, cast, interactions, state, secrets | No                   | Server; clients only what projection allows |
| Authoritative session state   | What happened: positions, object states, declared state values, who holds what, who knows what | Yes, by events only  | Server; clients only what projection allows |
| GM adjudication context       | A room-scoped slice of content and state, with GM notes and undiscovered secrets               | Built per call       | The model, on the server                    |
| Player-safe narration context | The ruled outcome, the visible scene, what the players know, what an NPC was ruled to tell     | Built per call       | The model, then the players after grounding |

Rules that follow:

- Content never records what happened. "The rope is cut" is a state value, not an edit to the
  rope's description.
- The engine builds both contexts; authors never write prompts. Write facts once; the engine
  decides who may see them.
- The manuscript is corrected first and then converted, so the book and the data do not drift.

## 2. Manuscript requirements

Start with the [adventure design brief](ADVENTURE_REQUIREMENTS.md). It includes a decision
table, room and speaker cards and a playtest matrix for off-script choices.

A GM, human or AI, should never have to invent a fact that changes an outcome. Before conversion,
the manuscript must answer each item below. "Not applicable" and "the GM may decide; harmless" are
valid answers; silence is not.

### The authoring contract

1. **Every consequential fact is written down or explicitly left open.**
2. **Every changeable thing is declared state** with named values and a starting value. A useful
   test: anything a human GM would note on a save sheet is state.
3. **Every authored resolution has four parts:** what the character does, what must be true, the
   check or "no roll", and the outcome on success and on failure.
4. **Every NPC has knowledge in three lists** (knows, believes wrongly, does not know), plus goals
   in priority order, limits, and what changes their attitude.
5. **Read-aloud text describes only lasting features.** Anything that can change belongs to an
   object or a state value, so a revisit never repeats a stale description.
6. **Handouts are separate records** with the condition that reveals them.
7. **Every mechanic not in SRD 5.2.1 is labelled** with its provenance (section 4.11).
8. **Walkthroughs are written as tests:** a starting state, the actions, and the expected state,
   knowledge and rewards at the end.

### Checklist of commonly missed facts

The first pilot review found each of these missing or contradictory. Check every module for them.

- [ ] **Doors and openings:** each one's starting state, lock, who holds keys, and what sound passes
      when it is shut. Make NPC dialogue agree with it (a character who "locked the door twice"
      needs a locked door).
- [ ] **Sound and light:** what is audible through one or two shut doors; which rooms are lit and
      by what; the party's light source and how long it lasts.
- [ ] **Routes:** every way in and out of each area, including small routes for animals or
      objects, so "sealing" or "blocking" can be judged.
- [ ] **NPC routines:** where each NPC goes, by which route, and what they could have seen from
      where they stand. A captive "who never saw the hidden door" must not sit beside it while
      someone uses it.
- [ ] **NPC reactions:** to alarms, noise, violence, bribes, threats, help, and to each other.
- [ ] **NPC attitudes to the central bargain:** anyone whose consent an ending needs must have a
      stated position, conditions and refusal.
- [ ] **Starting appearance:** form, size and posture of every creature on first sight, consistent
      with its stat block.
- [ ] **Identity of remains and minor creatures:** whose body, what species of pet; whether
      anything that looks dangerous is inert.
- [ ] **Value:** what loose items are worth, and an explicit "nothing else here is valuable" line
      per room.
- [ ] **Forcing:** what happens if players break, force, carry off or destroy each puzzle, lock or
      container.
- [ ] **Rewards:** each payment's condition, who verifies it, when it is paid, and that it is paid
      once.
- [ ] **Time anchors:** when the adventure starts, the time of any deadline, how long each authored
      task takes, and what "leaving for a while" means. (Not enforced until the clock exists; GM
      notes until then.)
- [ ] **One lethality policy** for the whole module, mapped to the `lethality` campaign setting.
- [ ] **Dated documents agree** with each other, or GM notes say why they deliberately do not.
- [ ] **Off-map policy:** what exists beyond the maps (town, authorities, other people) and that
      nothing consequential happens there without authored text.
- [ ] **Maps:** one grid scale; coordinates in the text match the map; separate sheets say how they
      relate (or that they are not to scale with each other); map labels carry the edition.
- [ ] **Pregenerated hero** for single-player tests until the character system exists: ability
      scores, skills, tool proficiencies, senses (darkvision or not) and equipment.

## 3. Converting the manuscript

| Manuscript element                       | Structured content                                     | Status             |
| ---------------------------------------- | ------------------------------------------------------ | ------------------ |
| Map sheet, grid, rooms                   | Location with `map.layout`, `regions`, `edges`         | Implemented        |
| Read-aloud on first entry                | Room `description` plus conditional `lines`            | Implemented (R4b)  |
| Room GM advice                           | Room `gmNotes`, `searchFinds`                          | Implemented (R4b)  |
| Doors, furniture that changes, features  | Objects with `state`, `stateDescriptions`, `mechanism` | Implemented        |
| Hidden doors, clues                      | Secrets (`secret-door`, `lore`) with telltales         | Implemented        |
| Things that can be carried               | Objects with `portable: true`                          | Implemented        |
| "If X then Y" rules                      | Declared state, conditions, authored interactions      | R2 done; R3 next   |
| NPC voice, motives, knowledge            | Placement `npc` with knowledge lists                   | Implemented (R4a)  |
| What an NPC carries at the start         | Object `keyHolders` (or custody later), `npc.carrying` | Implemented (R4a)  |
| A creature that looks like an object     | Placement `disguise`                                   | Implemented (R5)   |
| Rescue or escort                         | `escort` consequence, placement `escort` settings      | Implemented (R6)   |
| Speaker prices, job terms and agreements | `offers`, `offer-is`                                   | Implemented (#232) |
| Quests, rewards, endings                 | `objectives`, `endings`, custody of reward items       | Implemented (R2)   |
| Handouts                                 | `handouts/<id>.md`                                     | Implemented (R7)   |
| One small fight, foes' stat blocks       | `encounters`, template `combat` block (ADR 0035)       | Implemented (S4)   |
| Other stat block traits, big fights      | GM notes with provenance until phases 6 and 7          | Later              |
| Timelines, deadlines                     | GM notes until the clock exists                        | Later              |

Files for one adventure (implemented in R7; only `adventure.json` is required, and a single
`adventure.json` holding everything still loads):

```text
content/adventures/<id>/            (public adventures)
content-private/adventures/<id>/    (unpublished adventures: server-only, never bundled)
  adventure.json      metadata, primer, canon facts, state, objectives, endings, start
  locations/<id>.json map, regions, edges, rooms
  cast.json           placements and NPC knowledge
  objects.json        objects, secrets, interactions
  handouts/<id>.md    player-facing handouts
```

Each key lives in exactly one file: once `cast.json` exists, `placements` may not also be in
`adventure.json`, and so on. A location file is named after its location, and its `rooms` leave
out `locationId` (they take the file's). The loader assembles the folder and validates it as one
adventure; a problem names the file it is in.

## 4. Examples

### 4.1 Metadata and primer

```json
{
  "schemaVersion": 2,
  "id": "stopped-clock",
  "title": "The Stopped Clock",
  "summary": "The town clock has stopped. The warden says the pendulum weight was stolen.",
  "provenance": "homebrew",
  "primer": {
    "premise": "The party is asked to get the town clock running before the market opens.",
    "tone": "Wry small-town mystery; nobody is evil, several people are embarrassed.",
    "rules": ["No one here wants a fight; threats make people clam up."],
    "offMap": "The town beyond the square is busy and unhelpful; nothing there bears on the clock."
  }
}
```

The `primer` (implemented, R4b) is cached with the persona on every GM call, so keep it short and
stable: at most 2,400 characters (about 600 tokens; the loader checks), at most 8 module rules,
and no secrets the GM would not need for most actions. `tone` is player-safe: it also reaches the
narrator. Without a primer, `gmBriefing` is used as the premise. An authored primer or briefing is
GM information, so the GM's combined no-roll answer is never shown as narration; a separate,
player-safe narration call writes it. Detail belongs to rooms, objects
and NPCs, which are sent only when the acting character's room or action makes them relevant.
Other metadata (`level`, `partySize`, `durationMinutes`) is planned.

### 4.2 A room (implemented, R4b)

```json
{
  "locationId": "clock-tower",
  "regionId": "gear-loft",
  "description": "A low loft packed with brass gears the size of cartwheels. Oil drips somewhere in the dark.",
  "lines": [
    { "when": { "state-is": ["winch", "jammed"] }, "text": "The winch handle stands rigid." }
  ],
  "gmNotes": "Nothing here is valuable apart from the oil can (2 cp).",
  "searchFinds": "Rags, a broken spoke, the oil can. No hidden compartments."
}
```

Write `description` as lasting features only. Put changeable things in objects or state. A
`lines` entry is read after the description while its condition (section 4.6) holds, in order, at
most 8 per room: what the room looks like now, never what happened. On a return visit the party
hears only lines that newly hold and objects whose state changed, never the description again.
`gmNotes` and `searchFinds` are server-only advice for the GM about this room (what a general
search turns up, and that there is nothing more); they are never read aloud and never reveal a
secret, which keeps its own check.

### 4.3 An object (implemented)

```json
{
  "id": "belfry-door",
  "name": "Belfry door",
  "description": "A narrow oak door at the top of the stair.",
  "gmNotes": "The warden has the key. Picking the old lock is DC 13 with thieves' tools.",
  "locationId": "clock-tower",
  "place": {
    "kind": "door",
    "between": [
      [4, 2],
      [5, 2]
    ]
  },
  "state": "locked",
  "keyHolders": ["warden"],
  "aliases": ["oak door", "top door"],
  "stateDescriptions": {
    "locked": "The narrow oak door to the belfry is locked.",
    "open": "The oak door to the belfry stands open."
  }
}
```

Give `stateDescriptions` for every state players can see. Mark immovable scenery `fixed: true` and
anything that can be carried `portable: true`.

### 4.4 A discovery (implemented)

```json
{
  "id": "hidden-stair",
  "name": "Hidden stair",
  "kind": "secret-door",
  "locationId": "clock-tower",
  "between": [
    [9, 6],
    [10, 6]
  ],
  "revealsRegions": ["back-stair"],
  "discoverableFrom": ["gear-loft"],
  "clue": "One panel of the east wall has hinges hidden behind a gear.",
  "revealedByInspecting": ["hinges", "east panel"],
  "gmNotes": "A general search finds it with DC 14 Investigation. The warden knows of it."
}
```

Finding a secret never opens it; opening is a mechanism or an interaction. A lore secret
(`"kind": "lore"`) carries a fact instead of a door.

**Discovering is not interacting.** A discovery makes something known; it never opens it, moves
what is inside or triggers an interaction. The same holds for a concealed feature or container
(implemented, R3; §4.7a): finding a compartment under a floorboard reveals a closed compartment with its
contents still inside. Opening it and taking the contents are separate actions the player
chooses, each with its own mechanism, interaction or ruling. Write the discovery's `clue` as what
is seen, not as what is done ("a loose board, with a box beneath it", not "you lift the board and
take the box").

### 4.5 Declared state (implemented, R2)

```json
"state": [
  { "id": "winch", "label": "Winch", "values": ["jammed", "freed", "broken"], "initial": "jammed",
    "visibility": "party", "setBy": "authored",
    "transitions": [["jammed", "freed"], ["jammed", "broken"]] },
  { "id": "warden-deal", "label": "Warden's deal", "values": ["none", "agreed", "refused"],
    "initial": "none", "visibility": "gm", "setBy": "gm" }
]
```

`visibility: gm` values never reach a client. `setBy: authored` means only an authored interaction
can change it; `gm` lets a GM ruling set it too, within the declared values and transitions.

Rules the loader enforces: the file declares `"schemaVersion": 2`; ids and values are lowercase
kebab-case; a variable has at least two distinct values, starts at one of them, and every
transition joins two different declared values. Omitting `transitions` allows any change.
A ruling sets state with
`{ "category": "set-state", "id": "warden-deal", "value": "agreed" }`; a check can bound it with
`{ "category": "set-state", "id": "warden-deal", "values": ["agreed", "refused"] }` and require it
with the precondition `{ "kind": "state-is", "id": "winch", "values": ["freed"] }`. Every GM may use
`set-state`; the adventure's declarations are its limits. Players see party values beside the
objectives.

To reserve only the successful deal for an interaction, add `"authoredValues": ["agreed"]`
to the `warden-deal` declaration above. The GM can still rule that the warden refused.
Direct rulings and GM-designed check bounds that include `agreed` are rejected in full.
Use this when granting one value should also apply other effects, such as returning a key.
The list must be nonempty, contain distinct declared values and appear only on a
`setBy: gm` variable. Supply an interaction for each intended way to reach the reserved value.

### 4.6 Conditions (implemented, R2)

```json
{
  "all": [
    { "state-is": ["winch", "freed"] },
    {
      "holds-item": {
        "holder": "party",
        "item": { "kind": "object", "objectId": "pendulum-weight" }
      }
    },
    { "not": { "attitude-at-least": ["warden", "hostile"] } }
  ]
}
```

Each condition is an object with exactly one key:

| Condition                                                        | True when                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`       | Every, some, or not the inner condition (lists need at least one entry)          |
| `{ "state-is": [stateId, value] }`                               | The declared state has that value                                                |
| `{ "object-state": [objectId, state] }`                          | The object is `open`, `closed`, `locked` or `broken` as named                    |
| `{ "holds-item": { "holder", "item": { "kind", "objectId" } } }` | The holder carries the portable object (`kind: object`) or its key (`kind: key`) |
| `{ "knows-secret": secretId }`                                   | The party, or any party character privately, has discovered it                   |
| `{ "attitude-at-least": [npcId, attitude] }`                     | The NPC is at least that friendly (`hostile` < `indifferent` < `friendly`)       |
| `{ "present-in-region": { "who", "locationId", "regionId" } }`   | The creature stands in that region                                               |
| `{ "objective-done": objectiveId }`                              | The objective has been recorded complete                                         |

`holder` and `who` are a placement id, or `party` for any party character. The loader rejects a
condition that names anything the adventure does not declare. If a rule cannot be written with
these, raise it as an engine question; do not work around it in prose.

### 4.7 An authored interaction (implemented, R3)

```json
{
  "id": "force-winch",
  "on": { "object": "winch" },
  "label": "Force the jammed winch",
  "words": ["force", "heave", "wrench"],
  "requires": { "state-is": ["winch", "jammed"] },
  "purpose": "force",
  "resolution": { "check": { "ability": "strength", "skill": "athletics", "dc": 12 } },
  "success": [{ "category": "set-state", "id": "winch", "value": "freed" }],
  "failure": [{ "category": "set-state", "id": "winch", "value": "broken" }],
  "text": { "success": "The winch shudders and turns.", "failure": "Something inside snaps." },
  "provenance": "homebrew"
}
```

`on` is `{ "object": id }`, `{ "npc": id }` or `{ "room": { "locationId", "regionId" } }`. An
interaction is available when its object has been found and is within reach of the room the
character stands in, its NPC is being dealt with (same room, or addressed within earshot) or the
character is in its room, and `requires` holds. Nobody has to walk up to the exact square first.

A no-roll interaction uses `"resolution": "no-roll"` and has no failure. Offer several
interactions for one goal (oil it: no roll; force it: a check) so creative routes stay authored.
Players are never limited to the list: when nothing fits, the GM improvises within declared state
and facts. A check may name a `tool` instead of, or as well as, a skill (`"thieves-tools"`;
SRD 5.2.1 tools). In an outcome, `"to": "actor"` (custody) or `"targetId": "actor"`
(temporary effect) means whoever acts; no placement may then be called `actor`.

For a no-roll deal with purpose `converse`, the GM can submit the following proposal.
The session supplies the consequences from the selected interaction.

```json
{
  "kind": "resolve_without_roll",
  "purpose": "converse",
  "interactionId": "make-deal",
  "consequences": []
}
```

For an interaction with an authored check, use
`{ "kind": "request_check", "interactionId": "persuade-warden" }`. Asking about the
terms alone should leave both interactions available.

What the session does with it:

- The GM cites it by id, never by copying it. The session applies exactly the authored outcomes:
  the GM cannot add, remove or change them, cannot change the check, and cannot lower the DC for
  style. Only the campaign `difficulty` shifts the DC (story -3, hard +2, brutal +4).
- A question about it ("could I force the winch?") is answered, never performed.
- A check that succeeded stays accomplished and is never rolled again, also after a reload.
  `requires` is how an author takes an interaction away once it no longer makes sense.
- `text` is read to the table for the result that happened. The other result's text, `requires`,
  and the outcomes are never shown to players or to narration.

`words` are an optimization for recognizing obvious actions without a model call. They are never a
password: players never have to guess wording. Phrasing the words do not catch goes to the GM as
usual, and the GM can still choose the matching authored interaction ("I work some grease into the
gears" is the same interaction as "oil the winch"). List the plain verbs a player is likely to use;
the object's or NPC's own name and aliases already count. Do not try to list every synonym.

### 4.7a A concealed container (implemented, R3)

```json
{
  "id": "loose-board",
  "name": "Loose board",
  "description": "A floorboard that sits a little proud.",
  "locationId": "clock-tower",
  "place": { "kind": "feature", "cell": [3, 7] },
  "state": "closed",
  "concealedBy": "board-cache"
},
{
  "id": "brass-key",
  "name": "Brass key",
  "description": "A small brass key.",
  "locationId": "clock-tower",
  "place": { "kind": "feature", "cell": [3, 7] },
  "state": "closed",
  "portable": true,
  "inside": "loose-board"
}
```

The secret is `"kind": "hidden-object"`, with `discoverableFrom` regions and a clue. Until it is
found, the board and the key are invisible and nothing can open or take them. Finding it shows the
board, closed; the key stays inside, unseen, until someone opens the board as a separate action,
and taking the key is another. A contained object shares its container's cell, is portable, and
the container is a feature that stays in place.

### 4.7b Lore found on an object (implemented, R8 engine fixes)

What a page, a ledger or an inscription says is lore found on that object, not in a room. Give the
lore secret `foundOn` (the object) instead of `discoverableFrom`:

```json
{
  "id": "ledger-entry",
  "name": "The ledger entry",
  "kind": "lore",
  "locationId": "clock-tower",
  "foundOn": "torn-ledger-page",
  "clue": "The page records who bought the missing weight.",
  "gmNotes": "Whoever reads it learns it; nobody else does."
}
```

- It is found by looking (a search, an inspection, an authored read) only by someone who can get at
  the object as it is now: found, out of any shut container (locked, or unlocked but closed), and
  carried by them or within their reach. A search of the room finds nothing while the page is in a
  shut box; once the box is open or forced, it can be read.
- It goes where the object goes: whoever carries the page can read it in another room, while
  someone left behind, or standing beside them, cannot until it is handed over.
- An NPC who knows it can still tell it, as for any secret.
- Lore only, on a feature in the secret's own location; `discoverableFrom` stays empty. Reach to
  any carried object (for an `interact` action or an interaction on it) is measured from whoever
  carries it.
- Needs `"schemaVersion": 2`.

### 4.8 NPC knowledge and possessions (implemented, R4a)

```json
{
  "entityId": "warden",
  "templateId": "town-warden",
  "locationId": "clock-tower",
  "cell": [2, 8],
  "faction": "neutral",
  "npc": {
    "attitude": "indifferent",
    "description": "A thin man in a council coat who frets with his cuffs.",
    "gmNotes": "He sold the weight to pay a debt and is ashamed of it.",
    "goals": ["keep his post", "pay off the debt quietly", "get the clock running"],
    "limits": "Will not name his creditor unless friendly.",
    "movedBy": "Honesty about the town's need; an offer to keep his secret.",
    "voice": ["\"The council will have my coat for this.\""],
    "knows": [
      {
        "topic": "hidden stair",
        "text": "There's a back stair behind the east gear.",
        "secretId": "hidden-stair"
      },
      { "topic": "the bells", "text": "The bells were cast in the old foundry by the river." }
    ],
    "believes": [{ "topic": "the thief", "text": "He thinks the weight is still in town." }],
    "doesNotKnow": ["who bought the weight", "anything about the foundry today"]
  }
}
```

Anything not in `knows` or `believes` is unknown to that NPC, and the GM says so in character. The
engine refuses a `tell` or a `discovery` the NPC does not hold, so a model cannot leak it. A
`knows` entry's `text` is what the NPC says when they tell it, in their own words; a `secretId`
also reveals that secret. A `believes` entry with `"sincere": false` is a deliberate lie. Topics
are unique per NPC. These fields need `"schemaVersion": 2`; a version 1 `knows` list of secret ids
still loads.

**Describe what lasts, not what changes.** `description` is how the NPC looks and behaves when you
meet them: build, face, clothes, manner. Leave out what they carry, their condition and where they
are: those change in play and the engine tracks them. Give a key to an NPC with the object's
`keyHolders`; if players can see it, describe it with `carrying`, which the game shows only while
the NPC still holds it:

```json
"carrying": [{ "item": { "kind": "key", "objectId": "tower-door" }, "looks": "a ring of keys at his belt" }]
```

Write `looks` as the item itself: when it changes hands, everything `looks` described is gone
from the NPC. If the NPC should keep other keys on the ring, the ring is not the item; describe
the one key ("a long iron key on his ring"). Write GM notes the same way ("starts with the key",
not "has the key"). You need nothing else:
whatever you write, every GM and the narration read who holds what from the game state, and an
NPC who handed something over is never described still holding it, though they may remember it
and want it back.

**Knowing is not telling.** A topic in `knows` is what the NPC could say, not what they volunteer.
The GM shares one when it answers what was actually asked and the NPC is willing now (attitude,
`goals`, `limits`, `movedBy`); otherwise the NPC deflects or needs persuading. A hostile NPC never
gives up a topic that reveals a secret without a check (the engine refuses it). Write `limits` and
`movedBy` to say what it takes.

**Disclosure conditions (implemented, task #74; owner-approved 2026-12-16).** An authored topic
can say when it is relevant and when the NPC shares it. Three optional fields on a `knows` or
`believes` entry, all server-only (never in a client view, a handout or narration):

```json
{
  "topic": "hidden stair",
  "text": "There's a back stair behind the east gear.",
  "secretId": "hidden-stair",
  "about": "another way up the tower",
  "shareWhen": { "attitude-at-least": ["warden", "friendly"] },
  "guarded": true
}
```

- `about`: a short phrase saying what questions the topic answers ("the night of the theft"), so
  relevance does not hang on the topic's name. The GM judges it from the player's meaning and the
  conversation; no exact words are needed.
- `shareWhen`: a condition (section 4.6, for example `attitude-at-least` or a `state-is`) under
  which the NPC tells the topic freely, with no roll. Ordinary conversation needs no check.
- `guarded: true`: while `shareWhen` does not hold, a successful check (persuasion, deception,
  intimidation or insight-led leverage) permits the `tell`; a failed check never does. Without
  `guarded`, an unmet `shareWhen` keeps the topic untold, and no check changes that until the
  circumstances do. `guarded` without `shareWhen` means the topic always takes a check.

The session enforces `shareWhen` and `guarded` for a `tell` and for a secret discovered by talking
to the NPC, and re-reads the condition every time, so players who change the circumstances (win
the NPC over, set the state) open the topic up. The GM sees each topic's `about` and how it may be
shared now (`free`, `check` or `withheld`) and keeps judging relevance and creative approaches.
An authored interaction's own outcome is the author's decision and is not held back. A topic with
none of these fields behaves as before, and a hostile NPC still never gives up a topic that
reveals a secret without a check. Content validation rejects a `shareWhen` that names a state,
NPC, object, secret, region or objective the adventure does not have.

### 4.8a A disguised creature (implemented, R5)

A creature that passes for something else (a statue, a scarecrow, a harmless traveller) is an
ordinary placement with a `disguise`, and a secret that sees through it:

```json
{
  "entityId": "tower-figure",
  "templateId": "clockwork-sentinel",
  "locationId": "clock-tower",
  "cell": [6, 3],
  "faction": "hostile",
  "npc": {
    "attitude": "hostile",
    "description": "Brass limbs, a face of dial glass, a ticking chest.",
    "gmNotes": "Wakes and strikes anyone who touches the great wheel."
  },
  "disguise": {
    "name": "Brass statue",
    "description": "A brass statue of a bell ringer, green with age.",
    "revealedBy": "figure-ticks"
  }
}
```

```json
{
  "id": "figure-ticks",
  "name": "The statue ticks",
  "kind": "lore",
  "locationId": "clock-tower",
  "discoverableFrom": ["bell-loft"],
  "revealedByInspecting": ["ticking"],
  "clue": "The statue is no statue: something inside it ticks, and its eyes follow you.",
  "gmNotes": "Perception DC 13 to hear it over the wind."
}
```

- Until someone knows the secret, everything players read uses only the disguise: the board, room
  descriptions, the journal, narration and refusals. The creature shows no kind, allegiance,
  attitude or speed, and a plain miniature. The GM knows the truth and rules with it.
- `revealedBy` is a `lore` secret (one character may see through it alone, and only their player
  then sees the truth) or a `hidden-object` secret (the whole party learns it). Unmasking is an
  ordinary discovery: a search where the secret is `discoverableFrom`, a telltale in
  `revealedByInspecting`, or an NPC who `knows` it. Write the clue as the moment of realisation.
- Where it stands, its size and any effects on it are true for everyone, and it blocks movement
  like any creature that is not an ally.
- The GM cannot rename it, and its attitude changes stay hidden, until it is seen through.
- **Give nothing away in ids.** Entity ids reach players' devices: call it `tower-figure`, not
  `mimic`. Never put the truth in the disguise's own `description`.
- Needs `"schemaVersion": 2`.

### 4.8b An NPC who goes with the party (implemented, R6)

An NPC goes with one party character through the `escort` consequence, which every GM may use,
and stops through `end-escort`. While it goes with someone, the engine walks it after its leader
each time the leader changes room: by ordinary steps, along ways the party knows and can use, to a
free cell. It never teleports. Optional placement settings say when the NPC is willing, and what
still holds it:

```json
{
  "entityId": "bell-ringer",
  "templateId": "commoner",
  "locationId": "clock-tower",
  "cell": [3, 7],
  "faction": "neutral",
  "npc": { "attitude": "indifferent", "description": "A boy with rope-burned hands." },
  "escort": {
    "willingWhen": { "state-is": { "id": "ringer-paid", "value": "yes" } },
    "restrainedWhen": { "state-is": { "id": "ringer-chain", "value": "locked" } }
  }
}
```

- `willingWhen`: a condition under which the NPC is willing to go. Without it, an NPC is willing
  while it is `friendly`. A ruling that makes it friendly and starts the escort together is fine.
- `restrainedWhen`: a condition under which something still holds the NPC (bonds, a chain, a
  cage). While it holds, the escort is refused, and an escort under way ends.
- Refusals are whole: if the NPC is unwilling, held, knocked out, out of reach, or has no known
  and usable way to the leader's room, nothing in the ruling applies (ADR 0023).
- An escort ends by itself when the NPC stops being willing, becomes held or knocked out, or the
  adventure reaches an ending. If its leader leaves while it cannot follow (no free cell, the way
  shut), it stays behind, and the journal says so; it catches up when its leader next moves and a
  way is open. An NPC that did not hear its leader go stays where it is.
- An authored interaction can start an escort for the character using it, with `"leaderId":
"actor"`, for a hired guide or a rescued prisoner. This is the simplified solo companion (owner
  decision D4): a temporary ally that walks with one character. It does not fight or act on its
  own; permanent companions are phase 8 (`recruit-companion`).

```json
{
  "category": "escort",
  "npcId": "bell-ringer",
  "leaderId": "actor"
}
```

- One location only: following between locations waits for travel (phase 4).
- Needs `"schemaVersion": 2`.

### 4.8c An NPC who leaves for good (implemented, R8 engine fixes)

An NPC who goes home, is sent away or runs off leaves the scene through `departsWhen`, an ordinary
condition on its placement, usually on declared state that an interaction or ruling sets:

```json
{
  "entityId": "warden",
  "templateId": "town-warden",
  "locationId": "clock-tower",
  "cell": [2, 8],
  "faction": "neutral",
  "npc": { "attitude": "indifferent", "description": "A thin man in a council coat." },
  "departsWhen": { "state-is": ["warden-post", "relieved"] }
}
```

- Checked after every accepted command, after objectives, the ending and escort lapses: once it
  holds, the NPC is taken off the board in the same batch. Its square is free, it is gone from
  every player view and GM context, nobody can address it, and nothing authored on it is offered.
- Whatever it carries and the keys it holds go with it, out of sight and reach. An escort under
  way ends first (reason `departed`). The table hears it leave only if it was in view.
- It stays gone, also after a reload: nothing brings it back. Declared state still says why it
  left, for endings and lines.
- NPCs only. Needs `"schemaVersion": 2`. A GM ruling cannot remove an NPC by itself; author the
  departure as state the ruling or interaction sets.

### 4.8d Letting players choose their character (implemented, slice S3)

A party slot may offer other characters besides its authored default (schema version 2, ADR
0033). The player picks before the GM begins; the default plays if nobody picks.

```json
{
  "entityId": "hero",
  "templateId": "test-rogue",
  "locationId": "copper-hen",
  "cell": [7, 28],
  "faction": "party",
  "characterOptions": ["demo-fighter-3", "demo-rogue-3", "demo-cleric-3", "demo-wizard-3"]
}
```

Options must be public `character` templates of the same footprint as the default. Write the
module for any of them: check DCs and NPC lines should not assume the default's skills or name.

### 4.8e A small fight (implemented, slice S4, ADR 0035)

A foe needs combat numbers. A built character derives them from its character section; any other
template gets a `combat` stat block, values as written in the manuscript:

```json
"combat": {
  "armorClass": 12,
  "hitPoints": 7,
  "initiative": 2,
  "attacks": [
    { "id": "bite", "name": "Bite", "type": "melee", "bonus": 4,
      "damage": { "average": 3, "type": "piercing" }, "allyAdjacentAdvantage": true }
  ]
}
```

Then list the fight in `adventure.json`:

```json
"encounters": [
  {
    "id": "pit-rats",
    "name": "Rats in the pit",
    "locationId": "old-mill",
    "foes": ["rat-1", "rat-2"],
    "retreat": { "whenDownAtLeastPercent": 50, "toRegion": "millrace" },
    "onEnd": [{ "when": ["victory", "foes-fled"], "setState": ["mill-rats", "gone"] }],
    "gmNotes": "They fight only when cornered.",
    "provenance": "homebrew"
  }
]
```

- Foes are placed entity ids in that location, hostile or neutral, one encounter each. Party
  characters and NPCs they escort in the location fight on the party's side.
- Only foes the party can see when it starts join the fight; one hidden elsewhere in the location
  stays out of it. If the party beats the others while that foe lives, the encounter is not over:
  it sets nothing, and it starts again once the foe is found. During a fight a character may still
  talk, but other actions wait until it ends.
- It starts when a player attacks one of the foes or the GM calls for Initiative; once it is over
  it never restarts. Ranged attacks need `range` (`normal`, `long`); melee may give `reachFeet`.
- `retreat`: once that share of the foes is down, the rest move to the region and leave for good,
  like a departure (4.8c). `onEnd` sets declared state for the listed outcomes (`victory`,
  `foes-fled`, `defeat`, `stopped`) when the state's transitions allow it.
- Stat blocks deal their average damage. Anything else on the stat block (spells, reactions,
  healing) stays in GM notes: see ADR 0035 for what combat leaves out.

### 4.9 Consequences

Existing vocabulary (implemented): `npc-attitude`, `discovery`, `environment`, `custody`,
`temporary-effect`, `rename-entity`, and the recorded facts (`promise`, `relationship`, `faction`,
`quest-path`, `narrative-event`, `distraction`), `set-state` (R2), `tell` (R4a), and `escort` and
`end-escort` (R6, section 4.8b). Authors use the same vocabulary in interaction outcomes as GMs use in rulings.

```json
[
  { "category": "custody", "item": { "kind": "object", "objectId": "reward-purse" }, "to": "hero" },
  { "category": "set-state", "id": "warden-deal", "value": "agreed" },
  { "category": "tell", "npcId": "warden", "topic": "hidden stair", "knownBy": "party" }
]
```

Who learns something and who hears it are separate (ADR 0027). `knownBy: "actor"` means only the
acting character learns it, but the whole table still hears the narration, like a whisper at a real
table. Add `"private": true` only for something that player alone should read, such as secret
instructions or a personal objective. It is accepted only with `knownBy: "actor"`.

### 4.10 Objectives, rewards and endings (implemented, R2)

```json
"objectives": [
  { "id": "restart-clock", "text": "Get the town clock running again.", "visibility": "party",
    "completeWhen": { "all": [{ "state-is": ["winch", "freed"] }, { "state-is": ["weight", "hung"] }] } },
  { "id": "warden-secret", "text": "Find out what happened to the weight.", "visibility": "party",
    "optional": true, "completeWhen": { "knows-secret": "warden-debt" } }
],
"endings": [
  { "id": "chimes", "when": { "objective-done": "restart-clock" },
    "text": "At the hour the bells ring out over the square." }
]
```

The engine checks objectives after every accepted command, so walking into a region completes a
`present-in-region` objective as surely as a ruling completes a `state-is` one. Each objective is
recorded once, in order, and stays complete even if its condition stops holding; one that waits on
another (`objective-done`) completes in the same step. `visibility: gm` objectives are tracked for
the GM and never shown to players. The first ending whose `when` holds is recorded once, shown to
the table and given to the narration; play goes on. List endings from most to least specific. An
objective cannot wait on itself. Version 1's single `objective` still works and counts as an
objective with the id `objective`; a file uses `objective` or `objectives`, not both.

Existing portable rewards (such as a purse) still use custody through an interaction guarded
by unpaid state. Keep one source of truth for each reward.

### 4.10a Offers and prices

In a version 2 `adventure.json`, give one row to each independently earned amount, item or
service. The public label should be a short, distinct noun phrase. The terms explain what is
included, what earns it and who must confirm it. Keep the amount here so a dialogue edit cannot
change it. Reference catalog prices are unchanged.

```json
"offers": [
  {
    "id": "repair-fee", "npc": "keeper", "kind": "reward",
    "label": "Pump repair", "terms": "Show the keeper that the pump runs.",
    "amount": 15, "unit": "sp", "scope": "party",
    "settleWhen": { "state-is": ["pump", "running"] },
    "haggle": { "maxPercent": 15, "dc": 13 }
  },
  {
    "id": "shield-sale", "npc": "keeper", "kind": "goods", "itemId": "shield",
    "label": "Spare shield", "terms": "One used shield, as seen.",
    "amount": 8, "unit": "gp", "scope": "character",
    "availableWhen": { "offer-is": ["repair-fee", "settled"] }
  }
]
```

- The named neutral NPC pays a `reward` or charges for `goods` or a `service`. A `party` row
  covers the whole group once. A `character` row is tracked separately for each hero.
  Use positive whole `cp`, `sp`, `ep`, `gp` or `pp`. A catalog `itemId` is a reference only.
- `availableWhen` gates the listing until acceptance. Omit it for a public listing. Anyone
  eligible in the same room can see the entire public label and terms outside combat. Use
  a gate for a secret commission. An accepted agreement stays on record even if the original
  listing closes. `settleWhen` is checked at settlement. Omit it for immediate eligibility
  after acceptance. Shared conditions can check exact `accepted` or `settled` status with
  `offer-is`. To test for either use `any`.
- Omit `haggle` for fixed terms. For a hesitant speaker specify both a DC (1–30, subject to
  campaign difficulty) and a maximum change (1–100 percent). A deliberate attempt uses
  Charisma (Persuasion), drawing on [SRD 5.2.1 Influence, p. 184](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf#page=184).
  **Homebrew** — one attempt per row and recipient. Success raises a reward or discounts a
  price by the full percentage of the original, rounding the change down to copper. The
  cap must allow at least 1 CP. Failure leaves the original price firm. For the repair above,
  150 CP plus 22 CP gives 172 CP. The check alone never agrees or settles.
- Use **Offers & prices** or address the speaker with “I haggle over Pump repair.”, “I accept
  Pump repair at 172 CP.” and, after the work, “I settle Pump repair at 172 CP.” Other prices,
  conditional statements and questions are discussion. To change the price, use the explicit
  haggle action. No repeat bargaining or repeat settlement.
- Settlement is a record. It does **not** move money, grant inventory, check a balance or
  implement restocking. Currency transfers remain on the [roadmap](ROADMAP.md).

### 4.11 Provenance

Label every mechanic: `srd-5.2.1` (unchanged SRD), `srd-optional`, `campaign`, `homebrew` (this
module's own rules, variant creatures, authored DCs that replace an SRD default), `implementation`
(engine behaviour) and, for rulings made in play, `gm-ruling` or `rule-of-cool`. A module that
adapts SRD creatures says so and keeps the SRD 5.2.1 attribution statement.

### 4.12 Handouts (implemented, R7)

```markdown
---
id: council-notice
title: A notice from the council
revealedBy: council-notice-found
---

The clock is to be repaired by the feast day. The warden answers for it.
```

The front matter has exactly these three keys (one `key: value` per line; quotes optional). The
file is `handouts/<id>.md`, `revealedBy` is a secret of the same adventure, and the text is plain
(blank lines separate paragraphs; no Markdown formatting is rendered). A handout appears in the
journal of whoever learns that secret: the whole table for a party discovery, one player for a
private one. The first time a player learns of a handout, its text opens beside the play panel
(they can put it away and reopen it from Handouts); it does not open again on a reload, a
reconnect or when a character's copy becomes the party's. Narration names a new handout rather
than reading it out, and leaves out a secret's clue only when the NPC's answer that revealed it,
or its handout, already says all of the clue; an answer that says less ("Try the shed.") is
followed by the clue (task #87, implemented). Images are not supported yet. To hand players something at the start, put it in the
room description or the objective instead.

### 4.13 Walkthrough tests

Write each walkthrough as start, actions, expected end. Example:

| Step  | Action                              | Expected                                                        |
| ----- | ----------------------------------- | --------------------------------------------------------------- |
| Start | Hero at the tower door              | `winch: jammed`; objectives open; purse held by the warden      |
| 1     | "I oil the winch and turn it."      | No roll (authored); `winch: freed`                              |
| 2     | Ask the warden about the back stair | Attitude indifferent: he deflects; no `tell`                    |
| End   | Hang the weight                     | `restart-clock` complete once; ending `chimes`; purse paid once |

For a private adventure, these tests live with its content in `content-private/tests/` and run
with `pnpm test:content`.

## 5. Hidden information

- Mark nothing secret by wording. Secrecy comes from the field: GM notes, `gm` state, undiscovered
  secrets, NPC knowledge, disguises and interaction outcomes are server-only by construction.
- Never put a secret in a room `description`, an object `description`, a `stateDescriptions` entry
  players can see, an objective's `text` or a public NPC `description`.
- Unpublished modules live in `content-private/` (ADR 0024 §6, amended 2026-12-17), never in
  `content/`. The game server reads it as a second content root by default, or another folder
  with `--content-private <dir>`. It holds
  `adventures/<id>/` folders and a `creatures/` folder for the NPCs they place; party characters
  must use public templates. Its adventures play only through the server (`?server=...`), never
  in the browser alone, and `pnpm check:bundle` fails if their text reaches the client build.

## 6. Before you submit a module

- [ ] The manuscript passes the checklist in section 2.
- [ ] Every coordinate in the text matches the map, and every placed entity is on a floor cell.
- [ ] Every consequential rule is state, a condition or an interaction, not only prose.
- [ ] Every NPC has knowledge lists, goals and limits.
- [ ] Every non-SRD mechanic is labelled.
- [ ] Automated checks cover the module's state transitions, conditions and outcomes without paid calls.
- [ ] Content validation passes (`pnpm validate:content`, which includes `content-private/` when
      present, or `--content-private <dir>`), and `pnpm test:content` passes.
