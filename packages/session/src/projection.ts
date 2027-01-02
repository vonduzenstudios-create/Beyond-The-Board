import { adventureAt } from './world';
import { recoveryRoll } from '@btb/protocol';
import { canUseTacticalMind } from './adjudication/resolution';
import { knownGate } from './handlers/arrival';
import { deathSaveRequest, survivalOf } from './survival';
import { canSpare, canStabilize, healingTouch } from './handlers/survival';
import { offersFor } from './offers';
import { campFor } from './handlers/rest';
import { companionFor } from './handlers/familiar';
import { extendedBook } from './handlers/extended';
import {
  spellChoices,
  preserveLifeChoices,
  divineSparkChoices,
  layOnHandsChoices,
} from './combat-choices';
import {
  combatSkillCheck,
  spellSaveDc,
  armorClassOf,
  effectOn,
  energyWard,
  movementCostFactor,
  halfSpeedFeet,
  hasNimbleness,
} from './combat-tools';
import { footprintCells, isBloodied, combatSpellRule, initialSpellSaveAbility } from '@btb/rules';
import { isConscious, profileOf } from './vitality';
import { activeRage, canUsePrimalKnowledge, rageAction, rageDamage } from './rage';
import { changeCost, gearBusy, gearOf, spellSupplies } from './gear';
import { recoverable } from './ammunition';
import { combatLoadout, spellAttack } from './combat-magic';
import { anchorCellAt, positionForAnchor } from '@btb/spatial';
import { eligibleCharacterTemplates } from '@btb/content';
import type {
  AdjudicationView,
  CombatEffect,
  CreatureView,
  EncounterView,
  GameEvent,
  ObjectView,
  LocationView,
  PlayerSummary,
  PlayerView,
} from '@btb/protocol';
import { stateValue } from './adventure-state';
import { canSee, type RecordedEvent } from './audience';
import {
  combatSpeed,
  hasAttackAlly,
  sneakDice,
  cunningPoisonDc,
  cunningTripDc,
  masteryPushDirection,
  lightAttack,
  versatileAttack,
  extraAttackIndex,
  canReckless,
  canUseSavageAttacker,
  canGreatWeaponFight,
  findAttack,
  weaponReach,
  rangedCover,
  coverGroups,
  interferesWithRangedAttacks,
  departureRisks,
  attackOptions,
  damageText,
  hitPointsOf,
  involvesUnseenFoe,
  isDown,
} from './combat';
import { adjacentOpen } from './combat-paths';
import { effectiveSettings } from './adjudication/common';
import { disguiseHolds, disguiseOf, shownName } from './disguise';
import { keyHoldersOf } from './adjudication/consequences';
import { objectCellsNow } from './access';
import {
  isCellVisibleToParty,
  isCreatureVisibleToParty,
  isObjectVisibleToParty,
  objectCells,
  partyMapView,
  partyKnownMap,
  distanceFeet,
  creatureFootprint,
} from './knowledge';
import {
  activeAdjudication,
  holderKey,
  knowledgeOf,
  type CreatureRecord,
  type HolderKey,
  type PlayerRecord,
  type SessionState,
} from './state';
import { requireLocation, requireTemplate, type SessionWorld } from './world';

/** Party labels show the initiative round of expiry. Do not include caster identities.
 * Equal wards share a label. Only the currently effective energy choice counts. */
function wardExpiry(effect: CombatEffect, visible: readonly CombatEffect[], round: number) {
  let end = 0;
  for (const other of visible) {
    if (other.kind !== effect.kind) continue;
    if (!other.duration) return '';
    end = Math.max(end, other.round + other.duration);
  }
  return end > round ? ' · ends by round ' + end : ' · ends this round';
}

function occupiedLocations(world: SessionWorld, state: SessionState, player: PlayerRecord) {
  const playerId = player.playerId;
  const occupied = new Set<string>();
  for (const id of player.characterIds) {
    const creature = state.creatures[id];
    if (creature?.controlledBy === playerId) occupied.add(creature.locationId);
  }
  if (!occupied.size) occupied.add(world.adventure.startLocationId);
  return occupied;
}

function summarize(player: PlayerRecord): PlayerSummary {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    isHost: player.isHost,
    characterIds: [...player.characterIds],
  };
}

