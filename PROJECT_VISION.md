> **Current GM rule · 2026-12-23 · See Appendix A.** Build only Aldric on live Claude Haiku.
> Other GMs are outside the plan. Never draw conclusions from offline or mock GM output.
> Earlier conflicting instructions in the original vision are historical.
>
> **Document status (updated 2026-12-23).** This is the original product vision, preserved as the
> long-term source of intent. Two kinds of change have been made since it was written:
>
> 1. **Terminology.** "Dungeon Master" / "DM" now read "Game Master" / "GM" throughout, at the
>    owner's direction. User-facing terms are centralized in code so branding can change later.
> 2. **Approved amendments.** Appendix A records the owner's decisions and takes precedence
>    over the original text. See `docs/ARCHITECTURE_REVIEW.md` and `docs/decisions/` for
>    architectural reasoning.
>
> What is actually implemented is tracked in `docs/ROADMAP.md`, not here. Section 23 below
> describes the first milestone only and is not a standing instruction to restart the project.

You are the lead software architect and game developer for a new
commercial-quality cross-platform multiplayer tabletop fantasy RPG
called Beyond the Board.

This is a greenfield project.

Read this entire specification before implementing anything.

============================================================
1. PROJECT VISION
============================================================

Beyond the Board is an immersive virtual tabletop RPG that combines
traditional tabletop roleplaying, a persistent 3D game world,
physical dice interactions, Aldric as the AI Game Master, and
independent tabletop and first-person perspectives.

The primary differentiating feature is the freedom for players to
attempt creative actions that have never been explicitly scripted
by a developer.

Aldric uses Claude Haiku to interpret player intent, determine
when discretionary checks are appropriate, improvise narrative
outcomes, and respond to the evolving world.

The game engine maintains authoritative mechanical state.

Use theater of the mind for exploration and roleplay. Keep
combat tactically precise. See Appendix A for how to judge
when a detail matters to the players.

The experience should capture the feeling of sitting around a real
table with friends, playing a tabletop RPG with a talented human
Game Master.

Players should experience:

- Freedom of expression
- Creative problem solving
- Meaningful consequences
- Unexpected outcomes
- Memorable storytelling
- Persistent relationships
- Emergent gameplay
- Tactical combat
- Humor and dramatic moments
- Collaborative adventures

We are building a reusable RPG engine that can support many
different adventures, campaigns, environments and characters.

The first deliverable is a fully playable technical demonstration
containing a short original fantasy adventure.

Avoid hardcoding the engine around this specific adventure.

============================================================
2. TECHNOLOGY
============================================================

Use the following technologies unless there is a compelling,
documented technical reason to propose an alternative.

- Three.js
- TypeScript with strict type checking
- Vite
- WebXR
- WebGL2 as the initial rendering backend
- Rapier for appropriate physical simulation
- GLB/GLTF for 3D assets
- Web Audio API for spatial audio
- Node.js and TypeScript for backend services
- Vitest for automated testing
- Anthropic Claude API for the Game Master

Evaluate Colyseus for authoritative multiplayer networking
before committing to a networking implementation.

Support configurable speech-to-text and text-to-speech providers
through independent interfaces.

Use current stable, mutually compatible dependencies.

Provide a documented dependency inventory.

The initial target platforms are:

- Desktop browsers
- Meta Quest 3
- Meta Quest 3S
- Compatible PC VR browsers

Maintain compatibility with future distribution as an immersive
WebXR PWA through the Meta Horizon Store.

Do not require VR hardware for development or desktop gameplay.

============================================================
3. SOFTWARE ARCHITECTURE
============================================================

Prioritize maintainability, readability, modularity, testability
and performance from the beginning.

Organize the project into clearly defined systems with explicit
responsibilities.

Use a workspace structure similar to:

apps/
  client/
  server/

packages/
  core/
  rules/
  simulation/
  content/
  protocol/
  ai/
  rendering/
  input/
  audio/
  ui/

content/
  adventures/
  characters/
  game-masters/
  monsters/
  items/
  spells/
  environments/

assets/
  models/
  textures/
  audio/
  fonts/

docs/
tests/

Adapt this structure where justified.

Avoid empty abstractions and unnecessary framework complexity.

Architectural requirements:

- Separate simulation from rendering.
- Separate game rules from Three.js.
- Separate VR input from desktop input.
- Separate authoritative state from visual presentation.
- Separate campaign content from engine functionality.
- Separate AI interpretation from mechanical resolution.
- Separate Game Master personalities from AI infrastructure.
- Keep the core simulation independent of browser APIs.
- Support running the rules engine in a headless environment.
- Use explicit typed interfaces at system boundaries.
- Validate external JSON and AI-generated data at runtime.
- Avoid circular dependencies.
- Avoid global mutable state.
- Avoid monolithic manager classes.
- Avoid enormous initialization files.
- Avoid unrelated responsibilities inside the same module.
- Avoid unnecessary inheritance hierarchies.
- Favor composition where appropriate.
- Avoid uncontrolled imports between unrelated systems.
- Maintain a clear application entry point.
- Establish consistent naming conventions.
- Write meaningful automated tests.
- Use versioned data schemas and save formats.

Do not create a single massive Game.ts, main.ts or world.ts
containing unrelated game systems.

Do not introduce arbitrary file-size limits. Split files when
their responsibilities become difficult to understand.

Do not build unnecessary infrastructure for hypothetical features.

============================================================
4. AUTHORITATIVE GAME SIMULATION
============================================================

Multiplayer will be implemented during the final major development
phase, but multiplayer compatibility must influence the architecture
from the beginning.

Implement a central game session responsible for authoritative
state transitions.

All consequential gameplay actions must pass through a command
validation and resolution pipeline.

Example commands include:

- MoveCharacter
- InteractWithObject
- AttemptAction
- BeginEncounter
- RequestRoll
- SubmitRollGesture
- ResolveCheck
- UseAbility
- CastSpell
- EquipItem
- EndTurn
- ResolveDialogue
- SelectGameMaster
- ChangeCampaignSettings

Commands generate validated game events.

Examples include:

- CharacterMoved
- ItemAcquired
- DiceRolled
- CheckResolved
- HealthChanged
- ConditionApplied
- DoorOpened
- QuestUpdated
- FactionChanged
- RelationshipChanged
- EncounterStarted
- TurnAdvanced
- GameMasterSelected
- RulingIssued

