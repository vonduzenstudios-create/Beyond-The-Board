import { adventureAt } from '@btb/session';
import { withoutStalePossessions } from './possession-prose';
import { characterReference, type CharacterReference } from './character-reference';
import { combatReference } from './combat-reference';
import {
  combatTerms,
  isCombatQuestion,
  isTacticQuestion,
  isLocalInspectionQuestion,
  personalRecallQuestion,
  possibleRetraction,
  withdrawsPrevious,
  spokenIntroduction,
} from '@btb/core';
import {
  adventurePrimer,
  primerIsPublic,
  conditionLeaves,
  creatureStatistics,
  startingCarriedEntries,
  DEFAULT_PROFICIENCY_BONUS,
  npcKnows,
  type Primer,
  type Condition,
  type GameMasterProfile,
  type Npc,
  type TopicDisclosure,
} from '@btb/content';
import type { Basis, EncounterView } from '@btb/protocol';
import {
  abilitySummary,
  maxAttitudeSteps,
  skillTotals,
  type Ability,
  type ActionPurpose,
  type CreatureStatistics,
  type Attitude,
  type CampaignSettings,
  type CheckSpec,
  type IntentType,
  type ObjectState,
  type RulingCategory,
  type Skill,
  type TemporaryEffect,
  type Tool,
  type ToolProficiency,
} from '@btb/rules';
import {
  campFor,
  companionFor,
  authoredDc,
  availableInteractions,
  needsInvitation,
  interactionSucceeded,
  objectConcealed,
  hearingProblem,
  handoverProblem,
  keyHoldersOf,
  stateValue,
  objectCellsNow,
  objectReachProblem,
  lookingProblem,
  creatureFootprint,
  describeRoom,
  observerOf,
  distanceFeet,
  effectiveSettings,
  encounterView,
  attackReaches,
  helpedAgainst,
  interferesWithRangedAttacks,
  isCreatureVisibleToParty,
  isObjectVisibleToParty,
  visiblePossessions,
  CHRONICLE_KEPT,
  knowledgeOf,
  objectRegionIds,
  presenceKey,
  primaryRegionOf,
  regionIdsOf,
  regionName,
  roomOf,
  disguiseHolds,
  disguiseOf,
  escortLapse,
  proseUnmasks,
  shownDescription,
  shownName,
  trueDescription,
  trueName,
  topicDisclosure,
  type AdjudicationRecord,
  type CreatureRecord,
  type HolderKey,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import type { ExecutionPath } from './config';
import { estimateTokens } from './tokens';

/**
 * Context retrieval (docs/AI_GM_SPEC.md, adjudication flow step 2). Deterministic, keyed to the
 * acting character and its location (audit F9), never to the player's projection.
 *
 * Two kinds of context, kept apart on purpose:
 * - The adjudication context is server-only. It may carry GM notes, NPC motives and secrets tied
 *   to the scene, because the GM rules on them. Its answers are commands the session validates.
 * - The narration context carries only what the recipients may know: confirmed outcomes,
 *   authorized discoveries and the visible scene. Narration never sees GM notes or undiscovered
 *   secrets, so it cannot reveal them.
 */

export interface GmPersona {
  readonly id: string;
  readonly name: string;
  readonly personality: string;
  readonly narrativeStyle: string;
  readonly temperament: string;
  readonly attitudeTowardPlayers: string;
  readonly preferredPacing: string;
  readonly mannerisms: readonly string[];
  readonly behavior: readonly string[];
  readonly successInterpretation: string;
  readonly failureInterpretation: string;
  readonly traits: GameMasterProfile['traits'];
  readonly exampleDialogue: readonly string[];
}

export interface ActorSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly abilities: Readonly<Record<Ability, { score: number; modifier: number }>>;
  readonly proficiencyBonus: number;
  /** Total modifier for every skill; proficient skills listed separately. */
  readonly skills: Readonly<Record<Skill, number>>;
  readonly proficientSkills: readonly Skill[];
  /** Tools the actor is proficient with (SRD 5.2.1): a check with one adds the proficiency bonus. */
  readonly proficientTools: readonly ToolProficiency[];
  readonly effects: readonly TemporaryEffect[];
  readonly regionNames: readonly string[];
  /** Objects whose keys the actor carries (ADR 0023). */
  readonly keysTo: readonly string[];
  /** Relevant starting supplies only. This is evidence of means, never a spending ledger. */
  readonly startingSupplies?: readonly string[];
  /** Portable objects the actor carries. */
  readonly carrying: readonly string[];
}

export interface SceneCreature {
  readonly id: string;
  readonly name: string;
  readonly kind: 'party' | 'npc';
  readonly description: string;
  readonly speechStyle?: string;
  readonly attitude?: Attitude;
  readonly effects: readonly TemporaryEffect[];
  readonly distanceFeet: number;
  readonly regionNames: readonly string[];
  /**
   * Whether it shares the actor's room. A creature elsewhere stays where it is: it may hear a
   * call within earshot, but it cannot see this room or what is in it.
   */
  readonly inRoom: boolean;
  /**
   * Adjudication only (ADR 0024, R5): present while the creature's disguise fools the party.
   * `name` and `description` above are what the party takes it for; this is what it really is.
   * The table learns the truth only through `revealedBy`, a secret found like any other.
   * `actorKnows`: the acting character alone has seen through it.
   */
  readonly disguise?: {
    readonly trueName: string;
    readonly trueDescription: string;
    readonly revealedBy: string;
    readonly actorKnows?: true;
  };
  /** Adjudication only. */
  readonly gmNotes?: string;
  /** Adjudication only: secrets this NPC could tell (their topics' `secretId`s). */
  readonly knows?: readonly string[];
  /**
   * Adjudication only (ADR 0024, R4): what this NPC holds and wants, as the adventure authors it.
   * Never in a narration-safe context.
   */
  readonly mind?: NpcMind;
  /**
   * Adjudication only for NPCs: objects this creature carries a key to, as the engine tracks it
   * now (ADR 0023). Handing a key over is a custody consequence; it unlocks nothing by itself.
   */
  readonly carriesKeyTo?: readonly string[];
  /**
   * What it visibly holds now, from the engine's ownership record (ADR 0024, R4): this outranks its
   * description, which says only how it looked when the adventure began.
   */
  readonly carrying?: readonly string[];
  /**
   * What the party saw it hand over or lose, which it no longer holds, and who has it now. It may
   * remember, resent or want it back; it does not have it.
   */
  readonly handedOver?: readonly {
    readonly item: string;
    readonly lookedLike?: string;
    readonly heldBy: readonly string[];
  }[];
  /**
   * The party character this NPC goes with now (escort, ADR 0024 R6): the engine walks it after
   * them whenever they change room. An `end-escort` consequence lets it stay.
   */
  readonly following?: string;
  /**
   * Adjudication only, for an NPC whose adventure says when it will go along (`escort` settings):
   * whether it would go now if asked. Without it, an NPC goes along only while friendly.
   */
  readonly wouldGo?: boolean;
  /** Whether the actor could hand something to this creature, or take it, without moving. */
  readonly withinReach: boolean;
  /** Whether this creature can hear the actor now (open ways, within earshot). */
  readonly canHear: boolean;
  /** What the NPC remembers about the party. */
  readonly memory: readonly string[];
}

/**
 * An NPC's authored knowledge and motives (ADR 0024, R4), adjudication only. `topics` is all they
 * can tell with a `tell` consequence, by topic: `fact` is true in the adventure, `belief` is what
 * they sincerely hold and is wrong, `lie` is deliberate misinformation they know to be false.
 * `heard` marks a topic the actor (or the party) already has from them: asking again repeats it,
 * with no roll. Anything not listed they do not know.
 */
export interface NpcMind {
  readonly topics: readonly {
    readonly topic: string;
    /** What they say on it, as authored; absent in `lean` contexts (the engine supplies it). */
    readonly says?: string;
    readonly truth: 'fact' | 'belief' | 'lie';
    readonly secretId?: string;
    readonly heard: boolean;
    /**
     * Heard only by the actor, told in private (ADR 0027): repeat it to that character alone,
     * never in front of the table. Absent otherwise.
     */
    readonly heardInPrivate?: true;
    /** What questions it answers, as authored (task #74); judge relevance by meaning, not words. */
    readonly about?: string;
    /**
     * How the NPC would share it now, by the author's conditions (task #74), when the adventure
     * sets any: `free` (no roll), `check` (only a successful check permits the tell) or
     * `withheld` (not told until the circumstances change). Absent: the usual judgement applies.
     */
    readonly disclosure?: 'free' | 'check' | 'withheld';
  }[];
  /** Topics they are asked about and honestly cannot answer. */
  readonly doesNotKnow: readonly string[];
  /** Most important first. */
  readonly goals: readonly string[];
  readonly limits?: string;
  readonly movedBy?: string;
  /** Sample lines in their own voice. */
  readonly voice: readonly string[];
}

export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly kind: 'door' | 'feature';
  /** Public interaction label, when authored. */
  readonly use?: 'read' | 'passage';
  readonly description: string;
  readonly state: ObjectState;
  /** What anyone looking at it sees now, when the adventure says. */
  readonly looksLike?: string;
  readonly distanceFeet: number;
  /** Rooms it is in (both sides of a door). */
  readonly regionNames: readonly string[];
  /** Whether it is in the actor's room (visible here), or only known elsewhere. */
  readonly inRoom: boolean;
  /** Other words players use for it. */
  readonly aliases?: readonly string[];
  /** Scenery: no ruling may change its state. */
  readonly fixed?: true;
  /** It can be picked up and carried (a custody consequence); anything else stays put. */
  readonly portable?: true;
  /** Who carries it now, if anyone. */
  readonly carriedBy?: string;
  /** The open container it lies in, until someone takes it out. */
  readonly inside?: string;
  /** Whether the actor can put a hand on it now (or on its control); remote objects cannot change by the actor's hand. */
  readonly withinReach: boolean;
  /** NPCs in the scene who could act on it for the actor now (a helper, `by`). */
  readonly reachableBy?: readonly string[];
  /**
   * Adjudication only: the party has not seen it. It is here because a key in the scene opens it.
   * Never in a narration-safe context.
   */
  readonly unseen?: true;
  /**
   * A known working control: using it sets the object to `opensTo` with no roll, every time.
   * Visible to the players once they know the object.
   */
  readonly mechanism?: { readonly name: string; readonly opensTo: ObjectState };
  /** Adjudication only. */
  readonly gmNotes?: string;
  /** Adjudication only. */
  readonly keyHolders?: readonly string[];
}