/** Build each board with the same knowledge and audience filters. */
function projectLocation(
  world: SessionWorld,
  state: SessionState,
  player: PlayerRecord,
  locationId: string,
): LocationView {
  const playerId = player.playerId;
  const offers = player.characterIds.flatMap((id) =>
    state.creatures[id]?.controlledBy === playerId && state.creatures[id]?.locationId === locationId
      ? offersFor(world, state, id)
      : [],
  );
  const location = requireLocation(world, locationId);
  const placements = new Map(
    world.adventure.placements.map((placement) => [placement.entityId, placement]),
  );

  const holders = holdersOf(state, playerId);
  const creatures: CreatureView[] = Object.values(state.creatures)
    .filter(
      (creature) =>
        creature.locationId === locationId && isCreatureVisibleToParty(world, state, creature),
    )
    .sort((a, b) => a.entityId.localeCompare(b.entityId))
    .map((creature): CreatureView => {
      const template = requireTemplate(world, creature.templateId);
      const npc = placements.get(creature.entityId)?.npc;
      // The combat roster also includes escorted allies. This publicly
      // visible HP increase reveals no allegiance or underlying template.
      const alliedInCombat =
        !!creature.aid &&
        state.encounter?.combatants.some(
          (c) => c.creatureId === creature.entityId && c.side === 'party' && !c.fled,
        );
      if (disguiseHolds(world, state, creature.entityId, holders)) {
        // What it passes for, and nothing that tells what it is (ADR 0024, R5): no template (its
        // miniature and voice would say), no allegiance or attitude, no speed. Where it stands
        // and how big it is stay true: the board is the same for everyone.
        const disguise = disguiseOf(world, creature.entityId)!;
        return {
          entityId: creature.entityId,
          name: disguise.name,
          faction: 'neutral',
          size: template.size,
          position: { ...creature.position },
          controlledBy: creature.controlledBy,
          description: disguise.description,
          effects: [...creature.effects],
          // Who it walks beside is plain to see, whatever it passes for (R6).
          ...(alliedInCombat ? { hitPointBonus: creature.aid } : {}),
          ...(creature.escortedBy !== undefined ? { escortedBy: creature.escortedBy } : {}),
        };
      }
      const gear =
        creature.controlledBy === playerId && creature.faction === 'party' && template.character
          ? gearOf(world, creature).map((entry) => ({ ...entry, cost: changeCost(world, entry) }))
          : undefined;
      const supplies = gear ? spellSupplies(world, creature) : undefined;
      const recoverableAmmo =
        gear &&
        creature.searchLocation === creature.locationId &&
        !gearBusy(state, creature) &&
        isConscious(world, creature)
          ? recoverable(world, creature).count
          : 0;
      const survival = survivalOf(world, creature);
      const touch = gear ? healingTouch(world, state, creature) : undefined;
      const rescuersFor = (fastKit = false) =>
        survival?.status === 'dying'
          ? player.characterIds.filter((id) => {
              const actor = state.creatures[id];
              return (
                actor?.controlledBy === playerId &&
                canStabilize(world, state, actor, creature, fastKit)
              );
            })
          : [];
      const rescuers = rescuersFor();
      const fastKitRescuers = state.encounter ? rescuersFor(true) : [];
      const spareRescuers =
        !state.encounter && survival?.status === 'dying'
          ? player.characterIds.filter((id) => {
              const actor = state.creatures[id];
              return actor?.controlledBy === playerId && canSpare(world, state, actor, creature);
            })
          : [];
      return {
        ...(gear ? { gear } : {}),
        ...(supplies?.length ? { spellSupplies: supplies } : {}),
        ...(recoverableAmmo ? { recoverableAmmo } : {}),
        ...(gear && !gearBusy(state, creature) && isConscious(world, creature)
          ? { canEquip: true as const }
          : {}),
        ...(survival ? { survival } : {}),
        ...(touch ? { healingTouch: touch } : {}),
        ...(survival &&
        survival.status !== 'dead' &&
        creature.controlledBy === playerId &&
        !state.encounter &&
        !state.attention &&
        !state.casting &&
        state.gameMasterId
          ? {
              canResolveSurvival: true as const,
              ...(survival.status === 'dying'
                ? { deathSave: deathSaveRequest(state, creature.entityId) }
                : {}),
            }
          : {}),
        ...(rescuers.length
          ? {
              rescuers,
              medicineChecks: rescuers.map((rescuerId) => ({
                rescuerId,
                request: combatSkillCheck(world, state, state.creatures[rescuerId]!, 'medicine'),
              })),
            }
          : {}),
        ...(fastKitRescuers.length ? { fastKitRescuers } : {}),
        ...(spareRescuers.length ? { spareRescuers } : {}),
        entityId: creature.entityId,
        templateId: creature.templateId,
        name: creature.name ?? template.name,
        // Drawn from this, not from client content: a private adventure's creatures are not in
        // any client bundle (ADR 0024 §6).
        ...(creature.masteryWeapons && creature.controlledBy === playerId
          ? { masteryWeapons: creature.masteryWeapons }
          : {}),
        ...(creature.preparation && creature.controlledBy === playerId
          ? { preparation: creature.preparation }
          : {}),
        miniature: template.miniature,
        faction: creature.faction,
        size: template.size,
        speedFeet: creature.exhaustion
          ? (profileOf(world, creature)?.speedFeet ?? 0)
          : template.speedFeet,
        ...(creature.controlledBy === playerId && creature.hitDiceUsed?.length
          ? { hitDiceUsed: creature.hitDiceUsed }
          : {}),
        ...(creature.exhaustion ? { exhaustion: creature.exhaustion } : {}),
        position: { ...creature.position },
        controlledBy: creature.controlledBy,
        ...(creature.attitude !== undefined ? { attitude: creature.attitude } : {}),
        ...(npc ? { description: npc.description } : {}),
        effects: [...creature.effects],
        ...(creature.escortedBy !== undefined ? { escortedBy: creature.escortedBy } : {}),
        ...(isDown(world, creature) ? { down: true } : {}),
        ...(creature.faction === 'party' && creature.temporaryHp
          ? { temporaryHp: creature.temporaryHp }
          : {}),
        ...((creature.faction === 'party' || alliedInCombat) && creature.aid
          ? { hitPointBonus: creature.aid }
          : {}),
        ...(creature.faction === 'party' && creature.expended
          ? {
              expended: {
                hitPointsLost: creature.expended.hitPointsLost,
                spellSlots: { ...creature.expended.spellSlots },
                uses: { ...creature.expended.uses },
              },
            }
          : {}),
        ...(creature.faction === 'party'
          ? {
              keys: world.adventure.objects
                .filter((object) =>
                  keyHoldersOf(world, state, object.id).includes(creature.entityId),
                )
                .map((object) => object.id),
            }
          : {}),
      };
    });

  const carrierOf = (id: string) => {
    const carrier = state.objects[id]?.carriedBy;
    return carrier ? state.creatures[carrier] : undefined;
  };
  const objects: ObjectView[] = adventureAt(world, locationId)
    .objects.filter((object) => {
      const carrier = carrierOf(object.id);
      if (carrier) {
        return (
          carrier.locationId === locationId &&
          (carrier.faction === 'party' || isCreatureVisibleToParty(world, state, carrier))
        );
      }
      return object.locationId === locationId && isObjectVisibleToParty(world, state, object);
    })
    .map((object) => {
      const carrier = carrierOf(object.id);
      return {
        id: object.id,
        name: object.name,
        description: object.description,
        state: state.objects[object.id]?.state ?? object.state,
        cells: carrier
          ? objectCellsNow(world, state, object).cells.slice(0, 1)
          : objectCells(object),
        kind: object.place.kind,
        ...(object.use ? { use: object.use } : {}),
        ...(carrier ? { carriedBy: carrier.entityId } : {}),
      };
    });

  const map = partyMapView(world, state, locationId);
  const stairs = location.definition.stairs
    ?.filter(
      (s) =>
        knownGate(world, state, s, locationId) &&
        [s.from, s.via].every((id) => map.regions.some((r) => r.id === id)),
    )
    .map(({ from, via, label, toLocationId }) => ({
      from,
      via,
      label,
      ...(toLocationId ? { acrossMaps: true } : {}),
    }));
  return {
    location: {
      id: locationId,
      name: location.definition.name,
      map,
      ...(stairs?.length ? { stairs } : {}),
    },
    creatures,
    objects,
    companions: Object.values(state.creatures)
      .filter((c) => c.controlledBy === playerId && c.locationId === locationId && c.familiar)
      .flatMap((c) => companionFor(world, state, c) ?? []),
    ...(!state.encounter
      ? {
          camps: Object.values(state.creatures)
            .filter((c) => c.controlledBy === playerId && c.locationId === locationId)
            .flatMap((c) => campFor(world, c) ?? []),
          extendedBooks: Object.values(state.creatures)
            .filter((c) => c.controlledBy === playerId && c.locationId === locationId)
            .flatMap((c) => extendedBook(world, state, c) ?? []),
        }
      : {}),
    ...(offers.length ? { offers } : {}),
    ...(state.encounter?.locationId === locationId
      ? { encounter: encounterView(world, state, playerId) }
      : {}),
  };
}

