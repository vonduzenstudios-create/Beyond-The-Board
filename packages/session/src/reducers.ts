import { withIntroduction } from './introductions';
import { SHORTHAND_OBJECTIVE_ID } from '@btb/content';
import type { GameEvent, GameEventOf, Holder } from '@btb/protocol';
import {
  CHRONICLE_KEPT,
  effectsAtTurn,
  emptyKnowledge,
  holderKey,
  presenceKey,
  MEMORY_KEPT,
  TERMINAL_RECORDS_KEPT,
  TRANSCRIPT_KEPT,
  type TranscriptEntry,
  type AdjudicationRecord,
  type CreatureRecord,
  type EncounterRecord,
  type KnowledgeRecord,
  type SessionState,
} from './state';
import { expendedOf, isEmptyExpended, withExpended } from './resources';

/**
 * Applies a committed event to state. Pure and total: every event type has exactly one case, and
 * the same events always produce the same state (replays, recovery and tests rely on this).
 * Revisions (ADR 0016 section 5) are bumped here, so replay reproduces them.
 */
export function applyEvent(state: SessionState, event: GameEvent): SessionState {
  const next: SessionState = { ...state, lastSeq: event.seq };
  // A new choice by this actor declines an immediate move. A view refresh,
  // someone else's reaction, or a refused command does not.
  const active = state.encounter?.turn;
  if (
    (active?.criticalMoveId || active?.withdrawId) &&
    ((event.type === 'CreatureMoved' && event.payload.entityId === active.creatureId) ||
      (event.type === 'CombatActionTaken' &&
        !event.payload.blessingHp &&
        event.payload.creatureId === active.creatureId) ||
      (event.type === 'CombatDashed' && event.payload.creatureId === active.creatureId) ||
      (event.type === 'CombatRollRequested' && event.payload.creatureId === active.creatureId) ||
      (event.type === 'IntentDeclared' && event.payload.actorId === active.creatureId))
  ) {
    const { criticalMoveId: _expired, withdrawId: _withdraw, ...turn } = active;
    next.encounter = { ...state.encounter!, turn };
  }
  // Outside initiative, end the brief link on the next substantive activity.
  if (
    event.type === 'EncounterStarted' ||
    event.type === 'CreatureMoved' ||
    event.type === 'CastingStarted' ||
    event.type === 'RestChanged' ||
    event.type === 'RecoveryChanged' ||
    event.type === 'LayOnHandsUsed' ||
    event.type === 'SurvivalResolved' ||
    event.type === 'EquipmentChanged' ||
    (event.type === 'IntentDeclared' && event.payload.intentType !== 'talk')
  ) {
    for (const c of Object.values(state.creatures)) {
      if (!c.sensing) continue;
      if (event.type === 'CreatureMoved' && event.payload.entityId !== c.entityId) continue;
      if (event.type === 'IntentDeclared' && event.payload.actorId !== c.entityId) continue;
      if ('characterId' in event.payload && event.payload.characterId !== c.entityId) continue;
      next.creatures = { ...next.creatures, [c.entityId]: { ...c, sensing: undefined } };
    }
  }
  // Interrupt only on play at the table, never on network traffic or a hidden foe's step.
  if (
    next.casting &&
    (event.type === 'EncounterStarted' ||
      event.type === 'IntentDeclared' ||
      event.type === 'CharacterResourceCorrected' ||
      event.type === 'CharacterChosen' ||
      (event.type === 'CreatureMoved' &&
        state.creatures[event.payload.entityId]?.faction === 'party'))
  )
    delete next.casting;
  if (
    event.type === 'EncounterStarted' ||
    event.type === 'CreatureMoved' ||
    event.type === 'IntentDeclared' ||
    event.type === 'CharacterResourceCorrected' ||
    event.type === 'CastingStarted' ||
    event.type === 'CompanionChanged'
  ) {
    for (const c of Object.values(state.creatures)) {
      if (!c.resting && !c.shortRest) continue;
      if (
        event.type === 'CharacterResourceCorrected' &&
        (event.payload.resource.kind !== 'hit-points' ||
          (event.payload.to <= event.payload.from && !event.payload.resource.temporary?.damage))
      )
        continue;
      if (
        c.shortRest === 'resting' &&
        (event.type === 'CompanionChanged' ||
          (event.type === 'CastingStarted' && event.payload.choice.spellId === 'mending'))
      )
        continue;
      if (event.type === 'CastingStarted' || event.type === 'CompanionChanged') {
        if (event.payload.characterId !== c.entityId || !c.shortRest) continue;
      }
      if (event.type === 'CreatureMoved' && event.payload.entityId !== c.entityId) continue;
      if (event.type === 'CharacterResourceCorrected' && event.payload.characterId !== c.entityId)
        continue;
      if (
        event.type === 'IntentDeclared' &&
        (event.payload.actorId !== c.entityId || event.payload.intentType === 'talk')
      )
        continue;
      if (
        event.type === 'EncounterStarted' &&
        !event.payload.combatants.some((row) => row.creatureId === c.entityId)
      )
        continue;
      const resting =
        c.resting &&
        (event.type === 'EncounterStarted' || event.type === 'CharacterResourceCorrected')
          ? { ...c.resting, interrupted: true, restId: event.seq }
          : undefined;
      next.creatures = {
        ...next.creatures,
        [c.entityId]: { ...next.creatures[c.entityId]!, resting, shortRest: undefined },
      };
    }
  }
  switch (event.type) {
    case 'CompanionChanged': {
      const p = event.payload,
        owner = next.creatures[p.characterId]!;
      const prior = Object.values(next.creatures).find((c) => c.familiarOf === owner.entityId);
      let result: SessionState;
      if (p.action === 'senses' || p.action === 'release-senses')
        result = updateCreature(next, p.characterId, (c) => ({
          ...c,
          sensing: p.action === 'senses' || undefined,
        }));
      else if (p.action === 'incense')
        result = updateCreature(next, p.characterId, (c) => ({
          ...c,
          incenseAcquired: (c.incenseAcquired ?? 0) + 1,
        }));
      else {
        result = { ...next, creatures: { ...next.creatures } };
        if (prior) delete result.creatures[prior.entityId];
        if (p.action === 'dismiss' && prior) {
          const { expended, aid, mageArmor, prayerReceived } = prior;
          result = updateCreature(result, p.characterId, (c) => ({
            ...c,
            pocket: { expended, aid, mageArmor, prayerReceived },
            sensing: undefined,
          }));
        }
        if (p.action === 'appear' && p.entityId && p.position && owner.familiar) {
          const { form, spirit } = owner.familiar;
          result.creatures[p.entityId] = {
            entityId: p.entityId,
            templateId: 'spirit-form-' + form,
            name: spirit + ' ' + form,
            position: p.position,
            locationId: owner.locationId,
            controlledBy: null,
            rev: 0,
            familiarOf: owner.entityId,
            faction: 'party',
            memory: [],
            effects: [],
            ...owner.pocket,
          };
          result = updateCreature(result, p.characterId, (c) => ({ ...c, pocket: undefined }));
        }
      }
      return withTranscript(result, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'combat-action', creatureId: p.characterId, label: p.label },
      });
    }
    case 'AmmunitionSpent': {
      const { characterId, gear, locationId } = event.payload;
      return updateCreature(next, characterId, (c) => ({ ...c, gear, searchLocation: locationId }));
    }
    case 'EquipmentChanged': {
      const { characterId, gear, endsSpell, label } = event.payload;
      const dressed = updateCreature(next, characterId, (c) => ({
        ...c,
        gear,
        ...(event.payload.searched ? { searchLocation: undefined } : {}),
        ...(endsSpell ? { mageArmor: undefined } : {}),
      }));
      return withTranscript(dressed, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'combat-action', creatureId: characterId, label },
      });
    }
    case 'LayOnHandsUsed': {
      const { characterId, targetId, points } = event.payload;
      const paid = spendHands(next, characterId, points);
      return withTranscript(restoreHP(paid, targetId, points), {
        seq: event.seq,
        holder: { kind: 'party' },
        item: {
          kind: 'combat-action',
          creatureId: characterId,
          targetId,
          label: 'uses Lay On Hands · restores ' + points + ' HP to',
        },
      });
    }
    case 'SurvivalResolved': {
      const { characterId, result, label, roll } = event.payload;
      const resolved = updateCreature(next, characterId, (c) => {
        if (result !== 'recover') return { ...c, survival: result };
        const { survival: _old, expended: spent, ...rest } = c;
        const expended = withExpended(
          spent,
          { kind: 'hit-points' },
          Math.max(0, (spent?.hitPointsLost ?? 0) - 1),
        );
        return isEmptyExpended(expended) ? rest : { ...rest, expended };
      });
      return withTranscript(resolved, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: {
          kind: 'combat-action',
          creatureId: roll?.kind === 'medicine' ? roll.rescuerId : characterId,
          ...(roll?.kind === 'medicine' ? { targetId: characterId } : {}),
          label,
          ...(roll ? { rollKind: roll.kind, dice: roll.dice } : {}),
        },
      });
    }
    case 'RecoveryChanged': {
      const p = event.payload;
      const result = updateCreature(next, p.characterId, (c) => {
        if (p.action === 'exhaustion')
          return {
            ...c,
            exhaustion: p.level || undefined,
            ...(p.level === 6 ? { resting: undefined, shortRest: undefined } : {}),
          };
        if (
          p.action === 'arcane' ||
          p.action === 'cunning' ||
          p.action === 'restore-sorcery' ||
          p.action === 'font-of-magic' ||
          p.action === 'font-of-inspiration'
        )
          return { ...c, expended: p.expended };
        if (p.action === 'spend' && p.die)
          return { ...c, hitDiceUsed: [...(c.hitDiceUsed ?? []), p.die], expended: p.expended };
        if (p.action === 'finish') return { ...c, shortRest: 'spending', expended: p.expended };
        if (p.action === 'done' && p.preparation)
          return { ...c, shortRest: undefined, preparation: p.preparation };
        return { ...c, shortRest: p.action === 'begin' ? 'resting' : undefined };
      });
      return withTranscript(result, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: {
          kind: 'combat-action',
          creatureId: p.characterId,
          label: p.label,
          ...(p.action === 'spend' && p.dice ? { rollKind: 'hit-die' as const, dice: p.dice } : {}),
        },
      });
    }
    case 'RestChanged': {
      const p = event.payload;
      const result = updateCreature(next, p.characterId, (c) => {
        const { resting: _pending, shortRest: _short, ...current } = c;
        if (p.action === 'cancel') return current;
        if (p.action !== 'finish')
          return {
            ...current,
            resting: { restId: event.seq, hours: p.hours },
            ...(p.restedHour ? { shortRest: 'spending' as const } : {}),
            ...(p.action === 'extend' ? { expended: p.expended } : {}),
          };
        const {
          expended: _spent,
          prayerReceived: _prayer,
          temporaryHp: _temporary,
          spentInitiate: _initiate,
          hitDiceUsed: _hitDice,
          exhaustion,
          aid,
          mageArmor,
          ...refreshed
        } = current;
        return {
          ...refreshed,
          rested: true,
          ...(exhaustion && exhaustion > 1 ? { exhaustion: exhaustion - 1 } : {}),
          ...(p.hours < 8 ? { aid, mageArmor } : {}),
          ...(p.preparation ? { preparation: p.preparation } : {}),
          ...(p.masteryWeapons ? { masteryWeapons: p.masteryWeapons } : {}),
        };
      });
      return withTranscript(result, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'combat-action', creatureId: p.characterId, label: p.label },
      });
    }
    case 'CastingStarted': {
      const { characterId, choice, minutes } = event.payload;
      return withTranscript(
        { ...next, casting: { ...event.payload, castingId: event.seq } },
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'combat-action',
            creatureId: characterId,
            label:
              'begins ' +
              choice.spellId.replaceAll('-', ' ') +
              ' · ' +
              minutes +
              ' min of concentration. Finish or cancel in Spells.',
          },
        },
      );
    }
    case 'CastingEnded': {
      const p = event.payload;
      delete next.casting;
      let result = next;
      for (const row of p.recoveries ?? [])
        result = updateCreature(result, row.targetId, (c) => ({
          ...c,
          prayerReceived: true,
          survival: undefined,
          ...(c.controlledBy ? { shortRest: 'spending' as const } : {}),
          expended: row.expended,
        }));
      if (p.slot || p.familiar)
        result = updateCreature(result, p.characterId, (c) => {
          const slot = { kind: 'spell-slot' as const, level: p.slot ?? 0 };
          return {
            ...c,
            ...(p.slot
              ? { expended: withExpended(c.expended, slot, expendedOf(c.expended, slot) + 1) }
              : {}),
            ...(p.familiar
              ? { familiar: p.familiar, pocket: undefined, incenseSpent: (c.incenseSpent ?? 0) + 1 }
              : {}),
            ...(p.initiateSource
              ? { spentInitiate: [...(c.spentInitiate ?? []), p.initiateSource] }
              : {}),
          };
        });
      return withTranscript(result, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'combat-action', creatureId: p.characterId, label: p.label },
      });
    }
    case 'GameMasterSelected':
      return { ...next, gameMasterId: event.payload.gameMasterId };
    case 'CharacterChosen':
      for (const c of Object.values(next.creatures))
        if (c.familiarOf === event.payload.characterId) {
          next.creatures = { ...next.creatures };
          delete next.creatures[c.entityId];
        }
      // Same entity in the same place (options share the slot's footprint). Anything tracked for
      // the previous character no longer applies.
      return updateCreature(next, event.payload.characterId, (creature) => {
        const {
          expended: _cleared,
          survival: _survival,
          gear: _gear,
          searchLocation: _searchLocation,
          aid: _aid,
          temporaryHp: _temporary,
          mageArmor: _armor,
          rested: _rested,
          resting: _resting,
          shortRest: _short,
          hitDiceUsed: _hitDice,
          exhaustion: _exhaustion,
          preparation: _prepared,
          masteryWeapons: _training,
          incenseAcquired: _acquired,
          incenseSpent: _incense,
          familiar: _familiar,
          sensing: _sensing,
          pocket: _pocket,
          prayerReceived: _prayer,
          spentInitiate: _initiate,
          holyWaterSpent: _water,
          ...rest
        } = creature;
        return { ...rest, templateId: event.payload.templateId };
      });
    case 'SessionPauseChanged':
      next.pauseRevision = event.seq;
      if (event.payload.paused) next.pausedByHost = true;
      else delete next.pausedByHost;
      return next;
    case 'CampaignSettingsChanged':
      return { ...next, campaignOverrides: { ...event.payload.overrides } };
    case 'CreatureMoved':
      return applyCreatureMoved(next, event);
    case 'RegionsRevealed': {
      const { locationId, regionIds, holder } = event.payload;
      return updateKnowledge(next, holder, (record) => {
        const known = new Set(record.revealedRegions[locationId] ?? []);
        for (const id of regionIds) known.add(id);
        return {
          ...record,
          revealedRegions: { ...record.revealedRegions, [locationId]: [...known].sort() },
        };
      });
    }
    case 'IntentDeclared': {
      const p = event.payload;
      const record: AdjudicationRecord = {
        id: p.adjudicationId,
        actorId: p.actorId,
        declaredBy: p.declaredBy,
        intentType: p.intentType,
        ...(p.combatChoice && next.encounter?.turn
          ? {
              combatChoice: p.combatChoice,
              combatBinding: {
                encounterId: next.encounter.encounterId,
                turnId: next.encounter.turn.turnId,
              },
            }
          : {}),
        targetIds: [...p.targetIds],
        text: p.text,
        locationId: p.locationId,
        status: 'pending',
        stage: 'adjudication',
        attempt: 0,
        basis: null,
        preconditions: [],
        participants: [],
        participation: null,
        clarification: null,
        check: null,
        interactionId: null,
        stakes: null,
        request: null,
        shownDc: null,
        rollDeadlineAt: null,
        roll: null,
        createdAt: p.createdAt,
        deadlineAt: p.deadlineAt,
        capAt: p.capAt,
        terminal: null,
        narrated: false,
        confidedTo: [],
      };
      return {
        ...withTranscript(putRecord(next, record), {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'action',
            adjudicationId: p.adjudicationId,
            actorId: p.actorId,
            text: p.text,
          },
        }),
        attention: {
          adjudicationId: p.adjudicationId,
          actorId: p.actorId,
          phase: 'adjudicating',
          presentationDeadlineAt: null,
        },
      };
    }
    case 'AdjudicationAttemptStarted':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        stage: event.payload.stage,
        attempt: event.payload.attempt,
        basis: event.payload.basis,
        deadlineAt: event.payload.deadlineAt,
      }));
    case 'ClarificationRequested':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        status: 'clarifying',
        clarification: { question: event.payload.question },
        deadlineAt: event.payload.deadlineAt,
      }));
    case 'ClarificationAnswered':
      return updateRecord(
        answeredInTranscript(next, event.payload.adjudicationId, event.payload.text),
        event.payload.adjudicationId,
        (record) => ({
          ...record,
          status: 'pending',
          clarification: record.clarification
            ? {
                ...record.clarification,
                answer: event.payload.text,
                ...(event.payload.targetIds?.length
                  ? { answerTargetIds: [...event.payload.targetIds] }
                  : {}),
              }
            : null,
          deadlineAt: event.payload.deadlineAt,
          // The answer changes what the GM must rule on: the attempt that asked is over, and any
          // answer to it is refused until a new attempt starts (ADR 0016 section 8).
          basis: null,
        }),
      );
    case 'ParticipantJoined':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        participants: [
          ...record.participants,
          {
            characterId: event.payload.characterId,
            kind: event.payload.kind,
            text: event.payload.text,
            resolved: false,
          },
        ],
      }));
    case 'ParticipationResolved':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        participants: record.participants.map((participant) =>
          participant.characterId === event.payload.characterId && participant.kind === 'requested'
            ? { ...participant, resolved: true }
            : participant,
        ),
      }));
    case 'ParticipationRequested':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        participation: {
          characterIds: [...event.payload.characterIds],
          prompt: event.payload.prompt,
          deadlineAt: event.payload.deadlineAt,
        },
      }));
    case 'CheckCommitted':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        status: 'awaiting-roll',
        check: event.payload.check,
        interactionId: event.payload.interactionId ?? null,
        stakes: event.payload.stakes ? [...event.payload.stakes] : null,
        preconditions: [...event.payload.preconditions],
        request: event.payload.request,
        rollDeadlineAt: event.payload.rollDeadlineAt,
        participation: null,
      }));
    case 'RollRequested':
      return updateRecord(next, event.payload.adjudicationId, (record) => ({
        ...record,
        shownDc: event.payload.dc ?? null,
      }));
    case 'CheckRolled': {
      const p = event.payload;
      const rolled = state.adjudications[String(p.adjudicationId)];
      // This use is bookkeeping like ADR 0032. Never invalidate an in-flight
      // check by changing the actor revision or spend on a remaining failure.
      if (p.tacticalMindDie && p.success) {
        const actor = next.creatures[p.actorId]!;
        const wind = { kind: 'uses', resourceId: 'second-wind' } as const;
        next.creatures = {
          ...next.creatures,
          [p.actorId]: {
            ...actor,
            expended: withExpended(actor.expended, wind, expendedOf(actor.expended, wind) + 1),
          },
        };
      }
      const bonus = p.tacticalMindDie ? { tacticalMindDie: p.tacticalMindDie } : {};
      const logged =
        rolled?.check && rolled.request
          ? withTranscript(next, {
              seq: event.seq,
              holder: { kind: 'party' },
              item: {
                kind: 'roll',
                adjudicationId: p.adjudicationId,
                actorId: p.actorId,
                ability: rolled.check.ability,
                ...(rolled.check.skill ? { skill: rolled.check.skill } : {}),
                ...(rolled.check.tool ? { tool: rolled.check.tool } : {}),
                method: p.method,
                initiatedBy: p.initiatedBy,
                rawDice: p.rawDice.map((die) => ({ ...die })),
                kept: [...p.kept],
                ...bonus,
                modifiers: [
                  ...rolled.request.modifiers.map(({ label, value }) => ({ label, value })),
                  ...(p.tacticalMindDie
                    ? [{ label: 'Tactical Mind (d10)', value: p.tacticalMindDie }]
                    : []),
                ],
                modifierTotal: p.modifierTotal,
                total: p.total,
                ...(p.dc !== undefined ? { dc: p.dc } : {}),
                success: p.success,
                ...(rolled.check.purpose === 'search' || rolled.check.purpose === 'question'
                  ? { openEnded: true }
                  : {}),
              },
            })
          : next;
      return updateRecord(logged, p.adjudicationId, (record) => ({
        ...record,
        status: 'rolled',
        stage: 'interpretation',
        attempt: 0,
        basis: null,
        roll: {
          method: p.method,
          initiatedBy: p.initiatedBy,
          rawDice: [...p.rawDice],
          kept: [...p.kept],
          ...bonus,
          modifierTotal: p.modifierTotal,
          total: p.total,
          success: p.success,
        },
        deadlineAt: p.deadlineAt,
      }));
    }
    case 'RngAdvanced':
      return { ...next, rng: event.payload.state };
    case 'NpcAttitudeChanged':
      return updateCreature(next, event.payload.entityId, (creature) => ({
        ...creature,
        attitude: event.payload.to,
      }));
    case 'SecretDiscovered':
      return updateKnowledge(
        confided(next, event.payload.holder),
        event.payload.holder,
        (record) => ({
          ...record,
          discoveredSecrets: [
            ...new Set([...record.discoveredSecrets, event.payload.secretId]),
          ].sort(),
        }),
      );
    case 'TopicTold': {
      const p = event.payload;
      return updateKnowledge(confided(next, p.holder), p.holder, (record) =>
        record.told.some((entry) => entry.npcId === p.npcId && entry.topic === p.topic)
          ? record
          : {
              ...record,
              told: [
                ...record.told,
                {
                  seq: event.seq,
                  npcId: p.npcId,
                  topic: p.topic,
                  text: p.text,
                  private: p.private,
                },
              ],
            },
      );
    }
    case 'ObjectStateChanged': {
      const object = state.objects[event.payload.objectId];
      if (!object)
        throw new Error(`ObjectStateChanged for unknown object ${event.payload.objectId}`);
      return {
        ...next,
        objects: {
          ...state.objects,
          [object.id]: { ...object, state: event.payload.to, rev: object.rev + 1 },
        },
      };
    }
    case 'TemporaryEffectChanged':
      return updateCreature(next, event.payload.entityId, (creature) => {
        const effects = new Set(creature.effects);
        if (event.payload.applied) effects.add(event.payload.effect);
        else effects.delete(event.payload.effect);
        return { ...creature, effects: [...effects].sort() };
      });
    case 'EntityRenamed':
      return updateCreature(next, event.payload.entityId, (creature) => ({
        ...creature,
        name: event.payload.name,
      }));
    case 'EncounterStarted': {
      const p = event.payload;
      // A new fight ends the previous search window for its participants.
      for (const participant of p.combatants) {
        const c = next.creatures[participant.creatureId];
        if (!c?.searchLocation || !c.gear) continue;
        const gear = c.gear.map(({ fired: _fired, ...entry }) => entry);
        next.creatures = {
          ...next.creatures,
          [c.entityId]: { ...c, gear, searchLocation: undefined, rev: c.rev + 1 },
        };
      }
      return withTranscript(
        {
          ...next,
          encounter: {
            encounterId: p.encounterId,
            name: p.name,
            locationId: p.locationId,
            round: 0,
            combatants: p.combatants.map((c) => ({
              creatureId: c.creatureId,
              side: c.side,
              initiative: null,
              fled: false,
            })),
            order: [],
            turn: null,
            roll: null,
          },
        },
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: { kind: 'encounter', encounterId: p.encounterId, name: p.name, change: 'started' },
        },
      );
    }
    case 'CombatRollRequested': {
      const { encounterId: _id, attackAction, ...roll } = event.payload;
      return withEncounter(next, (encounter) => ({
        ...encounter,
        roll: { rollId: event.seq, ...roll },
        turn:
          roll.kind === 'damage' &&
          roll.request.savageAttacker &&
          encounter.turn?.creatureId === roll.creatureId
            ? { ...encounter.turn, savageUsed: true as const }
            : roll.kind === 'attack' &&
                !roll.spell &&
                encounter.turn?.creatureId === roll.creatureId
              ? {
                  ...encounter.turn,
                  ...(roll.cleaveStrike
                    ? { cleaveUsed: true as const }
                    : roll.bonusAttack
                      ? {
                          lightAttackUsed: true,
                          lightWeapon: undefined,
                          ...(roll.nick ? {} : { bonusUsed: true }),
                        }
                      : (attackAction ?? { actionUsed: true })),
                }
              : encounter.turn,
      }));
    }
    case 'InitiativeRolled': {
      const { encounterId: _id, creatureId, ...dice } = event.payload;
      return withTranscript(
        withEncounter(next, (encounter) => ({
          ...encounter,
          combatants: encounter.combatants.map((c) =>
            c.creatureId === creatureId ? { ...c, initiative: dice.total } : c,
          ),
          roll: settled(encounter.roll, 'initiative', creatureId),
        })),
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: { kind: 'initiative', creatureId, dice },
        },
      );
    }
    case 'InitiativeOrderSet':
      return withEncounter(next, (encounter) => ({
        ...encounter,
        order: [...event.payload.order],
      }));
    case 'CombatTurnStarted': {
      const p = event.payload;
      return withEncounter(next, (encounter) => ({
        ...encounter,
        round: p.round,
        effects: effectsAtTurn(encounter, p.creatureId, p.round),
        turn: {
          turnId: event.seq,
          creatureId: p.creatureId,
          movementLeftFeet: p.movementFeet,
          actionUsed: false,
          ...(p.movementFeet === 0 ? { movementPending: true } : {}),
        },
        // A new turn ends anything the last one left waiting (ADR 0035).
        roll: null,
      }));
    }
    case 'CombatActionTaken': {
      const p = event.payload;
      const actor = next.creatures[p.creatureId]!;
      const slot = { kind: 'spell-slot' as const, level: p.slot ?? 0 };
      let paid = p.slot
        ? {
            ...next,
            creatures: {
              ...next.creatures,
              [p.creatureId]: {
                ...actor,
                rev: actor.rev + 1,
                expended: withExpended(actor.expended, slot, expendedOf(actor.expended, slot) + 1),
              },
            },
          }
        : next;
      if (p.use) {
        const resource = { kind: 'uses' as const, resourceId: p.use };
        paid = updateCreature(paid, p.creatureId, (c) => ({
          ...c,
          expended: withExpended(c.expended, resource, expendedOf(c.expended, resource) + 1),
        }));
      }
      if (p.handsSpent) paid = spendHands(paid, p.creatureId, p.handsSpent);
      if (p.initiateSource)
        paid = updateCreature(paid, p.creatureId, (c) => ({
          ...c,
          spentInitiate: [...(c.spentInitiate ?? []), p.initiateSource!],
        }));
      if (p.consumeHolyWater)
        paid = updateCreature(paid, p.creatureId, (c) => ({
          ...c,
          holyWaterSpent: (c.holyWaterSpent ?? 0) + 1,
        }));
      if (p.blessingHp) {
        const balance = p.blessingHp;
        paid = updateCreature(paid, p.creatureId, (c) => ({
          ...c,
          temporaryHp: Math.max(c.temporaryHp ?? 0, balance),
        }));
      }
      if (p.targetId && p.restoredHP) paid = restoreHP(paid, p.targetId, p.restoredHP);
      if (p.targetId && (p.aid || p.mageArmor))
        paid = updateCreature(paid, p.targetId, (c) => ({
          ...c,
          ...(p.aid ? { aid: p.aid, survival: undefined } : {}),
          ...(p.mageArmor ? { mageArmor: true } : {}),
        }));
      const added = p.effects ?? (p.effect ? [p.effect] : []);
      // Incapacitation immediately ends concentration and grapples held by this creature.
      const disabled = new Set(added.filter((e) => e.kind === 'paralyzed').map((e) => e.targetId));
      return withTranscriptUnless(
        p.unseen,
        withEncounter(paid, (encounter) => ({
          ...encounter,
          effects: [
            ...(encounter.effects ?? []).filter((e) => {
              if (
                disabled.has(e.creatureId) &&
                (e.concentration || ['ready', 'dodge', 'grapple', 'rage'].includes(e.kind))
              )
                return false;
              if (p.escaped && e.kind === 'grapple' && e.targetId === p.creatureId) return false;
              if (
                p.cure === e.kind &&
                p.targetId === e.targetId &&
                (!p.saveSource || (p.saveSource === e.creatureId && e.dc !== undefined))
              )
                return false;
              if (e.creatureId === p.creatureId && p.breakConcentration && e.concentration)
                return false;
              if (
                p.casting &&
                e.targetId === p.creatureId &&
                (e.kind === 'hidden' || e.kind === 'sanctuary')
              )
                return false;
              if (
                p.remove?.includes(e.kind) &&
                (e.kind === 'grapple' ? e.creatureId === p.creatureId : e.targetId === p.creatureId)
              )
                return false;
              return !added.some(
                (a) =>
                  a.kind === e.kind &&
                  a.targetId === e.targetId &&
                  // Distinct poisons from the same attacker have separate durations
                  // and saves. A new dose from that source refreshes only its own timer.
                  ((a.creatureId === e.creatureId &&
                    (a.kind !== 'poisoned' || a.source === e.source)) ||
                    ['prone', 'sanctuary', 'command', 'grapple'].includes(e.kind)),
              );
            }),
            ...added,
          ],
          turn:
            encounter.turn?.creatureId === p.creatureId
              ? {
                  ...encounter.turn,
                  ...(p.offerCriticalMove ? { criticalMoveId: event.seq } : {}),
                  ...(p.offerWithdraw ? { withdrawId: event.seq } : {}),
                  ...(p.use === 'action-surge' ? { actionUsed: false, surged: true } : {}),
                  ...(p.cost === 'bonus'
                    ? { bonusUsed: true }
                    : p.cost === 'action'
                      ? (p.attackAction ?? { actionUsed: true })
                      : {}),
                  ...(p.effect?.kind === 'aim' ? { aimed: true } : {}),
                  ...(p.slot ? { slotUsed: true } : {}),
                  ...(p.disengaged ? { disengaged: true } : {}),
                  ...(p.movementFeet !== undefined ? { movementLeftFeet: p.movementFeet } : {}),
                  ...(encounter.turn.movementPending && p.movementFeet
                    ? { movementPending: false }
                    : {}),
                }
              : encounter.turn,
        })),
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'combat-action',
            creatureId: p.creatureId,
            label: p.label,
            ...(p.saveSource ? { saveSource: p.saveSource } : {}),
            ...(p.roll ? { rollKind: p.roll.kind, dice: p.roll.dice } : {}),
            targetId: p.targetId,
          },
        },
      );
    }
    case 'CombatHealing': {
      const p = event.payload;
      const target = next.creatures[p.targetId]!;
      const { expended: old, ...rest } = target;
      const expended = withExpended(old, { kind: 'hit-points' }, p.hitPointsLost);
      return withTranscript(
        withEncounter(
          {
            ...next,
            creatures: {
              ...next.creatures,
              [p.targetId]: {
                ...rest,
                rev: target.rev + 1,
                ...(p.amount > 0 ? { survival: undefined } : {}),
                ...(isEmptyExpended(expended) ? {} : { expended }),
              },
            },
          },
          (encounter) => ({
            ...encounter,
            roll: settled(encounter.roll, 'healing', p.creatureId),
          }),
        ),
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'combat-action',
            creatureId: p.targetId,
            label: 'regains ' + p.amount + ' HP',
            dice: {
              rawDice: p.rawDice,
              kept: p.kept,
              method: p.method,
              initiatedBy: p.initiatedBy,
              modifierTotal: p.modifierTotal,
              total: p.total,
            },
          },
        },
      );
    }
    case 'CombatDashed': {
      const p = event.payload;
      return withEncounter(next, (encounter) => ({
        ...encounter,
        turn: encounter.turn
          ? {
              ...encounter.turn,
              movementLeftFeet: p.movementFeet,
              actionUsed: true,
              ...(encounter.turn.movementPending && p.movementFeet
                ? { movementPending: false }
                : {}),
            }
          : null,
      }));
    }
    case 'AttackRolled': {
      const {
        encounterId: _id,
        attackerId,
        targetId,
        attackId: _attack,
        bonusAttack,
        sneakDice,
        frenzyDice,
        lightWeapon,
        reaction,
        effect,
        attackName,
        edge,
        armorClass,
        halfCover,
        threeQuartersCover,
        sap,
        mirrorImage,
        hit,
        critical,
        modifiers: _m,
        unseen,
        ...dice
      } = event.payload;
      return withTranscriptUnless(
        unseen,
        withEncounter(next, (encounter) => ({
          ...encounter,
          roll: settled(encounter.roll, 'attack', attackerId),
          effects: [
            ...(mirrorImage
              ? (encounter.effects ?? []).flatMap((e) =>
                  e.kind === 'mirror-image' && e.targetId === targetId
                    ? mirrorImage.remaining
                      ? [{ ...e, value: mirrorImage.remaining }]
                      : []
                    : [e],
                )
              : (encounter.effects ?? [])
            ).filter(
              (e) =>
                // Rolling spends Sap even on a miss or when Advantage cancels the penalty.
                !(
                  e.targetId === attackerId &&
                  ['hidden', 'sanctuary', 'aim', 'sap'].includes(e.kind)
                ) &&
                !(
                  sap &&
                  e.kind === 'sap' &&
                  e.creatureId === attackerId &&
                  e.targetId === targetId
                ) &&
                (e.targetId !== targetId ||
                  !(
                    e.kind === 'guiding-bolt' ||
                    (e.kind === 'vex' && e.creatureId === attackerId) ||
                    (e.kind === 'help' && e.creatureId !== attackerId)
                  )),
            ),
            ...(effect ? [effect] : []),
            ...(sap
              ? [{ kind: 'sap' as const, creatureId: attackerId, targetId, round: encounter.round }]
              : []),
          ],
          turn: encounter.turn
            ? {
                ...encounter.turn,
                ...(encounter.turn.creatureId === attackerId ? { attacked: true as const } : {}),
                ...(frenzyDice ? { frenzyUsed: true as const } : {}),
                ...(sneakDice
                  ? { sneakUsed: [...(encounter.turn.sneakUsed ?? []), attackerId] }
                  : {}),
                // The Light attack's cost was settled at declaration. Nick never spends
                // the action made available by Action Surge, even on a miss.
                ...(encounter.turn.creatureId === attackerId && !reaction && !encounter.roll?.nick
                  ? bonusAttack
                    ? { bonusUsed: true }
                    : {
                        // Player weapon attacks were paid for at declaration. A follow-up
                        // must preserve a fresh action granted by Action Surge.
                        actionUsed:
                          encounter.roll?.kind === 'attack' &&
                          !encounter.roll.spell &&
                          encounter.roll.creatureId === attackerId
                            ? encounter.turn.actionUsed
                            : true,
                        ...(lightWeapon && !encounter.turn.lightAttackUsed
                          ? {
                              lightWeapon: _attack,
                              ...(encounter.turn.lightWeapon &&
                              encounter.turn.lightWeapon !== _attack
                                ? { differentLightWeapons: true }
                                : {}),
                            }
                          : {}),
                      }
                  : {}),
              }
            : null,
        })),
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'attack',
            attackerId,
            targetId,
            attackName,
            dice,
            edge,
            ...(armorClass !== undefined ? { armorClass } : {}),
            ...(halfCover ? { halfCover } : {}),
            ...(threeQuartersCover ? { threeQuartersCover } : {}),
            hit,
            critical,
          },
        },
      );
    }
    case 'DamageDealt': {
      const p = event.payload;
      const target = next.creatures[p.targetId];
      if (!target) throw new Error(`Event for unknown creature ${p.targetId}`);
      if (p.hitPointsLost === undefined) throw new Error('DamageDealt without its Hit Points');
      if (target.familiarOf && p.down)
        next.creatures = updateCreature(next, target.familiarOf, (c) => ({
          ...c,
          familiar: undefined,
        })).creatures;
      const expended = withExpended(target.expended, { kind: 'hit-points' }, p.hitPointsLost);
      const { expended: _old, ...rest } = target;
      if (p.absorbed) {
        const remaining = (target.temporaryHp ?? 0) - p.absorbed;
        if (remaining < 0 || p.absorbed > p.amount)
          throw new Error('Invalid temporary HP absorption');
        if (remaining) rest.temporaryHp = remaining;
        else delete rest.temporaryHp;
      }
      return withTranscriptUnless(
        p.unseen,
        withEncounter(
          {
            ...next,
            creatures: {
              ...next.creatures,
              [p.targetId]: {
                ...(isEmptyExpended(expended) ? rest : { ...rest, expended }),
                ...(target.familiarOf && p.down ? { vanished: true } : {}),
                rev: target.rev + 1,
              },
            },
          },
          (encounter) => ({
            ...encounter,
            roll: settled(encounter.roll, 'damage', p.attackerId),
            effects: p.down
              ? effectsAfterDown(encounter, p.targetId, target.familiarOf)
              : p.slow
                ? [
                    ...(encounter.effects ?? []).filter(
                      (e) =>
                        e.kind !== 'slow' ||
                        e.creatureId !== p.attackerId ||
                        e.targetId !== p.targetId,
                    ),
                    {
                      kind: 'slow' as const,
                      creatureId: p.attackerId,
                      targetId: p.targetId,
                      round: encounter.round,
                    },
                  ]
                : encounter.effects,
          }),
        ),
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'damage',
            attackerId: p.attackerId,
            targetId: p.targetId,
            amount: p.amount,
            damageType: p.damageType,
            ...(p.absorbed ? { absorbed: p.absorbed } : {}),
            ...(p.slow ? { slow: true as const } : {}),
            ...(p.dice ? { dice: p.dice } : {}),
            critical: p.critical,
            down: p.down,
          },
        },
      );
    }
    case 'CombatantFled': {
      const { encounterId, creatureId, unseen } = event.payload;
      const fled = next.encountersFled[encounterId] ?? [];
      return withTranscriptUnless(
        unseen,
        withEncounter(
          {
            ...next,
            encountersFled: {
              ...next.encountersFled,
              [encounterId]: fled.includes(creatureId) ? fled : [...fled, creatureId],
            },
          },
          (encounter) => ({
            ...encounter,
            combatants: encounter.combatants.map((c) =>
              c.creatureId === creatureId
                ? { ...c, fled: true, ...(!unseen ? { witnessedFlight: true as const } : {}) }
                : c,
            ),
          }),
        ),
        { seq: event.seq, holder: { kind: 'party' }, item: { kind: 'fled', creatureId } },
      );
    }
    case 'EncounterEnded': {
      const p = event.payload;
      for (const c of Object.values(next.creatures))
        if (c.familiarOf && !next.creatures[c.familiarOf]?.familiar) {
          next.creatures = { ...next.creatures };
          delete next.creatures[c.entityId];
        }
      return withTranscript(
        {
          ...next,
          encounter: null,
          encountersEnded: p.unfinished
            ? next.encountersEnded
            : [...next.encountersEnded, { encounterId: p.encounterId, outcome: p.outcome }],
        },
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'encounter',
            encounterId: p.encounterId,
            name: p.name,
            change: 'ended',
            outcome: p.outcome,
          },
        },
      );
    }
    case 'CharacterResourceCorrected': {
      // Bookkeeping the GM does not read (ADR 0032): the creature's revision is left alone, so a
      // correction never makes a ruling in progress stale.
      const p = event.payload;
      const creature = next.creatures[p.characterId];
      if (!creature) throw new Error(`Event for unknown creature ${p.characterId}`);
      const { expended: _old, ...rest } = creature;
      const expended = withExpended(creature.expended, p.resource, p.to);
      if (p.resource.kind === 'hit-points' && p.resource.temporary) {
        if (p.resource.temporary.to) rest.temporaryHp = p.resource.temporary.to;
        else delete rest.temporaryHp;
      }
      const hpChanged = p.resource.kind === 'hit-points' && p.from !== p.to;
      const down = hpChanged && p.to >= p.maximum;
      if (hpChanged && !down) delete rest.survival;
      return withTranscript(
        {
          ...next,
          ...(down && next.encounter
            ? {
                encounter: {
                  ...next.encounter,
                  effects: effectsAfterDown(next.encounter, p.characterId),
                },
              }
            : {}),
          creatures: {
            ...next.creatures,
            [creature.entityId]: isEmptyExpended(expended) ? rest : { ...rest, expended },
          },
        },
        {
          seq: event.seq,
          holder: { kind: 'party' },
          item: {
            kind: 'resource',
            characterId: p.characterId,
            resource: p.resource,
            label: p.label,
            from: p.from,
            to: p.to,
            maximum: p.maximum,
          },
        },
      );
    }
    case 'FactRecorded': {
      const p = event.payload;
      let result = updateKnowledge(confided(next, p.holder), p.holder, (record) => ({
        ...record,
        facts: [
          ...record.facts,
          { seq: event.seq, category: p.category, subjectIds: [...p.subjectIds], text: p.text },
        ],
      }));
      for (const subjectId of p.rememberedBy ?? p.subjectIds) {
        if (!result.creatures[subjectId] || result.creatures[subjectId].faction === 'party')
          continue;
        result = updateCreature(result, subjectId, (creature) => ({
          ...creature,
          memory: [...creature.memory, p.text].slice(-MEMORY_KEPT),
        }));
      }
      return result;
    }
    case 'ItemTransferred': {
      const { item, from, to } = event.payload;
      let moved: SessionState;
      if (item.kind === 'object') {
        const object = state.objects[item.objectId];
        if (!object) throw new Error(`ItemTransferred for unknown object ${item.objectId}`);
        moved = {
          ...next,
          objects: {
            ...state.objects,
            [object.id]: { ...object, carriedBy: to, rev: object.rev + 1 },
          },
        };
      } else {
        const holders = (state.keys?.[item.objectId] ?? []).filter((id) => id !== from);
        moved = {
          ...next,
          keys: { ...state.keys, [item.objectId]: [...new Set([...holders, to])].sort() },
        };
      }
      // What a creature carries is part of it: a ruling read before the handover is stale after
      // it (ADR 0016 revisions; found in the R4 live regression, where they stayed the same).
      for (const id of new Set([from, to])) {
        if (id !== null && moved.creatures[id]) moved = updateCreature(moved, id, (c) => c);
      }
      // The party remembers a handover it took part in; who holds the item now stays in objects
      // and keys, the one record of ownership.
      const witnessed = [from, to].some(
        (id) => id !== null && moved.creatures[id]?.faction === 'party',
      );
      if (witnessed) {
        moved = updateKnowledge(moved, { kind: 'party' }, (record) => ({
          ...record,
          handovers: [...record.handovers, { seq: event.seq, item: { ...item }, from, to }],
        }));
      }
      return moved;
    }
    case 'ObjectiveCompleted': {
      const id = event.payload.objectiveId ?? SHORTHAND_OBJECTIVE_ID;
      if (state.objectivesCompleted.includes(id)) return next;
      return { ...next, objectivesCompleted: [...state.objectivesCompleted, id] };
    }
    case 'AdventureStateChanged': {
      const { id, to } = event.payload;
      const rev = (state.adventureState[id]?.rev ?? 0) + 1;
      return { ...next, adventureState: { ...state.adventureState, [id]: { value: to, rev } } };
    }
    case 'EndingReached':
      return state.endingId === null ? { ...next, endingId: event.payload.endingId } : next;
    case 'InteractionResolved': {
      const { adjudicationId, interactionId, result, offer } = event.payload;
      const recorded = updateRecord(next, adjudicationId, (record) => ({
        ...record,
        interactionId,
        interactionResult: result,
      }));
      if (offer) {
        const others =
          state.offers?.filter(
            (o) => o.offerId !== offer.offerId || o.characterId !== offer.characterId,
          ) ?? [];
        return { ...recorded, offers: [...others, offer] };
      }
      if (result !== 'success' || state.interactionsSucceeded.includes(interactionId)) {
        return recorded;
      }
      return {
        ...recorded,
        interactionsSucceeded: [...state.interactionsSucceeded, interactionId],
      };
    }
    case 'EscortStarted': {
      const { npcId, leaderId } = event.payload;
      const started = updateCreature(next, npcId, (creature) => ({
        ...creature,
        escortedBy: leaderId,
      }));
      return withTranscript(started, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'escort', npcId, leaderId, change: 'started' },
      });
    }
    case 'EscortEnded': {
      const { npcId, leaderId, reason } = event.payload;
      const ended = updateCreature(next, npcId, ({ escortedBy: _leader, ...creature }) => creature);
      return withTranscript(ended, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'escort', npcId, leaderId, change: 'ended', reason },
      });
    }
    case 'EscortLeftBehind': {
      const { npcId, leaderId } = event.payload;
      return withTranscript(next, {
        seq: event.seq,
        holder: { kind: 'party' },
        item: { kind: 'escort', npcId, leaderId, change: 'left-behind' },
      });
    }
    case 'NpcDeparted': {
      const { npcId } = event.payload;
      const npc = next.creatures[npcId];
      if (!npc) return next;
      const { [npcId]: _gone, ...creatures } = next.creatures;
      const { escortedBy: _leader, ...record } = npc;
      return {
        ...next,
        creatures,
        departed: { ...next.departed, [npcId]: { ...record, rev: record.rev + 1 } },
      };
    }
    case 'ConsequenceNotApplied':
      return next;
    case 'AdjudicationEnded': {
      const p = event.payload;
      const ended = updateRecord(next, p.adjudicationId, (record) => ({
        ...record,
        status: p.status,
        participation: null,
        terminal: { reason: p.reason },
      }));
      return {
        ...ended,
        attention: {
          adjudicationId: p.adjudicationId,
          actorId: p.actorId,
          phase: 'presenting',
          presentationDeadlineAt: p.presentationDeadlineAt,
        },
      };
    }
    case 'NarrationDelivered': {
      const p = event.payload;
      const record = next.adjudications[p.adjudicationId];
      // Retain only an actual, public exchange. An attempted bluff can contain
      // a private plan. A failed or cancelled declaration was never testimony.
      const listener = record?.targetIds[0];
      const conversation =
        p.holder.kind === 'party' &&
        record?.intentType === 'talk' &&
        record.targetIds.length === 1 &&
        listener &&
        next.creatures[listener] &&
        next.creatures[listener]?.faction !== 'party' &&
        record.status === 'resolved' &&
        record.terminal?.reason !== 'declined' &&
        record.check?.skill !== 'deception'
          ? { actorId: record.actorId, listenerId: listener, said: record.text }
          : undefined;
      const narrated = updateRecord(next, p.adjudicationId, (record) => ({
        ...record,
        narrated: true,
      }));
      const introductions = withIntroduction(narrated.introductions, conversation, p.listenerName);
      return {
        ...narrated,
        ...(introductions ? { introductions } : {}),
        chronicle: [
          ...narrated.chronicle,
          {
            adjudicationId: p.adjudicationId,
            text: p.text,
            holder: p.holder,
            seq: event.seq,
            ...(conversation ? { conversation } : {}),
          },
        ].slice(-CHRONICLE_KEPT),
      };
    }
    case 'RoomDescribed': {
      const p = event.payload;
      const described = updateKnowledge(next, p.holder, (record) => ({
        ...record,
        describedRooms: {
          ...record.describedRooms,
          [`${p.locationId}/${p.regionId}`]: { ...p.objects },
        },
        describedLines: {
          ...record.describedLines,
          [`${p.locationId}/${p.regionId}`]: [...p.lines],
        },
      }));
      return withTranscript(described, {
        seq: event.seq,
        holder: p.holder,
        item: {
          kind: 'room',
          locationId: p.locationId,
          regionId: p.regionId,
          regionName: p.regionName,
          mode: p.mode,
          ...(p.spoken ? { spoken: p.spoken } : {}),
          text: p.text,
        },
      });
    }
    case 'PresentationEnded': {
      // Creatures this turn dealt with are now introduced to the party (narration presentation).
      const record = state.attention
        ? state.adjudications[String(state.attention.adjudicationId)]
        : undefined;
      const met = (record?.targetIds ?? []).filter(
        (id) => state.creatures[id] !== undefined && state.creatures[id].faction !== 'party',
      );
      const introduced =
        met.length === 0
          ? next
          : updateKnowledge(next, { kind: 'party' }, (known) => ({
              ...known,
              introduced: [...new Set([...known.introduced, ...met])],
            }));
      return pruneRecords({ ...introduced, attention: null });
    }
    case 'ActionQueued': {
      const p = event.payload;
      if (!p.command) throw new Error('ActionQueued without its command');
      return {
        ...next,
        actionQueue: [
          ...state.actionQueue,
          {
            queueId: p.queueId,
            playerId: p.playerId,
            characterId: p.characterId,
            commandId: p.command.id,
            command: p.command,
            enqueuedAt: p.enqueuedAt,
          },
        ],
      };
    }
    case 'QueuedActionCancelled':
    case 'QueuedActionReleased':
      return {
        ...next,
        actionQueue: state.actionQueue.filter((entry) => entry.queueId !== event.payload.queueId),
      };
  }
}