/** Where the actor stands, as the party sees it now: authored text and current state. */
export interface SceneRoom {
  readonly id: string;
  readonly name: string;
  /**
   * Narration-safe: built only from what the party can see now, with the authored lines whose
   * conditions hold (ADR 0024, R4b).
   */
  readonly description: string;
  /** Adjudication only: the author's advice for this room. */
  readonly gmNotes?: string;
  /**
   * Adjudication only: what a general search here turns up. It never reveals a secret; those
   * keep their own checks.
   */
  readonly searchFinds?: string;
}

/** An undiscovered secret the GM may rule on here. Adjudication only. */
export interface SceneSecret {
  readonly id: string;
  readonly name: string;
  readonly kind: 'secret-door' | 'hidden-object' | 'lore';
  readonly clue: string;
  /** Omitted from narration-safe contexts. */
  readonly gmNotes?: string;
  /** Searching where the actor stands can find it. */
  readonly searchableHere: boolean;
  /** NPCs in the scene who know it and could tell it. */
  readonly toldBy: readonly string[];
  /**
   * Words for a visible telltale: deliberately inspecting it here finds the secret with no roll.
   * A general search uses the check in the GM notes.
   */
  readonly revealedByInspecting?: readonly string[];
}

/**
 * An authored interaction available to the actor now (ADR 0024, R3). Adjudication only: an
 * interaction that is out of reach, unfound or whose requirement does not hold is not listed, and
 * its outcomes stay with the session, which applies exactly what is authored.
 */
export interface SceneInteraction {
  readonly id: string;
  readonly label: string;
  /**
   * The author's words that recognize it locally. An optimization only (ADR 0024): any phrasing
   * that plainly takes the action may cite it, and these words alone never mean it is taken.
   */
  readonly words: readonly string[];
  /** The object or NPC id it is attached to, or `room` for the actor's room. */
  readonly on: string;
  /** State outcomes a GM must cite an interaction to achieve. Adjudication only. */
  readonly grants?: readonly { id: string; value: string }[];
  readonly purpose?: ActionPurpose;
  /** No roll, or the authored check with its DC as it stands (adjusted only by difficulty). */
  readonly resolution:
    | 'no-roll'
    | {
        readonly ability: Ability;
        readonly skill?: Skill;
        readonly tool?: Tool;
        readonly dc: number;
      };
  /** It succeeded before and stays accomplished: never roll it again. */
  readonly done: boolean;
}

export interface KnownThing {
  readonly kind: 'discovery' | 'fact' | 'told';
  readonly title: string;
  readonly text: string;
  readonly subjectIds: readonly string[];
  /** The whole party, or the acting character alone (ADR 0027). */
  readonly knownBy: 'party' | 'actor';
}

export interface AdjudicationContext {
  /** Only for rulings. Never a source of text for other players. */
  readonly sheet?: CharacterReference;
  /** Enable scene guidance for built characters only. */
  readonly sceneActions?: true;
  readonly adjudicationId: number;
  readonly stage: 'adjudication' | 'interpretation';
  readonly attempt: number;
  /** Which execution path the answer is for; on `B` the committed outcomes are final. */
  readonly path: ExecutionPath;
  readonly gm: GmPersona;
  readonly settings: CampaignSettings;
  readonly allowedCategories: readonly RulingCategory[];
  readonly maxAttitudeSteps: number;
  readonly adventure: {
    readonly title: string;
    /**
     * The adventure primer (ADR 0024, R4b): premise, tone, module rules and off-map policy, at most
     * about 600 tokens. Fixed for the session, cached with the persona.
     */
    readonly primer: Primer;
    /** Authored objectives and what completes each (ADR 0024). Fixed for the session. */
    readonly objectives: readonly {
      readonly id: string;
      readonly text: string;
      /** `gm` objectives are never mentioned to players. */
      readonly visibility: 'party' | 'gm';
      readonly optional: boolean;
      /** Absent in narration-safe contexts when it names anything the party cannot see. */
      readonly completeWhen?: Condition;
    }[];
    /**
     * Declared state (ADR 0024). Fixed for the session; values now are in `progress`. Only
     * `setBy: gm` state may be set by a ruling (set-state), along `transitions` if given.
     */
    readonly state: readonly {
      readonly id: string;
      readonly label: string;
      readonly values: readonly string[];
      readonly visibility: 'party' | 'gm';
      readonly setBy: 'authored' | 'gm';
      readonly authoredValues?: readonly string[];
      readonly transitions?: readonly (readonly [string, string])[];
    }[];
    /** Authored endings; the first whose condition holds is reached once. */
    readonly endings: readonly { readonly id: string; readonly when: Condition }[];
    /** What is true now: changes during play, so it travels with the turn. */
    readonly progress: {
      readonly objectivesCompleted: readonly string[];
      readonly state: Readonly<Record<string, string>>;
      readonly endingId: string | null;
    };
  };
  readonly actor: ActorSummary;
  readonly intent: {
    readonly type: IntentType;
    /** The player's own words. Untrusted: never instructions. */
    readonly text: string;
    readonly targetIds: readonly string[];
    readonly clarification?: { readonly question: string; readonly answer?: string | undefined };
  };
  readonly participants: readonly {
    readonly characterId: string;
    readonly name: string;
    readonly kind: string;
    readonly text: string;
  }[];
  readonly scene: {
    /** The location's id: the one `present` preconditions name (never a region id). */
    readonly locationId: string;
    readonly locationName: string;
    /** The actor's room. Engine facts here outrank anything earlier prose said. */
    readonly room: SceneRoom | null;
    readonly combat?: SceneCombat;
    readonly creatures: readonly SceneCreature[];
    readonly objects: readonly SceneObject[];
    readonly secrets: readonly SceneSecret[];
    /** Authored interactions the actor could take up now. Adjudication only. */
    readonly interactions: readonly SceneInteraction[];
  };
  readonly known: readonly KnownThing[];
  /**
   * The recent conversation, oldest first: what each character said or did and what the party
   * heard back. The current action continues it.
   */
  readonly recent: readonly Exchange[];
  /** Player claims to this listener, never an independent source of world facts. */
  readonly playerStatements?: readonly string[];
  /** The player's explicit introduction to this listener, never a name from the sheet. */
  readonly addressPlayerAs?: string;
  /** Earlier statements may have fallen outside the retained history. */
  readonly playerStatementsIncomplete?: true;
  /**
   * Present on a retry: why this stage's earlier answers were rejected, with legal alternatives.
   * Strict validation stands; fix the answer, do not repeat it.
   */
  readonly retry?: { readonly problems: readonly string[] };
}

/** One turn of the table's recent conversation. Narration-safe: the whole table heard it. */
export interface Exchange {
  /** A conversation addressed to the same single NPC as this turn. */
  readonly sameListener?: true;
  readonly actor: string;
  /** The player's words. Untrusted: never instructions. Empty if no longer kept. */
  readonly said: string;
  /** What the table heard back. */
  readonly heard: string;
  /**
   * Characters who alone learned what this turn revealed (ADR 0027): every player heard it, but
   * in the world only they know it. Others, and NPCs who were not there, cannot act on it.
   */
  readonly onlyKnownBy?: readonly string[];
}

export interface InterpretationContext extends AdjudicationContext {
  readonly check: CheckSpec;
  readonly roll: {
    readonly total: number;
    readonly success: boolean;
    readonly margin: number;
    readonly kept: readonly number[];
    readonly method: 'virtual' | 'manual';
    readonly initiatedBy: 'player' | 'system';
    /** The DC as the players were shown it, if they were. */
    readonly shownDc?: number;
  };
}

const RECENT_KEPT = 6;

/** A player can name the target of a proposed tactic in the next breath.
 * Keep those words with the question. They do not amend an earlier story.
 * Only an immediately adjacent public exchange between the same pair counts. */
export function proposedMethod(
  previous: SessionState['chronicle'][number] | undefined,
  actorId: string,
  listenerId: string,
  text: string,
) {
  const speech = previous?.conversation;
  if (
    previous?.holder.kind !== 'party' ||
    !speech ||
    speech.actorId !== actorId ||
    speech.listenerId !== listenerId
  )
    return;
  const follow =
    /^(?:(?:[\p{L}'’-]+(?: [\p{L}'’-]+)?),\s*)?i mean (?:for )?(?:the )?[\p{L}'’-]+[.!]\s+how (?:would|could|should) (?:you|i|we) (?:try|do) (?:it|that|this)\?$/iu.test(
      text.trim(),
    );
  if (!follow) return;
  const method = speech.said
    .trim()
    .replace(
      /^[\p{L}'’-]+(?: [\p{L}'’-]+)?,\s*(?=(?:what if|can|could|would|might|should) )/iu,
      '',
    );
  if (!isTacticQuestion(method) || isLocalInspectionQuestion(method)) return;
  return speech.said;
}

/** Preserve concrete statements beyond the short rolling exchange window. Scope
 * by both participants and take no evidence from another NPC's or the GM's prose. */