/** Knowledge holders whose knowledge reaches this player: the party and their own characters. */
function holdersOf(state: SessionState, playerId: string): HolderKey[] {
  const own = Object.values(state.creatures)
    .filter((creature) => creature.controlledBy === playerId)
    .map((creature) => holderKey({ kind: 'character', characterId: creature.entityId }));
  return ['party', ...own];
}

/**
 * Builds everything one player may know. This is the only path from authoritative state to a
 * client; anything not copied here (RNG, secret regions, unseen creatures, NPC motives, committed
 * bounds, other characters' private knowledge) cannot leak.
 */
export function projectForPlayer(
  world: SessionWorld,
  state: SessionState,
  playerId: string,
): PlayerView {
  const player = state.players[playerId];
  if (!player) throw new Error(`Unknown player "${playerId}"`);
  const occupied = occupiedLocations(world, state, player);
  const locations = [...occupied].map((id) => projectLocation(world, state, player, id));
  const settings = effectiveSettings(world, state);
  const holders = holdersOf(state, playerId);
  const ending = world.adventure.endings.find((candidate) => candidate.id === state.endingId);
  const journal: PlayerView['journal'] = [];
  // One discovery per secret for each viewer (task #87): knowledge records stay separate (ADR
  // 0027), but a secret both the party and this player's character know is listed once, as the
  // party's, since the whole table shares it now. The party is first among the holders.
  const listedSecrets = new Set<string>();
  for (const key of holders) {
    const record = knowledgeOf(state, key);
    for (const secretId of record.discoveredSecrets) {
      if (listedSecrets.has(secretId)) continue;
      listedSecrets.add(secretId);
      const secret = world.adventure.secrets.find((candidate) => candidate.id === secretId);
      if (secret)
        journal.push({
          kind: 'discovery',
          title: secret.name,
          text: secret.clue,
          private: key !== 'party',
        });
    }
    for (const fact of record.facts) {
      journal.push({
        kind: 'fact',
        title: fact.category,
        text: fact.text,
        private: key !== 'party',
      });
    }
    for (const told of record.told) {
      // Someone who has since departed (R8 engine fixes) still said it.
      const npc = state.creatures[told.npcId] ?? state.departed?.[told.npcId];
      journal.push({
        kind: 'told',
        title: npc ? shownName(world, state, npc, holders) : told.npcId,
        text: told.text,
        private: key !== 'party',
      });
    }
  }

  // A handout reaches whoever knows its secret (R7): the party's copy for the table, a
  // character's own copy for its player alone.
  const handouts: PlayerView['handouts'] = [];
  for (const handout of world.handouts) {
    const holder = holders.find((key) =>
      knowledgeOf(state, key).discoveredSecrets.includes(handout.revealedBy),
    );
    if (holder === undefined) continue;
    handouts.push({
      id: handout.id,
      title: handout.title,
      text: handout.text,
      private: holder !== 'party',
    });
  }

  return {
    ...locations[0]!,
    locations,
    seq: state.lastSeq,
    sessionId: state.sessionId,
    adventureId: state.adventureId,
    you: summarize(player),
    players: Object.values(state.players)
      .sort((a, b) => a.playerId.localeCompare(b.playerId))
      .map(summarize),
    gameMasterId: state.gameMasterId,
    ...(state.pausedByHost ? { pausedByHost: true as const } : {}),
    ...(state.pauseRevision ? { pauseRevision: state.pauseRevision } : {}),
    characterChoices: characterChoicesOf(world, state, player.characterIds),
    campaignSettings: { effective: settings, overrides: { ...state.campaignOverrides } },
    // GM-only objectives and state values never reach a client (ADR 0024).
    objectives: world.objectives
      .filter((objective) => objective.visibility === 'party')
      .map((objective) => ({
        id: objective.id,
        text: objective.text,
        optional: objective.optional,
        complete: state.objectivesCompleted.includes(objective.id),
      })),
    adventureState: world.adventure.state
      .filter((variable) => variable.visibility === 'party')
      .map((variable) => ({
        id: variable.id,
        label: variable.label,
        value: stateValue(world, state, variable.id)!,
      })),
    ending: ending ? { id: ending.id, text: ending.text } : null,
    attention: state.attention
      ? {
          adjudicationId: state.attention.adjudicationId,
          characterId: state.attention.actorId,
          phase: state.attention.phase,
        }
      : null,
    adjudication: adjudicationView(world, state, playerId),
    queue: state.actionQueue.map((entry) =>
      entry.playerId === playerId
        ? { characterId: entry.characterId, queueId: entry.queueId, command: entry.command }
        : { characterId: entry.characterId },
    ),
    journal,
    handouts,
    chronicle: state.chronicle
      .filter((entry) => holders.includes(holderKey(entry.holder)))
      .map((entry) => ({
        adjudicationId: entry.adjudicationId,
        text: entry.text,
        private: entry.holder.kind !== 'party',
        ...(entry.seq !== undefined ? { seq: entry.seq } : {}),
      })),
    transcript: state.transcript
      .filter(
        (entry) =>
          holders.includes(holderKey(entry.holder)) &&
          (entry.item.kind !== 'room' || occupied.has(entry.item.locationId)),
      )
      .map((entry) => ({
        seq: entry.seq,
        private: entry.holder.kind !== 'party',
        item: JSON.parse(JSON.stringify(entry.item)) as typeof entry.item,
      })),
  };
}

/**
 * The fight as one player sees it (ADR 0035): the party's side with exact Hit Points and Armor
 * Class, foes only as hurt as they look (Bloodied is half or fewer, SRD 5.2.1 p. 16).
 */
