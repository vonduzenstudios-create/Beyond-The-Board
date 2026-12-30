import { adventureAt } from '@btb/session';
import { offerRequest } from '@btb/session';
import { offerPrice, type OfferView } from '@btb/protocol';
import { formatCost } from '@btb/rules';
import { lastPublicAction, witnessedConversation } from './recent-result';
import type { CombatSpell, GameEvent, Holder } from '@btb/protocol';
import {
  asksForSheetAdvice,
  characterReference,
  type CharacterReference,
} from './character-reference';
import {
  combatTerms,
  attackResultQuestion,
  isCombatQuestion,
  isExtendedQuestion,
  isLeadQuestion,
} from '@btb/core';
import { adventurePrimer, npcTopic, SHORTHAND_OBJECTIVE_ID } from '@btb/content';
import {
  ABILITY_NAMES,
  skillName,
  type Ability,
  type Attitude,
  type ObjectState,
  type Skill,
  type CampaignSettings,
  type TemporaryEffect,
} from '@btb/rules';
import {
  resourceLimitsOf,
  campFor,
  companionFor,
  extendedBook,
  disguiseHolds,
  effectiveSettings,
  hearingProblem,
  interactionSucceeded,
  isCreatureVisibleToParty,
  publiclyVisibleTo,
  isObjectVisibleToParty,
  knowledgeOf,
  proseUnmasks,
  objectRegionIds,
  regionIdsOf,
  regionName as regionNameOf,
  shownDescription,
  stateValue,
  type AdjudicationRecord,
  type HolderKey,
  type RecordedEvent,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import type { Pacing } from './config';
import { estimateTokens } from './tokens';
import {
  combatScene,
  creatureName,
  possessionFields,
  personaOf,
  recentConversation,
  conversationMemory,
  playerAddress,
  requireProfile,
  usesSceneGuidance,
  sceneRoom,
  type ContextReport,
  type ContextRichness,
  type Exchange,
  type GmPersona,
  type SceneRoom,
  type SceneCombat,
} from './context';

/**
 * The narration context (docs/AI_GM_SPEC.md, step 7): only confirmed outcomes, authorized
 * discoveries and what the recipients can see. No GM notes, no undiscovered secrets, no NPC
 * motives. Built from committed events, so narration describes what actually happened.
 */
/**
 * Knowledge outcomes say who learns them apart from who hears the narration (ADR 0027):
 * `knownBy` names the one character who alone learns it in the world (absent: the whole party);
 * `private` means it is narrated to that character's player alone.
 */
interface Learned {
  knownBy?: string;
  private: boolean;
}

export type NarratedOutcome =
  | { kind: 'attitude'; name: string; from: Attitude; to: Attitude }
  /**
   * A secret found (task #87): `clue` is left out only when an NPC's answer in the same narration,
   * or a handout it reveals, already says all of it; `handouts` names the handouts it reveals,
   * which the table reads for itself, so narration points to them rather than reciting them.
   */
  | ({ kind: 'discovery'; name: string; clue?: string; handouts?: string[] } & Learned)
  | { kind: 'object'; name: string; to: ObjectState }
  | { kind: 'effect'; name: string; effect: TemporaryEffect; applied: boolean }
  | { kind: 'renamed'; from: string; to: string }
  | { kind: 'custody'; item: string; from: string | null; to: string }
  | ({ kind: 'fact'; category: string; text: string } & Learned)
  /** What an NPC was ruled to tell (ADR 0024, R4): the authored text, true or not, nothing more. */
  | ({ kind: 'told'; name: string; text: string } & Learned)
  | { kind: 'revealed'; regionNames: string[] }
  /** A party-visible declared state value changed (ADR 0024); GM-only state never appears. */
  | { kind: 'state'; label: string; value: string }
  /**
   * An NPC set out with a party character, or stopped going with them (escort, ADR 0024 R6). The
   * engine walks it after its leader; narration only tells the table.
   */
  | {
      kind: 'escort';
      name: string;
      leader: string;
      change: 'started' | 'ended';
      reason?:
        'released' | 'unwilling' | 'restrained' | 'unconscious' | 'adventure-ended' | 'departed';
    }
  /** An NPC left the scene for good (R8 engine fixes): it is off the board from now on. */
  | { kind: 'departed'; name: string };

/** Include the reason a level-one use is available even with zero slots left. */
export function extendedSpellFacts(
  s: Pick<CombatSpell, 'name' | 'slots' | 'unavailable' | 'freeInitiate'>,
) {
  return {
    name: s.name,
    slots: s.slots,
    ...(s.unavailable ? { unavailable: s.unavailable } : {}),
    ...(s.freeInitiate
      ? {
          magicInitiate:
            'Available once. The standard casting uses no spell slot. It still consumes the material.',
        }
      : {}),
  };
}

export interface NarrationContext {
  readonly adjudicationId: number;
  readonly gm: GmPersona;
  readonly sceneActions?: true;
  /** Delivered only to the player who asked. */
  readonly advice?: CharacterReference;
  readonly tone: CampaignSettings['narrativeTone'];
  readonly verbosity: CampaignSettings['verbosity'];
  readonly actor: { readonly id: string; readonly name: string };
  readonly intent: {
    readonly type: string;
    readonly text: string;
    /** Who or what the action was aimed at (ids in `scene`). */
    readonly targetIds: readonly string[];
  };
  readonly ending: {
    readonly status: AdjudicationRecord['status'];
    readonly reason: string;
    readonly notice: string;
  };
  readonly check?: {
    readonly ability: Ability;
    readonly skill?: Skill;
    /** Only if the players were shown it. */
    readonly dc?: number;
    readonly successText: string;
    readonly failureText: string;
  };
  readonly roll?: {
    readonly total: number;
    readonly success: boolean;
    readonly kept: readonly number[];
    readonly method: 'virtual' | 'manual';
    readonly initiatedBy: 'player' | 'system';
  };
  readonly outcomes: readonly NarratedOutcome[];
  /** Consequences that could not apply; narration must not describe them as happening. */
  readonly unapplied: number;
  /** Every skipped effect was a repeat of this listener's already audible testimony. */
  readonly repeatedTestimony?: true;
  /** Already audible answers selected again in this exchange, never undisclosed topics. */
  readonly recalledLines?: readonly string[];
  readonly scene: {
    readonly locationName: string;
    /** The actor's room as the party sees it now. Engine facts outrank earlier prose. */
    readonly room: SceneRoom | null;
    readonly combat?: SceneCombat;
    readonly casting?: {
      readonly prepared: readonly ReturnType<typeof extendedSpellFacts>[];
      readonly camp?: ReturnType<typeof campFor>;
      readonly companion?: ReturnType<typeof companionFor>;
      readonly remainingSlotsByLevel?: readonly number[] | undefined;
      readonly receivedPrayer: boolean;
      readonly lastPrayer?: string | undefined;
      readonly familiar?: string | undefined;
    };
    /**
     * Who is there to speak: what anyone can see of them, their visible attitude, and where they
     * are. A creature not `inRoom` is elsewhere: it stays there and cannot see this room.
     */
    readonly creatures: readonly {
      id: string;
      name: string;
      /**
       * How it looked when the adventure began; the fields below outrank it. Left out once the
       * table has met it (`introduced`): its appearance is established and is not described again.
       */
      description?: string;
      /** The table already met it in an earlier turn: let it speak and act, do not re-describe it. */
      introduced?: true;
      speechStyle?: string;
      publicRole?: string;
      /** Still-current public results of this speaker's successful interactions. */
      remembered?: { label: string; value: string }[];
      /** Party-visible outstanding flags for a payer with a witnessed payment. */
      unpaidFees?: string[];
      attitude?: Attitude;
      /** Conditions on it now ("knocked-out", "fleeing" and the like). */
      effects: string[];
      inRoom: boolean;
      /** Ordinary sight from the current speaker in a public exchange. */
      visibleToSpeaker?: boolean;
      regionNames: string[];
      /** What it visibly holds now, from the engine's ownership record (ADR 0024, R4). */
      carrying?: string[];
      /** What the party saw it hand over, which it no longer has, and who has it now. */
      handedOver?: { item: string; lookedLike?: string; heldBy: string[] }[];
      /** The party character it goes with now (escort, ADR 0024 R6), by name. */
      following?: string;
      /** Compare the leader by placement. Party members may share a name. */
      followingActor?: true;
      /** For an addressed companion, check earshot separately from map regions. */
      canHearActor?: boolean;
    }[];
    /** What is in the room, and anything the action named, with its state now. */
    readonly objects: readonly {
      id: string;
      name: string;
      state: ObjectState;
      kind?: 'feature' | 'door';
      use?: 'read' | 'passage';
      mechanism?: true;
      fixed?: true;
      /** Visible appearance, with the current state taking precedence. */
      looksLike?: string;
      inRoom: boolean;
      regionNames: string[];
      /** Who carries it now; a carried object is with them, not where it was found. */
      carriedBy?: string;
    }[];
  };
  /** What the party already knows. A failed attempt never undoes any of it. */
  readonly known: readonly {
    readonly title: string;
    readonly text: string;
    readonly fromListener?: true;
  }[];
  /** Party objectives this action completed, recorded by the engine (ADR 0023, ADR 0024). */
  readonly objectivesCompleted: readonly string[];
  /** Only open objectives already in the player view, without completion conditions. */
  readonly openObjectives?: readonly { text: string; optional: boolean }[];
  /** The authored ending this action reached, if it reached one (ADR 0024). */
  readonly adventureEnding: string | null;
  /**
   * The authored text for the interaction result that actually happened (ADR 0024, R3), to read
   * as written. Present only once the engine applied the interaction; the other result's text,
   * its requirements and its unrealized outcomes never reach narration.
   */
  readonly interactionText?: string;
  /** Only the addressed speaker's public terms, after any validated change. */
  readonly pricing?: ReturnType<typeof publicPrices>;
  readonly lastPublicAction?: string;
  /** Exact, public result of an earlier exchange with this listener. */
  readonly witnessed?: { said: string; result: string };
  /** The conversation so far, oldest first; the narration continues it. */
  readonly recent: readonly Exchange[];
  /** The player's question immediately before they specified its target. */
  readonly proposedMethod?: string;
  readonly playerStatements?: readonly string[];
  /** The player's explicit introduction to this listener, never a name from the sheet. */
  readonly addressPlayerAs?: string;
  /** Earlier statements may have fallen outside the retained history. */
  readonly playerStatementsIncomplete?: true;
  /** Only the public result, never encounter ids, triggers or unseen combatants. */
  readonly lastFight?: {
    readonly name: string;
    readonly outcome: string;
    readonly lastAttack?: {
      readonly weapon: string;
      readonly hit: boolean;
      readonly damage?: number;
    };
  };
  /** The GM's own words for a declined action (path E). */
  readonly declineReason?: string;
  /** The adventure primer's tone (ADR 0024, R4b): player-safe, cached with the persona. */
  readonly adventureTone?: string;
  /**
   * Who hears this narration, apart from who learns what (ADR 0027): the party (the whole table)
   * unless an outcome is to be narrated privately, then the acting character's player alone.
   */
  readonly audience: Holder;
}

const OUTCOME_EVENTS: ReadonlySet<GameEvent['type']> = new Set([
  'CheckRolled',
  'RngAdvanced',
  'NpcAttitudeChanged',
  'SecretDiscovered',
  'ObjectStateChanged',
  'TemporaryEffectChanged',
  'EntityRenamed',
  'FactRecorded',
  'ItemTransferred',
  'ObjectiveCompleted',
  'AdventureStateChanged',
  'EndingReached',
  'InteractionResolved',
  'TopicTold',
  'EscortStarted',
  'EscortEnded',
  'NpcDeparted',
  'ConsequenceNotApplied',
  'RegionsRevealed',
]);

/**
 * The events an adjudication's ending committed: the ending and the consequence events of the
 * same batch, which always come immediately before it in the log.
 */
export function outcomeEvents(log: readonly RecordedEvent[], adjudicationId: number): GameEvent[] {
  let end = -1;
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const event = log[i]!.event;
    if (event.type === 'AdjudicationEnded' && event.payload.adjudicationId === adjudicationId) {
      end = i;
      break;
    }
  }
  if (end < 0) return [];
  let start = end;
  while (start > 0 && OUTCOME_EVENTS.has(log[start - 1]!.event.type)) start -= 1;
  // A roll belongs to this adjudication only if it names it.
  return log
    .slice(start, end + 1)
    .map((recorded) => recorded.event)
    .filter(
      (event) => event.type !== 'CheckRolled' || event.payload.adjudicationId === adjudicationId,
    );
}