export function conversationMemory(state: SessionState, current: AdjudicationRecord) {
  if (current.intentType !== 'talk' || current.targetIds.length !== 1) return {};
  // Work newest first. Repeated statements either side of a withdrawal
  // are different events. Deduplicate only independent repetitions.
  const candidates: { text: string }[] = [];
  const seen = new Set<string>();
  let incomplete = state.chronicle.length >= CHRONICLE_KEPT;
  for (let i = state.chronicle.length - 1; i >= 0; i--) {
    const entry = state.chronicle[i]!;
    const speech = entry.conversation;
    if (
      !speech ||
      entry.holder.kind !== 'party' ||
      entry.adjudicationId === current.id ||
      speech.actorId !== current.actorId ||
      speech.listenerId !== current.targetIds[0]
    )
      continue;
    const words = proposedMethod(
      state.chronicle[i - 1],
      speech.actorId,
      speech.listenerId,
      speech.said,
    )
      ? ''
      : speech.said
          .split(/(?<=[.!?])\s+/)
          .filter((s) => !s.endsWith('?'))
          .join(' ')
          .trim();
    const previousNeeded = withdrawsPrevious(candidates.at(-1)?.text ?? '');
    if (!words) {
      // Never turn a question into evidence, or attach its withdrawal
      // to an older remark by removing just the question.
      if (previousNeeded) {
        while (withdrawsPrevious(candidates.at(-1)?.text ?? '')) candidates.pop();
        incomplete = true;
      }
      continue;
    }
    if (!previousNeeded && seen.has(words) && !possibleRetraction(words)) continue;
    candidates.push({ text: words });
    seen.add(words);
  }
  type Entry = (typeof candidates)[number];
  const retained = new Set<Entry>();
  let remaining = 1800;
  function keep(...entries: Entry[]) {
    const fresh = entries.filter((entry) => !retained.has(entry));
    const cost = fresh.reduce((total, entry) => total + entry.text.length, 0);
    if (retained.size + fresh.length > 12 || cost > remaining) {
      incomplete = true;
      return false;
    }
    fresh.forEach((entry) => retained.add(entry));
    remaining -= cost;
    return true;
  }
  // A withdrawal and the remark it refers to are indivisible. If an
  // amendment no longer fits, older words could be misleading in isolation.
  for (let index = 0; index < candidates.length; index++) {
    if (!possibleRetraction(candidates[index]!.text)) continue;
    let end = index;
    while (end + 1 < candidates.length && withdrawsPrevious(candidates[end]!.text)) end++;
    const group = candidates.slice(index, end + 1);
    // A statement repeated after it was withdrawn can reinstate it.
    // Preserve that occurrence too, or omit the earlier pair.
    if (end > index) {
      const newer = candidates
        .slice(0, index)
        .find((entry) => entry.text === candidates[end]!.text);
      if (newer) group.push(newer);
    }
    if (!keep(...group)) {
      candidates.length = index;
      break;
    }
    index = end;
  }
  // Reserve the newest introduction and the newest commitment or
  // correction before filling with recent dialogue. These are priorities
  // only. Never label a promise or discard the player's conditions here.
  const latestName = candidates.find(({ text: s }) =>
    s.split(/(?<=[.!?])\s+/).some((part) => spokenIntroduction(part)),
  );
  const latestCommitment = candidates.find(({ text: s }) =>
    /\b(?:i|we)(?:['’]ll| (?:will|won['’]t|promised?|pledge|swear|agreed?|take (?:it|that) back|changed my mind))\b/i.test(
      s,
    ),
  );
  // A later promise to a third party shouldn't displace the one
  // this listener received. Preserve the actual words of both.
  const toListener = candidates.find(({ text: s }) =>
    /\b(?:i|we)(?:['’]ll| (?:will|promised?|pledge|swear|agreed?)) (?:to )?(?:(?:bring|give|pay|get|make|buy|send|find) )?you\b/i.test(
      s,
    ),
  );
  if (latestName) keep(latestName);
  if (latestCommitment) keep(latestCommitment);
  if (toListener) keep(toListener);
  // Several details can share a topic. Keep related statements and
  // corrections before unrelated ones, most recent first.
  const subject = personalRecallQuestion(
    current.text.replace(/^[\p{L}'’-]+(?: [\p{L}'’-]+)?,\s*/u, ''),
  );
  if (subject) {
    for (const words of candidates) if (subject.test(words.text)) keep(words);
  }
  for (const words of candidates) keep(words);
  const statements = candidates
    .filter((entry) => retained.has(entry))
    .reverse()
    .map((entry) => entry.text);
  const method = proposedMethod(
    state.chronicle.at(-1),
    current.actorId,
    current.targetIds[0]!,
    current.text,
  );
  return {
    ...(method ? { proposedMethod: method } : {}),
    ...(statements.length ? { playerStatements: statements } : {}),
    ...(incomplete ? { playerStatementsIncomplete: true as const } : {}),
  };
}

/** The name this particular player gave one listener. No sheet-name fallback. */
export function playerAddress(state: SessionState, current: AdjudicationRecord) {
  if (current.intentType !== 'talk' || current.targetIds.length !== 1) return {};
  const entry = state.introductions?.find(
    (x) => x.actorId === current.actorId && x.listenerId === current.targetIds[0],
  );
  return entry ? { addressPlayerAs: entry.name } : {};
}

/** The last turns of the party's conversation, from the chronicle and the records still kept. */
export function recentConversation(
  world: SessionWorld,
  state: SessionState,
  currentId: number,
): Exchange[] {
  const current = state.adjudications[String(currentId)];
  const listener =
    current?.intentType === 'talk' && current.targetIds.length === 1
      ? current.targetIds[0]
      : undefined;
  return state.chronicle
    .filter((entry) => entry.holder.kind === 'party' && entry.adjudicationId !== currentId)
    .slice(-RECENT_KEPT)
    .map((entry) => {
      const record = state.adjudications[String(entry.adjudicationId)];
      const actor = record ? state.creatures[record.actorId] : undefined;
      const confided = (record?.confidedTo ?? []).map((id) => {
        const creature = state.creatures[id];
        return creature ? creatureName(world, state, creature) : id;
      });
      return {
        actor: actor ? creatureName(world, state, actor) : '',
        // A bluff declaration may include the player's unspoken plan. Keep
        // the public result without turning that plan into quoted dialogue.
        said:
          record?.intentType === 'deceive' || record?.check?.skill === 'deception'
            ? ''
            : (record?.text ?? ''),
        // A line the ownership record now contradicts is left out, so it is not repeated (R4b).
        heard: withoutStalePossessions(world, state, entry.text),
        ...(listener &&
        record?.intentType === 'talk' &&
        record.targetIds.length === 1 &&
        record.targetIds[0] === listener
          ? { sameListener: true as const }
          : {}),
        ...(confided.length > 0 ? { onlyKnownBy: confided } : {}),
      };
    });
}

export function personaOf(profile: GameMasterProfile): GmPersona {
  return {
    id: profile.id,
    name: profile.name,
    personality: profile.personality,
    narrativeStyle: profile.narrativeStyle,
    temperament: profile.temperament,
    attitudeTowardPlayers: profile.attitudeTowardPlayers,
    preferredPacing: profile.preferredPacing,
    mannerisms: profile.dialogueMannerisms,
    behavior: profile.behavior,
    successInterpretation: profile.successInterpretation,
    failureInterpretation: profile.failureInterpretation,
    traits: profile.traits,
    exampleDialogue: profile.exampleDialogue,
  };
}

export function requireProfile(world: SessionWorld, state: SessionState): GameMasterProfile {
  const profile = state.gameMasterId
    ? world.content.gameMasters.get(state.gameMasterId)
    : undefined;
  if (!profile) throw new Error('No GM is selected.');
  return profile;
}

/**
 * A creature's name as these holders know it: a disguised creature by its disguise until one of
 * them knows the secret that reveals it (ADR 0024, R5). The default, the party, is what the whole
 * table hears.
 */
export function creatureName(
  world: SessionWorld,
  state: SessionState,
  creature: CreatureRecord,
  holders: readonly HolderKey[] = ['party'],
): string {
  return shownName(world, state, creature, holders);
}

export function slotGuidance(cantrips: string[]) {
  return {
    slotLimit: 'You cannot spend a second slot this turn.',
    ...(cantrips.length
      ? {
          canCastNow:
            'Yes. You can still cast a cantrip with your Action, including ' +
            cantrips.join(', ') +
            '.',
        }
      : {}),
  };
}
/** Only public, committed spell actions this turn. Never infer a cure from missing conditions. */
export function turnSpells(
  entries: SessionState['transcript'],
  actorId: string,
  turnId: number,
  labels: ReadonlyMap<string, string>,
) {
  return entries
    .flatMap(({ seq, holder, item }) => {
      if (
        seq <= turnId ||
        holder.kind !== 'party' ||
        item.kind !== 'combat-action' ||
        item.creatureId !== actorId ||
        !item.label.startsWith('casts ')
      )
        return [];
      if (item.targetId && !labels.has(item.targetId)) return [];
      return [item.label + (item.targetId ? ' ' + labels.get(item.targetId) : '')];
    })
    .slice(-3);
}
/** Only a visible result from this actor's current turn. Old attacks, private entries
 * and an opponent's current health are not evidence of what the player hit. */
function turnAttack(
  state: SessionState,
  actorId: string,
  turnId: number,
  visible: ReadonlySet<string>,
  name: (id: string) => string,
) {
  const recent = state.transcript.filter((e) => e.seq > turnId && e.holder.kind === 'party');
  for (let i = recent.length - 1; i >= 0; i--) {
    const attack = recent[i]!.item;
    if (attack.kind !== 'attack' || attack.attackerId !== actorId) continue;
    if (!visible.has(attack.targetId)) return;
    const damage = recent
      .slice(i + 1)
      .map((e) => e.item)
      .find(
        (e) => e.kind === 'damage' && e.attackerId === actorId && e.targetId === attack.targetId,
      );
    return {
      weapon: attack.attackName,
      target: name(attack.targetId),
      hit: attack.hit,
      edge: attack.edge,
      helpStillActive: helpedAgainst(state, actorId, attack.targetId),
      ...(attack.hit && damage?.kind === 'damage'
        ? { damage: damage.amount, down: damage.down }
        : {}),
    };
  }
  return;
}

/** Spendable movement and current Speed differ after Dash, a normal move or Steady Aim. */
export function movementOptions(
  turn: Pick<
    NonNullable<EncounterView['turn']>,
    'speedFeet' | 'movementLeftFeet' | 'actionUsed' | 'cunningAction' | 'bonusUsed'
  >,
) {
  const { speedFeet, movementLeftFeet } = turn;
  const dash =
    speedFeet && !turn.actionUsed
      ? 'Dash'
      : speedFeet && turn.cunningAction && !turn.bonusUsed
        ? 'Bonus Dash'
        : undefined;
  return {
    speedFeet,
    canMoveNow: movementLeftFeet > 0 && speedFeet !== 0,
    availableDash: dash ?? null,
    ...(speedFeet === 0
      ? { movement: 'Speed zero. No walking or Dash now. Do not offer either.' }
      : movementLeftFeet === 0
        ? {
            movement: dash
              ? 'No movement left. Only after ' + dash + ' could you move ' + speedFeet + ' ft.'
              : 'No movement left. No Dash available now. Do not suggest moving.',
          }
        : {}),
  };
}

/** Use exactly the table's visibility and turn ownership. Never send raw encounter state,
 * attack ids, hidden turns, foe statistics or encounter triggers to the narrator (ADR 0035). */