/** Shared player projection. Only call while an encounter is active. */
export function encounterView(
  world: SessionWorld,
  state: SessionState,
  playerId: string,
): EncounterView {
  const encounter = state.encounter!;
  const byId = new Map(encounter.combatants.map((c) => [c.creatureId, c]));
  const ordered =
    encounter.order.length > 0 ? encounter.order.map((id) => byId.get(id)!) : encounter.combatants;
  const turn = encounter.turn;
  const controls = (id: string) => state.creatures[id]?.controlledBy === playerId;
  function readyLabel(effect: CombatEffect) {
    const actor = state.creatures[effect.creatureId];
    if (
      !actor ||
      actor.familiarOf ||
      actor.faction !== 'party' ||
      effect.targetId !== effect.creatureId ||
      !controls(effect.creatureId) ||
      !effect.detail ||
      (effect.source && effect.source !== 'counter')
    )
      return 'ready';
    // Look up the weapon committed to the effect. The player may
    // have switched their selection for a subsequent attack.
    const attack = findAttack(world, actor, effect.detail);
    return attack
      ? 'Ready · ' +
          attack.name +
          (effect.source === 'counter'
            ? ' · after a foe attacks you'
            : ' · when a foe enters visible reach')
      : 'ready';
  }
  // A spell affecting several creatures has one caster and one timer.
  // Retain the first effect for each caster, without exposing recipients.
  const focusByCaster = new Map<string, CombatEffect>();
  for (const effect of encounter.effects ?? [])
    if (effect.concentration && !focusByCaster.has(effect.creatureId))
      focusByCaster.set(effect.creatureId, effect);
  const focus = turn && focusByCaster.get(turn.creatureId);
  const concentrationFor = (id: string) => {
    const effect = focusByCaster.get(id);
    if (!effect?.duration || !controls(id)) return;
    const spell = world.content.spells.get(
      effect.kind === 'paralyzed' && effect.source === 'hold-person' ? 'hold-person' : effect.kind,
    );
    const rounds = effect.round + effect.duration - encounter.round;
    if (spell && rounds >= 0) return { name: spell.name, rounds };
    return;
  };
  const turnFocus = turn && concentrationFor(turn.creatureId);
  const turnCreature = turn ? state.creatures[turn.creatureId] : undefined;
  const paralyzed = !!turn && !!effectOn(state, turn.creatureId, 'paralyzed');
  const restrained = !!turn && !!effectOn(state, turn.creatureId, 'restrained');
  const attackMap =
    turnCreature && !paralyzed && controls(turnCreature.entityId)
      ? partyKnownMap(world, state, turnCreature.locationId)
      : undefined;
  const loadout =
    turnCreature && !paralyzed && controls(turnCreature.entityId)
      ? combatLoadout(world, turnCreature)
      : undefined;
  const canEscape = !!(
    turnCreature &&
    loadout &&
    effectOn(state, turnCreature.entityId, 'grapple')?.dc
  );
  const primalKnowledge = !!(
    turn &&
    !turn.actionUsed &&
    turnCreature &&
    loadout &&
    canUsePrimalKnowledge(world, state, turnCreature)
  );
  // Only inspect the acting character. Revealing whether an enemy
  // sees them could give away observers outside the party's view.
  const hideChecks =
    turn &&
    turnCreature &&
    loadout &&
    !encounter.roll &&
    !state.attention &&
    (!turn.actionUsed || (loadout.cunningAction && !turn.bonusUsed))
      ? {
          stealth: combatSkillCheck(world, state, turnCreature, 'stealth'),
          ...(primalKnowledge
            ? {
                primalStealth: combatSkillCheck(
                  world,
                  state,
                  turnCreature,
                  'stealth',
                  undefined,
                  true,
                ),
              }
            : {}),
        }
      : undefined;
  const escapeChecks =
    turn && turnCreature && canEscape && !turn.actionUsed && !encounter.roll && !state.attention
      ? {
          athletics: combatSkillCheck(world, state, turnCreature, 'athletics', 'escape-grapple'),
          acrobatics: combatSkillCheck(world, state, turnCreature, 'acrobatics', 'escape-grapple'),
          ...(primalKnowledge
            ? {
                primalAcrobatics: combatSkillCheck(
                  world,
                  state,
                  turnCreature,
                  'acrobatics',
                  'escape-grapple',
                  true,
                ),
              }
            : {}),
        }
      : undefined;
  const withdrawFeet =
    turnCreature && loadout?.cunningWithdraw && !encounter.roll && !state.attention
      ? halfSpeedFeet(world, state, turnCreature)
      : 0;
  const athleteFeet =
    turnCreature &&
    turn?.criticalMoveId &&
    loadout?.remarkableAthlete &&
    !encounter.roll &&
    !state.attention
      ? halfSpeedFeet(world, state, turnCreature)
      : 0;
  const shiftFeet =
    turnCreature &&
    turn &&
    loadout?.tacticalShift &&
    loadout.secondWind &&
    !turn.bonusUsed &&
    !encounter.roll &&
    !state.attention
      ? halfSpeedFeet(world, state, turnCreature)
      : 0;
  // A foe out of the party's sight is left out, and so is its turn (ADR 0035).
  const unseen = (id: string) => involvesUnseenFoe(world, state, id);
  // Use only the party's map and visible combatants. Do not name obstructions.
  const from = turnCreature ? creatureFootprint(world, turnCreature) : [];
  const cover =
    turnCreature && attackMap ? rangedCover(world, state, turnCreature, attackMap) : undefined;
  // Only a known, open adjacent square can add a warning. The actual
  // attack always checks the full board and resolves cancelling effects.
  const enemyClose =
    turnCreature &&
    attackMap &&
    ordered.some((c) => {
      if (c.side !== 'foes' || c.fled || unseen(c.creatureId)) return false;
      const foe = state.creatures[c.creatureId];
      return (
        foe &&
        !effectOn(state, c.creatureId, 'hidden') &&
        adjacentOpen(attackMap, creatureFootprint(world, foe), from) &&
        interferesWithRangedAttacks(world, state, turnCreature, foe)
      );
    });
  const risk =
    turnCreature && attackMap && !restrained && !encounter.roll && !state.attention
      ? departureRisks(world, state, turnCreature, attackMap)
      : {};
  const blockedAdjacentTargets = attackMap
    ? ordered.flatMap((c) => {
        if (c.side !== 'foes' || c.fled || unseen(c.creatureId)) return [];
        const target = state.creatures[c.creatureId];
        if (!target || !isConscious(world, target)) return [];
        const to = creatureFootprint(world, target);
        return distanceFeet(from, to) <= 5 && !adjacentOpen(attackMap, from, to)
          ? [c.creatureId]
          : [];
      })
    : [];
  const fledOrSeen = (c: (typeof ordered)[number]) =>
    c.fled
      ? c.witnessedFlight === true
      : !unseen(c.creatureId) &&
        !(
          state.creatures[c.creatureId]?.familiarOf && isDown(world, state.creatures[c.creatureId]!)
        );
  return {
    encounterId: encounter.encounterId,
    name: encounter.name,
    round: encounter.round,
    combatants: ordered.filter(fledOrSeen).map((c) => {
      const creature = state.creatures[c.creatureId];
      const hp = creature ? hitPointsOf(world, creature) : undefined;
      const down = !!creature && !isConscious(world, creature);
      const visibleEffects = (encounter.effects ?? []).filter(
        (e) =>
          e.targetId === c.creatureId &&
          (e.kind !== 'protection-from-energy' || energyWard(state, c.creatureId) === e) &&
          !['reaction', 'shield-auto', 'uncanny-auto'].includes(e.kind),
      );
      const expires = (effect: CombatEffect) =>
        c.side === 'party' ? wardExpiry(effect, visibleEffects, encounter.round) : '';
      const status = c.fled ? 'fled' : down ? 'down' : 'fighting';
      const concentration =
        status === 'fighting' && c.side === 'party' && !creature?.familiarOf
          ? c.creatureId === turn?.creatureId
            ? turnFocus
            : concentrationFor(c.creatureId)
          : undefined;
      // Replacing concentration removes only this caster's effects.
      // Don't send effect sources or make a hidden target discoverable.
      const retainedRollEffect =
        loadout &&
        !c.fled &&
        (focus?.kind === 'bless' || focus?.kind === 'bane') &&
        !visibleEffects.some((e) => e.kind === 'hidden') &&
        visibleEffects.some(
          (e) => e.kind === focus.kind && (e.creatureId !== focus.creatureId || !e.concentration),
        )
          ? focus.kind
          : undefined;
      const measure =
        attackMap &&
        turnCreature &&
        creature &&
        !c.fled &&
        creature !== turnCreature &&
        creature.locationId === turnCreature.locationId &&
        !effectOn(state, c.creatureId, 'hidden') &&
        (from.length > 1 || footprintCells(requireTemplate(world, creature.templateId).size) > 1) &&
        isCreatureVisibleToParty(world, state, creature);
      const to = measure ? creatureFootprint(world, creature) : undefined;
      const health = down
        ? 'down'
        : !hp || hp.lost === 0
          ? 'unhurt'
          : isBloodied(hp.lost, hp.maximum)
            ? 'bloodied'
            : 'hurt';
      return {
        creatureId: c.creatureId,
        side: c.side,
        ...(retainedRollEffect ? { retainedRollEffect } : {}),
        ...(concentration ? { concentrationDetail: concentration } : {}),
        ...(from.length && to?.length ? { footprintDistanceFeet: distanceFeet(from, to) } : {}),
        ...(!c.fled && (down || effectOn(state, c.creatureId, 'paralyzed'))
          ? { incapacitated: true as const }
          : {}),
        // A counterattack targets the foe. Attribute its cost to the reactor.
        ...(status === 'fighting' &&
        c.side === 'party' &&
        controls(c.creatureId) &&
        !creature?.familiarOf &&
        encounter.effects?.some((e) => e.kind === 'reaction' && e.creatureId === c.creatureId)
          ? { reactionSpent: true as const }
          : {}),
        conditions: [
          ...visibleEffects
            .filter(
              (e, i, all) =>
                (e.kind !== 'sap' &&
                  e.kind !== 'bane' &&
                  e.kind !== 'slow' &&
                  e.kind !== 'shocking-grasp' &&
                  e.kind !== 'longstrider' &&
                  e.kind !== 'shield-of-faith' &&
                  e.kind !== 'protection-from-poison' &&
                  e.kind !== 'poisoned') ||
                i === all.findIndex((v) => v.kind === e.kind),
            )
            .map((e) =>
              e.kind === 'mirror-image'
                ? 'Mirror Image · ' + e.value + (e.value === 1 ? ' duplicate' : ' duplicates')
                : e.kind === 'longstrider'
                  ? 'Longstrider · +10 ft Speed'
                  : e.kind === 'protection-from-poison'
                    ? 'Protection from Poison · Poison resistance and save Advantage' + expires(e)
                    : e.kind === 'innate-sorcery'
                      ? 'Innate Sorcery · Sorcerer attacks have Advantage · spell DC +1'
                      : e.kind === 'protection-from-energy'
                        ? 'Protection from Energy · ' + e.detail + ' resistance' + expires(e)
                        : e.kind === 'shield-of-faith'
                          ? 'Shield of Faith · +2 AC' + expires(e)
                          : e.kind === 'rage'
                            ? 'Rage · physical Resistance · no spells'
                            : e.kind === 'reckless'
                              ? 'Reckless Attack · incoming attacks have Advantage'
                              : e.kind === 'shocking-grasp'
                                ? 'Shocking Grasp · No Opportunity Attacks until next turn'
                                : e.kind === 'sap'
                                  ? 'Sap · next attack at Disadvantage'
                                  : e.kind === 'slow'
                                    ? 'Slow · Speed reduced by 10 ft'
                                    : e.kind === 'guidance'
                                      ? 'guidance · ' + e.detail?.replaceAll('-', ' ')
                                      : e.kind === 'ready' && status === 'fighting'
                                        ? readyLabel(e)
                                        : e.kind.replaceAll('-', ' '),
            ),
          ...(creature?.exhaustion ? ['Exhaustion ' + creature.exhaustion] : []),
          ...(creature?.aid ? ['aid'] : []),
          ...(creature?.mageArmor ? ['mage armor'] : []),
        ],
        ...(c.initiative !== null ? { initiative: c.initiative } : {}),
        status,
        health,
        ...(c.side === 'party' && hp && creature
          ? {
              hitPoints: {
                current: hp.maximum - hp.lost,
                maximum: hp.maximum,
                ...(creature.temporaryHp ? { temporary: creature.temporaryHp } : {}),
              },
              armorClass: armorClassOf(world, state, creature),
            }
          : {}),
      };
    }),
    turn:
      turn && !unseen(turn.creatureId)
        ? {
            turnId: turn.turnId,
            creatureId: turn.creatureId,
            movementLeftFeet: paralyzed || restrained ? 0 : turn.movementLeftFeet,
            ...(controls(turn.creatureId)
              ? { movementCostFactor: movementCostFactor(world, state, turn.creatureId) }
              : {}),
            ...(turnCreature && controls(turn.creatureId) && hasNimbleness(world, turnCreature)
              ? { halflingNimbleness: true as const }
              : {}),
            ...risk,
            ...(paralyzed ? { paralyzed: true, speedFeet: 0 } : {}),
            ...(turnCreature && loadout
              ? {
                  speedFeet: combatSpeed(world, state, turnCreature),
                  hasAttackAlly: hasAttackAlly(world, state, turn.creatureId),
                  ...(blockedAdjacentTargets.length ? { blockedAdjacentTargets } : {}),
                  canEscape,
                  ...(hideChecks ? { hideChecks } : {}),
                  ...(escapeChecks ? { escapeChecks } : {}),
                  ...(primalKnowledge ? { primalKnowledge: true as const } : {}),
                }
              : {}),
            actionUsed: turn.actionUsed,
            ...(turn.extraAttacks?.length ? { extraAttacks: turn.extraAttacks.length } : {}),
            bonusUsed: turn.bonusUsed,
            slotUsed: turn.slotUsed,
            disengaged: turn.disengaged,
            cunningAction: loadout?.cunningAction,
            ...(loadout?.handsPool !== undefined && turnCreature
              ? { layOnHands: layOnHandsChoices(world, state, turnCreature, loadout.handsPool) }
              : {}),
            ...(loadout?.preserveLife?.level && turnCreature
              ? {
                  preserveLife: preserveLifeChoices(
                    world,
                    state,
                    turnCreature,
                    loadout.preserveLife,
                  ),
                }
              : {}),
            ...(loadout?.divineSpark && turnCreature
              ? { divineSpark: divineSparkChoices(world, state, turnCreature, loadout.divineSpark) }
              : {}),
            ...(loadout?.secondWind ? { secondWind: loadout.secondWind } : {}),
            ...(shiftFeet >= 5 ? { tacticalShiftFeet: shiftFeet } : {}),
            ...(turn.withdrawId && withdrawFeet >= 5
              ? { withdraw: { id: turn.withdrawId, feet: withdrawFeet } }
              : {}),
            ...(turn.criticalMoveId && athleteFeet >= 5
              ? { criticalMove: { id: turn.criticalMoveId, feet: athleteFeet } }
              : {}),
            ...(turnCreature &&
            loadout?.innateSorcery &&
            !turn.bonusUsed &&
            !effectOn(state, turnCreature.entityId, 'innate-sorcery')
              ? { innateSorcery: loadout.innateSorcery }
              : {}),
            ...(turnCreature && loadout?.rages !== undefined
              ? { rage: rageAction(world, state, turnCreature, loadout.rages) }
              : {}),
            ...(loadout?.actionSurge ? { actionSurge: loadout.actionSurge } : {}),
            ...(loadout?.fontSlots && !encounter.roll && !state.attention
              ? { fontSlots: loadout.fontSlots }
              : {}),
            ...(loadout?.magicSlots && !encounter.roll && !state.attention
              ? { magicSlots: loadout.magicSlots }
              : {}),
            surged: turn.surged,
            canAim: !!loadout?.steadyAim && !turn.moved && !turn.bonusUsed,
            aimed: turn.aimed,
            ...(loadout && turnCreature && canReckless(world, state, turnCreature)
              ? { canReckless: true as const }
              : {}),
            prone: !!effectOn(state, turn.creatureId, 'prone'),
            hidden: !!effectOn(state, turn.creatureId, 'hidden'),
            ready: !!effectOn(state, turn.creatureId, 'ready'),
            shieldAuto: !!effectOn(state, turn.creatureId, 'shield-auto'),
            ...(controls(turn.creatureId) && loadout?.uncannyDodge
              ? { uncannyAuto: !!effectOn(state, turn.creatureId, 'uncanny-auto') }
              : {}),
            grappling: encounter.effects?.some(
              (e) => e.kind === 'grapple' && e.creatureId === turn.creatureId,
            ),
            concentration: focus?.kind.replaceAll('-', ' '),
            ...(turnFocus && turnFocus.rounds > 0 ? { concentrationDetail: turnFocus } : {}),
            yours: controls(turn.creatureId),
          }
        : null,
    roll: encounter.roll
      ? {
          ...(JSON.parse(JSON.stringify(encounter.roll)) as typeof encounter.roll),
          yours: controls(encounter.roll.creatureId),
        }
      : null,
    ...(loadout && turnCreature
      ? {
          spells: (activeRage(state, turnCreature.entityId) ? [] : loadout.spells).map(
            (prepared) => {
              const choice = spellChoices(world, state, turnCreature, prepared.option);
              if (initialSpellSaveAbility(choice.id))
                return { ...choice, saveDc: spellSaveDc(state, turnCreature.entityId, prepared) };
              if (!cover || !choice.targets?.length) return choice;
              const rule = combatSpellRule(choice.id, choice.level, prepared.characterLevel);
              if (!rule || rule.mode !== 'attack' || rule.kind === 'weapon') return choice;
              const attack = spellAttack(prepared, rule);
              if (attack.type !== 'ranged') return choice;
              const groups = coverGroups();
              for (const id of choice.targets) groups.add(id, cover(state.creatures[id]!, attack));
              return {
                ...choice,
                ...(enemyClose ? { enemyClose: true as const } : {}),
                ...groups.result(),
              };
            },
          ),
        }
      : {}),
    attacks:
      turnCreature && attackMap
        ? attackOptions(world, state, turnCreature, !!turn?.extraAttacks?.length).map((option) => {
            const targetIssues: { targetId: string; reason: 'distance' | 'blocked' }[] = [];
            const weapon = findAttack(world, turnCreature, option.attackId, state)!;
            // Prefer a full attack over a reduced-damage Light attack with the same weapon.
            const extraAttack = extraAttackIndex(world, turn?.extraAttacks, weapon.id) >= 0;
            const offhand = !extraAttack && lightAttack(world, state, turnCreature, weapon);
            const afterAim: string[] = [];
            const groups = coverGroups();
            const longRangeTargets: string[] = [];
            const aimed =
              loadout?.steadyAim && turn && !turn.moved && !turn.bonusUsed && !turn.actionUsed
                ? {
                    ...state,
                    encounter: {
                      ...encounter,
                      effects: [
                        ...(encounter.effects ?? []),
                        {
                          kind: 'aim' as const,
                          creatureId: turn.creatureId,
                          targetId: turn.creatureId,
                          round: encounter.round,
                        },
                      ],
                    },
                  }
                : undefined;
            let dice = 0;
            const tripTargets: string[] = [];
            const pushTargets: string[] = [];
            const cleaveCandidates: string[] = [];
            let tripDc: number | undefined;
            const targets = ordered.flatMap((c) => {
              if (c.side !== 'foes' || c.fled || unseen(c.creatureId)) return [];
              const target = state.creatures[c.creatureId];
              if (!target || !isConscious(world, target)) return [];
              const { reason, longRange } = weaponReach(
                attackMap,
                creatureFootprint(world, turnCreature),
                creatureFootprint(world, target),
                weapon,
              );
              if (reason) {
                targetIssues.push({ targetId: c.creatureId, reason });
                return [];
              }
              if (longRange) longRangeTargets.push(c.creatureId);
              if (weapon.cleave && !turn?.cleaveUsed) cleaveCandidates.push(c.creatureId);
              if (weapon.push && masteryPushDirection(world, turnCreature, target))
                pushTargets.push(c.creatureId);
              groups.add(c.creatureId, cover?.(target, weapon));
              if (aimed && sneakDice(world, aimed, turnCreature, target, weapon))
                afterAim.push(c.creatureId);
              const count = sneakDice(world, state, turnCreature, target, weapon);
              if (!count) return [];
              const dc = cunningTripDc(world, turnCreature, target, weapon, count);
              if (dc) {
                tripDc = dc;
                tripTargets.push(c.creatureId);
              }
              dice = count;
              return [c.creatureId];
            });
            const cleaveTargets = cleaveCandidates.flatMap((second) => {
              const to = creatureFootprint(world, state.creatures[second]!);
              const first = cleaveCandidates.filter(
                (id) =>
                  id !== second &&
                  distanceFeet(creatureFootprint(world, state.creatures[id]!), to) <= 5,
              );
              return first.length ? [{ second, first }] : [];
            });
            const poisonDc = cunningPoisonDc(world, turnCreature, weapon, dice);
            const grip = offhand ? undefined : versatileAttack(state, turnCreature, weapon);
            return {
              ...option,
              ...(grip
                ? {
                    twoHandedDamage: damageText(
                      grip,
                      false,
                      rageDamage(state, turnCreature.entityId, grip),
                    ),
                  }
                : {}),
              ...(!offhand && canGreatWeaponFight(world, state, turnCreature, weapon, !!grip)
                ? { greatWeaponFighting: true as const }
                : {}),
              ...(canUseSavageAttacker(world, state, turnCreature, weapon)
                ? { savageAttacker: true as const }
                : {}),
              ...(targetIssues.length ? { targetIssues } : {}),
              ...(weapon.push ? { pushTargets } : {}),
              ...(weapon.cleave && !turn?.cleaveUsed ? { cleaveTargets } : {}),
              ...(enemyClose && weapon.type === 'ranged' ? { enemyClose: true as const } : {}),
              ...(longRangeTargets.length ? { longRangeTargets } : {}),
              ...groups.result(),
              ...(dice
                ? {
                    sneak: {
                      targets,
                      dice,
                      ...(tripDc ? { trip: { dc: tripDc, targets: tripTargets } } : {}),
                      ...(poisonDc ? { poisonDc } : {}),
                      ...(withdrawFeet >= 5 && dice >= 2 && weapon.damage.kind === 'dice'
                        ? { withdrawFeet }
                        : {}),
                    },
                  }
                : {}),
              ...(afterAim.length ? { afterAim } : {}),
              ...(extraAttack ? { extraAttack: true } : {}),
              ...(offhand
                ? {
                    offhand: true,
                    nick: weapon.nick,
                    damage: damageText(
                      weapon,
                      true,
                      rageDamage(state, turnCreature.entityId, weapon),
                    ),
                  }
                : {}),
            };
          })
        : [],
  };
}