function regionName(world: SessionWorld, locationId: string, regionId: string): string {
  const regions = Object.values(world.locations.get(locationId)?.definition.map.regions ?? {});
  return regions.find((region) => region.id === regionId)?.name ?? regionId;
}

export function publicPrices(quotes: OfferView[], change?: string, question = '') {
  const first = quotes[0]!;
  const together =
    quotes.length > 1 &&
    quotes.every(
      (q) =>
        q.scope === first.scope &&
        (q.kind === 'reward') === (first.kind === 'reward') &&
        q.status !== 'settled',
    );
  const amounts = quotes.map(
    ({ label, terms, kind, scope, status, canHaggle, canSettle, ...rest }, i) => ({
      token: '[PRICE_' + (i + 1) + ']',
      label,
      terms,
      kind,
      scope,
      status,
      canHaggle,
      canSettle,
      price: offerPrice(rest),
    }),
  );
  return {
    amounts,
    ...(change ? { change } : {}),
    ...(together && /\b(?:total|altogether|combined|together|in all|sum)\b/i.test(question)
      ? { combined: formatCost(quotes.reduce((sum, q) => sum + q.amountCp, 0)) }
      : {}),
  };
}

export function narrationContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  events: readonly GameEvent[],
  declineReason?: string,
  richness: ContextRichness = 'full',
): NarrationContext {
  const profile = requireProfile(world, state);
  const settings = effectiveSettings(world, state);
  const actor = state.creatures[record.actorId];
  const sceneActions = usesSceneGuidance(world, profile, actor);
  // A personal sheet question or a private outcome goes to the actor's player alone (ADR 0027).
  const advice =
    actor &&
    record.status === 'resolved' &&
    events.every((e) => e.type === 'AdjudicationEnded') &&
    asksForSheetAdvice(world, state, record)
      ? characterReference(world, state, actor)
      : undefined;
  const isPrivate =
    !!advice ||
    events.some(
      (event) =>
        (event.type === 'SecretDiscovered' ||
          event.type === 'TopicTold' ||
          event.type === 'FactRecorded') &&
        event.payload.private === true,
    );
  const audience: Holder = isPrivate
    ? { kind: 'character', characterId: record.actorId }
    : { kind: 'party' };
  // Whose knowledge names things in this narration: a disguised creature keeps its disguise until
  // the audience has seen through it (ADR 0024, R5).
  const holders: HolderKey[] = isPrivate ? ['party', `character:${record.actorId}`] : ['party'];
  const unmasksTruth = (text: string): boolean =>
    proseUnmasks(world, state, text, holders) !== undefined;
  const nameOf = (id: string): string => {
    const creature = state.creatures[id] ?? state.departed?.[id];
    if (creature) return creatureName(world, state, creature, holders);
    return world.adventure.objects.find((object) => object.id === id)?.name ?? id;
  };

  const outcomes: NarratedOutcome[] = [];
  const objectivesCompleted: string[] = [];
  let adventureEnding: string | null = null;
  let interactionText: string | undefined;
  const terms = record.status === 'resolved' ? offerRequest(world, state, record) : undefined;
  let pricing = terms ? publicPrices(terms.quotes, undefined, record.text) : undefined;
  let unapplied = 0;
  const repeats: string[] = [];
  let ending: NarrationContext['ending'] = {
    status: record.status,
    reason: record.terminal?.reason ?? 'resolved',
    notice: '',
  };
  const learned = (payload: { holder: Holder; private: boolean }): Learned =>
    payload.holder.kind === 'character'
      ? { knownBy: nameOf(payload.holder.characterId), private: payload.private }
      : { private: false };
  // What this adjudication already puts before the table for a secret (task #87): an NPC's answer
  // that reveals it. A clue that answer already says is not repeated; a clue it does not cover
  // ("Try the shed." against "The key is in the shed, under the loose board.") still is.
  const toldOf = new Map<string, string[]>();
  for (const event of events) {
    if (event.type !== 'TopicTold') continue;
    const placement = world.adventure.placements.find((p) => p.entityId === event.payload.npcId);
    const held = npcTopic(placement?.npc, event.payload.topic);
    const secretId = held?.kind === 'knows' ? held.entry.secretId : undefined;
    if (secretId !== undefined)
      toldOf.set(secretId, [...(toldOf.get(secretId) ?? []), event.payload.text]);
  }
  for (const event of events) {
    switch (event.type) {
      case 'NpcAttitudeChanged':
        // The server log keeps it; a disguise hides it from whoever it still fools (ADR 0024, R5).
        if (disguiseHolds(world, state, event.payload.entityId, holders)) break;
        outcomes.push({
          kind: 'attitude',
          name: nameOf(event.payload.entityId),
          from: event.payload.from,
          to: event.payload.to,
        });
        break;
      case 'SecretDiscovered': {
        const secret = world.adventure.secrets.find((s) => s.id === event.payload.secretId);
        if (secret) {
          const revealed = world.handouts.filter((handout) => handout.revealedBy === secret.id);
          const handouts = revealed.map((handout) => handout.title);
          // The handout's text is compared here only; it never enters narration.
          const already = [
            ...(toldOf.get(secret.id) ?? []),
            ...revealed.map((handout) => handout.text),
          ];
          outcomes.push({
            kind: 'discovery',
            name: secret.name,
            ...(already.some((text) => says(text, secret.clue)) ? {} : { clue: secret.clue }),
            ...(handouts.length > 0 ? { handouts } : {}),
            ...learned(event.payload),
          });
        }
        break;
      }
      case 'ObjectStateChanged':
        outcomes.push({
          kind: 'object',
          name: nameOf(event.payload.objectId),
          to: event.payload.to,
        });
        break;
      case 'TemporaryEffectChanged':
        outcomes.push({
          kind: 'effect',
          name: nameOf(event.payload.entityId),
          effect: event.payload.effect,
          applied: event.payload.applied,
        });
        break;
      case 'EntityRenamed': {
        const template = state.creatures[event.payload.entityId];
        outcomes.push({
          kind: 'renamed',
          from: template
            ? (world.content.creatures.get(template.templateId)?.name ?? event.payload.entityId)
            : event.payload.entityId,
          to: event.payload.name,
        });
        break;
      }
      case 'TopicTold':
        outcomes.push({
          kind: 'told',
          name: nameOf(event.payload.npcId),
          text: event.payload.text,
          ...learned(event.payload),
        });
        break;
      case 'FactRecorded':
        outcomes.push({
          kind: 'fact',
          category: event.payload.category,
          text: event.payload.text,
          ...learned(event.payload),
        });
        break;
      case 'RegionsRevealed':
        if (event.payload.regionIds.length > 0) {
          outcomes.push({
            kind: 'revealed',
            regionNames: event.payload.regionIds.map((id) =>
              regionName(world, event.payload.locationId, id),
            ),
          });
        }
        break;
      case 'ItemTransferred': {
        const objectName = nameOf(event.payload.item.objectId);
        outcomes.push({
          kind: 'custody',
          item:
            event.payload.item.kind === 'key'
              ? `the key to the ${objectName.toLowerCase()}`
              : `the ${objectName.toLowerCase()}`,
          from: event.payload.from ? nameOf(event.payload.from) : null,
          to: nameOf(event.payload.to),
        });
        break;
      }
      case 'AdventureStateChanged': {
        const variable = world.adventure.state.find((v) => v.id === event.payload.id);
        if (variable?.visibility === 'party') {
          outcomes.push({ kind: 'state', label: variable.label, value: event.payload.to });
        }
        break;
      }
      case 'ObjectiveCompleted': {
        const id = event.payload.objectiveId ?? SHORTHAND_OBJECTIVE_ID;
        const objective = world.objectives.find((candidate) => candidate.id === id);
        if (objective?.visibility === 'party') objectivesCompleted.push(objective.text);
        break;
      }
      case 'EndingReached':
        adventureEnding = event.payload.text;
        break;
      case 'InteractionResolved': {
        const interaction = world.adventure.interactions.find(
          (candidate) => candidate.id === event.payload.interactionId,
        );
        interactionText = interaction?.text[event.payload.result];
        const receipt = event.payload.offer;
        if (receipt) {
          const current = terms?.quotes.find((q) => q.label === receipt.label);
          if (current) pricing = publicPrices([current], receipt.status);
          interactionText =
            receipt.label +
            ' · ' +
            offerPrice(receipt) +
            ' · ' +
            receipt.status +
            '. ' +
            receipt.terms;
        }
        break;
      }
      case 'EscortStarted':
        outcomes.push({
          kind: 'escort',
          name: nameOf(event.payload.npcId),
          leader: nameOf(event.payload.leaderId),
          change: 'started',
        });
        break;
      case 'EscortEnded':
        outcomes.push({
          kind: 'escort',
          name: nameOf(event.payload.npcId),
          leader: nameOf(event.payload.leaderId),
          change: 'ended',
          reason: event.payload.reason,
        });
        break;
      case 'NpcDeparted': {
        // Only a departure the table could see is told (the event is server-only otherwise).
        const gone = state.departed?.[event.payload.npcId];
        if (gone && isCreatureVisibleToParty(world, state, gone)) {
          outcomes.push({ kind: 'departed', name: nameOf(event.payload.npcId) });
        }
        break;
      }
      case 'ConsequenceNotApplied': {
        unapplied += 1;
        const c = event.payload.consequence;
        // Keep a follow-up with its speaker. Do not send rejected topics, rejection
        // reasons or a privately heard answer into a public conversation.
        if (
          c.category === 'tell' &&
          record.intentType === 'talk' &&
          record.targetIds.length === 1 &&
          record.targetIds[0] === c.npcId &&
          !state.creatures[c.npcId]?.effects.includes('knocked-out')
        ) {
          const heard = (key: HolderKey) =>
            knowledgeOf(state, key).told.find(
              (t) => t.npcId === c.npcId && t.topic === c.topic && (!t.private || isPrivate),
            );
          const previous =
            heard('party') ??
            (c.knownBy === 'actor' ? heard(`character:${record.actorId}`) : undefined);
          if (previous) repeats.push(previous.text);
        }
        break;
      }
      case 'AdjudicationEnded':
        ending = {
          status: event.payload.status,
          reason: event.payload.reason,
          notice: event.payload.notice,
        };
        break;
      default:
        break;
    }
  }

  const actorRegions = new Set(actor ? regionIdsOf(world, actor) : []);
  const inRoom = (ids: readonly string[]): boolean => ids.some((id) => actorRegions.has(id));
  const observer =
    richness === 'full' &&
    !isPrivate &&
    !state.encounter &&
    record.intentType === 'talk' &&
    record.targetIds.length === 1 &&
    record.targetIds[0]
      ? state.creatures[record.targetIds[0]]
      : undefined;
  const sharesRoom =
    observer &&
    actor &&
    observer.locationId === actor.locationId &&
    inRoom(regionIdsOf(world, observer));
  const visibleCreatures = Object.values(state.creatures).filter(
    (creature) =>
      creature.locationId === actor?.locationId &&
      creature.entityId !== record.actorId &&
      isCreatureVisibleToParty(world, state, creature) &&
      (record.targetIds.includes(creature.entityId) ||
        creature.faction === 'party' ||
        inRoom(regionIdsOf(world, creature))),
  );
  const visibleObjects = (
    actor ? adventureAt(world, actor.locationId) : world.adventure
  ).objects.filter(
    (object) =>
      object.locationId === actor?.locationId &&
      isObjectVisibleToParty(world, state, object) &&
      (record.targetIds.includes(object.id) ||
        inRoom(objectRegionIds(world, object)) ||
        (state.objects[object.id]?.carriedBy ?? null) !== null),
  );
  // Associate speech by entity, never a display name shared by two characters.
  const origin = (npcId: string) =>
    record.intentType === 'talk' && record.targetIds.length === 1 && record.targetIds[0] === npcId
      ? { fromListener: true as const }
      : {};
  const known = [
    ...knowledgeOf(state, 'party').discoveredSecrets.flatMap((secretId) => {
      const secret = world.adventure.secrets.find((candidate) => candidate.id === secretId);
      return secret ? [{ title: secret.name, text: secret.clue }] : [];
    }),
    // What NPCs already told the party or the actor, so a repeated question is answered the same
    // way (ADR 0024, R4). The actor's privately presented words only in a private narration.
    ...knowledgeOf(state, 'party').told.map((told) => ({
      ...origin(told.npcId),
      title: `${nameOf(told.npcId)} said`,
      text: told.text,
    })),
    ...knowledgeOf(state, `character:${record.actorId}`)
      .told.filter((told) => audience.kind === 'character' || !told.private)
      .map((told) => ({
        ...origin(told.npcId),
        title: `${nameOf(told.npcId)} said to ${actor ? nameOf(actor.entityId) : record.actorId}`,
        text: told.text,
      })),
  ];
  const ruled = ending.reason !== 'declined' && ending.status === 'resolved';
  const introduced = new Set(knowledgeOf(state, 'party').introduced);
  const discoveredNow = new Set(
    events.flatMap((event) => (event.type === 'SecretDiscovered' ? [event.payload.secretId] : [])),
  );
  const unmasked = new Set(
    world.adventure.placements
      .filter(
        (placement) =>
          placement.disguise !== undefined &&
          discoveredNow.has(placement.disguise.revealedBy) &&
          !disguiseHolds(world, state, placement.entityId, holders),
      )
      .map((placement) => placement.entityId),
  );
  const carrierOf = (objectId: string): { carriedBy?: string } => {
    const carrier = state.objects[objectId]?.carriedBy;
    const creature = carrier ? state.creatures[carrier] : undefined;
    return creature ? { carriedBy: nameOf(creature.entityId) } : {};
  };
  const speech = (id: string) => {
    if (richness !== 'full' || disguiseHolds(world, state, id, holders)) return {};
    const npc = world.adventure.placements.find((p) => p.entityId === id)?.npc;
    const speaking =
      record.intentType === 'talk' && record.targetIds.length === 1 && record.targetIds[0] === id;
    // Match by placement, even when two speakers share a name. Do not infer
    // knowledge from an offer that was merely available or a result since reversed.
    const remembered = speaking
      ? world.adventure.state.flatMap((variable) => {
          if (variable.visibility !== 'party') return [];
          const value = stateValue(world, state, variable.id);
          if (value === undefined) return [];
          const witnessed = world.adventure.interactions.some(
            (i) =>
              'npc' in i.on &&
              i.on.npc === id &&
              interactionSucceeded(state, i.id) &&
              i.success.some(
                (c) => c.category === 'set-state' && c.id === variable.id && c.value === value,
              ),
          );
          return witnessed ? [{ label: variable.label, value }] : [];
        })
      : [];
    // A public payment flag has one current value, even if the job was
    // described in several ways. Scope unpaid flags to their sole payer.
    // Never infer payment from a price, an available interaction or a claim.
    const unpaidFees =
      !isPrivate && remembered.some((entry) => entry.value === 'paid')
        ? world.adventure.state.flatMap((variable) => {
            if (
              variable.visibility !== 'party' ||
              variable.setBy !== 'authored' ||
              variable.initial !== 'unpaid' ||
              variable.values.length !== 2 ||
              !variable.values.includes('paid') ||
              stateValue(world, state, variable.id) !== 'unpaid'
            )
              return [];
            const payers = world.adventure.interactions.filter((i) =>
              i.success.some(
                (c) => c.category === 'set-state' && c.id === variable.id && c.value === 'paid',
              ),
            );
            return payers.length && payers.every((i) => 'npc' in i.on && i.on.npc === id)
              ? [variable.label]
              : [];
          })
        : undefined;
    // Introductions suppress appearance, never the current speaker's own identity.
    // A bystander's background must not become the listener's personal knowledge.
    return {
      ...(npc?.speechStyle ? { speechStyle: npc.speechStyle } : {}),
      ...(remembered.length ? { remembered } : {}),
      ...(unpaidFees ? { unpaidFees } : {}),
      ...(record.intentType === 'talk' && record.targetIds.includes(id) && npc?.publicRole
        ? { publicRole: npc.publicRole }
        : {}),
    };
  };
  const lastAction =
    richness === 'full' &&
    !isPrivate &&
    record.status === 'resolved' &&
    record.terminal?.reason === 'no-roll'
      ? lastPublicAction(world, state, record)
      : undefined;
  const witnessed =
    richness === 'full' && !isPrivate ? witnessedConversation(world, state, record) : undefined;
  const openObjectives = state.endingId
    ? []
    : world.objectives
        .filter((o) => o.visibility === 'party' && !state.objectivesCompleted.includes(o.id))
        .map(({ text, optional }) => ({ text, optional }));
  return {
    adjudicationId: record.id,
    gm: personaOf(profile),
    ...(advice ? { advice } : {}),
    ...(sceneActions ? { sceneActions: true as const } : {}),
    tone: settings.narrativeTone,
    verbosity: settings.verbosity,
    // The adventure's own voice (primer tone, player-safe); `lean` leaves it out (ADR 0024, R4b).
    ...(richness === 'full' && adventurePrimer(world.adventure).tone !== undefined
      ? { adventureTone: adventurePrimer(world.adventure).tone! }
      : {}),
    actor: { id: record.actorId, name: actor ? nameOf(actor.entityId) : record.actorId },
    intent: { type: record.intentType, text: record.text, targetIds: [...record.targetIds] },
    ending,
    ...(record.check && ruled
      ? {
          check: {
            ability: record.check.ability,
            ...(record.check.skill ? { skill: record.check.skill } : {}),
            ...(record.shownDc !== null ? { dc: record.shownDc } : {}),
            // The GM's own words for the result, unless they name what a disguised creature
            // really is before this audience knows it (ADR 0024, R5): then a neutral line.
            successText: unmasksTruth(record.check.successText)
              ? 'It works.'
              : record.check.successText,
            failureText: unmasksTruth(record.check.failureText)
              ? 'It does not work.'
              : record.check.failureText,
          },
        }
      : {}),
    ...(record.roll
      ? {
          roll: {
            total: record.roll.total,
            success: record.roll.success,
            kept: record.roll.kept,
            method: record.roll.method,
            initiatedBy: record.roll.initiatedBy,
          },
        }
      : {}),
    outcomes,
    unapplied,
    ...(unapplied && unapplied === repeats.length
      ? { repeatedTestimony: true as const, recalledLines: repeats }
      : {}),
    scene: {
      locationName: world.locations.get(record.locationId)?.definition.name ?? record.locationId,
      room: actor ? sceneRoom(world, state, actor.entityId) : null,
      ...combatScene(world, state, record),
      ...(!state.encounter &&
      actor?.controlledBy &&
      !record.targetIds.length &&
      record.intentType === 'talk' &&
      isExtendedQuestion(record.text, actor.familiar?.form)
        ? {
            casting: {
              prepared: (extendedBook(world, state, actor)?.spells ?? []).map(extendedSpellFacts),
              camp: campFor(world, actor),
              companion: companionFor(world, state, actor),
              remainingSlotsByLevel: resourceLimitsOf(world, actor)?.spellSlots.map(
                (n, i) => n - (actor.expended?.spellSlots[String(i + 1)] ?? 0),
              ),
              receivedPrayer: !!actor.prayerReceived,
              lastPrayer: state.transcript
                .flatMap(({ item, holder }) =>
                  holder.kind === 'party' &&
                  item.kind === 'combat-action' &&
                  item.creatureId === actor.entityId &&
                  item.label.startsWith('casts Prayer of Healing (')
                    ? [item.label]
                    : [],
                )
                .at(-1),
              familiar: actor.familiar
                ? actor.familiar.spirit + ' ' + actor.familiar.form
                : undefined,
            },
          }
        : {}),
      creatures: visibleCreatures.map((creature) => ({
        id: creature.entityId,
        name: nameOf(creature.entityId),
        ...speech(creature.entityId),
        ...(observer &&
        sharesRoom &&
        observer.entityId !== creature.entityId &&
        inRoom(regionIdsOf(world, creature))
          ? { visibleToSpeaker: publiclyVisibleTo(world, state, observer, creature) }
          : {}),
        // A creature seen through this turn is described anew: the table has met only its
        // disguise (ADR 0024, R5).
        ...(introduced.has(creature.entityId) && !unmasked.has(creature.entityId)
          ? { introduced: true as const }
          : { description: shownDescription(world, state, creature, holders) }),
        ...(creature.attitude && !disguiseHolds(world, state, creature.entityId, holders)
          ? { attitude: creature.attitude }
          : {}),
        effects: [...creature.effects],
        inRoom: inRoom(regionIdsOf(world, creature)),
        regionNames: regionIdsOf(world, creature).map((id) =>
          regionNameOf(world, creature.locationId, id),
        ),
        ...possessionFields(world, state, creature.entityId),
        ...(creature.escortedBy !== undefined ? { following: nameOf(creature.escortedBy) } : {}),
        ...(creature.escortedBy === record.actorId ? { followingActor: true as const } : {}),
        ...(creature.escortedBy === record.actorId &&
        record.intentType === 'talk' &&
        record.targetIds.includes(creature.entityId)
          ? { canHearActor: !hearingProblem(world, state, record.actorId, creature.entityId) }
          : {}),
      })),
      objects: visibleObjects.map((object) => ({
        id: object.id,
        name: object.name,
        state: state.objects[object.id]?.state ?? object.state,
        kind: object.place.kind,
        ...(sceneActions && object.use ? { use: object.use } : {}),
        ...(sceneActions && object.fixed && object.mechanism ? { mechanism: true as const } : {}),
        ...(object.fixed ? { fixed: true as const } : {}),
        looksLike:
          object.stateDescriptions[state.objects[object.id]?.state ?? object.state] ??
          object.description,
        inRoom: inRoom(objectRegionIds(world, object)),
        regionNames: objectRegionIds(world, object).map((id) =>
          regionNameOf(world, object.locationId, id),
        ),
        ...carrierOf(object.id),
      })),
    },
    known,
    // Completion is an engine fact recorded once (ADR 0023), never inferred from a state change.
    objectivesCompleted,
    // Referee leads are not a speaker's knowledge. Never prime a listener with a quest log.
    ...(openObjectives.length && !record.targetIds.some((id) => state.creatures[id])
      ? { openObjectives }
      : {}),
    adventureEnding,
    ...(pricing ? { pricing } : {}),
    ...(interactionText !== undefined ? { interactionText } : {}),
    ...(record.intentType === 'improvise' &&
    !record.targetIds.length &&
    !state.encounter &&
    isLeadQuestion(record.text)
      ? lastFight(state, record.actorId)
      : {}),
    ...(lastAction ? { lastPublicAction: lastAction } : {}),
    ...(witnessed ? { witnessed } : {}),
    ...conversationMemory(state, record),
    ...playerAddress(state, record),
    recent: recentConversation(world, state, record.id),
    // The GM's reason for declining, unless it names what a disguised creature really is (R5).
    ...(declineReason && !unmasksTruth(declineReason) ? { declineReason } : {}),
    audience,
  };
}