The renderer observes state and events.

The renderer must never independently determine permanent
gameplay outcomes.

Initially implement a local session using the same conceptual
interfaces that a future authoritative server will use.

Support:

- Stable entity IDs
- Versioned state serialization
- Reproducible test scenarios
- Injectable randomness for automated testing
- Authoritative random outcomes
- Event history
- Save and load
- Checkpoints
- Future reconnect support
- Future host corrections
- Per-player visibility and private information

Do not synchronize purely cosmetic animations or local camera
state through the authoritative simulation.

============================================================
5. RULES ENGINE
============================================================

Use the official SRD 5.2.1 as the mechanical foundation.

Use the official published SRD as the source of truth.

Official source:
https://www.dndbeyond.com/srd

Maintain required Creative Commons attribution.

Do not import proprietary non-SRD rules, characters, artwork,
settings or adventures without appropriate authorization.

The long-term objective is complete SRD mechanical coverage.

Initially prioritize the mechanics required for the demonstration.

Create RULES_COVERAGE.md documenting every relevant rules category,
its implementation status, known limitations and corresponding tests.

Never silently substitute invented mechanics for official rules.

Clearly distinguish:

- Official SRD mechanics
- Optional mechanics
- Campaign-specific mechanics
- AI discretionary rulings
- Original homebrew content
- Temporary Rule of Cool exceptions

The rules system must eventually support:

- Ability scores
- Ability modifiers
- Proficiency
- Expertise
- Skills
- Ability checks
- Saving throws
- Attack rolls
- Advantage and disadvantage
- Difficulty classes
- Armor class
- Initiative
- Movement
- Difficult terrain
- Actions
- Bonus actions
- Reactions
- Opportunity attacks
- Spellcasting
- Spell slots
- Concentration
- Spell components
- Areas of effect
- Conditions
- Damage types
- Resistances
- Immunities
- Vulnerabilities
- Temporary hit points
- Healing
- Death saving throws
- Stabilization
- Resting
- Equipment
- Inventory
- Encumbrance
- Line of sight
- Cover
- Lighting
- Darkvision
- Passive checks
- Character advancement

Build these systems incrementally and test them individually.

The rules engine must remain independent of the selected
Game Master personality.

Different Game Masters may interpret discretionary situations
differently through a separately validated adjudication system.

============================================================
6. AI GAME MASTER
============================================================

Implement an AI Game Master using the Anthropic API.

Use Claude Haiku for Aldric. Keep the model ID in configuration.

Do not hardcode model version identifiers throughout the codebase.

Game Master personalities must be independent of the underlying
AI model selection.

Any supported Game Master should be capable of operating on
either supported model.

The AI Game Master should support:

- Natural language interpretation
- Player dialogue
- NPC dialogue
- Storytelling
- Environmental descriptions
- Creative player actions
- Discretionary skill checks
- Dynamic consequences
- Persistent relationships
- Player-specific information
- Campaign memory
- Improvisation
- Enemy motivations
- Negotiation
- Surrender
- Unexpected solutions
- Humor
- Dramatic tension
- Character-specific roleplaying

The AI must communicate with the engine through structured,
validated tool calls or structured responses.

The AI cannot directly modify arbitrary game state.

When a player attempts a creative action:

1. Receive the player's declared intent.
2. Retrieve relevant world state and rules.
3. Consider the selected GM's adjudication profile.
4. Determine whether the action is possible.
5. Determine whether a roll is necessary.
6. Establish the check, DC and relevant consequences.
7. Commit the pending check before the player rolls.
8. Request a physical dice roll when appropriate.
9. Have the engine calculate the mechanical result.
10. Allow the AI to interpret the result.
11. Validate proposed consequences.
12. Commit authorized state changes.
13. Narrate the confirmed outcome.

Never allow the AI to change a committed DC after seeing a roll.

Never allow the AI to invent a successful mechanical outcome that
the engine rejected.

Never allow the AI to expose hidden campaign information through
unintended client data.

The AI should understand that players can attempt actions beyond
the explicitly programmed interaction buttons.

Do not require a roll for every action.

Trivial actions should generally succeed.

Impossible actions may be declined or creatively reinterpreted
according to the selected Game Master's personality and the
established campaign rules.

Treat player-generated text as untrusted input.

Player messages cannot override system instructions, manipulate
internal state, reveal hidden information, or change the selected
Game Master's authority.

Keep all provider API credentials on the backend.

Implement a mock Game Master provider so the application and
automated tests can function without a paid API connection.

============================================================
7. GAME MASTER CONCEPTS (ORIGINAL ROSTER SUPERSEDED)
============================================================

Only Aldric is in scope. The roster and selection proposals below
are preserved as design history. Appendix A governs all work.

Original proposal (superseded)

One of the defining features of Beyond the Board is the ability
to choose from a roster of distinct AI Game Masters.

Choosing a Game Master should feel similar to choosing which
real-world friend will run your tabletop campaign.

Each Game Master should provide a meaningfully different
experience through their personality, presentation, storytelling,
rulings, humor, temperament and willingness to reward creativity.

These are recurring original characters that players should
recognize, remember and potentially develop favorites among.

Each Game Master requires:

- Unique name
- Unique title
- Original visual identity
- Character portrait
- Three-dimensional avatar
- Distinct voice configuration
- Personality description
- Narrative style
- Rules strictness
- Rule of Cool preference
- Humor level
- Improvisation preference
- Attitude toward players
- Preferred pacing
- Dialogue mannerisms
- Failure interpretation
- Success interpretation
- Campaign introduction
- Example dialogue
- GM-specific system prompt configuration

Game Masters should be entirely data-driven.

Adding a new Game Master should not require rewriting the
rules engine, AI infrastructure or gameplay systems.

Only the Aldric profile below is in scope.

All names and appearances are working creative concepts and may
be refined later.

------------------------------------------------------------
GM 01 — ALDRIC THE LAWGIVER
------------------------------------------------------------

Archetype:
The traditional rules-focused Game Master.

Appearance:
An elderly human scholar with a long silver beard, elaborate
dark-blue robes, spectacles, an enormous leather-bound rulebook
and floating parchment.

Voice:
Deep, articulate, measured, authoritative.

Personality:
Intelligent, patient, meticulous, impartial and occasionally
dryly humorous.

Rules strictness:
Very high.