/** What the table sees of the adjudication holding attention: never its bounds or basis. */
function adjudicationView(
  world: SessionWorld,
  state: SessionState,
  playerId: string,
): AdjudicationView | null {
  const record = activeAdjudication(state);
  if (!record) return null;
  const yours = state.creatures[record.actorId]?.controlledBy === playerId;
  const view: AdjudicationView = {
    adjudicationId: record.id,
    actorId: record.actorId,
    intentType: record.intentType,
    text: record.text,
    status: record.status,
    assistOpen: record.status === 'pending' || record.status === 'clarifying',
    participants: record.participants.map(({ characterId, kind }) => ({ characterId, kind })),
  };
  if (record.status === 'clarifying' && record.clarification) {
    view.clarification = { question: record.clarification.question, deadlineAt: record.deadlineAt };
  }
  if (record.participation) view.participation = { ...record.participation };
  if (record.check && record.request) {
    view.roll = {
      ability: record.check.ability,
      ...(record.check.skill ? { skill: record.check.skill } : {}),
      ...(record.check.tool ? { tool: record.check.tool } : {}),
      ...(record.shownDc !== null ? { dc: record.shownDc } : {}),
      request: record.request,
      deadlineAt: record.rollDeadlineAt,
      ...(yours && canUseTacticalMind(world, state, record) ? { tacticalMind: true as const } : {}),
      yours,
    };
  }
  if (record.roll) {
    view.result = {
      ...record.roll,
      ...(record.shownDc !== null ? { dc: record.shownDc } : {}),
    };
  }
  return view;
}