export function checkLabel(check: { ability: Ability; skill?: Skill }): string {
  return check.skill
    ? `${ABILITY_NAMES[check.ability]} (${skillName(check.skill)})`
    : ABILITY_NAMES[check.ability];
}

/** Walk back only within the last completed fight. The transcript is bounded,
 * so an absent attack means unknown, never a miss. */
function lastFight(state: SessionState, actorId: string): Pick<NarrationContext, 'lastFight'> {
  const entries = state.transcript.filter((e) => e.holder.kind === 'party').map((e) => e.item);
  const end = entries.findLastIndex((e) => e.kind === 'encounter');
  const result = entries[end];
  if (result?.kind !== 'encounter' || result.change !== 'ended' || !result.outcome) return {};
  let lastAttack: NonNullable<NarrationContext['lastFight']>['lastAttack'];
  for (let i = end - 1; i >= 0; i--) {
    const event = entries[i]!;
    if (event.kind === 'encounter') break;
    if (event.kind !== 'attack' || event.attackerId !== actorId) continue;
    const damage = entries
      .slice(i + 1, end)
      .find(
        (e) => e.kind === 'damage' && e.attackerId === actorId && e.targetId === event.targetId,
      );
    lastAttack = {
      weapon: event.attackName,
      hit: event.hit,
      ...(event.hit && damage?.kind === 'damage' ? { damage: damage.amount } : {}),
    };
    break;
  }
  return {
    lastFight: {
      name: result.name,
      outcome: result.outcome,
      ...(lastAttack ? { lastAttack } : {}),
    },
  };
}