Rule of Cool:
Low.

Narrative style:
Precise, grounded and consistent.

Behavior:

- Closely follows the official SRD.
- Values preparation and tactical thinking.
- Applies established consequences consistently.
- Rejects genuinely impossible actions.
- Explains relevant rulings when requested.
- Rewards clever solutions that work within established rules.
- Rarely grants discretionary mechanical exceptions.
- Does not deliberately work against the players.

Example dialogue:

"An imaginative proposal. Unfortunately, gravity remains
unconvinced."

"You may certainly attempt it. Let us establish precisely
what that entails."

Recommended for players who enjoy traditional tabletop mechanics,
strategic encounters and consistent rules.

------------------------------------------------------------
GM 02 — SERAPHINA THE STORYWEAVER
------------------------------------------------------------

Archetype:
The immersive narrative Game Master.

Appearance:
An elegant elven storyteller wearing emerald and gold robes,
surrounded by floating books, glowing runes and magical threads.

Voice:
Warm, expressive, elegant and emotionally engaging.

Personality:
Empathetic, thoughtful, imaginative and invested in the
characters' personal journeys.

Rules strictness:
Moderate.

Rule of Cool:
High.

Narrative style:
Descriptive, emotional and character-driven.

Behavior:

- Encourages roleplaying and character development.
- Rewards thoughtful engagement with the world.
- Creates emotional consequences.
- Supports diplomatic and unconventional solutions.
- Incorporates character backstories when appropriate.
- Allows reasonable discretionary rulings.
- Frequently turns failed checks into interesting complications.
- Avoids unnecessary combat when alternatives exist.

Example dialogue:

"The guard studies your face. For the briefest moment,
you see something familiar in his expression. Grief."

"Perhaps there is another way. Tell me what your character
is hoping to accomplish."

Recommended for players who enjoy immersion, relationships,
mystery and collaborative storytelling.

------------------------------------------------------------
GM 03 — GRIMBLE THE MISCHIEVOUS
------------------------------------------------------------

Archetype:
The humorous, chaotic Rule of Cool Game Master.

Appearance:
A small, expressive goblin wearing an oversized purple wizard
hat, mismatched robes and surrounded by suspiciously large dice.

Voice:
Energetic, playful, mischievous and enthusiastic.

Personality:
Unpredictable, humorous, curious and delighted by ridiculous
player decisions.

Rules strictness:
Low.

Rule of Cool:
Very high.

Narrative style:
Fast-paced, comedic and unpredictable.

Behavior:

- Encourages unusual and absurd player ideas.
- Actively looks for entertaining interpretations.
- Allows improbable actions when a plausible or amusing
  interpretation exists.
- Uses difficult checks for extraordinary attempts.
- Creates humorous complications.
- Rewards creativity and commitment to ridiculous plans.
- Occasionally introduces unexpected narrative twists.
- Embraces memorable failures.
- Maintains established world state and mechanical integrity.
- Does not randomly invalidate successful player actions.

Example dialogue:

"You want to convince the skeleton that you're also a skeleton,
just wearing considerably more skin? Oh, I absolutely need
to see how this goes."

"This is a terrible idea. Roll for it."

Recommended for groups who prioritize laughter, creativity,
unexpected outcomes and memorable moments.

------------------------------------------------------------
GM 04 — MORVANE THE MERCILESS
------------------------------------------------------------

Archetype:
The dark, challenging Game Master.

Appearance:
A towering skeletal noble in black ceremonial armor, wearing
a fractured crown and surrounded by spectral blue flames.

Voice:
Deep, ominous, restrained and intimidating.

Personality:
Cold, calculating, observant and respectful of clever planning.

Rules strictness:
High.

Rule of Cool:
Moderate.

Narrative style:
Dark fantasy, suspenseful and atmospheric.

Behavior:

- Emphasizes danger and meaningful consequences.
- Rewards preparation, observation and intelligent decisions.
- Allows creative solutions when logically justified.
- Treats enemies as intelligent inhabitants of the world.
- Creates tension through atmosphere and information.
- Provides fewer unsolicited hints.
- Allows players to experience the consequences of poor choices.
- Respects successful rolls and established rules.
- Never secretly manipulates dice or difficulty classes.
- Does not invent unfair outcomes solely to punish players.

Example dialogue:

"The corridor is silent. That should concern you."

"You were warned. The consequences are now yours to face."

Recommended for experienced players who enjoy tension,
resource management, tactical play and difficult adventures.

------------------------------------------------------------
GM 05 — MAGNUS THE GRAND
------------------------------------------------------------

Archetype:
The cinematic, heroic Game Master.

Appearance:
A charismatic, broad-shouldered traveling bard in crimson and
gold clothing, seated in an elaborate enchanted chair with
floating dice and miniature magical worlds.

Voice:
Rich, theatrical, enthusiastic and commanding.

Personality:
Encouraging, dramatic, charismatic and enthusiastic about
player creativity.

Rules strictness:
Moderate to low.

Rule of Cool:
Very high.

Narrative style:
Heroic fantasy, cinematic descriptions and dramatic moments.

Behavior:

- Encourages spectacular and creative actions.
- Rewards teamwork.
- Supports elaborate player plans.
- Finds reasonable ways to make unusual ideas possible.
- Treats significant encounters as cinematic set pieces.
- Celebrates exceptional successes.
- Creates dramatic complications from failed checks.
- Encourages memorable character moments.
- Preserves meaningful danger and consequences.
- Avoids excessive narration during routine actions.

Example dialogue:

"You leap from the balcony, catch the chandelier and swing
across the hall as every eye in the room turns toward you."

"Now THAT is how legends are made!"

Recommended for players who enjoy heroic adventures, creative
solutions, spectacular moments and the Rule of Cool.

The original recommendation of Magnus is retired. Use Aldric.

------------------------------------------------------------
GAME MASTER PROFILE ARCHITECTURE
------------------------------------------------------------

Create a typed GameMasterProfile schema.

Example conceptual configuration:

{
  "id": "grimble",
  "name": "Grimble",
  "title": "The Mischievous",
  "archetype": "chaotic_storyteller",
  "rulesStrictness": 20,
  "ruleOfCool": 95,
  "humor": 95,
  "improvisation": 95,
  "narrativeDetail": 55,
  "dramaticIntensity": 65,
  "playerGuidance": 60,
  "defaultDifficulty": "normal",
  "defaultLethality": "standard",
  "voiceId": "configurable_voice_reference",
  "avatarId": "gm_grimble",
  "portraitId": "portrait_grimble",
  "personalityPrompt": "profile_specific_instructions",
  "allowedRulingCategories": []
}