/**
 * One event as one recipient may see it (audit F7), or undefined if they may not see it at all.
 * The audience is a coarse first filter; then each event type is projected: things happening to
 * creatures and objects the party cannot see are dropped, a hidden NPC's path is cut to the cells
 * the party can see, and details of someone else's queued action are removed. Command ids are
 * scoped to their issuer, so `causedBy` is kept only on the recipient's own events.
 */
export function projectEventFor(
  world: SessionWorld,
  state: SessionState,
  recorded: RecordedEvent,
  playerId: string,
): GameEvent | undefined {
  if (!canSee(recorded.audience, playerId, state)) return undefined;
  const player = state.players[playerId];
  if (!player) return undefined;
  const occupied = occupiedLocations(world, state, player);
  const own = recorded.issuer.kind === 'player' && recorded.issuer.playerId === playerId;
  const creatureVisible = (id: string): boolean => {
    const creature = state.creatures[id];
    return (
      creature !== undefined &&
      occupied.has(creature.locationId) &&
      isCreatureVisibleToParty(world, state, creature)
    );
  };
  const event = own ? recorded.event : forObserver(recorded, state, creatureVisible);
  if ('encounterId' in event.payload) {
    const id = event.payload.encounterId;
    const encounter = world.adventure.encounters.find((e) => e.id === id);
    if (encounter && !occupied.has(encounter.locationId)) return undefined;
  }
  switch (event.type) {
    case 'NarrationDelivered': {
      const { adjudicationId, text, holder } = event.payload;
      return { ...event, payload: { adjudicationId, text, holder } };
    }
    case 'RegionsRevealed':
    case 'RoomDescribed':
      return occupied.has(event.payload.locationId) ? event : undefined;
    case 'CreatureMoved': {
      if (!occupied.has(event.payload.locationId)) return undefined;
      const creature = state.creatures[event.payload.entityId];
      // A bystander sees the new miniature in the snapshot, never its remote origin.
      if (event.payload.fromLocationId && creature?.controlledBy !== playerId) return undefined;
      if (creature?.faction === 'party') return event;
      // A creature no longer here (departed) gives nothing away about where it went: fail closed.
      if (!creature) return undefined;
      return movementSeenByParty(world, state, event, creature);
    }
    case 'NpcAttitudeChanged':
    case 'EntityRenamed':
      // A disguised creature's attitude and name are part of what it hides (ADR 0024, R5).
      if (disguiseHolds(world, state, event.payload.entityId, holdersOf(state, playerId))) {
        return undefined;
      }
      return creatureVisible(event.payload.entityId) ? event : undefined;
    // Rest announcements are shared. Match the snapshot's controller-only
    // preparation list on both the live stream and reconnect.
    case 'RestChanged': {
      if (state.creatures[event.payload.characterId]?.controlledBy === playerId) return event;
      const { preparation: _preparation, masteryWeapons: _training, ...payload } = event.payload;
      return { ...event, payload };
    }
    case 'RecoveryChanged': {
      if (state.creatures[event.payload.characterId]?.controlledBy === playerId) return event;
      if (
        event.payload.action === 'font-of-inspiration' ||
        event.payload.action === 'font-of-magic'
      ) {
        const { expended: _spent, ...shared } = event.payload;
        return { ...event, payload: shared };
      }
      const { preparation: _preparation, ...payload } = event.payload;
      return { ...event, payload };
    }
    case 'AmmunitionSpent':
      return undefined;
    case 'EquipmentChanged':
      return creatureVisible(event.payload.characterId) &&
        state.creatures[event.payload.characterId]?.controlledBy === playerId
        ? event
        : undefined;
    case 'LayOnHandsUsed':
      return creatureVisible(event.payload.characterId) && creatureVisible(event.payload.targetId)
        ? event
        : undefined;
    case 'SurvivalResolved':
      return creatureVisible(event.payload.characterId) ? event : undefined;
    case 'CombatActionTaken':
      return event.payload.unseen ? undefined : event;
    case 'TemporaryEffectChanged':
      return creatureVisible(event.payload.entityId) ? event : undefined;
    case 'ObjectStateChanged': {
      for (const locationId of occupied) {
        const object = adventureAt(world, locationId).objects.find(
          (o) => o.id === event.payload.objectId,
        );
        if (object?.locationId === locationId && isObjectVisibleToParty(world, state, object))
          return { ...event, payload: { ...event.payload, locationId } };
      }
      return undefined;
    }
    case 'AdjudicationEnded': {
      // Revisions of things the party cannot see must not leak through a stale notice (ADR 0016
      // sections 5 and 11).
      const changed = event.payload.changedSinceBasis.filter((id) => {
        if (state.creatures[id]) return creatureVisible(id);
        const object = world.adventure.objects.find((candidate) => candidate.id === id);
        return object !== undefined && isObjectVisibleToParty(world, state, object);
      });
      return { ...event, payload: { ...event.payload, changedSinceBasis: changed } };
    }
    case 'DamageDealt': {
      // A foe's running Hit Point total, which gives away its maximum, stays on the server.
      if (event.payload.maximum !== undefined) return event;
      const { hitPointsLost: _lost, ...payload } = event.payload;
      return { ...event, payload };
    }
    case 'EncounterEnded': {
      // Whether an unseen foe is still about stays on the server (ADR 0035).
      const { unfinished: _unfinished, ...payload } = event.payload;
      return { ...event, payload };
    }
    case 'ActionQueued': {
      if (own) return event;
      const { command: _command, ...payload } = event.payload;
      return { ...event, payload };
    }
    case 'QueuedActionReleased': {
      if (own || !event.payload.rejection) return event;
      const { rejection: _rejection, ...payload } = event.payload;
      return { ...event, payload };
    }
    default:
      return event;
  }
}