/** Zero HP through damage or bookkeeping ends the same sustained effects. */
function effectsAfterDown(encounter: EncounterRecord, id: string, summoner?: string) {
  return encounter.effects?.filter(
    (e) =>
      !(
        e.creatureId === id &&
        (e.concentration ||
          e.kind === 'grapple' ||
          e.kind === 'ready' ||
          e.kind === 'rage' ||
          e.kind === 'dodge' ||
          e.kind === 'hidden')
      ) &&
      !(e.targetId === id && e.kind === 'grapple') &&
      !(e.kind === 'familiar-senses' && (e.creatureId === id || e.creatureId === summoner)),
  );
}
function withEncounter(
  state: SessionState,
  change: (encounter: EncounterRecord) => EncounterRecord,
): SessionState {
  if (!state.encounter) throw new Error('Combat event with no encounter under way');
  return { ...state, encounter: change(state.encounter) };
}

/** The pending roll, cleared if this result settles it. */
function settled(
  roll: EncounterRecord['roll'],
  kind: NonNullable<EncounterRecord['roll']>['kind'],
  creatureId: string,
): EncounterRecord['roll'] {
  return roll && roll.kind === kind && roll.creatureId === creatureId ? null : roll;
}

/** A combat event about a foe nobody on the party's side can see adds nothing (ADR 0035). */
function withTranscriptUnless(
  unseen: true | undefined,
  state: SessionState,
  entry: TranscriptEntry,
): SessionState {
  return unseen ? state : withTranscript(state, entry);
}