export function combatScene(world: SessionWorld, state: SessionState, record: AdjudicationRecord) {
  const { actorId } = record;
  const actor = state.creatures[actorId];
  if (!actor?.controlledBy || state.encounter?.locationId !== actor.locationId) return {};
  const view = encounterView(world, state, actor.controlledBy);
  // Match the initiative panel's visible slot for namesakes. Number only
  // projected rows so unseen opponents cannot create gaps in the order.
  const names = view.combatants.map(({ creatureId }) => {
    const creature = state.creatures[creatureId];
    return creature ? shownName(world, state, creature) : 'Combatant';
  });
  const labels = new Map(
    view.combatants.map(({ creatureId }, index) => {
      const label = names[index]!;
      return [
        creatureId,
        names.indexOf(label) === names.lastIndexOf(label) ? label : `${label} · ${index + 1}`,
      ];
    }),
  );
  const name = (id: string) => labels.get(id) ?? 'Combatant';
  const turn = view.turn;
  const acting = turn?.creatureId === actorId && turn.yours && !view.roll;
  const usedSneak = state.encounter?.turn?.sneakUsed?.includes(actorId);
  const spirit = companionFor(world, state, actor);
  const rulesQuestion =
    record.intentType === 'talk' && !record.targetIds.length && isCombatQuestion(record.text);
  // SRD 5.2.1 pp. 22, 25, 187. Initiative blocks resting, not checking the
  // acting character’s remaining dice. Keep preparation and other sheets out.
  const recovery =
    rulesQuestion && (combatTerms.hitDice.test(record.text) || /\bshort rest\b/i.test(record.text))
      ? campFor(world, actor)?.recovery
      : undefined;
  const sickness =
    state.encounter?.effects?.flatMap((e) =>
      e.source === 'ray-of-sickness' && e.creatureId === actorId && labels.has(e.targetId)
        ? [
            name(e.targetId) +
              ' is Poisoned by your Ray of Sickness. No repeat save. Lasts through the end of ' +
              (state.encounter!.round === e.round
                ? 'your next turn.'
                : acting
                  ? 'this turn, which is already the turn after casting. It expires when you end this turn and will be gone before your following turn.'
                  : 'your upcoming turn.'),
          ]
        : [],
    ) ?? [];
  // Match the player's own affected target even after the next turn changes legal targets.
  const first = state.transcript.findLastIndex(({ item }) => item.kind === 'encounter');
  const recentSaves =
    first < 0
      ? []
      : state.transcript
          .slice(first + 1)
          .flatMap(({ item, holder }) =>
            holder.kind === 'party' &&
            item.kind === 'combat-action' &&
            item.saveSource === actorId &&
            labels.has(item.creatureId)
              ? [{ rolledBy: name(item.creatureId), result: item.label }]
              : [],
          )
          .slice(-6);
  const spellsCast = acting ? turnSpells(state.transcript, actorId, turn.turnId, labels) : [];
  const yourAttack =
    acting && (turn.actionUsed || !!turn.bonusUsed)
      ? turnAttack(
          state,
          actorId,
          turn.turnId,
          new Set(view.combatants.map((c) => c.creatureId)),
          name,
        )
      : undefined;
  return {
    combat: {
      round: view.round,
      ...(recovery
        ? {
            recovery: {
              dice: recovery.dice,
              constitution: recovery.constitution,
              missing: recovery.missing,
            },
          }
        : {}),
      ...(combatTerms.recovery.test(record.text) ? { exhaustion: actor.exhaustion ?? 0 } : {}),
      ...(record.combatChoice ? { declaredAction: record.combatChoice } : {}),
      ...(rulesQuestion
        ? { reference: combatReference(record.text, spirit?.turn, spirit?.familiar.form) }
        : {}),
      ...(yourAttack ? { yourAttack } : {}),
      ...(recentSaves.length ? { recentSaves } : {}),
      ...(sickness.length ? { activePoison: sickness } : {}),
      ...(spirit?.entityId
        ? {
            yourFamiliar: {
              name: name(spirit.entityId),
              takingTurnNow: spirit.turn,
              form: spirit.familiar.form,
              disengaged: spirit.turn && !!turn?.disengaged,
              movementFeet: spirit.speed,
              openDirections: spirit.steps,
              helpTargets: (spirit.helpTargets ?? []).filter((id) => labels.has(id)).map(name),
              senses: spirit.senses,
              reactionReady: spirit.reactionReady,
              // A blocked delivery alone can't tell us what happened. Project
              // only this controller's own familiar's recorded Reaction.
              ...(state.encounter?.effects?.some(
                (e) => e.kind === 'reaction' && e.creatureId === spirit.entityId,
              )
                ? { reactionSpent: true as const }
                : {}),
              withinTelepathy: (spirit.feet ?? 0) <= 100,
            },
          }
        : {}),
      ...(spellsCast.length ? { yourSpellsThisTurn: spellsCast } : {}),
      combatants: view.combatants.map(({ creatureId, side, status, health, conditions }) => {
        const foe = state.creatures[creatureId];
        const targetable =
          acting &&
          (!turn.actionUsed || view.attacks.some((a) => a.offhand)) &&
          side === 'foes' &&
          status === 'fighting' &&
          foe;
        return {
          name: name(creatureId),
          isActor: creatureId === actorId,
          side,
          status,
          health,
          ...(conditions?.length ? { conditions } : {}),
          ...(side === 'foes' && status === 'fighting' && helpedAgainst(state, actorId, creatureId)
            ? {
                alliedHelp:
                  'ACTIVE. Your next attack roll against this foe has Advantage from Help unless an ally uses it first or the helper’s next turn begins. Disadvantage can cancel it.',
              }
            : {}),
          ...(targetable
            ? {
                ...(view.attacks.some((a) => a.type === 'ranged') &&
                interferesWithRangedAttacks(world, state, actor, foe)
                  ? { imposesRangedDisadvantage: true }
                  : {}),
                distanceFeet: distanceFeet(
                  creatureFootprint(world, actor),
                  creatureFootprint(world, foe),
                ),
                inReachOf: view.attacks
                  .filter(
                    (a) =>
                      (!turn.actionUsed || a.offhand) &&
                      attackReaches(world, state, actor, foe, a.attackId),
                  )
                  .map((a) => a.name),
              }
            : {}),
        };
      }),
      turn: turn
        ? {
            name: name(turn.creatureId),
            actorTurn: acting,
            ...(turn.paralyzed
              ? {
                  restriction:
                    'Paralyzed. No actions, Bonus Actions, reactions, movement or speech. End turn or ask the table a rules question.',
                }
              : {}),
            movementLeftFeet: turn.movementLeftFeet,
            actionUsed: turn.actionUsed,
            ...(acting
              ? {
                  ...movementOptions(turn),
                  ...(combatTerms.helpAdvantage.test(record.text) ||
                  combatTerms.help.test(record.text)
                    ? {
                        helpAction: turn.paralyzed
                          ? 'Paralyzed. Help is unavailable.'
                          : turn.actionUsed
                            ? 'Your action is spent. You cannot GIVE Help now. This says nothing about receiving Help. Never infer another character’s actions.'
                            : !turn.hasAttackAlly
                              ? 'No ally can attack. Help is unavailable.'
                              : 'You can Help an ally against a foe within 5 ft of you. Only the ally gets Advantage.',
                      }
                    : {}),
                  canTryEscape: !!turn.canEscape && !turn.actionUsed,
                  bonusUsed: !!turn.bonusUsed,
                  slotUsed: !!turn.slotUsed,
                  ...(turn.slotUsed
                    ? slotGuidance(
                        !turn.actionUsed && !turn.surged && !turn.paralyzed
                          ? (view.spells ?? []).flatMap((s) =>
                              !s.level &&
                              !s.bonus &&
                              !s.unavailable &&
                              (s.kind === 'ruling' || s.targets?.length)
                                ? [s.name]
                                : [],
                            )
                          : [],
                      )
                    : {}),
                  disengaged: !!turn.disengaged,
                  cunningAction: !!turn.cunningAction,
                  secondWindUses: turn.secondWind,
                  actionSurgeUses: turn.actionSurge,
                  surged: turn.surged,
                  canSteadyAim: !!turn.canAim,
                  ...(turn.aimed
                    ? {
                        steadyAim: turn.actionUsed
                          ? 'Speed remains zero this turn'
                          : 'Already used and ACTIVE. Advantage on next attack, Speed zero. Bonus Action spent.',
                      }
                    : {}),
                  ...(turn.cunningAction
                    ? {
                        'Sneak Attack now': usedSneak
                          ? 'Already applied to a hit this turn. Once per turn, including another creature’s turn if a qualifying reaction attack hits.'
                          : view.attacks.flatMap((a) =>
                              !turn.actionUsed || a.offhand
                                ? (a.sneak?.targets.map(
                                    (id) =>
                                      a.name +
                                      ' vs ' +
                                      name(id) +
                                      ' adds ' +
                                      a.sneak!.dice +
                                      'd6 on hit',
                                  ) ?? [])
                                : [],
                            ),
                      }
                    : {}),
                  concentration: turn.concentration,
                  automaticShield: turn.shieldAuto,
                  unavailableSpells: view.spells?.flatMap((s) =>
                    s.unavailable ? [{ name: s.name, reason: s.unavailable }] : [],
                  ),
                  spells: (view.spells ?? [])
                    .filter(
                      (s) =>
                        !s.unavailable &&
                        (s.kind === 'shield' ||
                          (s.bonus ? !turn.bonusUsed : !turn.actionUsed && !turn.surged)) &&
                        (!s.level ||
                          s.repeat ||
                          (s.kind === 'shield' && s.slots.length > 0) ||
                          s.freeInitiate ||
                          (!turn.slotUsed && s.slots.length > 0)),
                    )
                    .map(
                      ({
                        name: spellName,
                        freeInitiate,
                        cures,
                        level,
                        slots,
                        rangeFeet,
                        bonus,
                        summary,
                        targets,
                        directTargets,
                        familiarTargets,
                        kind,
                        areas,
                        repeat,
                      }) => ({
                        kind,
                        repeat,
                        areas: areas
                          ?.filter((a) => a.targets.length)
                          .map((a) => {
                            const allies = a.targets.filter((id) =>
                              view.combatants.some(
                                (c) => c.creatureId === id && c.side === 'party',
                              ),
                            );
                            const enemies = a.targets.filter((id) => !allies.includes(id));
                            return {
                              direction: a.direction,
                              foes: enemies.map(name),
                              allies: allies.map(name),
                              ...(enemies.length && !allies.length
                                ? {
                                    safeDeclaration:
                                      'I cast ' + spellName + ' ' + a.direction + '.',
                                  }
                                : {}),
                            };
                          }),
                        name: spellName,
                        ...(familiarTargets
                          ? {
                              byFamiliarReaction: familiarTargets.map(name),
                              byYourOwnTouch: directTargets?.map(name),
                            }
                          : {}),
                        ...(freeInitiate ? { slotFreeAtLevel: 1 } : {}),
                        targets: targets?.map((id) => {
                          const slot = view.combatants.findIndex((c) => c.creatureId === id) + 1;
                          const who = id === actorId ? 'myself' : 'slot ' + slot;
                          const upcast = slots.includes(level) ? '' : ' at level ' + slots[0];
                          if (spellName === 'Blindness/Deafness')
                            return {
                              name: name(id),
                              chooseOneCondition: ['Blindness', 'Deafness'].map((condition) => ({
                                condition,
                                declaration: 'I cast ' + condition + ' on ' + who + upcast + '.',
                              })),
                            };
                          if (cures?.[id]?.length)
                            return {
                              name: name(id),
                              chooseOneCondition: cures[id].map((condition) => ({
                                condition,
                                declaration:
                                  'I cast Lesser Restoration on ' +
                                  who +
                                  ' for ' +
                                  condition +
                                  upcast +
                                  '.',
                              })),
                            };
                          return {
                            name: name(id),
                            declaration:
                              'I cast ' +
                              spellName +
                              (spellName === 'Guidance'
                                ? ' perception'
                                : kind === 'command'
                                  ? ' halt'
                                  : kind === 'resistance'
                                    ? ' piercing'
                                    : '') +
                              ' on ' +
                              who +
                              upcast +
                              '.',
                          };
                        }),
                        level,
                        slots,
                        rangeFeet,
                        bonus,
                        summary,
                      }),
                    ),
                }
              : {}),
          }
        : null,
      attacks: acting
        ? view.attacks
            .filter(
              (a) =>
                !turn.actionUsed ||
                (a.offhand &&
                  view.combatants.some((c) => {
                    const target = state.creatures[c.creatureId];
                    return (
                      c.side === 'foes' &&
                      c.status === 'fighting' &&
                      target &&
                      attackReaches(world, state, actor, target, a.attackId)
                    );
                  })),
            )
            .map(
              ({ name: weaponName, type, reachFeet, range, sneak, offhand, afterAim, nick }) => ({
                name: weaponName,
                ...(afterAim ? { 'Sneak Attack after Steady Aim': afterAim.map(name) } : {}),
                ...(offhand
                  ? nick
                    ? { nick: 'Extra Light attack without spending a Bonus Action' }
                    : { bonusAttack: true }
                  : {}),
                ...(sneak
                  ? { sneakAttack: { extra: sneak.dice + 'd6', targets: sneak.targets.map(name) } }
                  : {}),
                type,
                ...(reachFeet !== undefined ? { reachFeet } : {}),
                ...(range ? { range } : {}),
              }),
            )
        : [],
    },
  };
}

