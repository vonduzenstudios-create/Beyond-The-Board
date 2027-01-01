import {
  characterBuild,
  characterBuildProblems,
  characterWeaponAttacks,
  masteryPractice,
  validPractice,
  eligibleCharacterTemplates,
  npcTopic,
} from '@btb/content';
import { cellKey, isFloor } from '@btb/spatial';
import { TERMINAL_STATUSES } from '@btb/protocol';
import { creatureFootprint } from './knowledge';
import { hitPointsOf } from './vitality';
import { gearProblems } from './gear';
import { formerRegion } from './restore-floor';
import { ledgerProblems, type CommandLedger } from './ledger';
import { expendedProblems } from './resources';
import type { SessionState } from './state';
import { requireLocation, type SessionWorld } from './world';

/**
 * Every rule the state must satisfy, checked as a whole (audit F6, ADR 0017 section 3). Used when
 * restoring a save, after journal recovery, and after every command in tests. Reports every
 * violation, not only the first. Pure.
 */
export function checkInvariants(
  world: SessionWorld,
  state: SessionState,
  ledger: CommandLedger,
  phase: 'snapshot' | 'current' = 'current',
): string[] {
  const problems: string[] = [];
  const playerIds = new Set(Object.keys(state.players));

  // Creatures: content exists, positions on floor, no two creatures in one cell.
  const occupied = new Map<string, string>();
  for (const creature of Object.values(state.creatures)) {
    const template = world.content.creatures.get(creature.templateId);
    if (!template)
      problems.push(`Creature ${creature.entityId} uses unknown template ${creature.templateId}`);
    if (!world.locations.has(creature.locationId)) {
      problems.push(`Creature ${creature.entityId} is in unknown location ${creature.locationId}`);
      continue;
    }
    // A creature plays its placement's template, or a party slot one of its options (slice S3).
    const placement = world.adventure.placements.find((p) => p.entityId === creature.entityId);
    if (placement && !eligibleCharacterTemplates(placement).includes(creature.templateId)) {
      problems.push(
        `Creature ${creature.entityId} uses template ${creature.templateId}, which its placement does not allow`,
      );
    }
    if (!template) continue;
    const prep = creature.preparation;
    if (prep) {
      const build = template.character;
      if (
        !build ||
        !build.classes.some((c) => c.class + '.prepared' === prep.key) ||
        characterBuildProblems(
          {
            ...template,
            character: { ...build, choices: { ...build.choices, [prep.key]: prep.ids } },
          },
          world.content,
        ).length
      ) {
        problems.push('Invalid spell preparation for ' + creature.entityId);
        continue;
      }
    }
    if (
      creature.masteryWeapons &&
      !validPractice(masteryPractice(template, world.content), creature.masteryWeapons)
    ) {
      problems.push('Invalid weapon mastery choices for ' + creature.entityId);
      continue;
    }
    const { map, definition } = requireLocation(world, creature.locationId);
    for (const cell of creatureFootprint(world, creature)) {
      // Journal moves still refer to the old floor until recovery finishes.
      if (!isFloor(map, cell) && !(phase === 'snapshot' && formerRegion(definition.map, cell)))
        problems.push(`Creature ${creature.entityId} stands off the floor at ${cellKey(cell)}`);
      const key = `${creature.locationId}:${cellKey(cell)}`;
      const other = occupied.get(key);
      if (other) problems.push(`Creatures ${other} and ${creature.entityId} share ${key}`);
      occupied.set(key, creature.entityId);
    }
    // Tracked resources (ADR 0032): within the derived limits of the current content.
    problems.push(...expendedProblems(world, creature), ...gearProblems(world, creature));
    if (creature.survival) {
      const hp = hitPointsOf(world, creature);
      if (
        creature.controlledBy === null ||
        creature.faction !== 'party' ||
        creature.familiarOf ||
        !hp ||
        hp.lost !== hp.maximum
      )
        problems.push('Invalid survival record for ' + creature.entityId);
    }
    // Escort (ADR 0024, R6): an NPC goes with a party character in its own location.
    if (creature.escortedBy !== undefined) {
      const leader = state.creatures[creature.escortedBy];
      if (creature.faction === 'party')
        problems.push(`Party character ${creature.entityId} is escorted`);
      if (!leader || leader.faction !== 'party')
        problems.push(
          `Creature ${creature.entityId} goes with ${creature.escortedBy}, who is not a party character`,
        );
      else if (leader.locationId !== creature.locationId)
        problems.push(
          `Creature ${creature.entityId} goes with ${leader.entityId} in another location`,
        );
    }
    // Control: controllers exist and agree with the players' character lists.
    if (creature.controlledBy !== null) {
      const controller = state.players[creature.controlledBy];
      if (!controller)
        problems.push(
          `Creature ${creature.entityId} is controlled by unknown player ${creature.controlledBy}`,
        );
      else if (!controller.characterIds.includes(creature.entityId)) {
        problems.push(
          `Player ${controller.playerId} does not list ${creature.entityId} they control`,
        );
      }
    }
  }
  // Departed NPCs (R8 engine fixes): NPCs the adventure lets depart, gone from the board.
  for (const [id, record] of Object.entries(state.departed ?? {})) {
    const placement = world.adventure.placements.find((candidate) => candidate.entityId === id);
    // A foe that fled its encounter by the authored retreat also leaves the scene (ADR 0035).
    const fled =
      state.encounter?.combatants.some((c) => c.creatureId === id && c.fled) === true ||
      world.adventure.encounters.some((e) => e.retreat !== undefined && e.foes.includes(id));
    if (!placement?.departsWhen && !fled) {
      problems.push(`Creature ${id} departed but cannot depart`);
    }
    if (state.creatures[id]) problems.push(`Creature ${id} departed and is still on the board`);
    if (record.entityId !== id) problems.push(`Departed record ${id} names ${record.entityId}`);
    if (record.escortedBy !== undefined) problems.push(`Departed creature ${id} is escorted`);
  }
  for (const player of Object.values(state.players)) {
    for (const id of player.characterIds) {
      if (state.creatures[id]?.controlledBy !== player.playerId) {
        problems.push(`Player ${player.playerId} lists ${id} but does not control it`);
      }
    }
  }

  // Objects exist in content; only portable ones are carried, by creatures in play (ADR 0023).
  for (const [id, record] of Object.entries(state.objects)) {
    const object = world.adventure.objects.find((candidate) => candidate.id === id);
    if (!object) problems.push(`Unknown object ${id}`);
    if (record.carriedBy !== null) {
      if (!object?.portable) problems.push(`Object ${id} is carried but not portable`);
      if (!state.creatures[record.carriedBy] && !state.departed?.[record.carriedBy])
        problems.push(`Object ${id} is carried by unknown creature ${record.carriedBy}`);
    }
  }
  // Declared state holds declared values; objectives and the ending are the adventure's (ADR 0024).
  for (const [id, record] of Object.entries(state.adventureState)) {
    const variable = world.adventure.state.find((candidate) => candidate.id === id);
    if (!variable) problems.push(`Unknown declared state ${id}`);
    else if (!variable.values.includes(record.value))
      problems.push(`State ${id} holds undeclared value ${record.value}`);
  }
  for (const id of state.objectivesCompleted) {
    if (!world.objectives.some((objective) => objective.id === id))
      problems.push(`Unknown objective ${id} is complete`);
  }
  if (new Set(state.objectivesCompleted).size !== state.objectivesCompleted.length)
    problems.push('An objective is recorded complete twice');
  if (state.endingId !== null && !world.adventure.endings.some((e) => e.id === state.endingId))
    problems.push(`Unknown ending ${state.endingId}`);
  for (const id of state.interactionsSucceeded) {
    if (!world.adventure.interactions.some((interaction) => interaction.id === id))
      problems.push(`Unknown interaction ${id} succeeded`);
  }
  if (new Set(state.interactionsSucceeded).size !== state.interactionsSucceeded.length)
    problems.push('An interaction is recorded as succeeded twice');
  for (const [objectId, holders] of Object.entries(state.keys ?? {})) {
    if (!state.objects[objectId]) problems.push(`Keys to unknown object ${objectId}`);
    for (const holder of holders) {
      if (!state.creatures[holder] && !state.departed?.[holder])
        problems.push(`Key to ${objectId} is held by unknown creature ${holder}`);
    }
    if (new Set(holders).size !== holders.length)
      problems.push(`A key holder of ${objectId} is listed twice`);
  }

  // Knowledge: holders and regions exist.
  for (const [key, record] of Object.entries(state.knowledge)) {
    if (key !== 'party') {
      const characterId = key.startsWith('character:') ? key.slice('character:'.length) : undefined;
      if (!characterId || !state.creatures[characterId])
        problems.push(`Knowledge holder ${key} does not exist`);
    }
    for (const [locationId, regionIds] of Object.entries(record.revealedRegions)) {
      const location = world.locations.get(locationId);
      if (!location) {
        problems.push(`Knowledge ${key} names unknown location ${locationId}`);
        continue;
      }
      for (const regionId of regionIds) {
        if (!location.map.regions.some((region) => region.id === regionId)) {
          problems.push(`Knowledge ${key} reveals unknown region ${regionId}`);
        }
      }
    }
    for (const secretId of record.discoveredSecrets) {
      if (!world.adventure.secrets.some((secret) => secret.id === secretId)) {
        problems.push(`Knowledge ${key} names unknown secret ${secretId}`);
      }
    }
    // Only what the adventure gives that NPC can have been told (ADR 0024, R4).
    for (const told of record.told) {
      const npc = world.adventure.placements.find((p) => p.entityId === told.npcId)?.npc;
      if (!npcTopic(npc, told.topic)) {
        problems.push(`Knowledge ${key} holds "${told.topic}", which ${told.npcId} does not hold`);
      }
    }
  }

  if (
    state.pausedByHost &&
    (!state.gameMasterId || state.attention || state.actionQueue.length || state.encounter?.roll)
  )
    problems.push('A paused session needs a selected GM and no pending work.');
  // Adjudications and attention (ADR 0016).
  const live = Object.values(state.adjudications).filter(
    (record) => !TERMINAL_STATUSES.has(record.status),
  );
  if (live.length > 1) problems.push(`${live.length} adjudications are live at once`);
  for (const record of Object.values(state.adjudications)) {
    if (record.id <= state.adjudicationWatermark)
      problems.push(`Adjudication ${record.id} is at or below the watermark`);
    if (record.id > state.lastSeq)
      problems.push(`Adjudication ${record.id} is newer than the last event`);
    if (record.basis) {
      for (const [id, rev] of Object.entries(record.basis.entities)) {
        const current = state.creatures[id]?.rev ?? state.objects[id]?.rev;
        if (current !== undefined && rev > current)
          problems.push(`Adjudication ${record.id} read a future revision of ${id}`);
      }
    }
    if (record.status === 'awaiting-roll' && (!record.check || !record.request)) {
      problems.push(`Adjudication ${record.id} awaits a roll with no committed check`);
    }
    if (record.status === 'rolled' && !record.roll)
      problems.push(`Adjudication ${record.id} is rolled with no roll`);
  }
  const attention = state.attention;
  if (attention) {
    const record = state.adjudications[String(attention.adjudicationId)];
    if (!record) problems.push(`Attention names missing adjudication ${attention.adjudicationId}`);
    else {
      const terminal = TERMINAL_STATUSES.has(record.status);
      if (attention.phase === 'adjudicating' && terminal)
        problems.push('Attention is adjudicating a finished adjudication');
      if (attention.phase === 'presenting' && !terminal)
        problems.push('Attention is presenting a live adjudication');
      if (attention.phase === 'presenting' && attention.presentationDeadlineAt === null) {
        problems.push('Presentation has no deadline');
      }
    }
  }
  for (const record of live) {
    if (attention?.adjudicationId !== record.id)
      problems.push(`Live adjudication ${record.id} does not hold attention`);
  }

  // The queue: one entry per character, unique ids, known players.
  const queuedCharacters = new Set<string>();
  const queueIds = new Set<number>();
  for (const entry of state.actionQueue) {
    if (queuedCharacters.has(entry.characterId))
      problems.push(`Character ${entry.characterId} is queued twice`);
    queuedCharacters.add(entry.characterId);
    if (queueIds.has(entry.queueId)) problems.push(`Queue id ${entry.queueId} repeats`);
    queueIds.add(entry.queueId);
    if (!playerIds.has(entry.playerId))
      problems.push(`Queued action for unknown player ${entry.playerId}`);
  }

  // Sequence and ledger.
  problems.push(...ledgerProblems(ledger, playerIds, state.lastSeq));
  // Combat (ADR 0035): one authored encounter, its combatants known, its turn and roll theirs.
  const encounter = state.encounter;
  if (encounter) {
    const authored = world.adventure.encounters.find((e) => e.id === encounter.encounterId);
    if (!authored) problems.push(`Encounter ${encounter.encounterId} is not in the adventure`);
    if (state.encountersEnded.some((e) => e.encounterId === encounter.encounterId)) {
      problems.push(`Encounter ${encounter.encounterId} is under way and ended`);
    }
    const ids = new Set(encounter.combatants.map((c) => c.creatureId));
    for (const c of encounter.combatants) {
      if (!state.creatures[c.creatureId] && !(c.fled && state.departed?.[c.creatureId])) {
        problems.push(`Combatant ${c.creatureId} is missing`);
      }
    }
    if (encounter.order.length > 0) {
      if (encounter.order.length !== ids.size || encounter.order.some((id) => !ids.has(id))) {
        problems.push(`Encounter ${encounter.encounterId} order does not match its combatants`);
      }
      if (encounter.combatants.some((c) => c.initiative === null)) {
        problems.push(`Encounter ${encounter.encounterId} has an order before every Initiative`);
      }
    }
    if (encounter.turn && !encounter.order.includes(encounter.turn.creatureId)) {
      problems.push(`Turn of ${encounter.turn.creatureId}, who is not in the order`);
    }
    const turn = encounter.turn;
    if (turn?.extraAttacks?.length) {
      const creature = state.creatures[turn.creatureId];
      const template = creature && world.content.creatures.get(creature.templateId);
      const actionsSpent = Number(turn.actionUsed) + Number(!!turn.surged);
      // A focus can serve as a weapon and a pack can supply one. Use the same
      // expanded attack ids as the actual character profile.
      const weapons = template && characterWeaponAttacks(template, world.content);
      if (
        !template ||
        !characterBuild(template, world.content)?.combatFeatures.has('extra-attack') ||
        turn.extraAttacks.length > actionsSpent ||
        turn.extraAttacks.some(
          (id) => id !== 'unarmed-strike' && !weapons?.some((attack) => attack.weapon.id === id),
        )
      )
        problems.push(`Invalid Extra Attack allowance for ${turn.creatureId}`);
    }
    if (encounter.roll && !ids.has(encounter.roll.creatureId)) {
      problems.push(`Combat roll for ${encounter.roll.creatureId}, who is not fighting`);
    }
  }

  return problems;
}
