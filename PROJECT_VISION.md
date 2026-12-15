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
physical dice interactions, selectable AI Dungeon Masters, and
independent tabletop and first-person perspectives.

The primary differentiating feature is the freedom for players to
attempt creative actions that have never been explicitly scripted
by a developer.

Each AI Dungeon Master has a distinct personality, storytelling
style, appearance, voice, temperament and interpretation of the rules.

The selected Dungeon Master interprets player intent, determines
when discretionary checks are appropriate, improvises narrative
outcomes, and responds to the evolving world.

The game engine maintains authoritative mechanical state.

The experience should capture the feeling of sitting around a real
table with friends, playing a tabletop RPG with a talented human
Dungeon Master.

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
- Anthropic Claude API for the Dungeon Master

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
  dungeon-masters/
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
- Separate Dungeon Master personalities from AI infrastructure.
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
- SelectDungeonMaster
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
- DungeonMasterSelected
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
Dungeon Master personality.

Different Dungeon Masters may interpret discretionary situations
differently through a separately validated adjudication system.

============================================================
6. AI DUNGEON MASTER
============================================================

Implement an AI Dungeon Master using the Anthropic API.

Support configurable Claude Haiku and Claude Sonnet models.

Do not hardcode model version identifiers throughout the codebase.

Dungeon Master personalities must be independent of the underlying
AI model selection.

Any supported Dungeon Master should be capable of operating on
either supported model.

The AI Dungeon Master should support:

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
3. Consider the selected DM's adjudication profile.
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
according to the selected Dungeon Master's personality and the
established campaign rules.

Treat player-generated text as untrusted input.

Player messages cannot override system instructions, manipulate
internal state, reveal hidden information, or change the selected
Dungeon Master's authority.

Keep all provider API credentials on the backend.

Implement a mock Dungeon Master provider so the application and
automated tests can function without a paid API connection.

============================================================
7. SELECTABLE DUNGEON MASTERS
============================================================

One of the defining features of Beyond the Board is the ability
to choose from a roster of distinct AI Dungeon Masters.

Choosing a Dungeon Master should feel similar to choosing which
real-world friend will run your tabletop campaign.

Each Dungeon Master should provide a meaningfully different
experience through their personality, presentation, storytelling,
rulings, humor, temperament and willingness to reward creativity.

These are recurring original characters that players should
recognize, remember and potentially develop favorites among.

Each Dungeon Master requires:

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
- DM-specific system prompt configuration

Dungeon Masters should be entirely data-driven.

Adding a new Dungeon Master should not require rewriting the
rules engine, AI infrastructure or gameplay systems.

Implement the following five initial Dungeon Master profiles.

All names and appearances are working creative concepts and may
be refined later.

------------------------------------------------------------
DM 01 — ALDRIC THE LAWGIVER
------------------------------------------------------------

Archetype:
The traditional rules-focused Dungeon Master.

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
DM 02 — SERAPHINA THE STORYWEAVER
------------------------------------------------------------

Archetype:
The immersive narrative Dungeon Master.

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
DM 03 — GRIMBLE THE MISCHIEVOUS
------------------------------------------------------------

Archetype:
The humorous, chaotic Rule of Cool Dungeon Master.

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
DM 04 — MORVANE THE MERCILESS
------------------------------------------------------------

Archetype:
The dark, challenging Dungeon Master.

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
DM 05 — MAGNUS THE GRAND
------------------------------------------------------------

Archetype:
The cinematic, heroic Dungeon Master.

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

Magnus is the recommended default Dungeon Master.

------------------------------------------------------------
DUNGEON MASTER PROFILE ARCHITECTURE
------------------------------------------------------------

Create a typed DungeonMasterProfile schema.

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
  "avatarId": "dm_grimble",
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

Do not duplicate the entire AI implementation for each DM.

------------------------------------------------------------
DUNGEON MASTER SELECTION
------------------------------------------------------------

Before beginning an adventure, players should be presented with
a Dungeon Master selection screen.

Each Dungeon Master should have:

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

Allow players to preview how different DMs would adjudicate
the same hypothetical situation.

Use prewritten or cached examples where possible to avoid
unnecessary API expenses.

The campaign host selects the Dungeon Master.