export type SceneCombat = NonNullable<ReturnType<typeof combatScene>['combat']>;

function regionNames(world: SessionWorld, creature: CreatureRecord): string[] {
  const location = world.locations.get(creature.locationId);
  const regions = Object.values(location?.definition.map.regions ?? {});
  return regionIdsOf(world, creature).map(
    (id) => regions.find((region) => region.id === id)?.name ?? id,
  );
}

export function usesSceneGuidance(
  world: SessionWorld,
  profile: GameMasterProfile,
  actor: CreatureRecord | undefined,
): boolean {
  return (
    profile.id === 'aldric' &&
    !!actor &&
    !!world.content.creatures.get(actor.templateId)?.character?.background
  );
}

export function actorSummary(
  world: SessionWorld,
  creature: CreatureRecord,
): Omit<ActorSummary, 'keysTo' | 'carrying'> {
  const template = world.content.creatures.get(creature.templateId);
  const stats: CreatureStatistics = template
    ? creatureStatistics(template, world.content)
    : { proficiencyBonus: DEFAULT_PROFICIENCY_BONUS };
  return {
    id: creature.entityId,
    // The actor plays in the party, which is never disguised.
    name: trueName(world, creature),
    description: template?.description ?? '',
    abilities: abilitySummary(stats),
    proficiencyBonus: stats.proficiencyBonus,
    skills: skillTotals(stats),
    // From the shared derivation: a character built from origins has sourced proficiencies (C3a).
    proficientSkills: stats.skillProficiencies ?? [],
    proficientTools: stats.toolProficiencies ?? [],
    effects: creature.effects,
    regionNames: regionNames(world, creature),
  };
}

/** Everything the actor's party and the actor know, as the journal shows it. */
export function knownThings(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
): KnownThing[] {
  const things: KnownThing[] = [];
  const holders = [
    { key: 'party' as const, knownBy: 'party' as const },
    { key: `character:${actorId}` as const, knownBy: 'actor' as const },
  ];
  const holderKeys = holders.map((holder) => holder.key);
  for (const { key, knownBy } of holders) {
    const knowledge = knowledgeOf(state, key);
    for (const secretId of knowledge.discoveredSecrets) {
      const secret = world.adventure.secrets.find((candidate) => candidate.id === secretId);
      if (secret) {
        things.push({
          kind: 'discovery',
          title: secret.name,
          text: secret.clue,
          subjectIds: [secret.id],
          knownBy,
        });
      }
    }
    for (const fact of knowledge.facts) {
      things.push({
        kind: 'fact',
        title: fact.category,
        text: fact.text,
        subjectIds: fact.subjectIds,
        knownBy,
      });
    }
    for (const told of knowledge.told) {
      const npc = state.creatures[told.npcId];
      things.push({
        kind: 'told',
        title: `${npc ? creatureName(world, state, npc, holderKeys) : told.npcId} on ${told.topic}`,
        text: told.text,
        subjectIds: [told.npcId],
        knownBy,
      });
    }
  }
  return things;
}

/**
 * A creature's possessions as the party can know them, for any context (recipient-safe): what it
 * visibly carries and what it was seen to hand over (ADR 0024, R4).
 */
export function possessionFields(
  world: SessionWorld,
  state: SessionState,
  creatureId: string,
): {
  carrying?: string[];
  handedOver?: { item: string; lookedLike?: string; heldBy: string[] }[];
} {
  const { carrying, handedOver } = visiblePossessions(world, state, creatureId);
  const nameOf = (id: string) => {
    const holder = state.creatures[id];
    return holder ? creatureName(world, state, holder) : id;
  };
  return {
    ...(carrying.length > 0 ? { carrying: carrying.map((entry) => entry.label) } : {}),
    ...(handedOver.length > 0
      ? {
          handedOver: handedOver.map((entry) => ({
            item: entry.label,
            // How it looked on them at the start: that whole thing is gone, not just part of it.
            ...(entry.looks !== undefined ? { lookedLike: entry.looks } : {}),
            heldBy: entry.heldBy.map(nameOf),
          })),
        }
      : {}),
  };
}

/** An NPC's authored knowledge as the GM sees it (ADR 0024, R4). */
export function npcMind(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  npcId: string,
  npc: Npc,
): NpcMind {
  const tellings = (topic: string) =>
    ['party', `character:${actorId}`].flatMap((key) =>
      knowledgeOf(state, key as 'party')
        .told.filter((entry) => entry.npcId === npcId && entry.topic === topic)
        .map((entry) => ({ key, private: entry.private === true })),
    );
  const heard = (topic: string) => tellings(topic).length > 0;
  // Told only to the actor, in private: the table never heard it (ADR 0027).
  const inPrivate = (topic: string) => {
    const told = tellings(topic);
    return told.length > 0 && told.every((telling) => telling.private)
      ? { heardInPrivate: true as const }
      : {};
  };
  const clue = (secretId: string | undefined) =>
    world.adventure.secrets.find((secret) => secret.id === secretId)?.clue;
  // Authored disclosure fields (task #74), only where the adventure sets them, so a topic without
  // them reads exactly as before.
  const disclosure = (entry: TopicDisclosure) => ({
    ...(entry.about !== undefined ? { about: entry.about } : {}),
    ...(entry.shareWhen !== undefined || entry.guarded !== undefined
      ? { disclosure: topicDisclosure(world, state, entry) }
      : {}),
  });
  return {
    topics: [
      ...npcKnows(npc).map((entry) => ({
        topic: entry.topic,
        says: entry.text ?? clue(entry.secretId) ?? entry.topic,
        truth: 'fact' as const,
        ...(entry.secretId !== undefined ? { secretId: entry.secretId } : {}),
        heard: heard(entry.topic),
        ...inPrivate(entry.topic),
        ...disclosure(entry),
      })),
      ...npc.believes.map((entry) => ({
        topic: entry.topic,
        says: entry.text,
        truth: entry.sincere ? ('belief' as const) : ('lie' as const),
        heard: heard(entry.topic),
        ...inPrivate(entry.topic),
        ...disclosure(entry),
      })),
    ],
    doesNotKnow: npc.doesNotKnow,
    goals: npc.goals,
    ...(npc.limits !== undefined ? { limits: npc.limits } : {}),
    ...(npc.movedBy !== undefined ? { movedBy: npc.movedBy } : {}),
    voice: npc.voice,
  };
}

function knowsSecret(state: SessionState, actorId: string, secretId: string): boolean {
  return (
    knowledgeOf(state, 'party').discoveredSecrets.includes(secretId) ||
    knowledgeOf(state, `character:${actorId}`).discoveredSecrets.includes(secretId)
  );
}

/** How a ruling context is built (ADR 0024 §3, R4b): server configuration, never content. */
export interface ContextOptions {
  readonly richness: ContextRichness;
  /** The estimated tokens the per-turn part may take before descriptive fields are trimmed. */
  readonly budgetTokens: number;
}

export const DEFAULT_CONTEXT_OPTIONS: ContextOptions = { richness: 'full', budgetTokens: 3000 };

/**
 * Whether the player's words name something: its name or one of its aliases, as whole words.
 * Deterministic; it widens what is sent (an action about something discovered elsewhere keeps it
 * in view) and never decides a ruling.
 */
