# ADR 0023: Validating proposed effects against the world

Status: Accepted. **Implemented** (phase 3 hardening after playtest log 02).
Date: 2026-12-15

## Context

The second Haiku playtest (BTB-Playtest-Log-02, two runs on 264e9f1) showed schema-valid GM
proposals that were impossible in the world, and the session accepted them:

- `applicabilityProblem` compared only `locationId`. A whole adventure location counts as one
  place, so a character could change a door or an NPC's attitude from rooms away, and a check
  against a distant target raised an alert that belonged to nobody.
- Nothing knew what a lock means. A no-roll ruling could turn `locked` into `open` or `broken`.
- There was no way to say "this item changes hands". Models and the mock GM used the nearest
  thing they could express (`environment` on the locked object) for "take the key" or "pick up
  the reliquary", which opened or broke things the player only asked to acquire.
- `ResolveWithoutRoll` applied the consequences that fit and skipped the rest, so a ruling could
  apply in part.
- `CommitCheck` did not ask whether either outcome could happen before asking for dice.
- A retried proposal that changed only its prose counted as new, so the GM could loop.
- Objective completion was inferred from the latest state change rather than recorded.

## Decision

The session validates every proposed effect against the current world, for every GM and
provider. Production code holds no adventure-specific rules; local facts come from structured
adventure data.

1. **Access** (`session/src/access.ts`). Changing an object needs the acting creature, or a
   creature acting for it (`by`), to reach it: anywhere in the same room (stepping over is
   implicit) or a path of at most 10 ft through open edges. An authored mechanism control (`at`)
   is a supported remote interaction. A creature is dealt with when it shares the actor's room,
   or when the player addressed it and it can hear (a 60 ft path where closed doors and walls
   block sound). Handing an item over needs both creatures in one room or within 10 ft. Sharing a
   location id proves nothing; room boundaries alone disprove nothing.
2. **Transitions.** Nothing changes a `broken` object. Locking needs the key. With no roll, a
   locked object opens or closes only for an agent holding its key, and is never broken. A
   mechanism moves its object from `closed` to its `opensTo` state.
3. **Custody** is its own consequence, `{ category: 'custody', item, to, from? }`, independent of
   object state and of temporary effects. Items are portable objects (`portable: true` in content)
   and keys (state `keys`, seeded from `keyHolders`). A no-roll transfer from an NPC needs that NPC
   friendly or knocked out. An item that cannot be carried is reported as impossible, never
   replaced with another change. Custody is an engine category, allowed under every GM profile,
   because it records a fact of the world rather than a ruling style. Events: `ItemTransferred`.
4. **Purpose.** Every check and no-roll ruling declares what the action is: `converse`,
   `question`, `acquire`, `give`, `operate`, `force`, `search` or `other`. Conversation,
   questions and searches change neither objects nor custody; acquiring or giving changes no
   object state; operating never breaks.
5. **Whole proposals.** A no-roll ruling is simulated in full and rejected whole when any effect
   is impossible. A check's bounds must be reachable, and both outcome lists are simulated before
   dice are requested; nothing (roll, alert, fact) happens for a refused check. Effects are
   checked again at commit.
6. **Repeated checks.** A check with the same actor, room, ability, skill, advantage, situational
   modifier and permitted effects as the last failed one is refused until the approach, cost or
   circumstance changes. Amended 2026-12-16 after a live regression: the circumstances are what
   the check is about, recorded when it is committed (`stakes`: the attitude, object state,
   holders, knowers, the presence of each bounded effect on each bounded target, names and state
   values its bounds can change, `checkStakes`). If
   any of them differs now, for instance because the failure itself turned the NPC hostile, the
   check is not a repeat. Entity revisions are not used, since walking about or an unrelated
   handover also moves them. Saves from before this keep the earlier rule.
7. **Objective once.** When the authored `completeWhen` (object state, and optionally
   `carriedByParty`) first holds, `ObjectiveCompleted` is recorded once in state.
8. **Labelled rejections.** Each reason starts with its kind: "Not permitted" (the profile does
   not allow the category), "Exceeds a bound", "Does not follow from the action" (purpose),
   "Not possible now" (access, transition, custody) or "Repeats a settled check". It names the
   current state and the proposed change. The orchestrator compares retries with prose removed,
   so a reworded identical proposal counts as a repeat.

Protocol 7 adds the two events, `purpose` on `ResolveWithoutRoll` and on check specs, `keys` on
party creature views and `carriedBy` on object views. Saves from protocol 6 load with content
defaults (keys from `keyHolders`, nothing carried, objective from its condition).

## Consequences

- Fixes generalize: tests pair each Old Crypt replay with an independent fixture (different
  rooms, NPCs, items and wording), change one fact to show the ruling change, and include
  legitimate exceptions (a remote winch, an addressed NPC in earshot, a friendly helper).
- Some playtest problems stay data or authoring gaps (listed in the PR): the Old Crypt reliquary
  is not marked portable, its objective text asks for recovery but `completeWhen` checks only its
  state, and a door's state description cannot differ by side.
- Which party a failure effect falls on is still guided by the prompt. The engine checks that the
  effect is possible, not that it is the fitting one.
- Declaration-time range for `interact` intents is still 10 ft in a straight line; adjudication
  allows the whole room. Unifying them is future work.
- This is not an inventory, scripting language or combat system. Carried objects have no weight,
  slots or use rules.

## Addendum (proposed, 2026-12-16): completed check answers

Status: **Proposed**, for review with ADR 0030. Not implemented.

ADR 0030 proposes that the GM model may leave out a check's `permitted` bounds and its `ability`
when a skill implies it, and that the orchestrator completes the check before validation. It
amends this ADR's committed-bounds rule as follows, and changes nothing else here:

- **Exactness comes from the committed outcome, not the bounds.** When `permitted` is absent, the
  check is committed (`interpretation: "committed"`): after the roll the session applies exactly
  the committed success or failure list, every field as written, as on path B. Interpretation
  never runs for it.
- **The derived bounds are only for validation.** One bound per outcome consequence, never merged,
  so the check passes the same "every outcome inside `permitted`" rule as any other. A bound
  cannot express everything a consequence holds (an attitude bound admits either direction; most
  bounds leave out `knownBy`, `private`, `apply`, `from` or `by`; ADR 0030 section 3 lists them).
  That is why exactness must not rest on them.
- **Configuration cannot reopen interpretation.** The derived flag comes from the raw answer and
  forces `committed` after configuration is applied; the session already refuses interpretation
  of a committed check, and journal replay restores the committed spec without consulting
  configuration.
- **Written bounds are unchanged.** A GM that wants room to interpret writes `permitted`, which is
  validated, and interpreted under configuration, as now.
- **The session is unchanged.** It still receives one complete `CheckSpec` and runs every check
  in this ADR (access, transitions, custody, purpose, whole-proposal simulation, repeated checks,
  labelled rejections) on it.
- **Recovery is deterministic.** The raw answer is recorded; completion depends only on that
  answer and the NPC attitudes in the attempt's basis, so replay completes it identically.