function withTranscript(state: SessionState, entry: TranscriptEntry): SessionState {
  return { ...state, transcript: [...state.transcript, entry].slice(-TRANSCRIPT_KEPT) };
}

/** The answer to the GM's question becomes part of the action, as the table reads it. */
function answeredInTranscript(state: SessionState, adjudicationId: number, answer: string) {
  return {
    ...state,
    transcript: state.transcript.map((entry) =>
      entry.item.kind === 'action' && entry.item.adjudicationId === adjudicationId
        ? { ...entry, item: { ...entry.item, text: `${entry.item.text} (${answer})` } }
        : entry,
    ),
  };
}

function applyCreatureMoved(
  state: SessionState,
  event: GameEventOf<'CreatureMoved'>,
): SessionState {
  const { entityId, to, fromRegions, toRegions, locationId } = event.payload;
  const source = event.payload.fromLocationId ?? locationId;
  const placed = updateCreature(state, entityId, (creature) => ({
    ...creature,
    locationId,
    position: to,
  }));
  // On its turn in a fight, a move spends movement (ADR 0035).
  const turn = placed.encounter?.turn;
  const moved =
    turn && turn.creatureId === entityId
      ? withEncounter(placed, (encounter) => ({
          ...encounter,
          turn: {
            ...turn,
            moved: true,
            movementLeftFeet:
              event.payload.tacticalShift || event.payload.athleteMove || event.payload.withdrawMove
                ? turn.movementLeftFeet
                : Math.max(0, turn.movementLeftFeet - event.payload.distanceFeet),
          },
        }))
      : placed;
  // Presence revisions catch arrivals and departures that no entity's own revision shows.
  const from = new Set(fromRegions.map((id) => presenceKey(source, id)));
  const into = new Set(toRegions.map((id) => presenceKey(locationId, id)));
  const presence = { ...moved.presence };
  for (const key of new Set([...from, ...into])) {
    if (from.has(key) && into.has(key)) continue;
    presence[key] = (presence[key] ?? 0) + 1;
  }
  return { ...moved, presence };
}