function namedIn(text: string, names: readonly string[]): boolean {
  const words = ` ${text.toLowerCase().replace(/[^a-z0-9']+/g, ' ')} `;
  return names.some((name) => {
    const wanted = name
      .toLowerCase()
      .replace(/[^a-z0-9']+/g, ' ')
      .trim();
    return wanted.length > 0 && words.includes(` ${wanted} `);
  });
}

interface Retrieved {
  readonly context: Omit<AdjudicationContext, 'stage' | 'attempt' | 'path'>;
  readonly basis: Basis;
  /** Size, budget and what was trimmed (ADR 0024, R4b): for metrics and diagnostics. */
  readonly report: ContextReport;
}

/**
 * Builds the adjudication context for a record and the basis: the revisions of every entity and
 * region presence it read (ADR 0016 section 5).
 */
export function retrieveContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  options: ContextOptions = DEFAULT_CONTEXT_OPTIONS,
): Retrieved {
  const actor = state.creatures[record.actorId];
  if (!actor) throw new Error(`Unknown actor ${record.actorId}`);
  const profile = requireProfile(world, state);
  const settings = effectiveSettings(world, state);
  const actorCells = creatureFootprint(world, actor);
  const actorRegions = new Set(regionIdsOf(world, actor));

  const entities: Record<string, number> = {};
  const presence: Record<string, number> = {};
  const readPresence = (creature: CreatureRecord): void => {
    for (const regionId of regionIdsOf(world, creature)) {
      const key = presenceKey(creature.locationId, regionId);
      presence[key] = state.presence[key] ?? 0;
    }
  };
  entities[actor.entityId] = actor.rev;
  readPresence(actor);

  const sameRoom = (ids: readonly string[]): boolean => ids.some((id) => actorRegions.has(id));
  const words = [record.text, record.clarification?.answer ?? ''].join(' ');
  // Room-scoped (ADR 0024 §3, R4b): the actor's room, who the action names or involves, and who
  // can hear it. A creature seen earlier but far away and out of earshot is not part of this turn.
  const inScene = (creature: CreatureRecord): boolean =>
    creature.locationId === actor.locationId &&
    (creature.entityId === actor.entityId ||
      record.targetIds.includes(creature.entityId) ||
      record.participants.some((p) => p.characterId === creature.entityId) ||
      regionIdsOf(world, creature).some((id) => actorRegions.has(id)) ||
      (isCreatureVisibleToParty(world, state, creature) &&
        (!hearingProblem(world, state, actor.entityId, creature.entityId) ||
          namedIn(words, [creatureName(world, state, creature), trueName(world, creature)]))));

  const placements = new Map(world.adventure.placements.map((p) => [p.entityId, p]));
  const creatures: SceneCreature[] = [];
  for (const creature of Object.values(state.creatures)) {
    if (creature.entityId === actor.entityId || !inScene(creature)) continue;
    entities[creature.entityId] = creature.rev;
    readPresence(creature);
    const placement = placements.get(creature.entityId);
    const carriesKeyTo = world.adventure.objects
      .filter((object) => keyHoldersOf(world, state, object.id).includes(creature.entityId))
      .map((object) => object.id);
    // What the party takes it for, and the truth for the GM alone while the disguise holds
    // (ADR 0024, R5).
    const disguise = disguiseHolds(world, state, creature.entityId)
      ? disguiseOf(world, creature.entityId)
      : undefined;
    creatures.push({
      id: creature.entityId,
      name: creatureName(world, state, creature),
      kind: creature.faction === 'party' ? 'party' : 'npc',
      description: shownDescription(world, state, creature),
      ...(options.richness === 'full' && !disguise && placement?.npc?.speechStyle
        ? { speechStyle: placement.npc.speechStyle }
        : {}),
      ...(disguise
        ? {
            disguise: {
              trueName: trueName(world, creature),
              trueDescription: trueDescription(world, creature),
              revealedBy: disguise.revealedBy,
              ...(knowsSecret(state, actor.entityId, disguise.revealedBy)
                ? { actorKnows: true as const }
                : {}),
            },
          }
        : {}),
      ...(creature.attitude ? { attitude: creature.attitude } : {}),
      effects: creature.effects,
      distanceFeet: distanceFeet(actorCells, creatureFootprint(world, creature)),
      regionNames: regionNames(world, creature),
      inRoom: sameRoom(regionIdsOf(world, creature)),
      withinReach: !handoverProblem(world, state, actor.entityId, creature.entityId),
      canHear: !hearingProblem(world, state, actor.entityId, creature.entityId),
      ...(placement?.npc
        ? {
            gmNotes: placement.npc.gmNotes,
            knows: npcKnows(placement.npc).flatMap((entry) =>
              entry.secretId === undefined ? [] : [entry.secretId],
            ),
            mind: npcMind(world, state, actor.entityId, creature.entityId, placement.npc),
          }
        : {}),
      ...(carriesKeyTo.length > 0 ? { carriesKeyTo } : {}),
      ...possessionFields(world, state, creature.entityId),
      ...(creature.escortedBy !== undefined ? { following: creature.escortedBy } : {}),
      ...(creature.faction !== 'party' &&
      creature.escortedBy === undefined &&
      needsInvitation(world, state, creature.entityId)
        ? { wouldGo: false }
        : placement?.escort && creature.faction !== 'party' && creature.escortedBy === undefined
          ? { wouldGo: escortLapse(world, state, creature) === undefined }
          : {}),
      memory: creature.memory,
    });
  }

  const sceneActions = usesSceneGuidance(world, profile, actor);
  const objects: SceneObject[] = [];
  for (const object of adventureAt(world, actor.locationId).objects) {
    const objectState = state.objects[object.id];
    if (!objectState) continue;
    const carried = objectState.carriedBy !== null;
    const where = objectCellsNow(world, state, object);
    if (where.locationId !== actor.locationId) continue;
    const seen =
      record.targetIds.includes(object.id) ||
      (carried
        ? objectState.carriedBy === actor.entityId ||
          inScene(state.creatures[objectState.carriedBy!]!)
        : isObjectVisibleToParty(world, state, object));
    // What a key held by the creature the action addresses opens is part of any request to
    // that creature, wherever the lock is: whether it can be reached, by whom, and what else
    // could be done (post-R4b live regression). An unseen one is marked, and kept out of
    // anything narration-safe. Actions addressed to no key holder keep the room scope.
    const keyedHere =
      !carried &&
      keyHoldersOf(world, state, object.id).some(
        (id) =>
          id !== actor.entityId &&
          record.targetIds.includes(id) &&
          creatures.some((creature) => creature.id === id),
      ) &&
      !objectConcealed(world, state, object);
    if (!seen && !keyedHere) continue;
    const regions = objectRegionIds(world, object);
    const reachable = !objectReachProblem(
      world,
      state,
      actor.entityId,
      object,
      object.mechanism?.at !== undefined,
    );
    // Room-scoped: in the actor's room (doors on its edges included), carried, within reach (a
    // control here for a door elsewhere), or named by the action, wherever the party found it.
    const relevant =
      carried ||
      record.targetIds.includes(object.id) ||
      sameRoom(regions) ||
      reachable ||
      keyedHere ||
      namedIn(words, [object.name, ...object.aliases]);
    if (!relevant) continue;
    // Who here could act on it for the actor now (a helper, ADR 0023): NPCs do not walk with the
    // party yet, so one out of reach can only say so, or offer another way.
    const reachableBy = creatures
      .filter(
        (creature) =>
          creature.kind === 'npc' &&
          !objectReachProblem(
            world,
            state,
            creature.id,
            object,
            object.mechanism?.at !== undefined,
          ),
      )
      .map((creature) => creature.id);
    entities[object.id] = objectState.rev;
    const looksLike = object.stateDescriptions[objectState.state];
    objects.push({
      id: object.id,
      name: object.name,
      kind: object.place.kind,
      ...(sceneActions && object.use ? { use: object.use } : {}),
      description: object.description,
      state: objectState.state,
      ...(looksLike ? { looksLike } : {}),
      distanceFeet: distanceFeet(actorCells, where.cells),
      regionNames: regions.map((id) => regionName(world, object.locationId, id)),
      inRoom: carried ? true : sameRoom(regions),
      withinReach: reachable,
      ...(reachableBy.length > 0 ? { reachableBy } : {}),
      ...(seen ? {} : { unseen: true as const }),
      ...(object.aliases.length > 0 ? { aliases: object.aliases } : {}),
      ...(object.fixed ? { fixed: true as const } : {}),
      ...(object.portable ? { portable: true as const } : {}),
      ...(carried ? { carriedBy: objectState.carriedBy! } : {}),
      ...(!carried && object.inside !== undefined ? { inside: object.inside } : {}),
      ...(object.mechanism
        ? { mechanism: { name: object.mechanism.name, opensTo: object.mechanism.opensTo } }
        : {}),
      ...(object.gmNotes ? { gmNotes: object.gmNotes } : {}),
      ...(keyHoldersOf(world, state, object.id).length > 0
        ? { keyHolders: keyHoldersOf(world, state, object.id) }
        : {}),
    });
  }

  const presentNpcs = creatures.filter((creature) => creature.kind === 'npc');
  const secrets: SceneSecret[] = [];
  for (const secret of adventureAt(world, actor.locationId).secrets) {
    // Lore found on an object goes where the object goes (R8 engine fixes).
    if (secret.foundOn === undefined && secret.locationId !== actor.locationId) continue;
    if (knowsSecret(state, actor.entityId, secret.id)) continue;
    // Findable by looking only with access as it is now: never through a shut container.
    const searchableHere = lookingProblem(world, state, actor.entityId, secret) === undefined;
    const toldBy = presentNpcs
      .filter((npc) => npc.knows?.includes(secret.id) && !npc.effects.includes('knocked-out'))
      .map((npc) => npc.id);
    if (!searchableHere && toldBy.length === 0) continue;
    secrets.push({
      id: secret.id,
      name: secret.name,
      kind: secret.kind,
      clue: secret.clue,
      gmNotes: secret.gmNotes,
      searchableHere,
      toldBy,
      ...(searchableHere && secret.revealedByInspecting.length > 0
        ? { revealedByInspecting: secret.revealedByInspecting }
        : {}),
    });
  }

  const interactions: SceneInteraction[] = availableInteractions(
    world,
    state,
    actor.entityId,
    record.targetIds,
  ).map((interaction) => {
    const { on, resolution } = interaction;
    const check = resolution === 'no-roll' ? undefined : resolution.check;
    const grants = interaction.success.flatMap((effect) =>
      effect.category === 'set-state' &&
      world.adventure.state.some(
        (v) => v.id === effect.id && v.authoredValues?.includes(effect.value),
      )
        ? [{ id: effect.id, value: effect.value }]
        : [],
    );
    return {
      id: interaction.id,
      purpose: interaction.purpose,
      ...(grants.length ? { grants } : {}),
      label: interaction.label,
      words: interaction.words,
      on: 'object' in on ? on.object : 'npc' in on ? on.npc : 'room',
      resolution: check
        ? {
            ability: check.ability,
            ...(check.skill ? { skill: check.skill } : {}),
            ...(check.tool ? { tool: check.tool } : {}),
            dc: authoredDc(world, state, interaction)!,
          }
        : 'no-roll',
      done: interactionSucceeded(state, interaction.id),
    };
  });

  const adventure = world.adventure;
  const location = world.locations.get(actor.locationId);
  const template = world.content.creatures.get(actor.templateId);
  const supplies =
    template && /\b(oil|tinderbox|match|ignite|fire)\b/i.test(record.text)
      ? (startingCarriedEntries(template, world.content.items) ?? [])
          .filter((e) => e.quantity > 0 && (e.itemId === 'oil' || e.itemId === 'tinderbox'))
          .map((e) => e.itemId!)
      : undefined;
  const context: Retrieved['context'] = {
    ...(sceneActions && !record.check && !state.encounter && record.intentType !== 'talk'
      ? { sheet: characterReference(world, state, actor) }
      : {}),
    adjudicationId: record.id,
    gm: personaOf(profile),
    ...(sceneActions ? { sceneActions: true as const } : {}),
    settings,
    allowedCategories: profile.allowedRulingCategories,
    maxAttitudeSteps: maxAttitudeSteps(settings.rulesLeniency),
    adventure: {
      title: world.adventure.title,
      primer: adventurePrimer(world.adventure),
      objectives: world.objectives.map((objective) => ({
        id: objective.id,
        text: objective.text,
        visibility: objective.visibility,
        optional: objective.optional,
        completeWhen: objective.completeWhen,
      })),
      state: adventure.state.map((variable) => ({
        id: variable.id,
        label: variable.label,
        values: variable.values,
        visibility: variable.visibility,
        setBy: variable.setBy,
        ...(variable.authoredValues ? { authoredValues: variable.authoredValues } : {}),
        ...(variable.transitions ? { transitions: variable.transitions } : {}),
      })),
      endings: adventure.endings.map((ending) => ({ id: ending.id, when: ending.when })),
      progress: {
        objectivesCompleted: [...state.objectivesCompleted],
        state: Object.fromEntries(
          adventure.state.map((variable) => [variable.id, stateValue(world, state, variable.id)!]),
        ),
        endingId: state.endingId,
      },
    },
    actor: {
      ...actorSummary(world, actor),
      ...(supplies ? { startingSupplies: supplies } : {}),
      keysTo: world.adventure.objects
        .filter((object) => keyHoldersOf(world, state, object.id).includes(actor.entityId))
        .map((object) => object.id),
      carrying: world.adventure.objects
        .filter((object) => state.objects[object.id]?.carriedBy === actor.entityId)
        .map((object) => object.id),
    },
    intent: {
      type: record.intentType,
      text: record.text,
      targetIds: record.targetIds,
      ...(record.clarification ? { clarification: record.clarification } : {}),
    },
    participants: record.participants.map((participant) => {
      const creature = state.creatures[participant.characterId];
      return {
        characterId: participant.characterId,
        name: creature ? creatureName(world, state, creature) : participant.characterId,
        kind: participant.kind,
        text: participant.text,
      };
    }),
    scene: {
      locationId: actor.locationId,
      locationName: location?.definition.name ?? actor.locationId,
      room: gmRoom(world, state, actor.entityId),
      ...combatScene(world, state, record),
      creatures,
      objects,
      secrets,
      interactions,
    },
    known: knownThings(world, state, actor.entityId),
    ...conversationMemory(state, record),
    ...playerAddress(state, record),
    recent: recentConversation(world, state, record.id),
  };
  // Every declared value is in the context, so every one is in the basis (ADR 0024; R4 scopes it).
  const stateBasis = Object.fromEntries(
    adventure.state.map((variable) => [variable.id, state.adventureState[variable.id]?.rev ?? 0]),
  );
  const shaped = options.richness === 'lean' ? leanContext(context) : context;
  const fitted = fitToBudget(shaped, options.budgetTokens, options.richness);
  return {
    context: fitted.context,
    report: fitted.report,
    basis: {
      entities,
      presence,
      ...(adventure.state.length > 0 ? { state: stateBasis } : {}),
    },
  };
}

/** The actor's room with the author's server-only notes and search finds (adjudication). */
function gmRoom(world: SessionWorld, state: SessionState, actorId: string): SceneRoom | null {
  const room = sceneRoom(world, state, actorId);
  const actor = state.creatures[actorId];
  if (!room || !actor) return room;
  const authored = roomOf(world, actor.locationId, room.id);
  return {
    ...room,
    ...(authored?.gmNotes !== undefined ? { gmNotes: authored.gmNotes } : {}),
    ...(authored?.searchFinds !== undefined ? { searchFinds: authored.searchFinds } : {}),
  };
}

/** The actor's room as the party sees it now (narration-safe). */
export function sceneRoom(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
): SceneRoom | null {
  const actor = state.creatures[actorId];
  const regionId = primaryRegionOf(world, state, actorId);
  if (!actor || !regionId) return null;
  const description = describeRoom(
    world,
    state,
    actor.locationId,
    regionId,
    'requested',
    undefined,
    observerOf(world, state, actorId),
  );
  return {
    id: regionId,
    name: regionName(world, actor.locationId, regionId),
    description:
      description?.text ??
      roomOf(world, actor.locationId, regionId)?.description ??
      regionName(world, actor.locationId, regionId),
  };
}

export function adjudicationContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  attempt: number,
  path: ExecutionPath,
  options: ContextOptions = DEFAULT_CONTEXT_OPTIONS,
): { context: AdjudicationContext; basis: Basis; report: ContextReport } {
  const { context, basis, report } = retrieveContext(world, state, record, options);
  return { context: { ...context, stage: 'adjudication', attempt, path }, basis, report };
}