/**
 * Someone else's move as the party saw it: only the cells it can see, starting and ending at the
 * first and last of them, with the distance covered there. Where it came from or went beyond the
 * party's sight, and the regions it crossed, stay on the server (ADR 0035, a retreat into an
 * unrevealed room). Undefined when the party saw none of it.
 */
function movementSeenByParty(
  world: SessionWorld,
  state: SessionState,
  event: Extract<GameEvent, { type: 'CreatureMoved' }>,
  creature: CreatureRecord,
): GameEvent | undefined {
  const p = event.payload;
  const size = footprintCells(requireTemplate(world, creature.templateId).size);
  const seen = (cell: { col: number; row: number }) =>
    isCellVisibleToParty(world, state, p.locationId, cell);
  const fromCell = anchorCellAt(p.from, size);
  const toCell = anchorCellAt(p.to, size);
  const fromSeen = seen(fromCell);
  const toSeen = seen(toCell);
  const path = p.path.filter(seen);
  if (fromSeen && toSeen && path.length === p.path.length) {
    return { ...event, payload: { ...p, fromRegions: [], toRegions: [] } };
  }
  const visible = [...(fromSeen ? [fromCell] : []), ...path];
  if (visible.length === 0) return undefined;
  const first = visible[0]!;
  const last = visible.at(-1)!;
  return {
    ...event,
    payload: {
      ...p,
      from: fromSeen ? p.from : positionForAnchor(first, size, p.from.y),
      to: toSeen ? p.to : positionForAnchor(last, size, p.to.y),
      path: path.map((cell) => ({ col: cell.col, row: cell.row })),
      distanceFeet: Math.max(0, visible.length - 1) * 5,
      fromRegions: [],
      toRegions: [],
    },
  };
}