function spendHands(state: SessionState, id: string, points: number) {
  const resource = { kind: 'uses' as const, resourceId: 'lay-on-hands' };
  return updateCreature(state, id, (c) => ({
    ...c,
    expended: withExpended(c.expended, resource, expendedOf(c.expended, resource) + points),
  }));
}

function restoreHP(state: SessionState, id: string, amount: number) {
  return updateCreature(state, id, (c) => {
    const { expended: old, ...rest } = c;
    const expended = withExpended(
      old,
      { kind: 'hit-points' },
      Math.max(0, (old?.hitPointsLost ?? 0) - amount),
    );
    return { ...rest, survival: undefined, ...(isEmptyExpended(expended) ? {} : { expended }) };
  });
}

function updateCreature(
  state: SessionState,
  entityId: string,
  change: (creature: CreatureRecord) => CreatureRecord,
): SessionState {
  const creature = state.creatures[entityId];
  if (!creature) throw new Error(`Event for unknown creature ${entityId}`);
  return {
    ...state,
    creatures: { ...state.creatures, [entityId]: { ...change(creature), rev: creature.rev + 1 } },
  };
}

function updateKnowledge(
  state: SessionState,
  holder: Holder,
  change: (record: KnowledgeRecord) => KnowledgeRecord,
): SessionState {
  const key = holderKey(holder);
  return {
    ...state,
    knowledge: { ...state.knowledge, [key]: change(state.knowledge[key] ?? emptyKnowledge()) },
  };
}