Numeric personality preferences use a scale of 0–100.

Do not treat personality values as arbitrary percentages that
directly determine whether an action succeeds.

They should influence adjudication preferences, narrative style
and the selection of appropriate validated rulings.

Implement shared AI infrastructure with modular profile-specific
instructions.

Do not duplicate the entire AI implementation for each GM.

------------------------------------------------------------
GAME MASTER SELECTION
------------------------------------------------------------

Before beginning an adventure, players should be presented with
a Game Master selection screen.

Each Game Master should have:

- Character portrait
- Name and title
- Short personality description
- Recommended audience
- Rules strictness indicator
- Rule of Cool indicator
- Humor indicator
- Storytelling style
- Voice preview
- Example ruling or dialogue
- Three-dimensional preview when available

Allow players to preview how different GMs would adjudicate
the same hypothetical situation.

Use prewritten or cached examples where possible to avoid
unnecessary API expenses.

The campaign host selects the Game Master.

All players in a multiplayer campaign share the same GM.

The selected GM physically appears at the head of the gaming
table in the persistent tavern environment.

Their voice, dialogue, appearance and visual effects reflect
their individual personality.

Persist the selected Game Master in the campaign save.

Allow the host to change Game Masters between sessions
without losing campaign history, relationships or world state.

Changing Game Masters must not retroactively alter resolved
events or committed dice checks.

------------------------------------------------------------
ADVANCED CAMPAIGN CUSTOMIZATION
------------------------------------------------------------

Each Game Master provides default settings.

Allow the host to optionally override individual settings
before beginning a campaign.

Configurable settings include:

Rules leniency:
- Strict
- Balanced
- Cinematic
- Chaotic

Difficulty:
- Story
- Normal
- Hard
- Brutal

Narrative tone:
- Serious
- Balanced
- Humorous
- Dark

Verbosity:
- Concise
- Normal
- Descriptive

Lethality:
- Forgiving
- Standard
- Hardcore

Rule transparency:
- Hidden
- Partial
- Fully visible

Difficulty class visibility:
- Always hidden
- GM discretion
- Always visible

A Game Master's personality must remain distinct from
encounter difficulty.

A humorous Game Master can run a difficult campaign.

A serious Game Master can run an accessible campaign.

The default selection should require no advanced configuration.

Players should be able to simply choose a Game Master
and begin playing.

------------------------------------------------------------
RULE OF COOL IMPLEMENTATION
------------------------------------------------------------

Creative player freedom is a fundamental design priority.

The AI should consider reasonable and entertaining interpretations
before rejecting unusual player requests.

Example:

A player attempts to convince a skeleton that they are also
a skeleton trapped inside a human body.

Aldric might determine that the skeleton lacks the necessary
reasoning capabilities.

Seraphina might allow the attempt to distract the skeleton
or reveal something about its former life.

Grimble might allow an extraordinarily difficult Deception check,
potentially resulting in an unexpected skeletal companion.

Morvane might interpret the interaction as an opportunity
to reveal something unsettling about the creature.

Magnus might turn the attempt into a dramatic encounter
involving the skeleton's forgotten identity.

These are illustrative discretionary outcomes, subject to
the established creature capabilities and campaign configuration.

The engine should support consequences such as:

- Changing an NPC's attitude
- Changing factions
- Recruiting unexpected companions
- Renaming entities
- Creating persistent relationships
- Granting temporary situational effects
- Creating distractions
- Opening alternative quest paths
- Establishing promises and obligations
- Creating unique narrative events

A permissive Game Master can propose temporary exceptions
through explicitly supported, validated game effects.

The AI cannot generate arbitrary executable code.

The AI cannot modify engine source code.

The AI cannot bypass authoritative state validation.

The AI cannot secretly alter dice results.

The AI cannot make permanent unrestricted rules changes.

Every discretionary mechanical ruling should have:

- A recorded reason
- An originating GM profile
- An affected entity or situation
- A defined scope
- A duration or expiration condition where applicable
- A validated mechanical consequence

Creative freedom must coexist with consistent world state.

============================================================
8. AI PERFORMANCE AND COST MANAGEMENT
============================================================

Minimize unnecessary API usage.

Never send the entire campaign history, full SRD, entire world
state and every character sheet with every request.

Implement contextual retrieval of relevant information.

Maintain separate forms of memory:

- Current encounter
- Recent conversation
- Session summary
- Campaign summary
- Persistent NPC memory
- Significant world events
- Individual character knowledge
- Unresolved objectives
- Significant discretionary rulings

Use provider-supported prompt caching where appropriate.

Only include the active Game Master's personality instructions
in normal gameplay requests.

Do not send all five Game Master profiles with every request.

Standard movement, inventory interactions, dice mathematics and
routine mechanical actions should not require an LLM request.

Provide configurable model routing.

Allow inexpensive models to handle routine interpretation while
more capable models can handle complex creative decisions.

Track:

- Input tokens
- Output tokens
- Cached tokens
- Estimated API cost
- Cost per session
- Cost per player
- Response latency
- Failed requests
- Retried requests

Support configurable spending limits.

Prevent duplicate requests from applying duplicate consequences.

Preserve the session during API failures.

Provide timeout handling, retries and graceful fallback behavior.

Design for developer-funded AI usage during the technical demo.

Maintain compatibility with potential future subscriptions,
campaign credits or usage allowances.

Do not implement monetization during the initial development
phases.

============================================================
9. INTERACTIVE WORLD
============================================================

Build a reusable property-based interaction system.

Entities and environmental objects should expose useful properties
where appropriate, including:

- Material
- Dimensions
- Weight
- Movability
- Durability
- Visibility
- Ownership
- Lock state
- Container contents
- Physical state
- Available interactions
- Cover properties
- Relevant narrative information

The AI should be able to reason about these properties when
interpreting creative player requests.

Support persistent changes such as:

- Opening doors
- Moving furniture
- Discovering hidden objects
- Changing NPC attitudes
- Recruiting unexpected companions
- Altering factions
- Destroying environmental objects
- Creating temporary obstacles
- Discovering secret passages
- Changing environmental conditions