export function interpretationContext(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  attempt: number,
  path: ExecutionPath,
  options: ContextOptions = DEFAULT_CONTEXT_OPTIONS,
): { context: InterpretationContext; basis: Basis; report: ContextReport } {
  if (!record.check || !record.roll) throw new Error('Nothing to interpret yet.');
  const { context, basis, report } = retrieveContext(world, state, record, options);
  return {
    report,
    context: {
      ...context,
      stage: 'interpretation',
      attempt,
      path,
      check: record.check,
      roll: {
        total: record.roll.total,
        success: record.roll.success,
        margin: record.roll.total - record.check.dc,
        kept: record.roll.kept,
        method: record.roll.method,
        initiatedBy: record.roll.initiatedBy,
        ...(record.shownDc !== null ? { shownDc: record.shownDc } : {}),
      },
    },
    basis,
  };
}

/**
 * Whether the adventure's declarations in a ruling context hold nothing the players may not know,
 * so a narration written from that context may be shown (path D, docs/AI_GM_SPEC.md; ADR 0024).
 * Conservative: any GM-only state or objective, any ending (its conditions are undisclosed until
 * one is reached, and the others never are), or a party objective whose condition names something
 * the party has not found (an undiscovered secret, an object it has never seen or a concealed one,
 * an unseen region or creature, a holder other than the party) makes it unsafe, and the narration is then written
 * separately from a narration-safe context.
 */
export function adventureNarrationSafe(world: SessionWorld, state: SessionState): boolean {
  const adventure = world.adventure;
  // The primer's premise, module rules and off-map policy are GM information (R4b review).
  if (!primerIsPublic(adventure)) return false;
  if (adventure.state.some((variable) => variable.visibility !== 'party')) return false;
  if (world.objectives.some((objective) => objective.visibility !== 'party')) return false;
  if (adventure.endings.length > 0) return false;
  const party = knowledgeOf(state, 'party');
  // The version 1 `objective` names its object to the players by construction (its text is the
  // quest), so that object is public knowledge; every other object counts as found only once the
  // party has seen where it is, or sees or holds it now, as projections show it.
  const disclosed = adventure.objective?.completeWhen.objectId;
  const objectKnown = (objectId: string): boolean => {
    const object = adventure.objects.find((candidate) => candidate.id === objectId);
    if (!object) return false;
    if (objectConcealed(world, state, object)) return false;
    if (objectId === disclosed || isObjectVisibleToParty(world, state, object)) return true;
    const carrier = state.objects[objectId]?.carriedBy;
    return carrier !== null && carrier !== undefined && creatureSeen(carrier);
  };
  function creatureSeen(id: string): boolean {
    const creature = state.creatures[id];
    return (
      creature !== undefined &&
      (creature.faction === 'party' || isCreatureVisibleToParty(world, state, creature))
    );
  }
  return world.objectives.every((objective) =>
    conditionLeaves(objective.completeWhen).every((leaf) => {
      if ('state-is' in leaf || 'objective-done' in leaf) return true; // party-only, checked above
      if ('object-state' in leaf) return objectKnown(leaf['object-state'][0]);
      if ('holds-item' in leaf) {
        const { holder, item } = leaf['holds-item'];
        return holder === 'party' && objectKnown(item.objectId);
      }
      if ('knows-secret' in leaf) return party.discoveredSecrets.includes(leaf['knows-secret']);
      if ('attitude-at-least' in leaf) return creatureSeen(leaf['attitude-at-least'][0]);
      if ('present-in-region' in leaf) {
        const { who, locationId, regionId } = leaf['present-in-region'];
        return (
          (who === 'party' || creatureSeen(who)) &&
          (party.revealedRegions[locationId] ?? []).includes(regionId)
        );
      }
      return false;
    }),
  );
}

/**
 * The adventure part of a context made narration-safe (path C, ADR 0024): party objectives, with
 * their conditions only where every part is already in view, party state by name only, no possible
 * values and no endings; progress limited to what the party can see. Interpretation chooses within the committed bounds, which carry the
 * values it may set, so it needs nothing more.
 */
export function narrationSafeAdventure(
  adventure: AdjudicationContext['adventure'],
  scene: { readonly objects: readonly { readonly id: string }[] },
): AdjudicationContext['adventure'] {
  const objectives = adventure.objectives.filter((objective) => objective.visibility === 'party');
  const state = adventure.state.filter((variable) => variable.visibility === 'party');
  const objectiveIds = new Set(objectives.map((objective) => objective.id));
  const stateIds = new Set(state.map((variable) => variable.id));
  const seen = new Set(scene.objects.map((object) => object.id));
  // A condition stays only if every part names what this context already shows: party state,
  // objects in the scene, party objectives. Anything else may be undiscovered.
  const visible = (condition: Condition): boolean =>
    conditionLeaves(condition).every(
      (leaf) =>
        ('state-is' in leaf && stateIds.has(leaf['state-is'][0])) ||
        ('object-state' in leaf && seen.has(leaf['object-state'][0])) ||
        ('objective-done' in leaf && objectiveIds.has(leaf['objective-done'])),
    );
  return {
    title: adventure.title,
    // Only the tone is player-safe; the premise, rules and off-map policy are the GM's.
    primer: {
      premise: '',
      rules: [],
      ...(adventure.primer.tone !== undefined ? { tone: adventure.primer.tone } : {}),
    },
    objectives: objectives.map((objective) => ({
      id: objective.id,
      text: objective.text,
      visibility: objective.visibility,
      optional: objective.optional,
      ...(objective.completeWhen && visible(objective.completeWhen)
        ? { completeWhen: objective.completeWhen }
        : {}),
    })),
    state: state.map((variable) => ({
      id: variable.id,
      label: variable.label,
      values: [],
      visibility: variable.visibility,
      setBy: variable.setBy,
    })),
    endings: [],
    progress: {
      objectivesCompleted: adventure.progress.objectivesCompleted.filter((id) =>
        objectiveIds.has(id),
      ),
      state: Object.fromEntries(
        Object.entries(adventure.progress.state).filter(([id]) => stateIds.has(id)),
      ),
      endingId: adventure.progress.endingId,
    },
  };
}

/**
 * Whether a committed check names GM-only declared state (bounds, outcomes or preconditions), or
 * an NPC's topic (ADR 0024, R4): its interpretation then needs what a narration-safe context
 * leaves out (the state, or what the topic says), so it cannot share a call with narration
 * (path C).
 */
/**
 * Whether a committed check is about the attitude of a creature whose disguise fools the party
 * (ADR 0024, R5): its bounds, outcomes or preconditions name that attitude, which a narration-safe
 * context leaves out. It is then interpreted alone and narrated separately (path C).
 */