/** Do not infer a public roll from a missing command ID. Private audiences
 * and system rolls can also reach the player without one. */
function forObserver(
  recorded: RecordedEvent,
  state: SessionState,
  creatureVisible: (id: string) => boolean,
): GameEvent {
  const { causedBy: _causedBy, watchableRoll: _prior, ...rest } = recorded.event;
  if (
    recorded.issuer.kind !== 'player' ||
    (recorded.audience.kind !== 'party' && recorded.audience.kind !== 'everyone')
  )
    return rest;
  switch (rest.type) {
    case 'AttackRolled':
    case 'DamageDealt':
      if (rest.payload.unseen) return rest;
  }
  const recovery = recoveryRoll(rest);
  if (
    recovery &&
    (state.creatures[recovery.actorId]?.controlledBy !== recorded.issuer.playerId ||
      !creatureVisible(recovery.actorId))
  )
    return rest;
  const dice =
    rest.type === 'DamageDealt'
      ? rest.payload.dice
      : rest.type === 'CheckRolled' ||
          rest.type === 'AttackRolled' ||
          rest.type === 'InitiativeRolled' ||
          rest.type === 'CombatHealing'
        ? rest.payload
        : recovery?.dice;
  return dice?.method === 'virtual' && dice.initiatedBy === 'player'
    ? { ...rest, watchableRoll: true }
    : rest;
}

/** The recorded events a player may receive, each projected for them. */
export function eventsVisibleTo(
  world: SessionWorld,
  state: SessionState,
  events: readonly RecordedEvent[],
  playerId: string,
): GameEvent[] {
  const visible: GameEvent[] = [];
  for (const recorded of events) {
    const projected = projectEventFor(world, state, recorded, playerId);
    if (projected) visible.push(projected);
  }
  return visible;
}

/** Your own party slots that can still be played as another character (slice S3). */
function characterChoicesOf(
  world: SessionWorld,
  state: SessionState,
  characterIds: readonly string[],
): PlayerView['characterChoices'] {
  if (state.gameMasterId !== null) return [];
  return characterIds.flatMap((characterId) => {
    const creature = state.creatures[characterId];
    const placement = world.adventure.placements.find((p) => p.entityId === characterId);
    if (!creature || !placement) return [];
    const options = eligibleCharacterTemplates(placement);
    return options.length < 2 ? [] : [{ characterId, templateId: creature.templateId, options }];
  });
}