/** Match price questions separately from proposals to change the terms of a bargain. */
export function negotiationSubject(text: string): RegExp | undefined {
  if (/\b(?:whisper|privately|secretly|in private)\b/i.test(text)) return;
  const price = /\b(?:pay(?:s|ing|ment|out)?|paid|pric(?:e|ing)|reward|fees?|wages?)\b/i;
  // Use the same subject for directions to the adjudicator and the
  // verbatim-offer check. "Is this job worth it?" is a question of risk.
  const line = text.toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
  const worth =
    /\bwhat(?:'s| (?:is|was|would)) (?:this|the|that|your) (?:work|job|task|assignment) (?:be )?worth\b/;
  const wager = /\b(?:bets?|wagers?|wagering|betting)\b/i;

  const share =
    /\b(?:how much (?:do|would|will|can|could) (?:i|we) (?:each )?(?:get|receive|make|collect)(?! to\b)|(?:my|our|each|per person) share(?! of (?:the |this |that )?(?:work|watch|risk|load|chores|blame|food)\b)|how much (?:each|per person)|how (?:is (?:it|that|the money) split|do we split (?:it|that|the money)))\b/;
  const sharedOffer =
    /\b(?:is|are|was|were|does) (?:the|your|this|that|our) (?:deal|offer|terms)\b (?:still |apply |good )?(?:per (?:person|head)|each|one purse|for (?:all of us|everyone|(?:our |the )?(?:whole |entire )?(?:group|party|team)))\b/;
  const bargain = /\b(?:bargain|offer|terms|counteroffer|deal|what it would take)\b/i;
  function subject(clause: string) {
    if (wager.test(clause)) return wager;
    if (price.test(clause) || worth.test(clause) || share.test(clause) || sharedOffer.test(clause))
      return price;
    if (
      bargain.test(clause) ||
      /\b(?:what would it take|what if .+ instead|won't promise)\b/.test(clause)
    )
      return bargain;
    return;
  }
  if (!wager.test(line)) return subject(line);
  // A wager has its own terms. Preserve independent questions in the
  // same turn. Only constant matchers, never player input, form the regex.
  const matches = new Set(
    line
      .split(/[?!.,;]|\b(?:and|also|but)\b/)
      .map(subject)
      .filter((pattern): pattern is RegExp => !!pattern),
  );
  return new RegExp([...matches].map((pattern) => pattern.source).join('|'), 'i');
}

/** Never replace a confirmed offer with a different price or release condition. */
export function omitsTerms(context: NarrationContext, prose: string): boolean {
  return context.outcomes.some((o) => o.kind === 'told' && !says(prose.slice(0, 4000), o.text));
}

/** Whether `text` already says all of `clue`: the same words, ignoring case and punctuation. */
function says(text: string, clue: string): boolean {
  const plain = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const wanted = plain(clue);
  return wanted.length > 0 && ` ${plain(text)} `.includes(` ${wanted} `);
}

/**
 * What follows a discovery's name (task #87): its clue unless an NPC just said it, then a pointer
 * to any handout it reveals instead of the handout's text. Starts with a space when not empty.
 */
function discoveryDetail(outcome: Extract<NarratedOutcome, { kind: 'discovery' }>): string {
  return `${outcome.clue !== undefined ? ` ${outcome.clue}` : ''}${handoutPointer(outcome)}`;
}

/** " New handout: “Title”." for a discovery that reveals handouts; empty otherwise. */
export function handoutPointer(outcome: Extract<NarratedOutcome, { kind: 'discovery' }>): string {
  const handouts = outcome.handouts ?? [];
  if (handouts.length === 0) return '';
  const titles = listed(handouts.map((title) => `“${title}”`));
  return ` ${handouts.length === 1 ? 'New handout' : 'New handouts'}: ${titles}.`;
}

function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)!}`;
}

const STATE_WORDS: Record<ObjectState, string> = {
  open: 'open',
  closed: 'unlocked and closed',
  locked: 'locked',
  broken: 'broken open',
};

const EFFECT_WORDS: Record<TemporaryEffect, string> = {
  inspired: 'inspired (advantage on the next check)',
  hindered: 'hindered (disadvantage on the next check)',
  distracted: 'distracted',
  fleeing: 'fleeing',
  'knocked-out': 'knocked out',
};

/** One plain line per outcome, used by the summary and the mock GM. */
export function outcomeLine(outcome: NarratedOutcome): string {
  switch (outcome.kind) {
    case 'attitude':
      return `${outcome.name} is now ${outcome.to}.`;
    case 'discovery':
      return `${outcome.knownBy ? `${outcome.knownBy} realizes` : 'Discovered'}: ${outcome.name}.${discoveryDetail(outcome)}`;
    case 'object':
      return `The ${outcome.name.toLowerCase()} is ${STATE_WORDS[outcome.to]}.`;
    case 'effect':
      return outcome.applied
        ? `${outcome.name} is ${EFFECT_WORDS[outcome.effect]}.`
        : `${outcome.name} is no longer ${outcome.effect}.`;
    case 'renamed':
      return `${outcome.from} is now known as ${outcome.to}.`;
    case 'custody':
      return outcome.from
        ? `${outcome.from} hands ${outcome.item} to ${outcome.to}.`
        : `${outcome.to} picks up ${outcome.item}.`;
    case 'fact':
      return outcome.text;
    case 'told':
      return outcome.knownBy
        ? `${outcome.name}, to ${outcome.knownBy}: "${outcome.text}"`
        : `${outcome.name}: "${outcome.text}"`;
    case 'revealed':
      return `Now in view: ${outcome.regionNames.join(', ')}.`;
    case 'state':
      return `${outcome.label}: ${outcome.value}.`;
    case 'departed':
      return `${outcome.name} leaves the scene.`;
    case 'escort':
      return outcome.change === 'started'
        ? `${outcome.name} goes with ${outcome.leader}.`
        : `${outcome.name} no longer goes with ${outcome.leader}${ESCORT_END_WORDS[outcome.reason ?? 'released']}.`;
  }
}

const ESCORT_END_WORDS: Record<
  NonNullable<Extract<NarratedOutcome, { kind: 'escort' }>['reason']>,
  string
> = {
  released: '',
  unwilling: ' and stays behind',
  restrained: ': they are held fast',
  unconscious: ': they are knocked out',
  'adventure-ended': '',
  departed: '',
};

export function rollLine(context: NarrationContext): string | undefined {
  const { check, roll } = context;
  if (!check || !roll) return undefined;
  const how =
    roll.initiatedBy === 'system'
      ? ' (rolled automatically)'
      : roll.method === 'manual'
        ? ' (entered by hand)'
        : '';
  const against = check.dc !== undefined ? ` against DC ${check.dc}` : '';
  return `${context.actor.name} rolls ${checkLabel(check)}: ${roll.total}${against}${how}, ${
    roll.success ? 'a success' : 'a failure'
  }.`;
}

/**
 * The deterministic summary (ADR 0016 section 7): what players get when narration fails or is not
 * available. Built only from the narration context, so it is always safe to show.
 */
export function deterministicSummary(context: NarrationContext): string {
  const guidance = combatGuidance(context) ?? leadGuidance(context);
  if (guidance) return guidance;
  const lines: string[] = [];
  if (context.ending.reason === 'declined') {
    lines.push(context.declineReason ?? context.ending.notice);
  } else if (context.ending.status !== 'resolved') {
    lines.push(context.ending.notice);
  }
  // The roll itself is shown once, by the table's transcript, before this text.
  if (context.interactionText !== undefined) {
    lines.push(context.interactionText);
  } else if (context.pricing) {
    if (context.pricing.combined) lines.push('Combined amount · ' + context.pricing.combined + '.');
    for (const row of context.pricing.amounts)
      lines.push(row.label + ' · ' + row.price + ' · ' + row.status + '. ' + row.terms);
  } else if (context.check && context.roll && !context.adventureEnding) {
    // A proposed check's prose can predict effects the roll never produced.
    // At the close, read only the authored result, applied outcomes and ending.
    lines.push(context.roll.success ? context.check.successText : context.check.failureText);
  }
  // A single speaker may deliver several facts with one handout. Preserve the
  // audience and the actual words, but read them as one reply. A shared copy
  // of an identical discovery already covers the individual recipient too.
  const replies = context.outcomes.filter((o) => o.kind === 'told');
  const first = replies[0];
  const combine =
    first &&
    !first.private &&
    replies.length > 1 &&
    replies.every((o) => o.name === first.name && o.knownBy === first.knownBy && !o.private) &&
    context.outcomes.some((o) => o.kind === 'discovery' && o.handouts?.length) &&
    context.outcomes.every((o) => o.kind === 'told' || o.kind === 'discovery');
  for (const outcome of context.outcomes) {
    if (combine && outcome.kind === 'told') {
      if (outcome === first)
        lines.push(outcomeLine({ ...first, text: replies.map((o) => o.text).join(' ') }));
      continue;
    }
    if (
      outcome.kind === 'discovery' &&
      !outcome.private &&
      outcome.knownBy &&
      outcome.handouts?.length &&
      context.outcomes.some(
        (o) =>
          o.kind === 'discovery' &&
          !o.private &&
          !o.knownBy &&
          o.name === outcome.name &&
          o.clue === outcome.clue &&
          JSON.stringify(o.handouts) === JSON.stringify(outcome.handouts),
      )
    )
      continue;
    lines.push(outcomeLine(outcome));
  }
  for (const text of context.objectivesCompleted) lines.push(`Objective complete: ${text}`);
  if (context.adventureEnding) lines.push(context.adventureEnding);
  if (context.unapplied > 0 && context.outcomes.length === 0) {
    lines.push('That cannot happen as things stand.');
  }
  if (lines.length === 0) {
    // Nothing changed: answer from the committed state instead of a generic notice.
    const speaker =
      context.intent.type === 'talk' && context.intent.targetIds.length === 1
        ? context.scene.creatures.find(
            (c) => c.id === context.intent.targetIds[0] && c.inRoom && c.publicRole,
          )
        : undefined;
    if (speaker) {
      // A coin word may also name concealed treasure. If the guard cuts the
      // answer, quote only payments this speaker has actually settled.
      if (/\b(?:owe[ds]?|paid|pay|payment|fees?|reward)\b/i.test(context.intent.text)) {
        const paid = speaker.remembered?.filter((m) => m.value === 'paid').map((m) => m.label);
        if (paid?.length) return speaker.name + ': "I have ' + listed(paid) + ' marked as paid."';
      }
      return speaker.name + ': "I can’t say for certain."';
    }
    const targeted = context.scene.objects.filter((o) => context.intent.targetIds.includes(o.id));
    if (isObservation(context)) {
      if (targeted.length) {
        const details = targeted
          .map((o) =>
            [
              o.looksLike,
              o.kind === 'door' ? 'The ' + o.name.toLowerCase() + ' is ' + o.state + '.' : '',
            ]
              .filter(Boolean)
              .join(' '),
          )
          .filter(Boolean);
        if (details.length) return details.join(' ');
      } else if (!context.intent.targetIds.length && context.scene.room?.description) {
        return context.scene.room.description;
      }
    }
    for (const object of targeted) {
      lines.push(`The ${object.name.toLowerCase()} is ${object.state}.`);
    }
    lines.push(
      targeted.length > 0
        ? 'Nothing else changes.'
        : context.intent.type === 'improvise'
          ? 'I couldn’t resolve that action. What do you want to change in the scene?'
          : 'Nothing comes of it.',
    );
  }
  return lines.join(' ');
}

/** A plain question about what is visible, with no result or dialogue to present. */
export function isObservation(context: NarrationContext): boolean {
  const { intent, scene } = context;
  return (
    !scene.combat &&
    context.ending.status === 'resolved' &&
    !context.roll &&
    !context.unapplied &&
    !context.outcomes.length &&
    !context.interactionText &&
    !context.objectivesCompleted.length &&
    !context.adventureEnding &&
    (intent.type === 'improvise' || intent.type === 'search') &&
    intent.targetIds.every((id) => scene.objects.some((o) => o.id === id)) &&
    /^(?:what (?:can (?:i|we) see|do (?:i|we) see)|what (?:is|does) .+? (?:look like|like)|how does .+? look|describe)\b/i.test(
      intent.text.trim(),
    )
  );
}

/** Only a resolved request with no consequences can take a referee shortcut.
 * Never hide a roll, an authored result or a change of state behind a hint. */
export function refereeQuestion(
  context: NarrationContext,
): 'lead' | 'combat' | 'casting' | undefined {
  const { intent, scene } = context;
  if (
    context.outcomes.length ||
    context.ending.status !== 'resolved' ||
    intent.targetIds.length ||
    context.roll ||
    context.interactionText ||
    context.unapplied ||
    context.adventureEnding ||
    context.objectivesCompleted.length
  )
    return undefined;
  if (
    scene.casting &&
    intent.type === 'talk' &&
    isExtendedQuestion(intent.text, scene.casting.companion?.familiar.form)
  )
    return 'casting';
  if (scene.combat && intent.type === 'talk' && isCombatQuestion(intent.text)) return 'combat';
  if (!scene.combat && intent.type === 'improvise' && isLeadQuestion(intent.text)) return 'lead';
  return undefined;
}

/** A single public lead if the narrator is offline. Make no claim about the answer
 * someone will give, what lies behind a door or how to complete an objective. */
export function leadGuidance(context: NarrationContext): string | undefined {
  const { scene, openObjectives } = context;
  if (refereeQuestion(context) !== 'lead') return undefined;
  const goal = openObjectives?.find((o) => !o.optional) ?? openObjectives?.[0];
  const door = scene.objects.find((o) => o.inRoom && o.kind === 'door' && o.state === 'open');
  const contact = scene.creatures.find(
    (c) =>
      c.inRoom &&
      (c.attitude === 'friendly' || c.attitude === 'indifferent') &&
      !c.effects.includes('knocked-out'),
  );
  const next = door
    ? 'You could look through the ' + door.name + '.'
    : contact
      ? 'You could ask ' + contact.name + ' what they know.'
      : scene.room?.description;
  const result = context.lastFight;
  const recap = result
    ? result.outcome === 'foes-fled'
      ? 'The remaining foes fled.'
      : result.outcome === 'victory'
        ? 'Your side won the fight.'
        : result.outcome === 'defeat'
          ? 'Your side lost the fight.'
          : 'The fight stopped without a decision.'
    : undefined;
  return [recap, goal?.text, next].filter(Boolean).join(' ') || undefined;
}

/** Free GM and narration fallback for a question addressed to the referee (ADR 0035). */
export function combatGuidance(context: NarrationContext): string | undefined {
  const { combat } = context.scene;
  if (!combat || refereeQuestion(context) !== 'combat') return undefined;
  const rules = combat.reference
    ?.map(
      ({ rule, implementation }) =>
        `SRD 5.2.1 — ${rule}${implementation ? ' ' + implementation : ''}`,
    )
    .join(' ');
  const turn = combat.turn;
  const facts: string[] = rules ? [rules] : [];
  if (turn?.actorTurn && turn.spells?.length && combatTerms.magic.test(context.intent.text)) {
    facts.push(
      'Available in Spellbook — ' +
        turn.spells
          .map(
            (s) =>
              s.name + ' (' + (s.bonus ? 'Bonus Action' : 'Action') + ', ' + s.rangeFeet + ' ft)',
          )
          .join(', ') +
        '.',
    );
  }
  const requestedSpell = turn?.spells?.find((s) =>
    context.intent.text.toLowerCase().includes(s.name.toLowerCase()),
  );
  if (requestedSpell?.targets?.length) {
    const orders = requestedSpell.targets.map((t) => t.name + ' — “' + t.declaration + '”');
    facts.push('Type or dictate one of these, then press Enter. ' + orders.join(' '));
  }
  const attack = combat.yourAttack;
  if (attack) {
    const result = !attack.hit ? 'missed' : attack.down ? 'hit and took the target down' : 'hit';
    const damage = attack.damage === undefined ? '' : ' Damage: ' + attack.damage + '.';
    facts.push(
      'Your ' + attack.weapon + ' attack against ' + attack.target + ' ' + result + '.' + damage,
    );
  } else if (attackResultQuestion.test(context.intent.text)) {
    facts.push('There is no attack result to report for you this turn.');
  }
  const allies = combat.combatants.filter((c) => c.side === 'party' && c.status === 'fighting');
  if (!allies.some((c) => !c.isActor)) {
    facts.push('You have no other standing allies in this fight.');
  } else {
    facts.push('On your side: ' + allies.map((c) => c.name).join(', ') + '.');
  }
  // Reach is projected only for visible opponents on an unspent player turn.
  // Missing reach while waiting is not evidence that a weapon falls short.
  const canAct = turn?.actorTurn && !turn.actionUsed;
  const foes = combat.combatants.filter((c) => c.side === 'foes' && c.status === 'fighting');
  const targets = canAct ? foes.filter((c) => c.inReachOf?.length) : [];
  for (const foe of targets) {
    if (!foe.inReachOf) continue;
    facts.push(
      listed(foe.inReachOf) + ' can reach ' + foe.name + ' (' + foe.distanceFeet + ' ft).',
    );
  }
  if (
    canAct &&
    combat.attacks.length &&
    !targets.length &&
    foes.every((c) => c.inReachOf !== undefined)
  ) {
    facts.push('No visible foe is in reach of your attacks right now.');
  }
  const prefix = facts.length ? facts.join(' ') + ' ' : '';
  if (!turn) return prefix + 'Wait for your turn to move or take an action.';
  if (!turn.actorTurn)
    return prefix + `It is ${turn.name}’s turn. You can still talk while you wait.`;
  const actions = turn.actionUsed
    ? 'You have used your action.'
    : targets.length
      ? 'You can choose an attack and a target, or Dash for extra movement.'
      : (turn.movementLeftFeet > 0 && combat.attacks.length
          ? 'You can move into reach if a path is open. '
          : '') + 'You can Dash for extra movement.';
  return (
    prefix +
    `Round ${combat.round}. It is your turn with ${turn.movementLeftFeet} feet of movement left. ${actions} Choose End turn when you are done.`
  );
}

/** How long presentation should hold attention for a text, once it is complete. */
export function readingTimeMs(text: string, pacing: Pacing): number {
  const ms = (text.length / pacing.charsPerSecond) * 1000;
  return Math.round(Math.min(pacing.maxMs, Math.max(pacing.minMs, ms)));
}

/**
 * The size of a narration context against the same budget. Narration is already scoped to what
 * the actor's room shows and to confirmed outcomes, so it is measured, never trimmed.
 */
export function narrationReport(
  context: NarrationContext,
  budgetTokens: number,
  richness: ContextRichness,
): ContextReport {
  const { gm, tone, verbosity, adventureTone, ...turn } = context;
  const tokens = estimateTokens(turn);
  return {
    richness,
    estimatedTokens: tokens,
    untrimmedTokens: tokens,
    cachedTokens: estimateTokens({ gm, tone, verbosity, adventureTone }),
    budgetTokens,
    pressure: Math.round((tokens / budgetTokens) * 100) / 100,
    overBudget: tokens > budgetTokens,
    omitted: [],
  };
}