/**
 * Knowledge one character alone keeps, learned in the adjudication holding attention, is noted on
 * its record (ADR 0027): the table may hear that narration, but later contexts know that only
 * these characters learned it in the world.
 */
function confided(state: SessionState, holder: Holder): SessionState {
  const adjudicationId = state.attention?.adjudicationId;
  if (holder.kind !== 'character' || adjudicationId === undefined) return state;
  const record = state.adjudications[String(adjudicationId)];
  if (!record || record.confidedTo.includes(holder.characterId)) return state;
  return putRecord(state, { ...record, confidedTo: [...record.confidedTo, holder.characterId] });
}

function putRecord(state: SessionState, record: AdjudicationRecord): SessionState {
  return { ...state, adjudications: { ...state.adjudications, [String(record.id)]: record } };
}

function updateRecord(
  state: SessionState,
  adjudicationId: number,
  change: (record: AdjudicationRecord) => AdjudicationRecord,
): SessionState {
  const record = state.adjudications[String(adjudicationId)];
  if (!record) throw new Error(`Event for unknown adjudication ${adjudicationId}`);
  return putRecord(state, change(record));
}

/**
 * Keeps the last few terminal records and raises the watermark past the rest (ADR 0016 section
 * 13), so a command naming a pruned adjudication is still recognised as over.
 */
function pruneRecords(state: SessionState): SessionState {
  const terminal = Object.values(state.adjudications)
    .filter((record) => record.terminal !== null)
    .sort((a, b) => a.id - b.id);
  const excess = terminal.length - TERMINAL_RECORDS_KEPT;
  if (excess <= 0) return state;
  const pruned = terminal.slice(0, excess);
  const adjudications = { ...state.adjudications };
  for (const record of pruned) delete adjudications[String(record.id)];
  return {
    ...state,
    adjudications,
    adjudicationWatermark: Math.max(state.adjudicationWatermark, pruned.at(-1)!.id),
  };
}