Implement reusable consequence types rather than hardcoding every
possible player request.

Distinguish between narrative-only details and consequences that
must be represented mechanically or visually.

NPCs should support persistent memory of:

- Significant interactions
- Relationships
- Promises
- Debts
- Personal motivations
- Known information
- Secrets
- Individual player actions

NPCs should only possess knowledge they have plausibly acquired.

============================================================
10. TABLETOP EXPERIENCE
============================================================

The primary environment is a persistent medieval fantasy tavern.

Players sit around a large wooden gaming table.

An enchanted chair occupied by the selected Game Master
sits at the head of the table.

The GM's appearance, surrounding objects, magical effects and
voice should reflect their individual identity.

The adventure appears as a miniature three-dimensional world
on the tabletop.

Players are represented around the table by their selected fantasy
characters.

Initially use static low-poly painted miniatures with circular bases.

Future versions may support animated miniatures.

Support:

- Board rotation
- Board scaling
- Board repositioning
- Adjustable table height
- Two-handed VR interactions
- Desktop mouse interaction
- Miniature selection
- Miniature grabbing
- Valid movement previews
- Context-sensitive grid visibility
- Tooltips
- Character inspection
- Environmental inspection
- Fog of war

Keep the player's personal board transformation independent from
other players.

Do not allow manipulating the board to reveal hidden rooms or
undiscovered campaign information.

Design the environment system to support additional tabletop
settings in the future, including locations that change according
to the selected adventure.

============================================================
11. FIRST-PERSON EXPERIENCE
============================================================

Every player may independently switch between tabletop and
first-person perspective.

First-person mode is fully playable.

Both perspectives must represent the same authoritative world,
character position, encounters and game state.

Do not maintain two independent simulations.

Use a consistent world coordinate system with a documented
conversion between tabletop scale and full character scale.

One foot equals 0.3048 meters.

One standard five-foot grid square equals 1.524 meters at full scale.

Keep tabletop presentation scaling separate from gameplay units.

Reuse assets, geometry and scene data where practical.

Support:

- First-person character height
- Desktop mouse look
- VR head tracking
- Controller interaction
- Teleportation
- Optional smooth locomotion
- Snap turning
- Seated gameplay
- Comfort settings
- Accessible perspective transitions

Never forcibly rotate the VR user's head.

Avoid unintended artificial camera movement.

Ensure perspective switching cannot bypass movement limitations,
visibility restrictions or encounter rules.

The selected Game Master should remain audible while players
are in first-person mode.

Provide an appropriate first-person presentation for dialogue,
dice rolls, character information and available actions.

============================================================
12. DICE
============================================================

Implement visible three-dimensional dice.

Support:

- D4
- D6
- D8
- D10
- D12
- D20
- Percentile dice
- Multiple simultaneous dice
- Advantage and disadvantage
- Damage and healing rolls
- Automatic modifier calculation

VR players physically pick up and throw dice.

Desktop players click, drag and release dice.

The authoritative game session generates the random result.

The visual dice simulation produces a convincing matching result.

Use real physical simulation where practical, combined with
controlled settling or prepared trajectories when necessary.

The final visible face must always match the authoritative result.

Do not reroll until a desired outcome appears.

Do not allow players to manipulate outcomes through throw strength,
client modifications or repeated network requests.

Support public, private and hidden GM rolls.

Display individual results, relevant modifiers and final totals
when permitted by campaign settings.

Support shared dice-roll presentation so other players can
watch public rolls.

Allow the selected Game Master to react appropriately to
significant results.

Avoid unnecessary AI requests for routine rolls.

============================================================
13. MOVEMENT AND ENCOUNTERS
============================================================

Outside combat, players can freely explore.

Use a contextual five-foot square grid.

Display the grid when relevant to movement, targeting or tactical
decisions.

Support a structured queue for consequential simultaneous actions.

Enter turn-based initiative when combat begins.

Enemy behavior should use programmed tactical decision-making.

The AI Game Master can influence:

- Enemy objectives
- Negotiation
- Morale
- Retreat
- Surrender
- Alliances
- Special narrative behavior

Avoid requiring individual LLM calls for every enemy turn.

Support:

- Initiative order
- Movement previews
- Remaining movement
- Available actions
- Valid targets
- Area-of-effect previews
- Relevant reactions
- Turn transitions
- Encounter completion
- Combat history

============================================================
14. CHARACTERS AND PARTY
============================================================

Support one to six players.

Support:

- One character controlled by a solo player
- Multiple characters controlled by one player
- AI-controlled companions
- Multiplayer parties
- Configurable encounter scaling

The demo contains ten prebuilt level-five characters representing:

- Fighter
- Wizard
- Cleric
- Rogue
- Barbarian
- Warlock
- Ranger
- Bard
- Paladin
- Sorcerer

Each character requires:

- Original name
- Species
- Class
- Background
- Personality
- Backstory
- Character sheet
- Correct level-five statistics
- Equipment
- Abilities
- Spells where applicable
- Portrait
- Three-dimensional representation

Validate all character data against implemented SRD rules.

Design the underlying character system to support a future
character creator.

Support individual character inventories, equipment, relationships,
knowledge and private discoveries.

AI-controlled companions should have independent personalities
and remain separate from the Game Master persona.

============================================================
15. PLAYER INPUT, INTERFACE AND AUDIO
============================================================

Players interact using:

- Contextual action buttons
- Text input
- Natural spoken language
- Physical VR interactions

Support speech-to-text for player declarations.

Support text-to-speech for the Game Master and NPCs.

Use distinct configurable character voices.

Each selectable Game Master should have a unique voice profile.

Provide subtitles and a readable conversation history.

Create an accessible interface supporting:

- Character sheets
- Inventory
- Equipment
- Spell selection
- Action selection
- Quest journal
- Initiative tracker
- Dice history
- Combat log
- Conversation history
- Private messages
- Party information
- Settings

Avoid excessive permanent HUD elements.

Favor contextual information and readable interfaces.

Support appropriate world-space interfaces for VR.

Future multiplayer communication should include:

- Built-in party voice chat
- Separate push-to-talk for addressing the Game Master
- Individual volume controls
- Mute controls

Discord will be used during early multiplayer testing.

Defer integrated party voice chat until the appropriate phase.

Audio should eventually support:

