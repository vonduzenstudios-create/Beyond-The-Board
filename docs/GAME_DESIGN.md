# Game design

[PROJECT_VISION.md](../PROJECT_VISION.md) defines the product. Appendix A takes precedence.
This summary describes the desktop build. See the [roadmap](ROADMAP.md)
for milestones and [rules coverage](RULES_COVERAGE.md) for individual mechanics.

## The pitch

Players gather around a tavern table, move miniatures or walk through the same places in
first person. They can describe a plan even when the scene has no button or model for it.
Aldric the Lawgiver on live Claude Haiku is the sole Game Master in scope. Live sessions
use a backend. The [official playtest](https://vonduzenstudios-create.github.io/Beyond-The-Board/)
also runs free mechanical checks in the browser. Only verified live Haiku turns can establish
how Aldric plays.

## Pillars

1. **Let the party try a plan.** Assume routine movement and cooperation during roleplay.
   Ask for precision only where it changes a risk, choice or outcome. Preserve obstacles,
   resources and the tactical rules during combat.
2. **Commit to fair outcomes.** When uncertainty matters, commit the check and stakes
   before rolling. The session validates every consequence. A camera change, throw or
   reconnection cannot change the result.
3. **Share one world.** Each player controls their own view of the table. The board and
   walking camera use the same character positions, known rooms, doors and encounters.
4. **Remember who knows what.** The table can hear a story together while only the
   addressed character acquires a fact. Explicitly private exchanges stay private (ADR 0027).

## Core loop

Choose a character, sit down with Aldric and explore. Describe an action or use a control.
The session resolves routine mechanics directly. A ruling can lead to clarification, an
outcome or a committed check. After any roll, the session validates the consequences
before narration. The updated world determines the party's next choices.

## Desktop display

Open **Help** to jump to Display, Walking, Dice or Shortcuts. Each button
moves keyboard focus to its section. Press Tab to reach the next setting.
The Close button stays above the scrolling reference.

**Help → Display → Table height** changes your seated view at the
portal. Choose **Lower** to see more of the tops of miniatures or
**Higher** for a shallower angle across the table. Close Help to see
the change. Choose **Default** to return to the original seat.
Your browser remembers this preference when storage is available.
The walk into the hall and the opening view over the glass return
to that height, including when you skip.
Board controls, overhead view, throws and first-person walking stay the same.

**Help → Reading size** enlarges the play log, journal entries, party
list and opening subtitles. Choose 125% or 150% for larger text or
100% to restore the default. This browser remembers your choice.
The board and controls keep their usual size.

Tab to the opening subtitles to scroll long text. **Dismiss** stays
beside the text. If playback fails, the opening transcript appears
once. Dismissing it keeps it closed for the rest of that playback.
Use **Replay** in Voice to start the recording again.

Tab to **What has happened** to read earlier entries in the play log.
Use Home to reach the oldest retained entry. The arrow keys scroll
the log while it has focus. New results leave your place alone.
Choose **Jump to latest** to return to the newest entry and follow
new rolls again. You can also scroll to the bottom yourself.

**Help → Desktop frame limit** sets a target of 30 or 60 frames per
second for drawing the 3D scene. Choose 30 to reduce graphics work on
a busy PC. The default follows the display. Controls and walking use
the same clock at every setting. Visible dice throws still follow the
display. This setting stays in this browser and is independent of
resolution.

In **Help → Display**, turn on **Limit background drawing to 15 FPS**
to draw fewer frames when another window has focus. The desktop frame
limit returns when you come back. The session keeps running and visible
dice throws still use the display rate. This option starts off and is
saved in this browser.

Open **Perf** or press **F2** to compare measured FPS with the active
**Draw limit**. **Display rate** means the game is drawing whenever
the display requests a frame. A number is the current cap. **Frame**
and **Worst** show the average and longest gaps between drawn frames.
**CPU** averages the work on ticks that drew a frame. Press **F2**
again to close the panel.

**GPU sample** reports the GPU time for one sampled draw in milliseconds,
including dice drawn over the scene. **Pending** means the browser has
yet to return a usable result. **Unavailable** means timing is unsupported
or could not start. Compare multiple samples at the same resolution.
Closing Perf stops the timer.

**3D pixels** shows the actual width and height of the drawing buffer.
**Scene objects** counts objects enabled for the current camera, once
per object. Some may be behind you, behind a wall or masked by the
table. One object may also require several draw calls.
**Draw calls** and **Triangles** include the separate dice pass during
playback. **Scene objects** counts the main scene only.

**World models** counts the GLB files loaded for the current world and
shows their combined file size before parsing. This includes scenery
that’s currently off screen. The plain board shows **0**. The size
excludes the manifest and measures neither network traffic nor GPU memory.

Open Perf before throwing. **Dice bodies** shows how many dice the
physics engine is moving and the peak count for that throw. A percentile
pair counts as two. During playback the active count drops to zero
because the dice follow the prepared paths. **Dice prep** shows time
spent preparing those paths, excluding waits between frames. The
readings clear after the throw.

**Help → Desktop 3D resolution** adjusts the tabletop and first-person view.
Choose 75% or 50% to draw fewer pixels. Fine details may look softer. The
menus stay sharp and the view covers the same area. Choose 100% to restore
the original resolution. This preference stays in the current browser.

## Moving and fighting

The tabletop fits the known floor when a room appears or disappears,
including after reconnecting. Your pan, zoom and rotation stay in place.
Opening or closing a door alone leaves the framing unchanged.

With the grid on, one blue shield outline marks Half Cover. A double
outline marks Three-Quarters Cover. A ranged shot across the marked
square can give the target +2 or +5 to Armor Class. The same bonus
applies to covered Dexterity saves against Burning Hands, Lightning
Bolt and Fireball. Only the highest bonus on that line applies.
Standing on the mark alone gives no bonus. Amber stripes mark difficult
terrain independently. The current campaign has no marked cover.

Use **F** to switch between the table and first person. The compass shows
the direction you face and, on your combat turn, your remaining movement.
For tight corners, open **Help → First-person walking speed** and choose
75% or 50%. The browser remembers your choice when storage is available.
The setting scales both walking and hurrying. Turning, collision clearance
and combat movement costs stay the same. Choose 100% to restore the default.

**Help → First-person eye level** starts on **Scene**. Choose **Character**
to see the room from a shorter character’s eye level. It uses your
miniature's standing height, up to the scene's normal viewpoint. The
choice stays in this browser. It leaves familiar senses, the tabletop,
collision, visibility and combat reach unchanged.

**Help → First-person field of view** changes how much of the scene fits
on screen. Choose 60° for a narrower view or 85° for more peripheral
vision. The default is 71°. This browser remembers the vertical angle.
Returning to the table restores the tabletop camera.

**Help → First-person arrow keys** switches between smooth keyboard turning
and a 45° snap on each press of Left or Right. The camera can still look up
and down smoothly.

Choose **Drag only** under **Help → First-person mouse** to keep your
cursor free. Drag the scene or use the arrows to look around. Shift-click
to pick during exploration. Press Esc with the cursor free to return to
the table. **Continuous** is the default. It starts mouse look when you
enter first person outside combat. Click the scene to resume after
switching back. This preference stays in your browser.

Use **First-person look sensitivity** in Help to slow or speed up mouse
look and dragging. **Invert vertical look** makes a downward motion look
up. Both settings stay in this browser when storage is available. They
leave arrow keys, walking speed and the tabletop camera alone.

Hover over a destination or drag your miniature in combat to see the number
of squares and the full movement cost. The total includes the listed extra
feet for difficult ground, crawling or dragging. Check how much movement
would remain or how far short the route falls. Unused distance from a
special move expires when you take it.

Clicking a combat destination and dropping your miniature both
check the route again. If your remaining movement changed, check the
new price before choosing a shorter route or spending an action.

When an ordinary combat route costs too much, the tabletop preview
and first-person compass show which Dash options are available.
The gain shown is for one use. Check for a remaining shortfall
after that gain. If even an ordinary step costs too
much, the compass shows its minimum price. A route across difficult
ground can cost more. Choose Dash separately before trying the move.

On your combat turn choose **Drop Prone** or type “I drop prone.”
This costs no action or movement. You can do it after using all your
movement, provided your Speed is above zero. Your attacks have
Disadvantage. Attacks against you have Advantage from within 5 feet
and Disadvantage from farther away. Crawling costs an extra 5 feet
per square. **Stand up** shows the cost, half your current Speed.

When crawling or paying extra to drag someone, initiative and the
first-person compass show the cost of entering an ordinary square.
Difficult ground adds another 5 feet. When available, **Dash** and
**Bonus Dash** show how many feet they add at your current Speed.
They leave the cost per square unchanged.

Check how much movement you would have after **Dash**, **Bonus Dash**
or **Stand up** on the button or in the typed action summary. If you
cannot afford to stand, the summary shows how many feet you are short.
“I use my Dash action” uses your action. “I use my Bonus Action to Dash”
requires Cunning Action and a free Bonus Action.

A typical combat step costs 5 feet, or 10 feet to enter difficult terrain.
Crawling or dragging can change the price. Normal exploration has no
movement budget. Travel lists the number of known difficult squares in
each area on your current map. Each adds 5 feet to its combat entry cost.

Press **M** to open Travel. In your current area, **Nearest** gives the
grid distance and compass direction to a nearby marked square of each
kind. In first person, look for a cue such as **Behind to your left**.
**Here** means your square. These are bearings, so you may have to go
around a wall. On maps with marked cover, check for Half Cover and
Three-Quarters Cover separately. A square can also be difficult ground.
The published cellar has difficult ground but no marked cover.

In first person, face a companion in a narrow passage and release the
walking keys. **G · Walk past** takes you to the first free square beyond
them. A willing escort can also let you through. Walls, furniture and
guards can still block the route. The camera waits for confirmation.

To line up a step in a tight space while exploring, release WASD and
face the square you want. **G · Step** shows the direction. Press G once
to move one square. Wait for the next prompt before stepping again.
Stairs and companions have separate prompts on the same key.

For one precise step in combat, release WASD and face an open square.
**G · Step** shows the direction, price and how much movement you would
have left. A move past a creature shows the balance for the entire route.
The amounts marked **+** explain extra feet already in the total for
crawling or dragging and difficult ground. Passing through a foe can
make a square difficult, but a square only adds that charge once.
If you are short, the prompt tells you how many more feet you need.
Press G once and wait for your character to move. Each step needs a fresh press.

In **Combat rules & host controls → Correct a condition**, the host can
apply or remove **Restrained** for a visible combatant. You can still
act and concentrate. While restrained you have Speed 0 and Disadvantage
on attacks and Dexterity saves. Attacks against you have Advantage.
Removing the restraint restores only movement you still had available.

Finish combat before changing maps. If you approach an open staircase
to a different map during a fight, the compass and tabletop hover explain
the restriction. This also applies when the route crosses a known exit
before the square you picked. Choose a square short of the crossing
or fight on the landing. The blocked move costs no movement.

Use **H · Face stairs** while standing still to line up with the stair
or hatch shown on your compass. This turns the camera once. You stay
on your side until you move. The shortcut is unavailable during combat.

While exploring, follow the stair direction, face the adjacent tread
and release WASD. **G · Take stairs** uses the same open stair or hatch
as walking onto it. Press once. The host checks the far landing. Normal
walking remains available, including in combat.

On a combat turn, **G · Move** shows the cost of crossing passable
creatures. Check the price before pressing G. Normal reactions still
apply. To choose a detour, return to the board with F.

A combat preview marks the first step that could provoke an **Opportunity
Attack** in the first twelve squares of your route. In first person, the
compass lists risky directions for the next step. The G prompt also checks
the steps beyond a companion. These estimates use visible threats on known
ground. Hidden opponents and changes along the way can still surprise you.
Disengage protects ordinary movement for the turn. Tactical Shift, Withdraw
and Remarkable Athlete protect their own moves.

The board flags longer routes because later steps can still provoke an
attack. Beside a warning, check whether **Disengage** or **Bonus
Disengage** is available. Choose it before you move. A warning on its
own spends nothing.

Hover over **Dodge** or **Disengage**, or type either order to compare
the effects. **Dodge** costs an action. Until your next turn, it gives
attackers you can see Disadvantage and gives you Advantage on Dexterity
saves. While Blinded you can still get the save benefit. You need
positive Speed, even when you have already spent all your movement.
Using Dodge twice on the same turn adds no extra benefit.

**Disengage** costs an action. **Bonus Disengage** uses Cunning Action
and a free Bonus Action. Both protect your movement from Opportunity
Attacks this turn. Neither adds movement.

Distances in initiative use the nearest occupied squares, even when
one creature spans several squares. “Attack the nearest wolf” uses the
same measure. A tied distance still needs a choice. A wall may block
the closest square or force a longer shot.

Type “I punch the foe” or “I kick the nearest wolf” to use **Unarmed
Strike**. The initiative buttons use its 5 ft reach and need a clear
path. Clear the text to return to your selected weapon. When several
targets match, a disabled choice explains what prevents the attack
or spell, such as **Sneak Attack unavailable** or **Aid already active**.

When two visible targets are equally close and equally protected by
cover, a foe that can attack either one with the same weapon favors
a better roll. Dropping Prone can discourage a distant archer, while
a restrained character may draw an attack from a nearby foe.
An archer moving into normal range also favors the better roll when
both shots cost the same movement this turn and face the same cover.
The archer must see both targets before moving and have each in sight
from its planned firing square.

**Enemy within 5 ft** warns of Disadvantage on a ranged weapon or spell attack.
A nearby foe who can see you can interfere even if you aim at someone
else. You can still take the shot.

To hide, stay out of enemy sight. Open **More actions → Hide behind
cover** to see the Stealth roll against DC 15 before using your action.
A Rogue can use **Bonus Hide** instead. During Rage, a Barbarian with
Primal Knowledge can compare the Strength option with Dexterity.
The preview shows the dice and modifiers. The game checks sight when
you try to hide.

Type **I hide** or **Bonus Hide** to check the same roll before
pressing **Act**. A spent action leaves Bonus Hide available if you
have Cunning Action and your Bonus Action is free.

During Rage, a Barbarian with Primal Knowledge can type **I hide with
Primal Knowledge** or **I escape the grapple with Primal Knowledge**.
These use an action and the same Strength (Stealth) or Strength
(Acrobatics) check as the buttons under **More actions**. Check the
preview before pressing **Act**. Ordinary Hide and Acrobatics still use
Dexterity during Rage.

If grappled, open **More actions** to compare the Athletics and
Acrobatics checks to escape. Each button shows the dice, the total
modifier and any Advantage or Disadvantage. When the two cancel, the
button shows both sources and a single d20. Choosing a check spends
your action. You can also type **I escape the grapple with Athletics**
or **I escape the grapple with Acrobatics**. Check the roll before
pressing **Act**.

If you’re holding someone, choose **Release** or type “I release the grapple.”
Letting go costs no action and frees your hand. If another creature
is holding you, you still need to escape its grapple separately.

**Long range** means the nearest clear shot with this weapon is beyond
normal range. You can still attack. This adds a source of Disadvantage
which Advantage can cancel. Cover affects Armor Class separately.

Check your selected weapon in initiative for conditions affecting your
own attacks. Prone, Restrained, Blinded and Poisoned each give you
Disadvantage. The Spellbook and typed attack previews show these too.
For split rays, check the caster once and the targets separately.

**Steady Aim** gives Advantage and **Sap** gives Disadvantage on
your next attack roll. **Guiding Bolt** gives Advantage on the next
attack against the marked target. A miss still spends the effect.
On a split cast, check your first ray and the first ray assigned to
each marked target. Undoing an assignment updates the preview.
Steady Aim keeps Speed at zero even after its Advantage is spent.

Weapon and spell attacks also show when a visible target’s condition
affects the attack. A Prone target gives you Advantage within 5 ft and
Disadvantage farther away. Blinded, Restrained and Paralyzed targets
give you Advantage. Hits against a Paralyzed target within 5 ft are
critical. Check the roll for the combined effect of all sources.
These hints apply to Fire Bolt and other spells with attack rolls.
Magic Missile hits automatically and cannot score a critical hit.

Choose a weapon in initiative or Spellbook before picking a target. When
available, Slow, Graze and the two-handed grip of a Versatile weapon are
choices for the next attack. A worn shield occupies a hand. Stow it in
Gear between fights to free that hand. A level 5 Fighter can make a second
attack and use Tactical Shift with Second Wind. A level 5 Rogue can opt
into Uncanny Dodge. A Life Domain Cleric chooses between individual healing
or damage with Divine Spark and dividing healing with Preserve Life. Both
use Channel Divinity.

Open **Preserve Life** to divide healing within 30 feet. Each recipient
can reach half their maximum HP, rounded down. The preview shows the
current and resulting HP separately from temporary HP. Enter a whole
number for each recipient or leave the field blank to skip them. Check
the individual limits and total before spending a Magic action and one
use of Channel Divinity. Unused points from this split expire.
If the eligible recipients or their healing limits change, enter the
split again.

**Second Wind** shows the number of uses left. Spend a Bonus Action
to regain 1d10 plus your Fighter level in HP, up to the amount missing.
Temporary HP are separate. At full HP you can still use **Tactical
Shift** to move if it’s available. Use the movement control or include
a destination, for example “I use Second Wind to -1, 2.”

After spending your action, select **Action Surge** or type “I use
Action Surge.” The extra action can’t be used for Magic. It leaves
your Bonus Action and movement balances alone.

After a direct critical hit resolves on your turn, **Remarkable Athlete**
lets a Champion move up to half current Speed. Pick it in initiative and
click a space, drag the miniature, or type “I use Remarkable Athlete to
-1, 2.” Difficult terrain still counts. This move costs no Second Wind
or regular movement and provokes no Opportunity Attacks. Another action
or ordinary movement ends the choice. Off-turn movement is unavailable.

Before moving, a Rogue with **Steady Aim** can spend a Bonus Action
to set Speed to 0 and gain Advantage on the next attack this turn.
Disadvantage can cancel it. Choose a weapon in initiative to see which
foes would qualify for Sneak Attack after aiming. You can also type
“I use Steady Aim.” Aiming does not fire the weapon or grant an extra attack.

A level-five Rogue can choose **Cunning Strike** with a weapon in initiative
or Spellbook. Check the target or type an attack to see the selected
effect and the remaining Sneak Attack dice before spending one die.
On a damaging hit with **Trip**, a surviving target must make a Dexterity
save or fall Prone. Restrained gives the target Disadvantage on the save.
A Paralyzed target fails automatically. If the target is already Prone,
Trip still costs a die. Only direct attacks against Large or smaller
targets qualify. Alternatively, choose **Withdraw** to give up one die and move
up to half your Speed without provoking Opportunity Attacks. After dealing
damage, choose Withdraw in initiative and click a square or drag the
miniature. You can also type “I withdraw to -2, 1.” A different action or
normal movement ends the offer. Steady Aim sets Speed to zero, so it
prevents Withdraw.

With a **Poisoner’s Kit**, choose **Poison** to spend the die on a
Constitution save after damage. On failure the target is Poisoned for up
to ten rounds. The target can recover at the end of each of its turns.
Dwarves have Advantage on both the initial save and each recovery save.
Finn starts without that kit. Cunning Strike applies to direct attacks
only. Unarmed Trip remains a different action.

Eli can prepare Burning Hands from his spellbook after a Long Rest. In combat
select a direction to check the cone, including allies and targets with Half
Cover. Confirm the cast or type “I cast Burning Hands east.” The host rolls
one damage total and checks a separate Dexterity save for each creature.

Check for **Automatic Dex save failure** beside a Paralyzed or unconscious
creature before confirming Burning Hands, Lightning Bolt or Fireball.
Cover cannot help without a roll. Restrained adds Disadvantage to a
Dexterity save. Thunderwave and Shatter use Constitution instead.

A level-five Wizard who prepares Lightning Bolt can aim along any of eight
compass directions. The preview extends up to 20 squares. Check for allies
before confirming, or type “I cast Lightning Bolt northeast.”

When you concentrate on a spell, initiative shows its name and how
many rounds it can still last, counting this turn. The Spellbook warns
you before a different spell replaces it. Damage or an early end to
combat can cut the duration short. Choose **End Concentration** on
your turn to stop the effect yourself. Or type “I end concentration.”
Check the spell and remaining rounds before pressing **Act**. You
can end concentration even after spending your action and Bonus Action.

In combat, Ava can cast **Shield of Faith** on a party member within
60 feet, including herself. It costs a Bonus Action and one spell slot.
The initiative list shows the extra 2 AC. The spell lasts up to ten
minutes during the fight and ends early if Ava loses concentration.
It starts prepared at level 5. At level 3, prepare it after a Long Rest.

From level 3, Ava can prepare **Protection from Poison** after a Long Rest.
Touch a party member or choose yourself. The spell ends Poisoned immediately,
grants Resistance to Poison damage and gives Advantage on saves to avoid
or end Poisoned. The ward lasts up to an hour in combat. You can keep
concentrating on a different spell.

At level 5, Ava can prepare **Protection from Energy** after a Long Rest.
In combat, choose Acid, Cold, Fire, Lightning or Thunder. Touch a conscious
party member or choose yourself. The spell gives Resistance to the chosen
damage type while you concentrate, up to an hour in combat. If two people
cast it on you, only the latest applies while both last.

Ava can prepare **Bane** at a Long Rest. Choose up to three visible
foes within 30 feet or type “I cast Bane on slot 2 and slot 3.”
Each higher slot level allows one more foe. A failed Charisma save
means the foe subtracts a d4 on attacks and saving throws for up to ten
rounds while Ava concentrates. Look for the minus sign in the combat
log. The last d4 is the penalty die, even if Bless adds another d4.

For a spell that calls for an immediate saving throw, check the ability
and **save DC** in the combat Spellbook or your typed action. These
come from the spell’s casting source. For example, level-three Ava’s
Bane calls for a Charisma save against DC 13. With a group spell, each
target saves against the same DC.

After casting **Bless** on yourself, check initiative and the Spellbook
for **Bless (+1d4 to attack)**. A Bane penalty appears alongside it if
both are active. You roll each spell's die once per attack. A split
Scorching Ray preview lists your modifiers once for all the rays.
Check each target for **Bless (+1d4 to save)** or **Bane (−1d4 to save)**.
This works for Sacred Flame, area spells, Command, Inflict Wounds,
Blindness/Deafness, Bane and Hold Person. An automatic Dexterity
failure needs no roll.

Starting another concentration spell ends your Bane first. If you cast
**Hold Person**, your Bane no longer affects its Wisdom save. Another
caster's Bane still applies. Check each selected target before casting.
The preview keeps the die if another casting will still affect the roll.
**Blindness/Deafness** lets you keep Bane
and its penalty on the target's Constitution save.

Check **Replaces** in the Spellbook or in the action summary as you
type. It names the spell you would end and shows its remaining rounds
when available. For example, while maintaining Shield of Faith, type
“I cast Guidance on myself for Perception.” Check for **Guidance · Perception**
and the name of the spell it would replace. Clear the draft to keep
your current spell.

The action summary also shows your Command word, damage type or chosen
condition. For **Lesser Restoration**, check which condition would end.
If your ally has several, name one, for example “I cast Lesser Restoration
on slot 2 to end blinded.”

Ava’s **Aid** raises current and maximum HP for up to three allies,
including herself. Choose a slot to see the gain for each target.
A level 3 cast gives 10 HP to an ally without Aid, or another 5 HP to
one with a level 2 bonus. Choose a higher slot or another ally when
the existing bonus is equal or stronger.

For spells that affect a group, name each target once and give the
slot level at the end. For example, “I cast Command Halt on slot 2 and
slot 3 at level 2.” Before casting, check the command word, spell level,
names and initiative slots. A creature can leave while the Spellbook
is open. If a pick says **Target unavailable**, use **Undo** to remove
the most recent pick until the list is valid again.

Opening a combat spell keeps its displayed slot level while you choose
targets. If the slot disappears, choose an available level before
continuing. Changing the level clears group selections, including
individual dart and ray assignments.

When a foe fails the save against **Command Approach**, it moves
toward you on its turn. **Command Flee** sends it as far from you as
it can get with up to twice its movement. It stays in the fight. Neither
command gives the foe an attack on that turn.

For Magic Missile or Scorching Ray, name one target
for every hit or list each hit separately. “I cast Magic Missile on
slot 2, slot 3 and slot 2” sends two darts to the first foe and one
to the second. Check the numbered rays or darts and the initiative
slot beside each name before confirming **Cast**. Rays show the
attack modifiers for each target. Darts hit automatically. In the
Spellbook, **Undo** removes the last assignment. Changing the spell
slot clears the list.

Cure Wounds, Healing Word and Mass Healing Word show each party
member’s missing HP before you cast. A character at full health gains
nothing from the healing roll. Temporary HP stay separate. Check the
list of recipients and use **Undo** to remove the last selection.

At level 5, Ava always has **Mass Healing Word** available. In the
Spellbook, select up to six visible party members within 60 feet,
including yourself. Confirm the group and roll once. The same total
applies to each ally, up to their maximum HP. It takes a Bonus Action
and a level 3 slot. You can also type “I cast Mass Healing Word on
slot 1 and slot 2” using the party’s initiative numbers.

For **Sacred Flame**, check the foe’s Dexterity save in the Spellbook
or type “I cast Sacred Flame on slot 2.” Paralyzed means automatic
failure. Restrained gives Disadvantage on the save. Cover gives no
bonus against this cantrip.

Ava can prepare **Inflict Wounds** at a Long Rest. Pick a foe within
reach in the Spellbook or type “I cast Inflict Wounds on the wolf.”
The target makes a Constitution save. Roll 2d10 Necrotic damage, plus
1d10 per slot level above first. Enter the full roll even on a save.
The game halves the result before applying damage defenses.

In the Training Yard, level-five Eli can prepare **Mirror Image** at a
Long Rest. Cast it on yourself from the Spellbook or type “I cast Mirror
Image.” You gain three duplicates for up to ten rounds. When an attack
would hit you, the game rolls a d6 for each remaining image. If any
shows 3 or higher, one duplicate takes the hit and disappears. Check the
combat log for the rolls and initiative for the number left. A Blinded
attacker ignores the images. Damage without an attack roll still applies.

Eli can prepare **Shatter** at a Long Rest. In the Spellbook select a
combatant’s square within 60 feet, or type “I cast Shatter at 4, 2.”
Check for friends within the 10 ft radius. Each creature rolls its own
Constitution save for half the Thunder damage. A Construct rolls with
Disadvantage. Shatter currently affects creatures only. The spell leaves
loose objects and scenery intact.

With Fireball prepared, pick a listed combatant’s square as the center,
or type “I cast Fireball at 4, 2.” Check the highlighted blast before
confirming. Even the caster can be hit within the 20 ft radius. The tabletop
shows the entire known blast, up to 49 squares in an open room. The marks
turn red if the preview includes allies.

**Preview foes only** highlights the listed area that includes the most
known enemies and no party members. Ties use the first area in the list.
Select it again to clear the preview. You can still choose any listed
direction or center. Try “I cast Burning Hands east at level 2.”
Check the level and each target’s initiative number in the action
summary. Match these numbers with the Spellbook to tell two foes with
the same name apart. The summary also lists allies at risk, including
the caster, before you confirm the cast.

When walking in first person, select a blast or a Misty Step landing
in the Spellbook and choose **Face preview**. The camera turns toward
the chosen direction or the nearest compass heading to the selected
square. Check the targets and allies before choosing **Cast** or
**Teleport**. Looking spends no movement, action or spell slot.

The [combat tests](../packages/session/test/combat.test.ts) cover costs,
pending rolls and restored saves. The [controls tests](../packages/ui/test/combat-controls.test.ts)
cover selections and commands. The [walking tests](../apps/client/test/walk-mode.test.ts)
exercise direction, input and movement feedback.

Eli can preview a **Misty Step** destination from the Spellbook before
choosing **Teleport**. Compare the distance and compass direction from
Eli in the list. **Difficult terrain** marks ground already visible on
the map. Teleporting there costs no movement. The board marks the
selected square. Check the landing and spell level before casting.

For the same preview in the action summary, type “I cast Misty Step
to -2, 1” when that square is available. The host checks the destination
when you cast.

## Short Rest

Choose **Rest → Begin Short Rest**. Confirm the hour at the table
before finishing. If you are missing HP, you can spend one Hit Die
at a time. Check the healing beside each die. It includes your
Constitution modifier, restores at least 1 HP and stops at full HP.

For a virtual roll, leave **Own roll** empty and check the possible
healing before choosing **Spend**. To use your own die, enter just
its face. Each die shows the exact healing or tells you which numbers
it accepts. Clear the field to return to a virtual roll.

Typing “I spend a d10 Hit Die” uses a virtual roll. Choose **Done
with Hit Dice** when you want to save the rest for later. A Long
Rest restores spent Hit Dice.

## Long Rest

Finish or cancel an ongoing Short Rest first. In **Rest**, check
the time required and the changes due on completion. Temporary HP
expire, spent Hit Dice return and Exhaustion falls by one level.

If interrupted, resume in **Rest** to add an hour or cancel the rest.
Check the new total before finishing. A typed “I finish my Long Rest”
confirms the duration and keeps your current training and prepared
spells. To apply changes you selected in the panel, use its
**Finish Long Rest** button.

## Weapon practice

Begin a **Long Rest** and open **Weapon Mastery**. Nora can change one
weapon type. Finn can change one or both to weapons he is proficient with.
The list marks weapon types you carry. Each choice explains its effect
and warns if that weapon is missing from your equipment. You can still
train a weapon type before you acquire it.
Select **Keep current training** to discard your edits. Finish the rest
to apply them. Training a weapon type leaves your gear unchanged. Check
the Attacks section to see which weapons you carry and which properties
apply.

For **Cleave**, choose a second foe in initiative or Spellbook before
making a direct attack against a listed first target. Both must be
within reach of the trained Greataxe or Halberd and within 5 ft of
each other. Once per turn, a hit allows one extra swing at the second
foe. Roll the attack separately.
You keep any negative ability modifier to the second damage roll.
The current party starts without those weapons.

With a trained Push weapon, choose **Push 5 ft** or **Push 10 ft**
before a direct attack in initiative or the Spellbook. The list of eligible
slots includes foes up to Large size in a straight line along the grid.
A hit pushes the target as far as space allows. Picking a different target
still attacks, with no push. The choice lasts for one attack.

## Reactions in initiative

Your initiative row shows **Reaction spent** until your next turn. A
readied attack, Shield or Uncanny Dodge can use that Reaction. Once you
spend it, both Ready actions are unavailable. Typing a Ready command
also explains the restriction. Other actions keep their usual costs.

Open **More actions** to ready the selected weapon. Choose a foe
entering visible reach or a foe attacking you as the trigger. You can
also type **I ready my dagger** or **I ready my dagger when a foe
attacks me** if you have a dagger. You spend your action immediately.
The first eligible attack fires automatically. The foe must be visible
and in reach and you must still be able to use the weapon. Firing uses
your Reaction and any required ammunition.

Check initiative or **Party** for your readied weapon and trigger.
Changing the weapon selection leaves the readied attack in place.
**Cancel Ready** removes it without refunding the action. An unused
readied attack expires at the start of your next turn.

With **Shield** prepared, type “Enable Shield” or use **Shield · Off**
in the Spellbook. The switch sets your preference for this encounter.
It costs nothing to toggle. If +5 AC would prevent a hit, Shield can
spend your Reaction and the lowest available spell slot. Check the
current level and any temporary limits in the Spellbook. The available
slot can change before an attack arrives. “Disable Shield” turns the
preference off, even after your last slot is gone.

A level-five Rogue can select **Enable Uncanny Dodge** or type the
same words. While enabled this fight, the first hit from an attacker
you can see spends your available Reaction to halve the damage.
**Disable Uncanny Dodge** turns it off. Changing the setting costs
no Reaction.

Check **Ready** for a warning if an automatic defense can use the
same Reaction. If Shield or Uncanny Dodge uses it first, the readied
attack cannot fire. If the attack fires first, your automatic defense
has to wait until your next turn.

## Tactical Mind

From level 2, a Fighter can check **Tactical Mind** on an ability check
prompt before rolling. On failure the session adds a d10. If the new
total succeeds, the Fighter spends one use of Second Wind without healing
or moving. Enter a separate d10 with physical dice. A virtual roll draws
the bonus die only when needed. The history shows the bonus and whether a
use was spent. This option skips automatic rolls, open-ended searches and
questions, and combat actions that resolve their own checks.

A glass or floor throw reserves room for the possible d10. It appears
as **MIND d10** only when the check needed it. The total already includes
the extra face. If space is tight, instant and manual rolls still work.

## Spell supplies

The sheet and Gear show remaining Holy Water, including the flask in
Ava’s Priest’s Pack. Using a flask for Protection from Evil and Good
reduces carried weight by one pound. A portion of incense for Find Familiar
stays available through an interrupted casting and is consumed on completion.

Type “I cast Protection from Evil and Good on myself.” Check for **Magic
Initiate · no slot** in the action summary when that use is available.
The spell still consumes Holy Water. Casting at a higher level uses a
spell slot and the flask.

An active **Spiritual Weapon** keeps its original level. Use a Bonus
Action to move it up to 20 ft and strike without spending a second slot.
The Spellbook and typed preview show the repeat. Leave the level out of
the order or use the original level.

## Voice settings

Choose **Voice settings → Only voices stored on this device** to
limit narration to recorded lines and voices your browser reports
as local. Online voices may send narration text to the browser's
speech service. Switching to stored voices stops current playback.
**Replay** uses your new preference. If no English voice qualifies,
you can still read the text and hear available recordings. **Preview**
becomes available when an eligible voice appears.

## Editing an action

Open **Action** below your draft to choose a different kind of action.
You can also pick targets. Those choices stay in place as you edit.
Choose **Restore suggested action and targets** to use your current
words again. Your text stays in the box for review.

Enter sends and Shift+Enter adds a line. While you’re composing a
character with an input method, Enter confirms that character.
Press Enter again when you’re ready to send.

## Dictating a draft

Choose **Dictate** beside the action box. Your browser may send audio
to its speech service. You can also type or use device dictation in
the same box. A recognized phrase appends to your draft once. Review
it before pressing Enter to send it.

Choose **Stop listening** to cancel. Editing the draft, changing
characters or turns, or pausing cancels a pending phrase. You can
resume typing immediately. A late result cannot replace your edits.

## Campaign controls

The host can choose **Pause game** between rolls and rulings, including
during a combat turn. Everyone returns to the table view. No moves or
actions will queue during the break. The turn, resources and any typed
draft stay in place. Reconnecting or loading a paused save keeps the
break in effect until the host chooses **Resume game**.
Final text from a skipped narration can still arrive in the intended
player’s history during a break.

The host can adjust check difficulty, DC visibility and automatic roll timing before
choosing Aldric or by reopening **Change** between fights. The controls use the existing
session settings. The host can keep or restore defaults without changing other overrides.
See [rules coverage](RULES_COVERAGE.md) for the campaign rules.

Open **Journal → Quests** during a fight or while exploring. Search the
party's known objectives, current situation and outcome. Filter to open,
optional or completed objectives. **Clear filters** brings back all
progress. Between fights the **Objectives & progress** drawer remains
available for a quick check.

Every player can open **Journal → Dice history** to find recent public
checks, initiative, attacks, damage, healing, saving throws and death saves. Filter
by roll type or search for a name, number, Manual, Virtual or Automatic. One roll can
have several damage entries when it affects multiple targets. Private rolls
stay out of the list. Reconnecting replaces the list with results retained
in your current view.

In the Journal, **Clear search** or **Clear filters** returns you to
the empty search field. You can type the next search immediately.
Choose **Show older** to continue from the first newly displayed result.
Tab reaches controls such as **Roll details** without stopping at each row.

Open **Roll details** to see each die in order, the kept faces, modifier
total and final result. Search for a die such as **d20** or a check
modifier by name. You can also search the details while they’re closed.
Try **d10 7** for a face, **kept 7**, **roll total 9** or **modifier
total -2**. Type either **-** or **−** for a negative number.
On checks, the listed modifiers already count toward
the total, including a Tactical Mind d10. Combat entries show the
recorded modifier total. Bane subtracts its kept d4. A **2→3** marks
a physical 2 counted as 3 for Great Weapon Fighting.

Choose **Saving throw** for new public combat saves. Each creature
in an area gets its own entry if it rolled. Look for **Automatic** and
compare the kept dice and modifier total with the result against the DC.
An automatic failure without a roll stays in the combat log. For death
saves, choose **Death save** instead. Choose **Check** to find
Stealth when hiding and Athletics or Acrobatics to escape a grapple.

Choose **Healing** to review a newly spent Hit Die. Check the face
and Constitution modifier under **Roll details**. A roll of 7 plus
2 gives a total of 9. If you were missing only 2 HP, the summary
shows **restores 2 HP**. Earlier saves without those roll details
keep their original log entries.

For **Savage Attacker**, compare **Set A** and **Set B**. The word
**kept** marks the entire weapon roll that counted, including the
doubled dice on a critical hit. **Extra dice** count once, separately
from the two sets. Check the **Kept** line for any adjusted faces.

Open **Journal → Combat log** to review initiative, actions, attacks,
damage and retreats in recent encounters. When a foe returns to view,
its earlier actions outside party sight stay off the log. Filter by entry type
or search for a fight, a name or a result. The list uses the history in
your current view, so the oldest fight may be incomplete.

Open **Journal → Conversation history** to find a character or a phrase
in a shared declaration or reply. Each match shows both sides when
available. Whispers and unfinished narration stay out of the list.

Use **Journal → Only you** for personal notes, whispers, handouts and
recent private narration. **Discoveries** shows shared notes and handouts.
Both views can search by title or text. Leaving a view clears its search.
The live log and incoming handouts still appear as they arrive.

A host can open **Journal → Event review** to look up recent shared actions,
rolls and combat, updates, places or narration. The list uses completed entries
already visible to that player. Private exchanges are excluded. This view cannot
change history, and its reach is limited to the entries retained in the current view.

## Using a key

Inventory lists the active character’s keys. A key names its lock only
when that object appears in your current view. At a matching locked door,
choose **Draft unlock** or face it in first person and press **E**. Review
the text before sending it. The session still checks access and possession.
Unlocking, opening and passing through the door are separate choices.

## Looking inside a pack

In Inventory, Equipment or your character sheet, expand **Inside the pack**
to see quantities. Inventory also lets you choose an item such as **Use Rope**.
That fills the action box. Edit the action before sending it. Looking inside
the pack or drafting a sentence never spends a supply.

## First aid

A dying character’s initiative row shows successful and failed death saves.
The session rolls at the start of that character’s turn. Three successes
mean the character is stable. Three failures mean death. If the fight ends
first, the controlling player can roll each remaining save in **First aid**.
Check the DC and your modifier before rolling. A natural 1 counts as
two failures. A natural 20 restores 1 HP.

Open **Journal → Dice history → Death save** to find each new
**Automatic** save in initiative or **Virtual** save you requested.
Compare the d20 with the total under **Roll details**. For first aid,
choose **Check** and search for **Medicine** to see who helped whom.
Kit uses, stabilization spells and recovery time have no check to list.

Nora starts with a Healer’s Kit. When an ally is dying within reach, open
**First aid**. Spend a kit use for guaranteed stabilization or try a DC 10
Medicine check. In combat either choice takes an action. The ally stays at
zero HP until healed or recovered. Equipment shows the remaining kit uses.

Before choosing **Medicine**, compare your dice with the kit option.
The number after the dice includes your skill bonus and any Exhaustion
penalty. Guidance adds its own d4. With Disadvantage, keep the lower
d20 before adding that d4.

A Thief with a kit can also choose **Fast Hands** to spend a Bonus Action.
This works even after taking a regular action. Medicine still uses the
regular action. The Thief must already have a kit.

In the Training Yard, level-five Ava can cast **Spare the Dying**
on a dying ally within 30 ft during combat. Choose the ally in
Spellbook or type “I cast Spare the Dying on slot 2.” This cantrip
costs an action and leaves the ally Stable and unconscious at 0 HP.
It uses no spell slot, kit or Medicine check.

If combat ends while an ally is still dying, Ava can use that same
cantrip from **First aid**. She can help from up to 30 ft away if
the path is clear. Switching panels cannot bypass a combat action.

The neutral Paladin can also spend Lay On Hands points through First
aid between fights. Select HP and confirm the cost for yourself or a
wounded party character within touch. The same points pay for healing
in combat. The campaign has no selectable Paladin yet.

In combat, **Lay On Hands** uses a Bonus Action. Removing Poisoned
costs five points. Leave HP blank or enter zero to remove Poisoned
alone. To heal as well, enter whole HP and check the balance after
both costs. Changing recipients clears both choices.

## Prayer of Healing

Between fights, Ava can open **Spells → Extended casting → Prayer of
Healing**. Choose a slot and up to five eligible allies. Check missing
HP beside their names. An ally at full HP can still benefit from Short
Rest recovery. If a chosen slot or recipient becomes unavailable,
check the level and choose recipients again. A typed cast also lists
the level and recipients before you send it.

Begin the prayer and confirm only after 10 uninterrupted minutes at
the table. Finishing spends the slot. Each recipient needs a Long
Rest before benefiting from another prayer.

## Party

If you control characters on different maps, **Play as** shows a notice
when one of them has a turn or a pending combat roll on another map.
A roll takes priority. The notice leaves your current map and draft
alone. Finish or copy any draft before choosing another character.
Switching characters clears your draft and targets.

Open **Party** for the characters on the map you are viewing. Check
their known area, controller, tracked HP, temporary HP, exhaustion and
death saves. The list updates as the party moves. Use the character
sheet or **First aid** to act.

**Current turn** marks the party member taking a turn here. If someone
has an Initiative, Attack, Damage or Healing roll pending, the roll
appears under their name. This can be a different character from the
one taking the turn or the one you selected.

For each character you control, check **Party** between turns to see
which spell you’re concentrating on and how long it can last.
**Ends this round** means the spell is due to end when that
character’s turn comes up. **Reaction spent** clears at that same
character’s next turn, even if it comes later in the current round.

During combat, **Party** also shows the current Armor Class and active
effects from initiative. For example, you can check which ally has
Shield of Faith and see their Armor Class change when concentration ends.
Shield of Faith, Protection from Poison and Protection from Energy show
the round when the protection is due to end. It may expire partway
through that round. Losing concentration can end a spell earlier.
When several energy protections overlap, check the type currently shown.

**Your position** marks the character used for directions. For allies
in the same known area, Party shows the compass bearing and estimated
grid distance. In first person, it also tells you which way to look.
Use **Pin direction** to keep one ally in sight on the controls as you
move. This shares the reminder from Nearby. Walls can change the route.

## Inspecting the area

Use **B** for Inventory, **K** for Equipment, **L** for Party, **M** for
Travel or **J** for Journal in either camera. In combat, press **O** for
the Spellbook, including weapon attacks. Hover over a panel button to
see its shortcut.
These keys and **I** stop held walking input, free the cursor and focus
the panel. Press **Tab** to reach its controls. With focus in the panel,
arrows and page keys let you navigate without moving the camera. Press
the same shortcut again to close and return to the panel button, or
switch directly with a different shortcut.
Click the scene to resume continuous mouse look.

Choose **Nearby** or press **I** from either camera. Expand a name to read
what you already know about a person, object or exit in your current area.
The list updates when you change characters or rooms. In first person this
also releases the cursor. Looking here leaves doors, action drafts and
targets alone. Press **I** again to close.

Use **Pin direction** under a description to keep one name, distance
and direction beside the adventure controls when Nearby closes. It
updates as you move and stays visible when you switch cameras. Choose
**Clear direction** to remove it. Leaving the area, changing characters
or losing sight of the entry clears it. This is a local reminder.
It never walks your character or selects a target for an action.

In first person, **Nearby** and your pin both say where to look, for
example **Ahead to your left**. You can compare several landmarks
before choosing one to pin. Directions update as you turn, using
the nearest 45°. **Here** needs no turn. You still
need to find a way around obstacles. On the tabletop or when looking
through a familiar, both show only your hero’s map bearing.

In first person, release WASD and the arrow keys and choose **P · Face pin**
or press P. The camera turns once to match that compass direction. You
stay in place and keep your vertical look angle. If someone moves,
press P again for their new bearing. No turn is offered for **Here**.

The direction beside a name matches the first-person compass. The distance
is an estimate across the grid to the nearest listed square in this area.
A door can have a different direction on each side. **Here** means your
current square. Walls, obstacles and terrain can change the actual route.

## First-person interactions

During exploration the walking hint names the nearby door in front of you.
Use **E** to open or close it. Locked doors and walk-through passages have
their own hints. **T** selects the named conversation partner and focuses
the text box. It leaves the message for you to write and send. Turning or
moving can change these targets. The play panel still offers other choices.
If a door opens or someone else steps closer while you press a key,
check the updated prompt and press again. The shortcut won’t switch
to a new action or person before showing you the change.

On your combat turn, initiative shows **Face** beside visible combatants
in your current area. Stop walking and click once to turn toward the
miniature’s compass direction. This keeps your position, attack choices
and direction pin. The range beside a large creature still measures to
its nearest square. Turning does not establish a clear path.

Near known stairs, the compass shows the map direction of the next
step and the travel label. The prompt disappears when the visible route
is blocked. The session checks the far landing when you move.

On your combat turn the compass also lists nearby difficult ground by map
direction and the cost to enter it. This uses the visible floor and walls.
Other creatures might still block the step. Outside combat, the hint shows
no movement costs.

## Desktop checks on GitHub

The read-only CI job uses [one Playwright page](../apps/client/e2e/hosted-desktop.e2e.mjs)
on a GitHub-hosted runner. Pull requests exercise the candidate build. After a
merge to main, CI waits for the [official playtest](https://vonduzenstudios-create.github.io/Beyond-The-Board/)
to serve the matching entry script. It opens the character sheet, checks the
active class feature label, Nora’s 120 ft Darkvision, Savage Attacker and Greatsword mastery,
sets five temporary HP, takes seven damage and heals the two HP lost.
It takes two more damage and checks invalid Hit Die entries before
using a manual 7 to restore the missing HP during a Short Rest. During
a Long Rest the browser previews Greataxe training, checks the Cleave
instructions and missing equipment warning, then restores Javelin.
It checks the warning about expiring temporary HP and the spent Hit Die.
It changes Nora's Javelin training to Quarterstaff,
discards the change and then repeats it through completion. The Javelin
stays on the sheet without Slow and the Greatsword keeps Graze. The
browser compares Perf with the display, 60 FPS and 30 FPS settings.
It checks the scene count and compares the reported 3D pixels with
the canvas at 75%, 50% and 100% resolution. It selects 50% again
and checks that the smaller drawing buffer and full display size
survive walking, travel and three new openings in the same disposable
browser. It also checks the speed control, reopens Help to verify the choice, switches to
first person, turns with an arrow key and verifies that the on-screen
bearing changes before returning to the table. On the same page it opens the
hatch, descends to the cellar, reads the count of difficult squares in Travel
and verifies that the notice clears upstairs. It returns once by holding W
and once by facing the stair and pressing G. A third descent checks combat
on the same page. The browser enters the initiative dice, turns toward the
two steps, then uses G for an ordinary step and a difficult one. It compares
the 5 ft and 10 ft prices with the actual movement spent and verifies that
the table agrees with first person. It checks the attack warning after
Nora drops Prone and verifies it clears when she stands. In combat, it opens Journal → Quests,
compares the number of objectives to the exploration drawer, searches,
clears the filters and verifies the movement budget stays the same.
The browser changes a synthetic voice list to check the stored-only
setting and Preview. It also delivers test phrases to Dictate and checks that
editing or pausing cancels pending input. It uses no microphone or
speech service, so recognition accuracy remains unverified.

The same page reloads for Ava. She prepares Shield of Faith, Bane,
Guiding Bolt and Protection from Poison at a Long Rest, descends and
starts combat.
The browser checks the Sacred Flame preview against a restrained foe,
checks the name and slot of a Bane recipient and undoes the selection.
It changes the Bane slot and checks that Ava must select the target again.
It casts Shield of Faith and compares Armor Class in initiative and Party before and after
ending concentration. It then casts Bless and checks Guiding Bolt's
attack preview before and after ending Bless. It casts Bane and compares
the Charisma save with the d20, modifier and total in Dice history.
On Ava’s next turn the browser checks her readied counterattack in
initiative and Party and confirms cancellation leaves her action spent.
A third game prepares Burning Hands for Eli.
The browser applies paralysis to visible foes and compares the warning
on Burning Hands with the Constitution save on Thunderwave. It also
assigns three rays to one foe, then undoes the third assignment.
It switches automatic Shield on and off and compares a punch with
the matching targets in initiative. With the foes blinded, Eli tries to
hide. The browser compares his Stealth preview and result with Dice history.
The browser uses a fresh context
with no connection to a game server. This checks software behavior only.
Aldric's responses require independent live Haiku evidence. Runner graphics timings
do not establish desktop or headset performance.

### Entering damage dice by hand

Use **Start new rolls with** to choose the first method offered for
future rolls in this browser. That setting leaves the current roll
alone. Switching methods at the top changes only this roll. If browser
storage is unavailable, your preference lasts until you reload.

You can switch between **Enter my own dice** and **Roll for me**
without losing faces you entered for the same pending roll. A new
roll starts with empty fields, even when it uses the same dice.
Choose Tactical Mind separately for each eligible check.

Enter a whole number for each face. If a value is out of range, the
message names the die and its allowed range, even while other fields
are blank. Correct each marked die before choosing **Confirm dice**.

For **Savage Attacker**, enter the first weapon roll in **Set A** and
the second in **Set B**. Each set includes its critical dice. Enter any
**Extra** dice once. With **Great Weapon Fighting**, enter the faces
you rolled, including 1s and 2s. The game applies the adjustment before
it compares sets.

### Throwing dice at the table

Click **Throw on glass**, or hold the button and move the cup with the mouse.
The cup leans into a flick and stays visible at the edge of the window.
If your device requests reduced motion, the cup stays upright.
Pause before release for a gentle drop. Flick for a faster throw. Press Escape
before release to cancel the drag. The session determines the result. Once
submitted, Escape only skips playback. In first person, face clear floor
for a regular physical throw. Instant and manual rolls remain available.

You can finish a drag while unrelated updates arrive. Changing the roll,
its dice, the method or the surface cancels the drag. Start a new throw
if you still want to roll.

The tabletop glass shows up to eight physical dice in one throw. Read
longer results across the top row first, then the bottom row. A gold
ring shows which weapon set counts for Savage Attacker. In first person
the floor still fits at most four dice. A percentile pair takes two places.

If the floor needs more room, face clear ground or press **F** to
return to the table. The prompt tells you when the dice only fit on
the table. For more than eight, use the instant roll button or
**Enter my own dice**. Changing views never rolls the dice for you.

For Advantage or Disadvantage the gold ring marks the d20 that counts.
A tie marks both dice, but only one contributes to the total. An extra
die such as Bless appears separately as **BONUS** even if it shows the
same number as the kept d20.

To watch other players, turn on **Help → Watch public dice on glass**.
At the table a new public virtual roll from another player on your board
can play when the glass is free. This includes a virtual Hit Die, a
death save requested between fights and a Medicine check. For Medicine
you can watch the rescuer roll even when your character needs the help.
The same faces can take different paths
on different screens. Private, manual and automatic rolls stay out of
this presentation. Reconnecting skips old rolls. The option starts off
each time you load the page.

## Status

| Area         | Available now                                                                                                                                               | Remaining work                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Desktop play | Tavern, portal, individual board controls, miniature inspection and dragging, facing, free walking, grid combat, stairs and map travel                      | Broader device and sustained performance checks                         |
| Visibility   | Region discovery, party maps, weapon reach and creature and marked terrain cover on ranged shots                                                            | General lighting, sight, and inferred heights                           |
| Rolls        | Instant roll, manual entry, drag or click to throw on glass, clear floor throws, optional public dice playback, visible history                             | Picking up a visible die from the felt remains in the lab.              |
| Characters   | Character choice, sheets, inventory, wearing or stowing armor and shields, ammunition spending and recovery, resources, prepared spells and rests           | Six more level-five demonstration characters and their feature coverage |
| Encounters   | Initiative, difficult terrain, Extra Attack, spell targeting, conditions, reactions, damage defenses, temporary HP, recovery, death saves and stabilization | Broader tactical choices and wider Dexterity save support               |
| Adventures   | Authored objectives, gates, interactions, knowledge, handouts, escorts and endings                                                                          | Traditions remains a separate demonstration adventure.                  |
| Sessions     | WebSocket host, snapshots, journal recovery, reconnect, per-player projections and command replay                                                           | Player-facing checkpoint management and full multiplayer                |
| Speech       | Recorded opening, browser speech, dictation where available, subtitles, mute and replay                                                                     | Broader voice and spatial audio work                                    |
| VR           | Historical seated emulator path                                                                                                                             | Deferred. No headset performance claims.                                |

## Content in this milestone

The six remaining demonstration classes have neutral build tests through
level 5. These cover selected mechanics for the
[Barbarian](../packages/content/test/barbarian.json),
[Warlock](../packages/content/test/warlock.json),
[Ranger](../packages/content/test/ranger.json),
[Bard](../packages/content/test/bard.json),
[Paladin](../packages/content/test/paladin.json) and
[Sorcerer](../packages/content/test/sorcerer.json). Creating their playable
characters, original art and remaining abilities is separate work.
See [rules coverage](RULES_COVERAGE.md) for the tested features.

- **The Ratcatcher** is the published desktop playtest. Its campaign choices stay at
  level 3. The street and underground maps share connections while retaining their own
  geometry. Open streets do not imply accessible interiors.
- **The Old Crypt** (`content/adventures/proving-grounds/`) is a technical fixture for
  movement, visibility and regression replays.
- **Training Yard** is a development scenario. It exercises the four level-five builds
  without changing the main campaign's defaults.
- **Tamsin Reed** (`test-rogue`, added with R8), the level 3 test character for authored text
  modules: a Criminal Human Rogue (Thief) built from SRD 5.2.1 options, with Thieves' Tools and no
  Darkvision. Not placed in the Old Crypt, which keeps Wren.
- **Four level 5 demonstration characters** (C4, `content/creatures/demo-*.json`): Nora
  Flintmantle (Dwarf Soldier, Fighter, Champion), Finn Larkspur (Halfling Criminal, Rogue, Thief),
  Ava Marsh (Human Acolyte, Cleric, Life Domain) and Eli Vale (High Elf Sage, Wizard,
  Evoker). Mechanics built and validated from SRD 5.2.1 options; names and short stories are
  approved by the owner (2026-12-16); appearance is provisional.