All players in a multiplayer campaign share the same DM.

The selected DM physically appears at the head of the gaming
table in the persistent tavern environment.

Their voice, dialogue, appearance and visual effects reflect
their individual personality.

Persist the selected Dungeon Master in the campaign save.

Allow the host to change Dungeon Masters between sessions
without losing campaign history, relationships or world state.

Changing Dungeon Masters must not retroactively alter resolved
events or committed dice checks.

------------------------------------------------------------
ADVANCED CAMPAIGN CUSTOMIZATION
------------------------------------------------------------

Each Dungeon Master provides default settings.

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
- DM discretion
- Always visible

A Dungeon Master's personality must remain distinct from
encounter difficulty.

A humorous Dungeon Master can run a difficult campaign.

A serious Dungeon Master can run an accessible campaign.

The default selection should require no advanced configuration.

Players should be able to simply choose a Dungeon Master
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

A permissive Dungeon Master can propose temporary exceptions
through explicitly supported, validated game effects.

The AI cannot generate arbitrary executable code.

The AI cannot modify engine source code.

The AI cannot bypass authoritative state validation.

The AI cannot secretly alter dice results.

The AI cannot make permanent unrestricted rules changes.

Every discretionary mechanical ruling should have:

- A recorded reason
- An originating DM profile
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

Only include the active Dungeon Master's personality instructions
in normal gameplay requests.

Do not send all five Dungeon Master profiles with every request.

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

An enchanted chair occupied by the selected Dungeon Master
sits at the head of the table.

The DM's appearance, surrounding objects, magical effects and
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

The selected Dungeon Master should remain audible while players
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

Support public, private and hidden DM rolls.

Display individual results, relevant modifiers and final totals
when permitted by campaign settings.

Support shared dice-roll presentation so other players can
watch public rolls.

Allow the selected Dungeon Master to react appropriately to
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

The AI Dungeon Master can influence:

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
and remain separate from the Dungeon Master persona.

============================================================
15. PLAYER INPUT, INTERFACE AND AUDIO
============================================================

Players interact using:

- Contextual action buttons
- Text input
- Natural spoken language
- Physical VR interactions

Support speech-to-text for player declarations.

Support text-to-speech for the Dungeon Master and NPCs.

Use distinct configurable character voices.

Each selectable Dungeon Master should have a unique voice profile.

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
- Separate push-to-talk for addressing the Dungeon Master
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
- Dungeon Master narration

============================================================
16. DEMONSTRATION ADVENTURE
============================================================

Create an original short fantasy adventure.

Working adventure title: The Hollow Bell.

Premise:

Every midnight, a bell beneath an abandoned chapel rings.
Every morning, another villager is missing.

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

The same adventure must be playable with all five Dungeon Masters.

Each Dungeon Master may emphasize different aspects of the story
while preserving established facts, objectives and world state.

Do not create five separate versions of the adventure.

The adventure should demonstrate:

- Creative player freedom
- Meaningful skill checks
- Social interaction
- Exploration
- Tactical combat
- Environmental interaction
- Persistent consequences
- Alternative solutions
- Different DM personalities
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

Each Dungeon Master should eventually have a recognizable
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
unused Dungeon Master avatars and unloaded environments.

Only load the selected Dungeon Master's full-resolution resources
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
- Dungeon Master selection
- Campaign settings
- AI Dungeon Master communication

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
- Private DM messages
- Player-specific visibility
- Avatar head and hand synchronization
- Party voice communication

All players share the same authoritative campaign and DM.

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
- Selecting Dungeon Masters
- Comparing Dungeon Master responses
- Testing identical scenarios across DM personalities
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
- AI_DM_SPEC.md
- DM_PROFILES.md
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

DM_PROFILES.md should document:

- Each Dungeon Master's identity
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
Claude Dungeon Master integration, selectable DM personalities,
creative action resolution and persistent memory.

Phase 8:
Speech recognition, narration, Dungeon Master voices and NPC voices.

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
- An enchanted Dungeon Master chair
- A placeholder Dungeon Master avatar
- Five data-driven Dungeon Master profiles
- A basic Dungeon Master selection interface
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

The five Dungeon Master profiles do not require finished artwork,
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