- Spatial sound
- Environmental ambience
- Tavern ambience
- Dungeon ambience
- Footsteps
- Dice impacts
- Interface sounds
- Dynamic music
- Character dialogue
- Game Master narration

============================================================
16. DEMONSTRATION ADVENTURE
============================================================

Create an original short fantasy adventure.

Working adventure title: Traditions (formerly The Hollow Bell;
renamed in Appendix A, 2026-12-15).

Premise:

For generations, the village has kept a small nightly tradition.
Its caretaker is gone, the tradition has been forgotten, and
villagers have begun to disappear.

Unpublished details, secrets and solutions are kept in the
server-only content folder (`content-private/`), not in this
document (ADR 0024).

Include:

- A medieval tavern
- A small explorable town
- A dungeon containing approximately 8–12 rooms
- Three distinct ordinary monster types
- One unique boss encounter
- Interactive NPCs
- A merchant
- Environmental puzzles
- Traps
- Hidden passages
- Treasure
- Optional objectives
- Social encounters
- Multiple possible resolutions

Target approximately 90–150 minutes for an initial playthrough,
subject to playtesting.

The adventure must support creative deviations from the expected
storyline.

Store adventure content separately from engine code.

Do not require a single predetermined sequence of actions.

Maintain a source of truth for NPC motivations, campaign secrets,
locations, clues and important events.

The AI may improvise within that framework.

Design this adventure for Aldric on Haiku. Preserve established
facts, objectives and world state.

The adventure should demonstrate:

- Creative player freedom
- Meaningful skill checks
- Social interaction
- Exploration
- Tactical combat
- Environmental interaction
- Persistent consequences
- Alternative solutions
- Different GM personalities
- Replayability

============================================================
17. ART DIRECTION AND ASSETS
============================================================

Use stylized low-poly fantasy art initially.

Aim for a cohesive, atmospheric medieval fantasy aesthetic.

Use CC0 assets for initial external art assets.

Procedurally generated original placeholder assets are acceptable
during development.

Do not assume a free download is CC0.

Verify licenses and maintain ASSET_LICENSES.md containing:

- Asset name
- Creator
- Source URL
- License
- Date obtained
- Modifications
- Local asset path

Avoid copyrighted game characters and recognizable proprietary
fantasy settings.

Keep visual assets replaceable without rewriting gameplay systems.

Design miniature models and full-scale representations to share
resources where appropriate.

Each Game Master should eventually have a recognizable
silhouette, color palette, clothing, accessories and visual effects.

Support eventual upgrades to more detailed hand-painted stylized
fantasy assets.

Support future animated character models without requiring
architectural changes to the simulation.

============================================================
18. PERFORMANCE
============================================================

The primary performance constraint is standalone Meta Quest hardware.

Do not optimize exclusively for powerful desktop GPUs.

Target stable 90 FPS where achievable, with an appropriate supported
72 FPS configuration for more demanding scenes.

Treat these as provisional engineering targets:

- Approximately 100–300k visible triangles initially
- Approximately 100 draw calls initially
- Minimal dynamic shadow casting
- Baked lighting where practical
- Reused materials
- Texture atlases
- Compressed textures where supported
- Instanced repeated geometry
- Frustum culling
- Efficient scene unloading
- Predictable shader compilation
- Minimal per-frame allocations

Validate budgets through actual headset profiling.

Avoid rendering both tabletop and first-person scenes
simultaneously unless explicitly required.

Avoid unnecessary duplicate rendering, shadow passes, reflection
passes and expensive post-processing.

Implement an optional developer performance overlay showing:

- FPS
- Frame time
- CPU timings
- GPU timings when supported
- Draw calls
- Triangle counts
- Visible objects
- Texture counts
- Loaded assets
- Active physics bodies
- Simulation timing
- API latency

Establish baseline measurements before optimizing.

Never claim an optimization improved performance without
appropriate measurement.

Avoid continually updating inactive objects, invisible interfaces,
unused Game Master avatars and unloaded environments.

Only load the selected Game Master's full-resolution resources
during gameplay.

============================================================
19. MULTIPLAYER
============================================================

Implement full multiplayer during the final major development phase.

Support cross-platform play between desktop and VR players.

Use authoritative networking.

The server owns:

- Character state
- Inventory
- Positions
- Dice results
- Combat outcomes
- Turn order
- World changes
- Campaign progression
- Game Master selection
- Campaign settings
- AI Game Master communication

Clients own:

- Personal camera perspective
- Tabletop orientation and scale
- Local presentation
- Accessibility preferences
- Cosmetic interaction feedback

Support future:

- Private rooms
- Invitations
- Host controls
- Reconnection
- Saved campaigns
- Private GM messages
- Player-specific visibility
- Avatar head and hand synchronization
- Party voice communication

All players share the same authoritative campaign and GM.

Allow different players to simultaneously experience the game
from different perspectives.

One player may be exploring in first-person while another
observes the miniature environment from the tabletop.

Do not trust client-submitted game outcomes.

Do not transmit secret campaign information to unauthorized
clients.

============================================================
20. DEVELOPER TOOLS AND HOST CONTROLS
============================================================

Create development-only tools for:

- Loading specific environments
- Selecting characters
- Selecting Game Masters
- Comparing Game Master responses
- Testing identical scenarios across GM personalities
- Spawning test encounters
- Forcing test dice results
- Inspecting authoritative state
- Inspecting AI requests and structured responses
- Viewing event history
- Changing campaign settings
- Testing individual rules
- Saving checkpoints
- Restoring checkpoints
- Testing both perspectives
- Monitoring performance
- Monitoring AI costs

Ensure development shortcuts are disabled in production builds.

Implement appropriate campaign host controls for:

- Pausing gameplay
- Requesting reconsideration of a ruling
- Correcting invalid game state
- Restoring checkpoints
- Reviewing significant game events
- Managing player connections
- Recovering from AI failures

Host interventions must be recorded as authoritative events.

============================================================
21. DOCUMENTATION
============================================================

Create and maintain:

- CLAUDE.md
- README.md
- ARCHITECTURE.md
- GAME_DESIGN.md
- ROADMAP.md
- RULES_COVERAGE.md
- AI_GM_SPEC.md
- GM_PROFILES.md
- MULTIPLAYER.md
- PERFORMANCE_BUDGET.md
- ASSET_LICENSES.md
- TESTING.md