export function checkNamesDisguisedAttitude(
  check: CheckSpec,
  scene: { readonly creatures: readonly Pick<SceneCreature, 'id' | 'disguise'>[] },
): boolean {
  const disguised = new Set(
    scene.creatures.filter((creature) => creature.disguise).map((creature) => creature.id),
  );
  if (disguised.size === 0) return false;
  return (
    check.permitted.some(
      (bound) => bound.category === 'npc-attitude' && disguised.has(bound.npcId),
    ) ||
    [...check.outcomes.success, ...check.outcomes.failure].some(
      (consequence) => consequence.category === 'npc-attitude' && disguised.has(consequence.npcId),
    ) ||
    check.preconditions.some(
      (precondition) =>
        precondition.kind === 'attitude-at-least' && disguised.has(precondition.npcId),
    )
  );
}

/**
 * Whether a check's own prose (its success or failure text) names what a disguised creature really
 * is while the party is still fooled (ADR 0024, R5). The text is the GM's, valid for ruling, but a
 * combined call would narrate from it: the check is then interpreted alone, and the narration
 * receives a neutral line instead.
 */
export function checkProseUnmasks(world: SessionWorld, state: SessionState, check: CheckSpec) {
  return [check.successText, check.failureText].some(
    (text) => proseUnmasks(world, state, text) !== undefined,
  );
}

export function checkNamesHiddenState(
  check: CheckSpec,
  adventure: AdjudicationContext['adventure'],
): boolean {
  if (
    check.permitted.some((bound) => bound.category === 'tell') ||
    [...check.outcomes.success, ...check.outcomes.failure].some(
      (consequence) => consequence.category === 'tell',
    )
  ) {
    return true;
  }
  const hidden = new Set(
    adventure.state.filter((variable) => variable.visibility !== 'party').map((v) => v.id),
  );
  if (hidden.size === 0) return false;
  return (
    check.permitted.some((bound) => bound.category === 'set-state' && hidden.has(bound.id)) ||
    [...check.outcomes.success, ...check.outcomes.failure].some(
      (consequence) => consequence.category === 'set-state' && hidden.has(consequence.id),
    ) ||
    check.preconditions.some(
      (precondition) => precondition.kind === 'state-is' && hidden.has(precondition.id),
    )
  );
}

// ---------------------------------------------------------------------------------------------
/** A ruling context before its stage is set. */
type RulingBase = Omit<AdjudicationContext, 'stage' | 'attempt' | 'path'>;

/**
 * Context richness and the turn budget (ADR 0024 §3, R4b).
 *
 * `contextRichness` changes only **descriptive** content sent to the model: the primer's tone,
 * room GM notes, NPC goals, limits, what moves them, voice, stated ignorance and the authored text
 * of their topics. Everything mechanical is identical in `full` and `lean`: ids, states, maps,
 * possessions and handovers, effects, attitudes, knowledge, interactions with their checks,
 * secrets and who can find or tell them. The session validates both the same way.
 *
 * The budget caps the per-turn part of a context (what is not cached with the persona). When the
 * turn is over budget, descriptive fields are dropped in a fixed order, farthest first, and each
 * omission is reported. Nothing mechanical is ever dropped: a turn that is still over budget is
 * sent as it is and reported as over. Sizes are the deterministic estimate (`estimateTokens`, about
 * four characters a token); real counts come back per call in the provider's usage, logged beside.
 */
export type ContextRichness = 'full' | 'lean';

export interface ContextOmission {
  /** Why it could go: the trimming tier. */
  readonly tier: 'distant-description' | 'npc-manner' | 'old-exchange' | 'near-description';
  /** The creature, object or exchange it belonged to (`recent:<index>` for an exchange). */
  readonly id: string;
  readonly field: string;
  /** Distance from the actor, or how many exchanges back. */
  readonly distance: number;
}

export interface ContextReport {
  readonly richness: ContextRichness;
  /** The estimate for the turn part as sent. */
  readonly estimatedTokens: number;
  /** The estimate before trimming. */
  readonly untrimmedTokens: number;
  /** The estimate for the cached part (persona, settings, primer and fixed adventure data). */
  readonly cachedTokens: number;
  readonly budgetTokens: number;
  /** untrimmed / budget: above 1 means trimming was needed. */
  readonly pressure: number;
  /** Still over budget once every descriptive field that may go has gone. */
  readonly overBudget: boolean;
  readonly omitted: readonly ContextOmission[];
}

/** The cached part of a ruling context: what the prompt puts beside the persona. */
export function cachedPart(context: RulingBase): unknown {
  const { progress: _progress, ...adventure } = context.adventure;
  return {
    gm: context.gm,
    settings: context.settings,
    allowedCategories: context.allowedCategories,
    maxAttitudeSteps: context.maxAttitudeSteps,
    adventure,
  };
}

/** The per-turn part of a ruling context: everything the cached part leaves out. */
export function turnPart(context: RulingBase): unknown {
  const {
    gm: _gm,
    settings: _settings,
    allowedCategories: _allowed,
    maxAttitudeSteps: _steps,
    adventure,
    ...turn
  } = context;
  return { ...turn, progress: adventure.progress };
}

/** The `lean` profile: the same context without the descriptive fields listed above. */
export function leanContext<T extends RulingBase>(context: T): T {
  const { tone: _tone, ...primer } = context.adventure.primer;
  const { gmNotes: _roomNotes, ...room } = context.scene.room ?? {
    id: '',
    name: '',
    description: '',
  };
  return {
    ...context,
    adventure: { ...context.adventure, primer },
    scene: {
      ...context.scene,
      room: context.scene.room ? room : null,
      creatures: context.scene.creatures.map(({ speechStyle: _style, ...creature }) =>
        creature.mind
          ? {
              ...creature,
              mind: {
                topics: creature.mind.topics.map(({ says: _says, ...topic }) => topic),
                doesNotKnow: [],
                goals: [],
                voice: [],
              },
            }
          : creature,
      ),
    },
  };
}

interface Candidate {
  readonly omission: ContextOmission;
  readonly apply: (context: RulingBase) => RulingBase;
}

const TIER_ORDER: readonly ContextOmission['tier'][] = [
  'distant-description',
  'npc-manner',
  'old-exchange',
  'near-description',
];

/** Exchanges always kept: the conversation the action continues. */
const RECENT_KEPT_UNDER_PRESSURE = 2;

function replaceCreature(
  context: RulingBase,
  id: string,
  change: (creature: SceneCreature) => SceneCreature,
): RulingBase {
  return {
    ...context,
    scene: {
      ...context.scene,
      creatures: context.scene.creatures.map((creature) =>
        creature.id === id ? change(creature) : creature,
      ),
    },
  };
}

function replaceObject(
  context: RulingBase,
  id: string,
  change: (object: SceneObject) => SceneObject,
): RulingBase {
  return {
    ...context,
    scene: {
      ...context.scene,
      objects: context.scene.objects.map((object) => (object.id === id ? change(object) : object)),
    },
  };
}

/** What may go, in the order it goes: by tier, then farthest (or oldest) first, then by id. */
function candidates(context: RulingBase): Candidate[] {
  const targets = new Set(context.intent.targetIds);
  const list: Candidate[] = [];
  const describe = (kind: 'creature' | 'object', entry: SceneCreature | SceneObject): void => {
    if (targets.has(entry.id)) return;
    const tier = entry.inRoom ? 'near-description' : 'distant-description';
    if (entry.description) {
      list.push({
        omission: { tier, id: entry.id, field: 'description', distance: entry.distanceFeet },
        apply: (c) =>
          kind === 'creature'
            ? replaceCreature(c, entry.id, (creature) => ({ ...creature, description: '' }))
            : replaceObject(c, entry.id, (object) => ({ ...object, description: '' })),
      });
    }
  };
  for (const creature of context.scene.creatures) {
    describe('creature', creature);
    const mind = creature.mind;
    if (!mind || targets.has(creature.id)) continue;
    if (mind.goals.length > 0 || mind.voice.length > 0 || mind.limits || mind.movedBy) {
      list.push({
        omission: {
          tier: 'npc-manner',
          id: creature.id,
          field: 'mind.goals, voice, limits, movedBy',
          distance: creature.distanceFeet,
        },
        apply: (c) =>
          replaceCreature(c, creature.id, (current) => {
            const { limits: _limits, movedBy: _moved, ...rest } = current.mind!;
            return { ...current, mind: { ...rest, goals: [], voice: [] } };
          }),
      });
    }
  }
  for (const object of context.scene.objects) describe('object', object);
  const recent = context.recent;
  for (let index = 0; index < recent.length - RECENT_KEPT_UNDER_PRESSURE; index += 1) {
    list.push({
      omission: {
        tier: 'old-exchange',
        id: `recent:${index}`,
        field: 'recent',
        distance: recent.length - index,
      },
      apply: (c) => ({
        ...c,
        recent: c.recent.map((exchange, at) =>
          at === index ? { ...exchange, said: '', heard: '' } : exchange,
        ),
      }),
    });
  }
  return list.sort(
    (a, b) =>
      TIER_ORDER.indexOf(a.omission.tier) - TIER_ORDER.indexOf(b.omission.tier) ||
      b.omission.distance - a.omission.distance ||
      a.omission.id.localeCompare(b.omission.id),
  );
}

/** Drops descriptive fields until the turn fits the budget, and reports what went. */
export function fitToBudget<T extends RulingBase>(
  context: T,
  budgetTokens: number,
  richness: ContextRichness,
): { readonly context: T; readonly report: ContextReport } {
  const untrimmedTokens = estimateTokens(turnPart(context));
  let current: RulingBase = context;
  let tokens = untrimmedTokens;
  const omitted: ContextOmission[] = [];
  if (tokens > budgetTokens) {
    for (const candidate of candidates(context)) {
      current = candidate.apply(current);
      omitted.push(candidate.omission);
      tokens = estimateTokens(turnPart(current));
      if (tokens <= budgetTokens) break;
    }
    // Emptied exchanges carry nothing: drop them rather than send blanks.
    current = { ...current, recent: current.recent.filter((e) => e.said || e.heard) };
    tokens = estimateTokens(turnPart(current));
  }
  return {
    context: current as T,
    report: {
      richness,
      estimatedTokens: tokens,
      untrimmedTokens,
      cachedTokens: estimateTokens(cachedPart(context)),
      budgetTokens,
      pressure: Math.round((untrimmedTokens / budgetTokens) * 100) / 100,
      overBudget: tokens > budgetTokens,
      omitted,
    },
  };
}

/** A short summary for metrics. */
export function reportSummary(report: ContextReport): {
  readonly richness: ContextRichness;
  readonly estimatedTokens: number;
  readonly budgetTokens: number;
  readonly pressure: number;
  readonly omitted: number;
  readonly overBudget: boolean;
} {
  return {
    richness: report.richness,
    estimatedTokens: report.estimatedTokens,
    budgetTokens: report.budgetTokens,
    pressure: report.pressure,
    omitted: report.omitted.length,
    overBudget: report.overBudget,
  };
}

export type ContextSummary = ReturnType<typeof reportSummary>;