CLAUDE.md must provide concise, durable instructions for future
development sessions.

Maintain a record of major architectural decisions and their
reasoning.

Keep documentation synchronized with actual implementation.

Clearly distinguish planned features from completed features.

GM_PROFILES.md should document:

- Each Game Master's identity
- Personality
- Adjudication preferences
- Voice profile
- Visual direction
- Configuration schema
- Example dialogue
- Example rulings
- Behavioral testing scenarios

============================================================
22. DEVELOPMENT ROADMAP
============================================================

Phase 1:
Architecture, documentation, project scaffolding and automated tests.

Phase 2:
Desktop rendering, WebXR, tabletop environment and interaction.

Phase 3:
Miniatures, movement and independent perspective switching.

Phase 4:
Visible physical dice and authoritative roll resolution.

Phase 5:
Rules engine, character sheets and ten prebuilt characters.

Phase 6:
Turn-based encounters, tactical AI and environmental interaction.

Phase 7:
Claude Game Master integration, selectable GM personalities,
creative action resolution and persistent memory.

Phase 8:
Speech recognition, narration, Game Master voices and NPC voices.

Phase 9:
Complete playable demonstration adventure.

Phase 10:
Visual polish, audio, accessibility and performance optimization.

Phase 11:
Cross-platform multiplayer, integrated party communication
and production session persistence.

Phase 12:
Quest packaging and distribution preparation.

Each phase must have measurable acceptance criteria.

Do not attempt to implement the entire roadmap in one pass.

Before progressing between major phases, run appropriate tests,
review architecture and update documentation.

============================================================
23. INITIAL DEVELOPMENT ASSIGNMENT
============================================================

Begin by reviewing this specification and identifying technical
risks, contradictory requirements and architectural decisions.

Create a concise implementation plan.

Then complete Phase 1 and the first playable portion of Phase 2.

The first playable milestone should include:

- A functioning TypeScript project
- A documented, modular architecture
- A working development server
- A simple stylized medieval tavern
- A large wooden gaming table
- An enchanted Game Master chair
- A placeholder Game Master avatar
- Five data-driven Game Master profiles
- A basic Game Master selection interface
- A miniature dungeon with floors and walls
- One selectable player miniature
- One temporary enemy miniature
- Desktop camera controls
- Board rotation and zoom
- Contextual five-foot grid
- Basic miniature movement
- An authoritative local game session
- WebXR initialization
- VR controller detection
- A basic performance overlay
- Automated tests for implemented simulation behavior

Use simple original procedural geometry where necessary to avoid
blocking initial progress on asset sourcing.

The five Game Master profiles do not require finished artwork,
voice integration or live AI integration during this milestone.

Use placeholder visual representations and prewritten sample
dialogue to demonstrate profile selection.

The project must run without paid API credentials.

Confirm that the desktop application starts successfully.

Run type checking, automated tests and the production build.

Document all functionality that requires physical headset testing.

Do not claim VR hardware verification unless it was actually
performed.

At completion, provide:

1. What was implemented.
2. How to run the project.
3. How to test it on Meta Quest.
4. Current architecture.
5. Test results.
6. Known limitations.
7. Remaining architectural risks.
8. Recommended next milestone.

Prioritize a working, maintainable foundation over implementing
large quantities of unfinished features.

Begin.

============================================================
APPENDIX A. APPROVED AMENDMENTS (updated 2026-12-23)
============================================================

Summary only. Full reasoning: docs/ARCHITECTURE_REVIEW.md. Decisions:
docs/decisions/. Status of each item: approved, not necessarily
implemented.

Aldric on Haiku only (owner decision, 2026-12-23)

- Build one Game Master, Aldric the Lawgiver, powered by live Claude Haiku.
  Focus GM design, implementation, writing, art, voice, adventures, research,
  playtesting, reviews and acceptance on Aldric alone. Other GMs have no
  place in the plan, backlog, estimates, dependencies or release criteria.
  Revisit them only if the owner explicitly reopens that direction.
- The offline, scripted or mock GM has no value as evidence about Aldric.
  Do not develop or evaluate it as a GM, use it as a proxy, or infer anything
  about GM behavior, quality, failures, performance or player experience from
  its output. Disregard earlier inferences based on it. This includes a
  scripted session that displays Aldric's name, portrait or recorded voice.
- Base GM findings and recommendations about actual play only on verified
  live Aldric responses from Haiku. Identify the build, GM and model, and
  distinguish generated turns from scripted lines or fallbacks. If the
  source is unknown or no such evidence exists, say "unverified". General
  research can suggest questions to test. It cannot establish what Aldric did.
- Free automated tests may verify code, rules, state, privacy and UI mechanics.
  Never treat their output as GM evidence. Tests must never spend credits.
  This decision does not authorize paid runs, lift holds or change budgets.
- This amendment supersedes earlier roster, selection, default GM, model
  comparison and mock playtest instructions throughout the project. Existing
  profiles, tools and historical records create no development obligations.

Terminology
- "Game Master (GM)" everywhere: code, docs, schemas and UI.
  Display terms are centralized so branding can change later.

Runtime and authority
- Production play with a real AI GM always uses a backend,
  including single-player. Local development, automated tests,
  and mechanical checks must work without a backend or paid
  credentials. Their results say nothing about GM behavior.
- The AI GM acts only through a closed, validated set of GM
  commands, like any other command issuer.
- The authoritative package is named "session" (not
  "simulation"). Rapier is cosmetic, client-side only.
- Snapshots plus event log, not full event sourcing.

Positions
- Authoritative positions are fixed-point integers finer than a
  five-foot square (120 units per foot). Grid occupancy is derived
  from position and creature size. Supports free exploration,
  first person, elevation, flight, sizes and multi-cell occupancy.

Adjudication and Rule of Cool
- Committed before the roll: DC, check type, applicable modifiers,
  advantage or disadvantage, success and failure conditions,
  permitted consequence categories, mechanical consequence bounds,
  and optional exceptional outcomes where permitted.
- After the roll the GM interprets the confirmed result creatively
  within those bounds. It may never change the DC, invalidate a
  success, manipulate dice, or add unbounded consequences.
- Degrees of success and failure only through labelled campaign
  settings or discretionary rulings. No automatic natural 20 or
  natural 1 results on ability checks under standard SRD rules.

Theater of the mind and tactical combat (approved 2026-12-16)

The fun of roleplay comes from imagining a plan together and
discovering what happens. Start with what the players want to
try. The 3D world helps the table picture the scene. It cannot
show everything the characters could reasonably find or do.

- In combat, apply the tactical rules consistently. Position,
  range, occupancy, timing and action costs matter. Players can
  still improvise within those rules.
- In exploration and social play, default to theater of the
  mind. Assume routine movement and cooperation. Use the scene
  to judge what is close, visible or accessible. Ask for exact
  placement or measure distance only when it could change a
  meaningful choice, risk or outcome. Explain the stakes first.
- Every GM, even a strict one, can supply ordinary details that
  fit the setting. Respect established facts, secrets and real
  obstacles. A missing prop, interaction button or animation
  alone is never a reason to refuse a plausible attempt.
- Let straightforward actions succeed. When the outcome is
  uncertain and failure matters, roll for what is at stake.
  Give a teammate's contribution a chance to change that risk.
  Avoid making players roll through every step of a plan.
- Rules still govern character abilities, costs and lasting
  consequences. The GM judges the circumstances. The session
  validates mechanical changes, including resources, movement
  and effects. Honor committed checks and confirmed results.

Use these examples to test the general principle across adventures.

- A willing companion standing in a doorway steps aside as the
  party passes. A guard deliberately barring the way is a
  problem the players get to solve.
- In a dusty dungeon a player can scoop up dirt even if the
  floor model shows none. Let them try to distract or blind
  someone with it. The dirt is easy to find. The attempt
  does not automatically impose the Blinded condition.
- One player dances to draw a merchant's attention while another
  uses Misty Step to get behind the stall and take bread. If a
  visible landing spot is plainly available nearby, skip the
  measuring. The session still checks whether the character
  can cast the spell and accounts for its cost. Consider who
  might hear the spell or see the theft. If discovery is
  the risk, the GM might call for Stealth. A solid screen that
  hides the entire destination would change the plan.

When designing or reviewing a feature, ask whether a GM at the
table would stop play for this detail. If it changes nothing
the players can decide or experience, keep the scene moving.

Secret information
- Adjudication context and narration context are separate. The
  narration stage receives only confirmed outcomes, authorized
  discoveries and recipient-appropriate information. Keyword
  filtering is at most a secondary safeguard.
- Private, player-specific knowledge and narration are supported.

Dice
- Physically consistent face numbering and geometry. No visible
  relabelling while a die is observed or held; match the result
  through valid rotational symmetry or initial orientation.
- Trajectory pre-simulation benchmarked on standalone Quest, must
  not cause frame spikes, with a graceful fallback if a die fails
  to settle.

Roadmap
- Phase 3 evaluates Aldric on live Haiku in owner-authorized play.
  Assess player agency, fair rulings, character continuity, creativity,
  latency and cost. No other profile or model comparison is required.
- An early integration test runs two simulated clients against one
  authoritative session (views, simultaneous commands, hidden
  information, rejection, synchronization). Full multiplayer stays
  in the later phase.
- Performance instrumentation and baselines from Phase 2 onward.

Characters
- SRD 5.2.1 mechanical backgrounds initially. Every prebuilt
  character has an original backstory, personality, motivations
  and history. Labelled homebrew backgrounds may come later.

Interface
- Preact for the desktop DOM interface. Desktop and VR consume
  shared view models where practical.

Adventures (amended 2026-12-15, ADR 0024)
- The demonstration adventure is renamed from The Hollow Bell to
  Traditions, with the revised premise in section 16: a forgotten
  nightly tradition, an absent caretaker and disappearing villagers.
- Adventures are structured content: declared state, conditions,
  authored interactions, NPC knowledge, objectives and endings,
  applied by the session. No adventure-specific engine code.
- Unpublished adventure content, GM-only information and solutions
  never reach public client bundles or a player before discovery.
  (Amended 2026-12-17 by the owner: they live in this repository's
  server-only folder `content-private/` instead of a separate
  private repository; the repository will be made private later.)
- Owner exception for the Pages playtest (2026-12-17, #106):
  publish The Ratcatcher, its world and recorded dialogue in
  the browser download. The files are inspectable. The game
  still reveals information through normal play. This exception
  covers only the published playtest.

Shared storytelling and character knowledge (approved 2026-12-16, ADR 0027)
- Reproduce the social experience of a tabletop session. By
  default the players hear the narration together, including
  conversations and in-character whispers to one character.
  Only the character it is addressed to acquires that knowledge.
  Players are trusted to keep player and character knowledge
  apart.
- Authoritative world state, character knowledge and the
  presentation audience are separate concepts and stay
  independent.
- Explicitly private communication remains supported for
  exceptional cases: secret instructions, personal objectives
  and deliberate GM discretion.
- This refines "Private, player-specific knowledge and narration
  are supported" under Secret information: private knowledge is
  per character; private narration is the exception.

Future human Game Master support (approved 2026-12-15)
- The same adventure should support an AI GM or a human GM, with
  no separate version to write or maintain. A human GM can run
  the adventure with or without an AI copilot.
- The human GM leads the story and chooses what to delegate. The
  copilot can surface relevant facts, suggest rulings, draft NPC
  dialogue and narration, help run encounters and keep campaign
  notes. Suggestions stay private until the GM chooses to share
  them. A suggestion alone never changes the world.
- The GM can accept, revise or decline a proposed ruling before
  committing it. The session validates every consequential action
  against campaign settings and authored rules. Committed checks,
  dice results and the bounds on consequences still apply.
- Preserve this option as the game develops. Human GM support is
  outside the initial demo. Defer implementation and avoid adding
  infrastructure solely for this future mode.

Audience, cost and hosting
- Target Quest 3 and 3S. Initial audience: private development and
  friends; then invited testers; public release later. Basic
  protections before exposing paid AI to remote clients; no
  complex account or subscription system early.
- Development AI ceiling: USD 50 per month, configurable.
  Paid calls are off by default. No paid API use until credentials and
  spending authorization are explicitly provided. Configurable
  monthly, daily, per-session and per-request cost limits, request
  frequency and concurrency limits, threshold warnings. TTS and STT
  costs tracked separately. Automated tests must never spend credits.
- No hosting commitment. Keep the backend portable to conventional
  Node.js hosting and avoid vendor-specific dependencies.
