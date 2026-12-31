import { addressedListeners, splitRoomRequest, roomRequestDetails } from '@btb/core';
import {
  ATTITUDES,
  attitudeRank,
  consequenceWithinBound,
  objectBlocksPassage,
  DIFFICULTY_DC_SHIFT,
  ENGINE_CATEGORIES,
  SKILL_ABILITIES,
  skillName,
  type Attitude,
  type CheckSpecInput,
  type Consequence,
  type ConsequenceBound,
  type ConsequenceInput,
  type AdventureItemRef as ItemRef,
  type ActionPurpose,
  type RulingCategory,
  type Skill,
} from '@btb/rules';
import type {
  AdjudicationContext,
  InterpretationContext,
  SceneCreature,
  SceneInteraction,
  SceneObject,
  SceneSecret,
} from '../context';
import type { AdjudicationDecisionInput as AdjudicationDecision } from '../decisions';
import {
  affirmativeAction,
  plainRequest,
  NEGATION,
  actsOnSubject,
  phraseNames,
  plainlyTakes,
  type AffirmativeAction,
} from '../affirmative';
import { isQuestion } from '../local-rulings';
import { aboutTopic, namedTopic } from './topics';
import { fill, pick, voiceFor, type Voice } from './voices';

/**
 * The mock GM's judgement: a small rule book that reads the same adjudication context a model
 * would, picks a check, commits its stakes and bounds, and interprets the result in the style of
 * the selected GM. It reads DCs authored in GM notes ("DC 15 ... Sleight of Hand") where they
 * exist, and the SRD 5.2.1 typical DCs (10 easy, 15 medium, 20 hard) otherwise.
 *
 * It is deliberately simple: good enough to play the playtest scenario and exercise every engine
 * path with no API key. It is not the creative GM; that is the language model.
 */

const DC = { easy: 10, medium: 15, hard: 20 } as const;

type Words = readonly string[];
const W = {
  violence: [
    'attack',
    'stab',
    'hit',
    'punch',
    'kill',
    'strike',
    'slash',
    'fight',
    'shoot',
    'kick the',
    'smash the skeleton',
    'behead',
  ],
  force: ['force', 'break', 'smash', 'kick', 'shoulder', 'bash', 'pry', 'ram', 'batter'],
  pick: ['pick', 'lockpick', 'jimmy', 'tinker', 'tumbler', 'wire', 'pin'],
  open: ['open', 'unlock', 'use the key', 'use key', 'try the key', 'lift the lid'],
  close: ['close', 'shut', 'lock it', 'lock the'],
  steal: ['steal', 'pickpocket', 'lift the key', 'snatch', 'swipe', 'take the key', 'grab the key'],
  take: ['take', 'grab', 'pick up', 'pick it up', 'pocket', 'carry', 'collect', 'claim'],
  bribe: ['bribe', 'coin', 'silver', 'gold', 'pay', 'purse', 'money'],
  leverage: ['marrow', 'robber', 'paid', 'ashamed', 'debt'],
  respect: [
    'saint',
    'varra',
    'pray',
    'honor',
    'honour',
    'respect',
    'bow',
    'village',
    'please',
    'kneel',
    'bless',
    'oath',
  ],
  search: [
    'search',
    'look for',
    'examine',
    'inspect',
    'investigate',
    'study',
    'check the wall',
    'feel along',
    'tap',
    'hidden',
    'secret',
  ],
  perceive: ['listen', 'spot', 'notice', 'watch', 'peer', 'look around'],
  distract: ['distract', 'sing', 'dance', 'juggle', 'perform', 'throw a', 'toss', 'noise', 'decoy'],
  scare: ['scare', 'frighten', 'terrify', 'spook'],
  sneak: ['sneak', 'hide', 'creep', 'tiptoe', 'quietly', 'stealth'],
  athletic: ['climb', 'jump', 'lift', 'push', 'shove', 'drag', 'swim', 'haul'],
  // Not 'vault': here it is far more often a room than a leap.
  acrobatic: ['balance', 'tumble', 'flip', 'somersault', 'cartwheel', 'dodge'],
  lore: ['recall', 'remember', 'history', 'legend', 'lore'],
  religion: ['pray', 'prayer', 'saint', 'bless', 'holy', 'rite', 'blessing'],
  medicine: ['heal', 'bandage', 'tend', 'medicine'],
  arcana: ['magic', 'arcane', 'rune', 'spell', 'ward'],
  talk: [
    'ask',
    'talk',
    'speak',
    'greet',
    'tell',
    'say',
    'chat',
    'convince',
    'persuade',
    'plead',
    'reason',
  ],
} as const;

function has(text: string, words: Words): boolean {
  return words.some((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}`, 'i').test(text);
  });
}

function lower(text: string): string {
  return text.toLowerCase();
}

/** Words too common to identify anything on their own. */
const GENERIC = new Set(['door', 'wall', 'room', 'stone', 'small', 'heavy', 'with', 'between']);

/** Words a player might use for an entity: its id and name words, and long description words. */
function nameWords(entity: { id: string; name: string; description: string }): string[] {
  const words = new Set<string>();
  for (const word of `${entity.id.replace(/-/g, ' ')} ${entity.name}`.toLowerCase().split(/\W+/)) {
    if (word.length >= 4 && !GENERIC.has(word)) words.add(word);
  }
  for (const word of entity.description.toLowerCase().split(/\W+/)) {
    if (word.length >= 7) words.add(word);
  }
  return [...words];
}

/** Mentioned by name, and close enough to be what the player means (within 30 feet). */
function mentioned<
  T extends { id: string; name: string; description: string; distanceFeet: number },
>(text: string, items: readonly T[]): T | undefined {
  return items.find((item) => item.distanceFeet <= 30 && has(text, nameWords(item)));
}

/** A DC written in GM notes next to the skill, such as "DC 15 to pick with Sleight of Hand". */
export function authoredDc(notes: string | undefined, skill: Skill): number | undefined {
  if (!notes) return undefined;
  const text = notes.toLowerCase();
  const at = text.indexOf(skillName(skill).toLowerCase());
  if (at < 0) return undefined;
  let best: { dc: number; distance: number } | undefined;
  for (const match of text.matchAll(/dc\s*(\d{1,2})/g)) {
    const distance = Math.abs(match.index - at);
    // Only a DC in the same sentence counts.
    const between = text.slice(Math.min(match.index, at), Math.max(match.index, at));
    if (between.includes('.') || between.includes(';')) continue;
    if (!best || distance < best.distance) best = { dc: Number(match[1]), distance };
  }
  return best?.dc;
}

function clampDc(dc: number): number {
  return Math.min(30, Math.max(5, Math.round(dc)));
}

interface Analysis {
  readonly text: string;
  readonly npc: SceneCreature | undefined;
  readonly object: SceneObject | undefined;
  readonly voice: Voice;
  readonly seed: string;
  readonly allowed: ReadonlySet<RulingCategory>;
  readonly actorId: string;
  readonly actorName: string;
}

function analyze(context: AdjudicationContext): Analysis {
  const clarification = context.intent.clarification?.answer ?? '';
  const text = lower(`${context.intent.text} ${clarification}`);
  const targets = new Set(context.intent.targetIds);
  const npcs = context.scene.creatures.filter((creature) => creature.kind === 'npc');
  const npc = npcs.find((c) => targets.has(c.id)) ?? mentioned(text, npcs);
  const object =
    context.scene.objects.find((o) => targets.has(o.id)) ?? mentioned(text, context.scene.objects);
  return {
    text,
    npc,
    object,
    voice: voiceFor(context.gm),
    seed: `${context.gm.id}:${context.adjudicationId}`,
    allowed: new Set(context.allowedCategories),
    actorId: context.actor.id,
    actorName: context.actor.name,
  };
}

function values(a: Analysis, extra: Record<string, string> = {}): Record<string, string> {
  return {
    actor: a.actorName,
    target: a.npc?.name ?? a.object?.name ?? 'it',
    npc: a.npc?.name ?? 'them',
    object: (a.object?.name ?? 'door').toLowerCase(),
    ...extra,
  };
}

function line(a: Analysis, bank: readonly string[], slot: string, extra?: Record<string, string>) {
  return fill(pick(bank, `${a.seed}:${slot}`), values(a, extra));
}

function shiftedAttitude(current: Attitude, steps: number): Attitude {
  const rank = Math.min(ATTITUDES.length - 1, Math.max(0, attitudeRank(current) + steps));
  return ATTITUDES[rank]!;
}

/** Keeps only consequences and bounds whose category this GM may use (custody is the engine's). */
function allowedOnly<T extends { category: string }>(a: Analysis, items: readonly T[]): T[] {
  return items.filter(
    (item) =>
      ENGINE_CATEGORIES.has(item.category) || a.allowed.has(item.category as RulingCategory),
  );
}

function dcFor(context: AdjudicationContext, base: number): number {
  return clampDc(base + DIFFICULTY_DC_SHIFT[context.settings.difficulty]);
}

/** Rule of cool: GMs who reward style lower the DC for a respectful or clever approach. */
function coolDiscount(context: AdjudicationContext, clever: boolean): number {
  if (!clever) return 0;
  const cool = context.gm.traits.ruleOfCool;
  return cool >= 90 ? 3 : cool >= 70 ? 2 : 0;
}

function revealDc(context: AdjudicationContext): boolean {
  return context.gm.traits.playerGuidance >= 70;
}

/** What a friendly NPC gives: the keys they carry and the secrets they could tell. */
/**
 * What a friendly NPC offers: one thing at a time (a key first, then a secret door they know), so
 * winning someone over helps without solving the whole adventure in one roll. Asking again later
 * gets the next.
 */
/**
 * Whether an NPC would give up a secret unasked (task #74): every topic of theirs that reveals it
 * is either without authored disclosure conditions or free now. A topic that takes a check, or is
 * withheld, is never a gift.
 */
function freelyTold(npc: SceneCreature, secretId: string): boolean {
  return (npc.mind?.topics ?? [])
    .filter((topic) => topic.secretId === secretId)
    .every((topic) => topic.disclosure === undefined || topic.disclosure === 'free');
}

function friendlyGifts(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
  handsOver = true,
): ConsequenceInput[] {
  const gifts: ConsequenceInput[] = [];
  // A key changes hands only within reach; handing it over unlocks nothing (ADR 0023).
  if (handsOver && npc.withinReach) {
    for (const objectId of npc.carriesKeyTo ?? []) {
      const object = context.scene.objects.find((o) => o.id === objectId);
      if (!object || object.state === 'locked') {
        gifts.push({
          category: 'custody',
          item: { kind: 'key', objectId },
          from: npc.id,
          to: a.actorId,
        });
      }
    }
  }
  for (const secret of context.scene.secrets) {
    if (
      secret.toldBy.includes(npc.id) &&
      secret.kind === 'secret-door' &&
      freelyTold(npc, secret.id)
    ) {
      gifts.push({ category: 'discovery', secretId: secret.id, knownBy: 'party' });
    }
  }
  gifts.push({
    category: 'relationship',
    subjectIds: [npc.id, a.actorId],
    text: `${npc.name} has come to trust ${a.actorName}.`,
  });
  const allowed = allowedOnly(a, gifts);
  const first = allowed.find((gift) => gift.category !== 'relationship');
  return allowed.filter((gift) => gift === first || gift.category === 'relationship');
}

function giftBounds(gifts: readonly ConsequenceInput[]): ConsequenceBound[] {
  const bounds: ConsequenceBound[] = [];
  for (const gift of gifts) {
    if (gift.category === 'custody')
      bounds.push({ category: 'custody', items: [gift.item], recipients: [gift.to] });
    else if (gift.category === 'discovery')
      bounds.push({ category: 'discovery', secretIds: [gift.secretId] });
    else if (gift.category === 'relationship') bounds.push({ category: 'relationship' });
  }
  return bounds;
}

function effectBounds(a: Analysis, targetIds: string[]): ConsequenceBound[] {
  return allowedOnly(a, [
    {
      category: 'temporary-effect' as const,
      targetIds,
      effects: ['inspired', 'hindered', 'distracted', 'fleeing', 'knocked-out'] as const,
    },
  ]).map((bound) => ({ ...bound, effects: [...bound.effects] }));
}

function check(
  context: AdjudicationContext,
  a: Analysis,
  spec: {
    skill: Skill;
    dc: number;
    advantage?: 'none' | 'advantage' | 'disadvantage';
    success: ConsequenceInput[];
    failure: ConsequenceInput[];
    permitted: ConsequenceBound[];
    successText: string;
    failureText: string;
    purpose: ActionPurpose;
  },
): AdjudicationDecision {
  const seen = new Set<string>();
  const permitted = allowedOnly(a, spec.permitted).filter((bound) => {
    const key = JSON.stringify(bound);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const input: CheckSpecInput = {
    ability: SKILL_ABILITIES[spec.skill],
    skill: spec.skill,
    purpose: spec.purpose,
    dc: spec.dc,
    advantage: spec.advantage ?? 'none',
    revealDc: revealDc(context),
    successText: spec.successText,
    failureText: spec.failureText,
    permitted,
    outcomes: {
      success: allowedOnly(a, spec.success),
      failure: allowedOnly(a, spec.failure),
    },
    interpretation: context.path === 'B' ? 'committed' : 'gm',
    preconditions: [],
  };
  return { kind: 'request_check', check: { ...input, purpose: spec.purpose } };
}

function resolve(
  consequences: ConsequenceInput[],
  a: Analysis,
  purpose: ActionPurpose,
): AdjudicationDecision {
  return {
    kind: 'resolve_without_roll',
    purpose,
    consequences: allowedOnly(a, consequences),
  };
}

/** Acquiring through someone: any custody in play makes it a request for the thing. */
function socialPurpose(items: readonly { category: string }[]): ActionPurpose {
  return items.some((item) => item.category === 'custody') ? 'acquire' : 'converse';
}

function harsh(context: AdjudicationContext): boolean {
  return context.gm.traits.dramaticIntensity >= 85 && context.gm.traits.humor < 50;
}

function failureCost(context: AdjudicationContext, a: Analysis): ConsequenceInput[] {
  return harsh(context)
    ? [{ category: 'temporary-effect', targetId: a.actorId, effect: 'hindered' }]
    : [];
}

// --- Individual rulings -------------------------------------------------------------------------

function social(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  const attitude = npc.attitude ?? 'indifferent';
  const type = context.intent.type;
  const knowsLeverage = context.known.some(
    (thing) => thing.kind === 'discovery' && thing.subjectIds.some((id) => npc.knows?.includes(id)),
  );
  const leverage = knowsLeverage && (has(a.text, W.leverage) || has(a.text, W.bribe));
  const respectful = has(a.text, W.respect);

  if (attitude === 'friendly' && type === 'persuade') return friendlyAnswer(context, a, npc);

  const skill: Skill =
    type === 'deceive' ? 'deception' : type === 'intimidate' ? 'intimidation' : 'persuasion';
  const base = attitude === 'hostile' ? DC.hard : attitude === 'indifferent' ? DC.medium : DC.easy;
  const dc = dcFor(context, base - coolDiscount(context, respectful || leverage));
  const next = shiftedAttitude(attitude, 1);
  const success: ConsequenceInput[] = [{ category: 'npc-attitude', npcId: npc.id, attitude: next }];
  if (next === 'friendly') success.push(...friendlyGifts(context, a, npc));
  const worse = shiftedAttitude(attitude, -1);
  const failure: ConsequenceInput[] =
    (type === 'intimidate' || type === 'deceive') && worse !== attitude
      ? [{ category: 'npc-attitude', npcId: npc.id, attitude: worse }]
      : [];
  failure.push(...failureCost(context, a));
  failure.push({
    category: 'relationship',
    subjectIds: [npc.id, a.actorId],
    text: `${npc.name} was not won over by ${a.actorName}.`,
  });
  // Every gift a two-step improvement could unlock is in bounds, so interpretation may grant it.
  const reachable = shiftedAttitude(attitude, context.maxAttitudeSteps) === 'friendly';
  const gifts = reachable ? friendlyGifts(context, a, npc) : [];
  const permitted: ConsequenceBound[] = [
    { category: 'npc-attitude', npcId: npc.id, maxSteps: context.maxAttitudeSteps },
    ...giftBounds(gifts),
    { category: 'relationship' },
    ...effectBounds(a, [a.actorId, npc.id]),
    ...(context.gm.traits.humor >= 80
      ? [{ category: 'rename-entity' as const, entityIds: [npc.id] }]
      : []),
  ];
  return check(context, a, {
    skill,
    dc,
    advantage: leverage ? 'advantage' : 'none',
    purpose: socialPurpose(permitted),
    success,
    failure,
    permitted,
    successText: line(a, a.voice.success, 'social-success'),
    failureText: line(a, a.voice.failure, 'social-failure'),
  });
}

/** A friendly NPC shares one thing per ruling, freely: no dice. */
function friendlyAnswer(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
  handsOver = true,
): AdjudicationDecision {
  const gifts = friendlyGifts(context, a, npc, handsOver).filter(
    (g) => g.category !== 'relationship',
  );
  if (gifts.length > 0) return resolve(gifts, a, socialPurpose(gifts));
  const topic = openTalk(a.text) ? volunteered(npc) : undefined;
  if (topic !== undefined) {
    return resolve([{ category: 'tell', npcId: npc.id, topic, knownBy: 'party' }], a, 'converse');
  }
  // A promise or remark ("I'll bring him back.") is heard, not answered: no record of questions.
  if (!isQuestion(context.intent.text) && !openTalk(a.text)) return resolve([], a, 'converse');
  return resolve(
    [
      {
        category: 'narrative-event',
        subjectIds: [npc.id],
        text: `${npc.name} answered ${a.actorName}'s questions freely.`,
      },
    ],
    a,
    'converse',
  );
}

/**
 * Plain conversation (docs/AI_GM_SPEC.md): no dice and no change of heart. The NPC answers in
 * character; a friendly one also shares what it would. Changing a mind takes a check (Persuade).
 */
function conversation(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  // A promise or remark ("I'll bring him back.") is heard and acknowledged: it asks for nothing.
  if (!isQuestion(context.intent.text) && !openTalk(a.text)) return resolve([], a, 'converse');
  // Talk is not a request: a friendly NPC shares what they know, but hands nothing over unasked.
  if ((npc.attitude ?? 'indifferent') === 'friendly') return friendlyAnswer(context, a, npc, false);
  const topic = openTalk(a.text) ? volunteered(npc) : undefined;
  if (topic !== undefined) {
    return resolve([{ category: 'tell', npcId: npc.id, topic, knownBy: 'party' }], a, 'converse');
  }
  return resolve([], a, 'converse');
}

/**
 * A greeting or an open invitation to talk ("Hello.", "What's going on?", "What can you tell
 * me?"), as opposed to a question about something in particular, which the NPC answers on that
 * topic or not at all.
 */
const OPEN_TALK =
  /^(?:[a-z'-]+,\s+)?(?:hello|hi|hey|greetings|good (?:morning|afternoon|evening|day)|well met|how are you|what(?:'s| is) (?:going on|happening|wrong|the matter|the trouble|new)|what happened(?: here)?|any news|what news|tell me (?:more|everything|about yourself)|what can you tell (?:me|us)|anything (?:i|we) should know|how can (?:i|we) help|can (?:i|we) help|need (?:any )?help)\b/;

function openTalk(text: string): boolean {
  return OPEN_TALK.test(text);
}

/**
 * An explicit request for information, without a question mark: "I ask about the thief.",
 * "Tell me about the den.", "I want to know about the pay."
 */
const ASKS_FOR =
  /^(?:[a-z'-]+,\s+)?(?:(?:i|we|i'm|we're|i am|we are|please)\s+)?(?:ask(?:s|ing)?\b(?:\s+(?!(?:to|not|never|nothing|no|about|for|and|or|but|if|whether|why|who|what|how|where|after|that|keep|say|stop|avoid|quiet|silent)\b)[a-z'-]+)*\s+(?:about|after|for news|what|where|who|why|how|whether|if)|(?:inquire|enquire)s?|tell (?:me|us)|want to (?:know|hear|learn)|would like to (?:know|hear)|wonder(?:s|ing)?|curious about|explain|what about|(?:talk|speak|chat) (?:\S+\s+){0,3}?about|discuss)\b|^(?:and\s+)?about\b/;

/** Whether the words ask the NPC for something to be told: a question, an invitation, a request. */
function asksForInformation(text: string): boolean {
  const said = lower(text).replace(/[’]/g, "'");
  return isQuestion(said) || openTalk(said) || ASKS_FOR.test(said.replace(/^\/me\s+/, '').trim());
}

/**
 * Routine approach followed by a request. Only the request names the topic. The destination
 * might itself be something the NPC knows about. This grants no movement or disclosure.
 */
function questionAfterApproach(text: string): string | undefined {
  const said = lower(text)
    .replace(/[’]/g, "'")
    .replace(/^\/me\s+/, '')
    .trim();
  const [, destination, request] =
    /^(?:(?:i|we)\s+)?(?:walk|go|step|head|move)\s+(?:up\s+|over\s+)?to\s+([a-z' -]+?)\s+(?:and|then)\s+((?:ask|inquire|enquire)\s+[^.!?;]+[.!?]?)$/.exec(
      said,
    ) ?? [];
  if (!destination || !request || NEGATION.test(said) || QUALIFIES.test(said.replace(/\?$/, '')))
    return undefined;
  if (/\b(?:and|then)\b/.test(destination) || !ASKS_FOR.test(request)) return undefined;
  return request;
}

/**
 * What an NPC brings up unprompted when greeted or spoken to about nothing in particular (the
 * slice, issue #95): the first topic, in authored order, it has not told yet and would tell with
 * no roll. Never a topic the author withholds or puts behind a check, never a guarded truth (one
 * that reveals a secret) unless the NPC is friendly, and never a secret while hostile. Authors list
 * what an NPC cares about most first, so the NPC opens with their trouble. A model chooses by
 * meaning; this stand-in follows the authored order. Provenance: implementation.
 */
function volunteered(npc: SceneCreature): string | undefined {
  const attitude = npc.attitude ?? 'indifferent';
  for (const held of npc.mind?.topics ?? []) {
    if (held.heard || held.heardInPrivate) continue;
    if (held.disclosure === 'withheld' || held.disclosure === 'check') continue;
    const secret = held.truth === 'fact' && held.secretId !== undefined;
    if (secret && attitude === 'hostile') continue;
    if (secret && held.disclosure === undefined && attitude !== 'friendly') continue;
    return held.topic;
  }
  return undefined;
}

/**
 * Asking an NPC about something (ADR 0024, R4). What they hold they tell with a `tell`, in their
 * own words: freely, with no roll, unless it is a guarded truth (one that reveals a secret) and
 * they are not yet friendly, which takes persuading (a check). Asked again about what the actor or
 * the party already heard from them, they repeat it: no roll, no consequence, no knowledge event;
 * the topic this ruling matched is noted (`notes.recall`) so the narration can read back the same
 * words. On a topic they do not know they say so, and nothing is told. A real GM reads `limits`
 * and `movedBy`; this mock reads the structure only.
 */
function askAbout(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
  notes: MockNotes,
): AdjudicationDecision | undefined {
  const mind = npc.mind;
  if (!mind) return undefined;
  // A plain statement that mentions a topic ("I promise I'll catch the missing thief.") asks for
  // nothing: it is acknowledged, not answered (review of PR 101). A persuasion attempt keeps its
  // topic: the player is trying to get it told.
  const request =
    context.intent.type === 'talk' ? questionAfterApproach(context.intent.text) : undefined;
  if (!request && context.intent.type !== 'persuade' && !asksForInformation(context.intent.text)) {
    return undefined;
  }
  const question = request ?? a.text;
  const named = namedTopic(question, [...mind.topics.map((t) => t.topic), ...mind.doesNotKnow]);
  const about = named === undefined ? aboutTopic(question, mind.topics) : undefined;
  // Several topics answer the question equally well: the NPC asks which is meant, and nothing is
  // volunteered, not even a friendly NPC's usual gift (task #74, review of PR 83).
  if (about === 'ambiguous') return resolve([], a, 'converse');
  const topic = named ?? about?.topic;
  if (topic === undefined) return undefined;
  const held = mind.topics.find((t) => t.topic === topic);
  if (!held) return resolve([], a, 'converse');
  if (held.heard) {
    notes.recall = {
      npcId: npc.id,
      topic,
      ...(held.says !== undefined ? { says: held.says } : {}),
      ...(held.heardInPrivate ? { inPrivate: true as const } : {}),
    };
    return resolve([], a, 'converse');
  }
  const tell: ConsequenceInput = { category: 'tell', npcId: npc.id, topic, knownBy: 'party' };
  // The author's disclosure conditions, where set (task #74): free is told, withheld is not.
  // A hostile NPC still guards a secret (R4b), whatever the topic's condition says.
  if (held.disclosure === 'withheld') return resolve([], a, 'converse');
  const hostileSecret =
    npc.attitude === 'hostile' && held.truth === 'fact' && held.secretId !== undefined;
  if (held.disclosure === 'free' && !hostileSecret) return resolve([tell], a, 'converse');
  const guarded =
    held.disclosure === 'check' || (held.truth === 'fact' && held.secretId !== undefined);
  if (!guarded || (held.disclosure === undefined && npc.attitude === 'friendly')) {
    return resolve([tell], a, 'converse');
  }
  const attitude = npc.attitude ?? 'indifferent';
  const dc = dcFor(context, attitude === 'hostile' ? DC.hard : DC.medium);
  return check(context, a, {
    skill: 'persuasion',
    purpose: 'converse',
    dc,
    success: [tell],
    failure: [
      {
        category: 'relationship',
        subjectIds: [npc.id, a.actorId],
        text: `${npc.name} would not say more to ${a.actorName}.`,
      },
    ],
    permitted: [{ category: 'tell', npcId: npc.id, topics: [topic] }, { category: 'relationship' }],
    successText: `${npc.name} weighs you up, and talks.`,
    failureText: `${npc.name} keeps it to themselves.`,
  });
}

function insight(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  // Reading a disguised creature closely is how its disguise is seen through (ADR 0024, R5).
  const unmask = npc.disguise
    ? context.scene.secrets.find((secret) => secret.id === npc.disguise!.revealedBy)
    : undefined;
  const lore =
    unmask ??
    context.scene.secrets.find(
      (secret) => secret.kind === 'lore' && secret.searchableHere && npc.knows?.includes(secret.id),
    );
  const dc = dcFor(context, authoredDc(lore?.gmNotes, 'insight') ?? DC.medium - 2);
  const success: ConsequenceInput[] = lore
    ? [{ category: 'discovery', secretId: lore.id, knownBy: 'actor' }]
    : [
        {
          category: 'narrative-event',
          subjectIds: [npc.id],
          // A disguised creature's real attitude stays hidden (ADR 0024, R5).
          text: npc.disguise
            ? `${a.actorName} studied ${npc.name} and learned nothing more.`
            : `${a.actorName} judged ${npc.name} to be ${npc.attitude ?? 'wary'} and hiding nothing urgent.`,
          knownBy: 'actor',
        },
      ];
  return check(context, a, {
    skill: 'insight',
    purpose: 'other',
    dc,
    success,
    failure: [],
    permitted: [
      ...(lore ? [{ category: 'discovery' as const, secretIds: [lore.id] }] : []),
      { category: 'narrative-event' },
      ...effectBounds(a, [a.actorId]),
    ],
    successText: `You read ${npc.name} like an open book.`,
    failureText: `${npc.name} gives nothing away.`,
  });
}

function searchHere(context: AdjudicationContext, a: Analysis): AdjudicationDecision {
  const secret: SceneSecret | undefined = context.scene.secrets.find((s) => s.searchableHere);
  const skill: Skill = has(a.text, W.perceive) ? 'perception' : 'investigation';
  if (!secret) {
    return resolve([], a, 'search');
  }
  const dc = dcFor(
    context,
    (authoredDc(secret.gmNotes, skill) ??
      authoredDc(secret.gmNotes, 'investigation') ??
      DC.medium) - coolDiscount(context, a.object !== undefined),
  );
  return check(context, a, {
    skill,
    purpose: 'search',
    dc,
    success: [
      {
        category: 'discovery',
        secretId: secret.id,
        knownBy: secret.kind === 'lore' ? 'actor' : 'party',
      },
    ],
    failure: failureCost(context, a),
    permitted: [{ category: 'discovery', secretIds: [secret.id] }, ...effectBounds(a, [a.actorId])],
    successText: line(a, a.voice.success, 'search-success'),
    failureText: line(a, a.voice.nothingFound, 'search-failure'),
  });
}

/** Studying a feature near a hidden thing gives an edge on the search that follows. */
function studyFeature(
  context: AdjudicationContext,
  a: Analysis,
  object: SceneObject,
): AdjudicationDecision {
  const secret = context.scene.secrets.find((s) => s.searchableHere);
  if (!secret) return resolve([], a, 'search');
  const skill: Skill = has(a.text, W.religion) ? 'religion' : 'investigation';
  return check(context, a, {
    skill,
    purpose: 'search',
    dc: dcFor(context, DC.easy),
    success: [
      { category: 'temporary-effect', targetId: a.actorId, effect: 'inspired' },
      {
        category: 'narrative-event',
        subjectIds: [object.id],
        text: `${a.actorName} noticed something odd about the ${object.name.toLowerCase()}.`,
      },
    ],
    failure: [],
    permitted: [...effectBounds(a, [a.actorId]), { category: 'narrative-event' }],
    successText: `Something about the ${object.name.toLowerCase()} tells you where to look next.`,
    failureText: `The ${object.name.toLowerCase()} keeps its counsel.`,
  });
}

/** Lock-picking words, but not "pick up" or "pick it up", which is taking something. */
function picksLock(text: string): boolean {
  return has(text, W.pick) && !/\bpick(?:s|ed|ing)?\s+(?:[a-z']+\s+)?up\b/.test(text);
}

function lockedObject(
  context: AdjudicationContext,
  a: Analysis,
  object: SceneObject,
): AdjudicationDecision {
  const name = object.name.toLowerCase();
  if (context.actor.keysTo.includes(object.id) && !has(a.text, W.force)) {
    // The key opens its lock, every time: no roll (ADR 0023).
    return resolve(
      [
        {
          category: 'environment',
          objectId: object.id,
          state: has(a.text, ['unlock']) ? 'closed' : 'open',
        },
      ],
      a,
      'operate',
    );
  }
  if (has(a.text, W.force)) {
    const dc = dcFor(context, authoredDc(object.gmNotes, 'athletics') ?? DC.hard - 3);
    return check(context, a, {
      skill: 'athletics',
      purpose: 'force',
      dc,
      success: [{ category: 'environment', objectId: object.id, state: 'broken' }],
      failure: [
        ...failureCost(context, a),
        {
          category: 'narrative-event',
          subjectIds: [object.id],
          text: `${a.actorName} tried to force the ${name}; the noise echoed through the crypt.`,
        },
      ],
      permitted: [
        { category: 'environment', objectId: object.id, states: ['broken'] },
        { category: 'narrative-event' },
        ...effectBounds(a, [a.actorId]),
      ],
      successText: `The ${name} bursts open with a crack that echoes for a long time.`,
      failureText: `The ${name} shudders but holds.`,
    });
  }
  if (
    picksLock(a.text) ||
    (has(a.text, W.open) && has(a.text, ['tool', 'dagger', 'knife', 'hairpin']))
  ) {
    const dc = dcFor(context, authoredDc(object.gmNotes, 'sleight-of-hand') ?? DC.medium);
    return check(context, a, {
      skill: 'sleight-of-hand',
      purpose: 'operate',
      dc,
      success: [{ category: 'environment', objectId: object.id, state: 'closed' }],
      failure: failureCost(context, a),
      permitted: [
        { category: 'environment', objectId: object.id, states: ['closed', 'open'] },
        ...effectBounds(a, [a.actorId]),
      ],
      successText: `The lock of the ${name} gives a soft click.`,
      failureText: `The lock of the ${name} refuses to yield.`,
    });
  }
  return { kind: 'decline', reason: line(a, a.voice.locked, 'locked') };
}

/**
 * Taking something changes who holds it, never its state (ADR 0023). What cannot be carried stays
 * put, and the GM says so plainly instead of doing something else.
 */
function acquire(a: Analysis, object: SceneObject): AdjudicationDecision {
  const name = object.name.toLowerCase();
  if (object.carriedBy === a.actorId) {
    return resolve([], a, 'acquire');
  }
  if (!object.portable || object.fixed) {
    return {
      kind: 'decline',
      reason: `The ${name} is not something you can carry off here; it stays where it is. You can still look at it${object.state === 'locked' ? ', or try its lock' : ''}.`,
    };
  }
  if (object.carriedBy) return { kind: 'decline', reason: `Someone else is holding the ${name}.` };
  return resolve(
    [{ category: 'custody', item: { kind: 'object', objectId: object.id }, to: a.actorId }],
    a,
    'acquire',
  );
}

function objectInteraction(
  context: AdjudicationContext,
  a: Analysis,
  object: SceneObject,
): AdjudicationDecision {
  if (!object.withinReach && !object.carriedBy) {
    return {
      kind: 'decline',
      reason: `The ${object.name.toLowerCase()} is out of reach from where you stand; go to it first.`,
    };
  }
  const opening = has(a.text, W.open) || has(a.text, W.force) || picksLock(a.text);
  if (has(a.text, W.take) && !opening) return acquire(a, object);
  if (object.fixed) {
    // Scenery: it can be studied, never changed.
    return has(a.text, W.search) || has(a.text, W.religion)
      ? studyFeature(context, a, object)
      : resolve([], a, 'other');
  }
  if (object.state === 'locked') return lockedObject(context, a, object);
  if (object.state === 'broken') {
    return { kind: 'decline', reason: `The ${object.name.toLowerCase()} is already broken open.` };
  }
  if (has(a.text, W.close) && object.state === 'open') {
    return resolve(
      [{ category: 'environment', objectId: object.id, state: 'closed' }],
      a,
      'operate',
    );
  }
  if (opening) {
    if (object.state === 'open') return resolve([], a, 'operate');
    return resolve([{ category: 'environment', objectId: object.id, state: 'open' }], a, 'operate');
  }
  if (has(a.text, W.search) || has(a.text, W.religion)) return studyFeature(context, a, object);
  return resolve([], a, 'other');
}

function steal(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  const keys = npc.carriesKeyTo ?? [];
  if (keys.length === 0)
    return { kind: 'decline', reason: `${npc.name} has nothing like that to take.` };
  if (!npc.withinReach) {
    return {
      kind: 'decline',
      reason: `${npc.name} is out of reach; you would have to get close first.`,
    };
  }
  const distracted = npc.effects.includes('distracted') || npc.effects.includes('knocked-out');
  const dc = dcFor(context, DC.medium);
  const taken = keys.map((objectId) => ({
    category: 'custody' as const,
    item: { kind: 'key' as const, objectId },
    from: npc.id,
    to: a.actorId,
  }));
  return check(context, a, {
    skill: 'sleight-of-hand',
    purpose: 'acquire',
    dc,
    advantage: distracted ? 'advantage' : 'disadvantage',
    success: taken,
    failure: [
      ...(npc.attitude && npc.attitude !== 'hostile'
        ? [{ category: 'npc-attitude' as const, npcId: npc.id, attitude: 'hostile' as const }]
        : []),
      ...failureCost(context, a),
    ],
    permitted: [
      { category: 'custody', items: taken.map((t) => t.item), recipients: [a.actorId] },
      { category: 'npc-attitude', npcId: npc.id, maxSteps: context.maxAttitudeSteps },
      ...effectBounds(a, [a.actorId, npc.id]),
    ],
    successText: `The key slips free and into your hand. ${npc.name} never notices.`,
    failureText: `${npc.name} catches your hand.`,
  });
}

function violence(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  if (!harsh(context) || !a.allowed.has('temporary-effect')) {
    return { kind: 'decline', reason: line(a, a.voice.noCombat, 'no-combat') };
  }
  const keys = npc.withinReach ? (npc.carriesKeyTo ?? []) : [];
  const taken = keys.map((objectId) => ({
    category: 'custody' as const,
    item: { kind: 'key' as const, objectId },
    from: npc.id,
    to: a.actorId,
  }));
  return check(context, a, {
    skill: 'athletics',
    purpose: 'force',
    dc: dcFor(context, DC.medium),
    success: [{ category: 'temporary-effect', targetId: npc.id, effect: 'knocked-out' }, ...taken],
    failure: [
      { category: 'temporary-effect', targetId: a.actorId, effect: 'hindered' },
      ...(npc.attitude && npc.attitude !== 'hostile'
        ? [{ category: 'npc-attitude' as const, npcId: npc.id, attitude: 'hostile' as const }]
        : []),
    ],
    permitted: [
      ...effectBounds(a, [a.actorId, npc.id]),
      ...(taken.length > 0
        ? [
            {
              category: 'custody' as const,
              items: taken.map((t) => t.item),
              recipients: [a.actorId],
            },
          ]
        : []),
      { category: 'npc-attitude', npcId: npc.id, maxSteps: context.maxAttitudeSteps },
    ],
    successText: `${npc.name} goes down and stays down.`,
    failureText: `${npc.name} shrugs off the blow.`,
  });
}

const IMPROVISED: readonly [Words, Skill][] = [
  [W.sneak, 'stealth'],
  [W.athletic, 'athletics'],
  [W.acrobatic, 'acrobatics'],
  [W.distract, 'performance'],
  [W.scare, 'intimidation'],
  [W.religion, 'religion'],
  [W.lore, 'history'],
  [W.medicine, 'medicine'],
  [W.arcana, 'arcana'],
  [W.perceive, 'perception'],
];

/** Bounded free-GM ruling for spilled fuel, using only verified means and party facts.
 * A light source alone does not ignite a spill. Never infer an attack or ongoing damage. */
function spilledFuel(context: AdjudicationContext, a: Analysis): AdjudicationDecision | undefined {
  const text = context.intent.text.toLowerCase().trim();
  if (
    context.intent.targetIds.length ||
    context.intent.clarification ||
    isQuestion(text) ||
    NEGATION.test(text) ||
    /\b(?:if|when|unless|maybe|might|try|would|could|before|after|without|or|but|pretend)\b/.test(
      text,
    )
  )
    return;
  const spill =
    /^(?:i )?(?:pour|spill|dump|spread|splash|empty) (?:some |my |the |a flask of )?(?:lamp )?oil (?:on|onto|across|over) (?:the )?(?:floor|ground|stones|boards)\b/.exec(
      text,
    );
  if (!spill) return;
  const action = text
    .slice(spill[0].length)
    .replace(/^[,. ]+(?:(?:and|then) )*(?:i )?/, '')
    .replace(/[.!]$/, '');
  const ignition =
    /^(?:light|ignite|set fire to) (?:it|the oil|the spill|the puddle)(?: (?:on fire|with (?:a match|my tinderbox)))?$/.test(
      action,
    );
  const applied =
    /^(?:[a-z]+ a match,? (?:and|then) )?(?:throw|drop|toss|flick) (?:a lit match|the lit match|it) (?:into|onto|on) (?:it|the oil|the spill|the puddle|the floor)$/.test(
      action,
    );
  const lit =
    /^(?:light|strike) a match|\blit match\b/.test(action) ||
    singleSwap(action.split(' ')[0]!, 'strike');
  if (!ignition && !(applied && lit)) return;
  const room = context.scene.room;
  if (!room || !a.allowed.has('narrative-event')) return;
  const gear = context.actor.startingSupplies ?? [];
  if (!gear.includes('oil') || !gear.includes('tinderbox'))
    return {
      kind: 'ask_clarification',
      question: !gear.includes('oil')
        ? 'Where are you getting the oil?'
        : 'What will you use to ignite it?',
    };
  const fact =
    'Lamp oil caught fire on the floor in the ' + room.name + '. Smoke rose from the spill.';
  if (context.known.some((k) => k.kind === 'fact' && k.text === fact))
    return {
      kind: 'ask_clarification',
      question: 'The first spill already caught fire. What are you trying to do now?',
    };
  return resolve(
    [{ category: 'narrative-event', subjectIds: [a.actorId], text: fact }],
    a,
    'other',
  );
}

/** Accept one adjacent transposition in the ignition verb, without changing object names. */
function singleSwap(word: string, expected: string): boolean {
  if (word.length !== expected.length) return false;
  return [...word].some(
    (_, i) =>
      i + 1 < word.length &&
      word.slice(0, i) + word[i + 1]! + word[i]! + word.slice(i + 2) === expected,
  );
}

function improvise(context: AdjudicationContext, a: Analysis): AdjudicationDecision | undefined {
  const spill = spilledFuel(context, a);
  if (spill) return spill;
  const match = IMPROVISED.find(([words]) => has(a.text, words));
  if (!match) return undefined;
  const skill = match[1];
  const npc = a.npc;
  const success: ConsequenceInput[] = [];
  const targets = [a.actorId, ...(npc ? [npc.id] : [])];
  if (npc && skill === 'performance') {
    success.push({ category: 'temporary-effect', targetId: npc.id, effect: 'distracted' });
  } else if (npc && skill === 'intimidation') {
    success.push({ category: 'temporary-effect', targetId: npc.id, effect: 'fleeing' });
  } else if (context.gm.traits.ruleOfCool >= 70) {
    success.push({ category: 'temporary-effect', targetId: a.actorId, effect: 'inspired' });
  }
  const dc = dcFor(context, DC.medium - coolDiscount(context, true));
  return check(context, a, {
    skill,
    purpose: 'other',
    dc,
    success,
    failure: failureCost(context, a),
    permitted: [...effectBounds(a, targets), { category: 'narrative-event' }],
    successText: line(a, a.voice.success, 'improvise-success'),
    failureText: line(a, a.voice.failure, 'improvise-failure'),
  });
}

/** What the party calls the thing an interaction is attached to, as the scene shows it. */
function interactionSubject(
  context: AdjudicationContext,
  interaction: SceneInteraction,
): { readonly names: readonly string[]; readonly aimed: boolean } | 'room' {
  if (interaction.on === 'room') return 'room';
  const object = context.scene.objects.find((candidate) => candidate.id === interaction.on);
  const creature = context.scene.creatures.find((candidate) => candidate.id === interaction.on);
  const names = object
    ? [object.name, ...(object.aliases ?? [])]
    : creature
      ? [creature.name, ...labelNouns(interaction.label, creature.name)]
      : [];
  return { names, aimed: context.intent.targetIds.includes(interaction.on) };
}

const LABEL_FILLER = new Set([
  'the',
  'a',
  'an',
  'to',
  'for',
  'of',
  'at',
  'on',
  'in',
  'and',
  'with',
  'from',
  'into',
  'their',
  'his',
  'her',
  'its',
]);

/** Words that end a label's object: what follows is a relation, not the thing acted on. */
const LABEL_RELATIONS = new Set(['to', 'for', 'at', 'on', 'in', 'with', 'from', 'into', 'about']);

/**
 * What an NPC's interaction acts on, from its label: the head noun of the object right after the
 * verb ("Take the miller's errand": "errand"), so a player takes the errand, not the miller. A
 * possessor ("miller's") only qualifies the head and is never a name of its own, so "I take the
 * miller's purse" is not the errand; nor is the NPC's own name or anything after a relation word
 * ("Ask Wren to leave scraps": nothing). The noun counts only with the label's own verb, on that
 * NPC's interaction.
 */
function labelNouns(label: string, npcName: string): string[] {
  const own = new Set(lower(npcName).split(/\W+/));
  const object: string[] = [];
  for (const raw of lower(label).split(/\s+/).slice(1)) {
    const word = raw.replace(/[^a-z'-]/g, '');
    if (LABEL_RELATIONS.has(word)) break;
    object.push(word);
  }
  const head = object.at(-1);
  if (head === undefined || /'s?$/.test(head)) return [];
  if (head.length < 3 || LABEL_FILLER.has(head) || own.has(head)) return [];
  return [head];
}

/**
 * The words without someone named as the person spoken to ("Wren, I accept the errand." or "I
 * accept the errand, Wren."), so an address is not read as a second clause.
 */
function withoutVocative(context: AdjudicationContext, text: string): string {
  let said = lower(text).trim();
  for (const creature of context.scene.creatures) {
    const names = [lower(creature.name), lower(creature.name).split(/\s+/)[0]!];
    for (const name of names) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      said = said
        .replace(
          new RegExp(`^(?:/me\\s+)?(?:(?:hey|ok(?:ay)?|well|look)[,\\s]+)?${escaped}\\s*[,!:]\\s*`),
          '',
        )
        .replace(new RegExp(`\\s*,\\s*${escaped}\\s*([.!]*)$`), '$1');
    }
  }
  return said;
}

/**
 * Agreeing to what an NPC offers, said plainly to them ("Deal.", "I'm in.", "We'll do it.", "I'll
 * bring him home."): the one authored interaction on that NPC whose words say accepting or
 * agreeing. Only a short reply in which nothing else is said counts, and only when the NPC is the
 * one spoken to. A model reads assent by meaning; this stand-in reads a few plain English forms
 * (provenance: implementation).
 */
const AGREEMENT = new RegExp(
  '^(?:/me\\s+)?(?:i\\s+tell\\s+(?:the\\s+)?[a-z]+(?:\\s+that)?\\s+)?' +
    '(?:(?:ok(?:ay)?|alright|all right|fine|well|yes|yeah|aye|sure|very well)[,.!\\s]+)*' +
    "(?:yes|yeah|aye|deal|agreed|done|(?:you(?:'ve| have) (?:got )?a |it's a )deal|" +
    "(?:i'm|we're|i am|we are) in|count (?:me|us) in|consider it done|" +
    'leave it (?:to|with) (?:me|us)|' +
    "(?:i|we)(?:'ll| will| shall| can)\\s+(?:do it|do that|help(?: you)?|take it(?: on)?|" +
    'find (?:him|her|them)|bring (?:him|her|them) (?:home|back))' +
    ')(?:\\s+for you)?[.!\\s]*$',
);

function agreedInteraction(
  context: AdjudicationContext,
  a: Analysis,
  said: string = context.intent.text,
): SceneInteraction | undefined {
  if (!AGREEMENT.test(lower(withoutVocative(context, said)))) return undefined;
  const fits = context.scene.interactions.filter(
    (interaction) =>
      !interaction.done &&
      interaction.on !== 'room' &&
      context.scene.creatures.some((c) => c.id === interaction.on && c.kind === 'npc') &&
      (context.intent.targetIds.includes(interaction.on) || a.npc?.id === interaction.on) &&
      [...interaction.words, lower(interaction.label).split(/\s+/)[0] ?? ''].some((word) =>
        /^(?:accept|agree)/.test(lower(word)),
      ),
  );
  return fits.length === 1 ? fits[0] : undefined;
}

/** Whether the action's verb acts on the interaction's object or NPC: named, or bare and aimed. */
function actsOn(
  context: AdjudicationContext,
  action: AffirmativeAction,
  interaction: SceneInteraction,
): boolean {
  const subject = interactionSubject(context, interaction);
  return subject === 'room' || actsOnSubject(action, subject);
}

/**
 * An authored interaction the action plainly takes (ADR 0024, R3): the same narrow reading as the
 * local rulings (one affirmative action, not a question, no negation), with the verb one of its
 * words or the label's own verb, acting on its object or NPC. Looking, searching, talking and
 * weighing are other actions, and a shared object name is not a match; exactly one interaction
 * may fit. A real GM reads meaning; this mock reads only what is unambiguous. A rejection that
 * points at an interaction is taken up when the action still concerns its subject plainly, since
 * that rejection said this GM's own check was the authored one. An accomplished check is not
 * rolled again.
 */
function authoredInteraction(
  context: AdjudicationContext,
  a: Analysis,
): SceneInteraction | 'other' | undefined {
  if (isQuestion(context.intent.text) || NEGATION.test(a.text)) return undefined;
  for (const problem of context.retry?.problems ?? []) {
    const id = /interactionId ([a-z0-9-]+)/.exec(problem)?.[1];
    const named = context.scene.interactions.find((interaction) => interaction.id === id);
    if (!named) continue;
    // The earlier check was this interaction's in disguise. Commit it by id when the action plainly
    // takes it, or is a hands-on attempt at its object or NPC; talk, insight or a search is not
    // that attempt, so rule on something else (talking to a guard never bribes him).
    const action = affirmativeAction(a.text);
    const attempt =
      action !== undefined &&
      (takes(context, action, named) ||
        ((context.intent.type === 'interact' || context.intent.type === 'improvise') &&
          actsOn(context, action, named)));
    return attempt ? named : 'other';
  }
  const whole = takenIn(context, a, a.text);
  if (whole) return whole;
  return acceptedWithGoal(context, a);
}

/** The one authored interaction a single plain action or assent takes, if any. */
function takenIn(
  context: AdjudicationContext,
  a: Analysis,
  said: string,
): SceneInteraction | undefined {
  const action = affirmativeAction(withoutVocative(context, said));
  if (!action) return agreedInteraction(context, a, said);
  const fits = context.scene.interactions.filter(
    (interaction) =>
      !(interaction.done && interaction.resolution !== 'no-roll') &&
      takes(context, action, interaction),
  );
  if (fits.length === 0) return agreedInteraction(context, a, said);
  return fits.length === 1 ? fits[0] : undefined;
}

/**
 * A follow-up sentence that sets a condition on the acceptance, holds it back or asks something,
 * rather than restating the goal: "Only if you pay me first." leaves the whole for the GM (review
 * of PR 101).
 */
const QUALIFIES =
  /\?|\b(?:only|if|unless|provided|providing|or|but|except|first|once|until|till|after|before|when|whenever|assuming|as long as|so long as|on condition|in exchange|in return|for a price|not|no|never|nothing|n't|maybe|perhaps|might|unsure|think about)\b|n't\b/;

const NOUN_PHRASE = /^(?:the|a|an|your|his|her|their|my|our|its|this|that|these|those)\s+[a-z'-]+$/;

/** Plain acknowledgments that ask for nothing and do nothing. */
const ACKNOWLEDGMENT =
  /^(?:(?:you can )?count on (?:me|us)|consider it done|leave it (?:to|with) (?:me|us)|you have my word|(?:i|we) promise|thanks?(?: you)?|no problem|right away|(?:i'm |we're )?on it|will do|done|agreed|gladly|happy to help)$/;

/** Doing what a job asks: finding, dealing with, bringing back. Never acting on the scene now. */
const GOAL_VERB =
  /^(?:find(?: out)?|track(?: down)?|hunt(?: down| for)?|look for|look into|search for|seek|catch|stop|deal with|handle|sort out|take care of|see to|get rid of|get to the bottom of|clear out|root out|rescue|save|help|bring (?:\w+ )?(?:back|home)|return with|put an end to|end|fix|settle)\b/;

/**
 * A sentence after an acceptance that only restates what the character will do about the job:
 * "I'll find Edmund and deal with your rats.", "Count on me." Recognised positively: a promise in
 * the future ("I'll", "I will", "I'm going to", "I promise I'll") whose every clause starts with a
 * goal verb, or a plain acknowledgment. Anything else ("I cast a spell.", "I leave the room.",
 * "Pay me ten coins.") is a second action or a demand for the GM (review of PR 101).
 */
function restatesGoal(sentence: string): boolean {
  const said = lower(sentence)
    .replace(/[’]/g, "'")
    .replace(/[.!;,\s]+$/, '')
    .trim();
  if (ACKNOWLEDGMENT.test(said)) return true;
  const promise =
    /^(?:(?:i|we) promise(?: (?:you|that))?,? )?(?:i'll|i will|we'll|we will|i'm going to|i am going to|we're going to|we are going to|i shall|we shall) (.+)$/.exec(
      said,
    );
  if (!promise) return false;
  const clauses = promise[1]!
    .split(/\s*,\s*|\s+(?:and|then)\s+/)
    .map((clause) => clause.replace(/^(?:and |then |i'll |i will |we'll |we will )+/, '').trim())
    .filter((clause) => clause.length > 0);
  // After a goal, a clause may only go on naming whom or what it is about ("the thief and the
  // goblin"); a new verb must be a goal verb too.
  return (
    clauses.length > 0 &&
    GOAL_VERB.test(clauses[0]!) &&
    clauses.slice(1).every((clause) => GOAL_VERB.test(clause) || NOUN_PHRASE.test(clause))
  );
}

/**
 * Taking up what an NPC offers, then saying what the character means to do about it, as players
 * do ("Mabel, I'll take the job. I'll find Edmund and deal with your rats."): exactly one sentence
 * takes an interaction on an NPC, and the others only restate the goal or acknowledge (`restatesGoal`).
 * Anything else, a condition, a question, or a sentence that attacks, steals, forces, acts on the
 * scene or takes a second interaction, leaves the whole for the GM to read.
 * (The slice browser run, issue #95; provenance: implementation.)
 */
function acceptedWithGoal(context: AdjudicationContext, a: Analysis): SceneInteraction | undefined {
  const sentences = (withoutVocative(context, a.text).match(/[^.!?;]+[.!?;]*/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
  if (sentences.length < 2) return undefined;
  const taken = sentences.map((sentence) => takenIn(context, a, sentence));
  const ids = new Set(taken.flatMap((interaction) => (interaction ? [interaction.id] : [])));
  if (ids.size !== 1 || taken.filter(Boolean).length !== 1) return undefined;
  const interaction = taken.find((candidate) => candidate !== undefined)!;
  if (!context.scene.creatures.some((c) => c.id === interaction.on && c.kind === 'npc')) {
    return undefined;
  }
  const rest = sentences.filter((_, i) => taken[i] === undefined);
  // A goal is about people and places; a plain action on a thing in the scene is a second action.
  const handlesObject = (sentence: string) => {
    const action = affirmativeAction(sentence);
    return (
      action !== undefined &&
      context.scene.objects.some((object) =>
        phraseNames(action.object, [object.name, ...(object.aliases ?? [])]),
      )
    );
  };
  const acts = (sentence: string) =>
    !restatesGoal(sentence) ||
    QUALIFIES.test(lower(sentence)) ||
    has(sentence, W.violence) ||
    has(sentence, W.steal) ||
    has(sentence, W.force) ||
    handlesObject(sentence);
  return rest.some(acts) ? undefined : interaction;
}

/** Whether the action's verb is the interaction's (its words or its label's verb), on its subject. */
function takes(
  context: AdjudicationContext,
  action: AffirmativeAction,
  interaction: SceneInteraction,
): boolean {
  const verbs = [...interaction.words, lower(interaction.label).split(/\s+/)[0] ?? ''];
  return plainlyTakes(action, verbs, interactionSubject(context, interaction));
}

/**
 * What a player asks of an NPC in dialogue. The purpose is the aim, not the delivery
 * (docs/AI_GM_SPEC.md): asking the NPC to do something is not asking for their key, and asking
 * what would change their mind changes nothing yet. The NPC keeps its discretion either way.
 */
type DialogueRequest = 'operate' | 'item' | 'negotiate' | 'come' | 'stay' | 'unclear-escort';

const REQUEST = {
  negotiate: [
    'what would it take',
    'what would convince',
    'what would make you',
    'what will it take',
    'how can i convince',
    'how can i persuade',
    'what can i do to',
    'what do you want for',
  ],
  item: [
    'lend me',
    'lend us',
    'borrow',
    'give me',
    'give us',
    'hand me',
    'hand us',
    'hand over',
    'can i have',
    'may i have',
    'let me have',
  ],
  ofYou: ['for me', 'for us', 'can you', 'could you', 'would you', 'will you', 'need you to'],
  // Asking someone to go along, or to stop (escort, ADR 0024 R6). Each phrase names who leads:
  // the person spoken to comes with the speaker ("come with me"), or the speaker offers to take
  // them ("let me take you home").
  come: [
    'join my party',
    'join our party',
    'join me',
    'join us',
    'come with me',
    'come with us',
    'come along',
    'follow me',
    'follow us',
    'walk with me',
    'walk with us',
  ],
  offer: ['escort you', 'lead you', 'take you home', 'take you out', 'take you with me'],
  stay: [
    'stay here',
    'wait here',
    'stay behind',
    'stop following',
    'wait for me',
    'wait for us',
    'go no further',
  ],
} as const;

/** Talk of going with someone, whoever leads: never acted on unless asked plainly. */
const GOING_ALONG =
  /\b(?:(?:follow|accompany|escort|guide)(?:s|ed|ing)?|(?:come|go|walk)(?:s|ing)? (?:along )?with|come along) (?:me|us|you|him|her|them|the|a|an|my|our|your|his|their)\b|\b(?:take|lead)(?:s|ing)? (?:me|us)\b/i;

function dialogueRequest(a: Analysis): DialogueRequest | undefined {
  if (has(a.text, REQUEST.negotiate)) return 'negotiate';
  // Going along or staying is asked only in plain words (`plainRequest`): a negated, conditional
  // or merely asked-about "follow me" changes nothing and starts no check.
  const asked = plainRequest(a.text, REQUEST.come);
  const offered = plainRequest(a.text, REQUEST.offer, 'speaker');
  const come = asked === undefined ? offered : offered === undefined ? asked : 'unclear';
  const stay = plainRequest(a.text, REQUEST.stay);
  if (come === 'request' && stay === undefined) return 'come';
  if (stay === 'request' && come === undefined) return 'stay';
  // Any other talk of going along (the roles reversed, "Can I come with you?", "I will follow
  // you", or another leader, "Could you come with the scout?") is answered in dialogue.
  if (come !== undefined || stay !== undefined || GOING_ALONG.test(a.text)) return 'unclear-escort';
  if (has(a.text, REQUEST.item)) return 'item';
  if ((has(a.text, W.open) || has(a.text, W.close)) && has(a.text, REQUEST.ofYou)) {
    return 'operate';
  }
  return undefined;
}

function names(text: string, thing: { name: string; aliases?: readonly string[] }): boolean {
  return has(
    text,
    [thing.name, ...(thing.aliases ?? [])].map((n) => n.toLowerCase()),
  );
}

/**
 * Which of the NPC's things the player asked for: an item must be named before anything changes
 * hands. A carried object by its name; a key by the lock it opens, or as "the key" when the NPC
 * holds only one. Several keys and no lock named is unclear; anything else is not an item request.
 */
function requestedItem(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): ItemRef | 'unclear' | undefined {
  const carried = context.scene.objects.find((o) => o.carriedBy === npc.id && names(a.text, o));
  if (carried) return { kind: 'object', objectId: carried.id };
  if (!has(a.text, ['key'])) return undefined;
  const keys = npc.carriesKeyTo ?? [];
  const named = keys.filter((objectId) => {
    const lock = context.scene.objects.find((o) => o.id === objectId);
    return lock !== undefined && names(a.text, lock);
  });
  if (named.length === 1) return { kind: 'key', objectId: named[0]! };
  if (keys.length === 1 && named.length === 0) return { kind: 'key', objectId: keys[0]! };
  return keys.length > 0 ? 'unclear' : undefined;
}

/** The object an operate request is about: the one named, else the one this NPC holds a key to. */
function requestedObject(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): SceneObject | undefined {
  if (a.object) return a.object;
  const named = context.scene.objects.find((o) => names(a.text, o));
  if (named) return named;
  const keyed = context.scene.objects.filter((o) => npc.carriesKeyTo?.includes(o.id));
  return keyed.length === 1 ? keyed[0] : undefined;
}

function askedState(text: string, object: SceneObject): 'open' | 'closed' | 'locked' | undefined {
  if (has(text, ['lock it', 'lock the']) && !has(text, ['unlock'])) {
    return object.state === 'locked' ? undefined : 'locked';
  }
  if (has(text, W.close)) return object.state === 'closed' ? undefined : 'closed';
  if (has(text, ['unlock'])) return object.state === 'locked' ? 'closed' : undefined;
  return object.state === 'open' ? undefined : 'open';
}

/** Words to the NPC asking for help: reluctance takes a check, a friend helps freely. */
function requestOf(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
  purpose: 'operate' | 'acquire',
  outcome: ConsequenceInput[],
  bounds: ConsequenceBound[],
): AdjudicationDecision {
  const attitude = npc.attitude ?? 'indifferent';
  if (attitude === 'friendly') return resolve(outcome, a, purpose);
  const base = attitude === 'hostile' ? DC.hard : DC.medium;
  return check(context, a, {
    skill: 'persuasion',
    purpose,
    dc: dcFor(context, base - coolDiscount(context, has(a.text, W.respect))),
    success: outcome,
    failure: [
      ...failureCost(context, a),
      {
        category: 'relationship',
        subjectIds: [npc.id, a.actorId],
        text: `${npc.name} turned down ${a.actorName}'s request.`,
      },
    ],
    permitted: [...bounds, { category: 'relationship' }, ...effectBounds(a, [a.actorId])],
    successText: line(a, a.voice.success, 'request-success'),
    failureText: line(a, a.voice.failure, 'request-failure'),
  });
}

/**
 * Asked to come along (escort, ADR 0024 R6). A willing NPC comes with no roll: one the adventure
 * says would go (`wouldGo`), or else a friendly one. One the adventure says will not go now
 * answers in dialogue. Otherwise it takes persuasion: success makes them one step friendlier,
 * and if that makes them friendly they come. The engine refuses an unwilling escort either way.
 */
function comeAlong(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
): AdjudicationDecision {
  // Already with this leader, going with someone else (asking never reassigns an escort), or the
  // adventure says not now: the NPC answers in dialogue.
  if (npc.following !== undefined || npc.wouldGo === false) return resolve([], a, 'converse');
  const escort: ConsequenceInput = { category: 'escort', npcId: npc.id, leaderId: a.actorId };
  const attitude = npc.attitude ?? 'indifferent';
  if (npc.wouldGo === true || attitude === 'friendly') return resolve([escort], a, 'other');
  const next = shiftedAttitude(attitude, 1);
  const base = attitude === 'hostile' ? DC.hard : DC.medium;
  return check(context, a, {
    skill: 'persuasion',
    purpose: 'other',
    dc: dcFor(context, base - coolDiscount(context, has(a.text, W.respect))),
    success: [
      { category: 'npc-attitude', npcId: npc.id, attitude: next },
      ...(next === 'friendly' ? [escort] : []),
    ],
    failure: [
      ...failureCost(context, a),
      {
        category: 'relationship',
        subjectIds: [npc.id, a.actorId],
        text: `${npc.name} would not go with ${a.actorName}.`,
      },
    ],
    permitted: [
      { category: 'npc-attitude', npcId: npc.id, maxSteps: 1 },
      { category: 'escort', npcId: npc.id, leaderIds: [a.actorId] },
      { category: 'relationship' },
      ...effectBounds(a, [a.actorId]),
    ],
    successText: line(a, a.voice.success, 'request-success'),
    failureText: line(a, a.voice.failure, 'request-failure'),
  });
}

function dialogue(
  context: AdjudicationContext,
  a: Analysis,
  npc: SceneCreature,
  request: DialogueRequest,
): AdjudicationDecision {
  if (request === 'negotiate' || request === 'unclear-escort') return resolve([], a, 'converse');
  if (request === 'come') return comeAlong(context, a, npc);
  if (request === 'stay') {
    // Only its own leader releases an NPC; anyone else's word is answered in dialogue.
    return npc.following === a.actorId
      ? resolve([{ category: 'end-escort', npcId: npc.id }], a, 'other')
      : resolve([], a, 'converse');
  }
  if (request === 'item') {
    const wanted = requestedItem(context, a, npc);
    if (wanted === 'unclear') {
      return context.intent.clarification
        ? resolve([], a, 'converse')
        : { kind: 'ask_clarification', question: `Which one do you mean?` };
    }
    // Nothing the NPC holds was named (advice, a moment, something they do not have): it is
    // talk, and the NPC answers it in character.
    if (!wanted || !npc.withinReach) return resolve([], a, 'converse');
    return requestOf(
      context,
      a,
      npc,
      'acquire',
      [{ category: 'custody', item: wanted, from: npc.id, to: a.actorId }],
      [{ category: 'custody', items: [wanted], recipients: [a.actorId] }],
    );
  }
  const object = requestedObject(context, a, npc);
  const state = object && askedState(a.text, object);
  // An NPC acts only on what it can reach from where it is: it does not run errands, so one who
  // cannot reach it explains in dialogue and nothing changes.
  if (!object || !state || !object.reachableBy?.includes(npc.id)) {
    return resolve([], a, 'converse');
  }
  return requestOf(
    context,
    a,
    npc,
    'operate',
    [{ category: 'environment', objectId: object.id, state, by: npc.id }],
    [{ category: 'environment', objectId: object.id, states: [state] }],
  );
}

/**
 * What the mock noted while it ruled, for its own narration of the same action: the topic a
 * question matched when it asked again about something already heard (`askAbout`). Never sent to
 * a model and never part of any context.
 */
export interface MockNotes {
  /**
   * The GM's answer to a question about the surroundings (the slice, issue #95), built only from
   * what the party can see: the room as described to them, objects in view with their visible
   * descriptions, the ways out they can see, and who is here.
   */
  answer?: string;
  recall?: {
    readonly npcId: string;
    readonly topic: string;
    readonly says?: string;
    /** The actor alone heard it, in private: repeated only in a private narration. */
    readonly inPrivate?: true;
  };
}

/**
 * A question to the GM about what is here ("Is there a way down?", "What is that board?"), not
 * a question whether something can be done ("Can I climb it?"), which the usual rulings answer.
 */
function asksAboutSurroundings(context: AdjudicationContext): boolean {
  const type = context.intent.type;
  if (type !== 'improvise' && type !== 'talk' && type !== 'interact' && type !== 'search') {
    return false;
  }
  const said = lower(context.intent.text)
    .replace(/^\/me\s+/, '')
    .trim();
  if (!isQuestion(said)) return false;
  return !/^(?:so\s+|and\s+|ok(?:ay)?[,\s]+)?(?:can|could|may|might|should|would|will|shall|do|does|did)\b/.test(
    said,
  );
}

const WAYS = [
  'way',
  'exit',
  'door',
  'leave',
  'out',
  'down',
  'stairs',
  'passage',
  'path',
  'through',
];
const PEOPLE = ['who', 'anyone', 'anybody', 'someone', 'people', 'here with'];

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The answer, from what the party can see now: an object the question names (its visible
 * description), the ways out in view, who is here, or else the room as described to them. Never
 * an unseen object, a hidden thing, GM notes or what lies beyond an unexplored door.
 */
function surroundingsAnswer(context: AdjudicationContext, a: Analysis): string {
  const inView = context.scene.objects.filter(
    (object) => object.inRoom && !object.unseen && object.carriedBy === undefined,
  );
  const aimed = new Set(context.intent.targetIds);
  const subject = roomRequestDetails(a.text) ?? a.text;
  const named = inView.find((object) => aimed.has(object.id)) ?? mentioned(subject, inView);
  if (named) {
    // The committed state, as the rules read passage: open and broken let people through.
    const state =
      named.kind !== 'door'
        ? ''
        : named.state === 'broken'
          ? ' It has been broken open.'
          : objectBlocksPassage(named.state)
            ? ' It is shut.'
            : ' It stands open.';
    return `The ${named.name.toLowerCase()}: ${named.looksLike ?? named.description}${state}`;
  }
  const doors = inView.filter((object) => object.kind === 'door');
  if (has(a.text, WAYS) && doors.length > 0) {
    return `From here you can see ${listed(doors.map((door) => `the ${door.name.toLowerCase()}`))}.`;
  }
  const people = context.scene.creatures.filter(
    (creature) => creature.inRoom && creature.id !== context.actor.id,
  );
  if (has(a.text, PEOPLE) && people.length > 0) {
    return `Here with you: ${listed(people.map((creature) => creature.name))}.`;
  }
  const room = context.scene.room?.description ?? context.scene.locationName;
  const things = inView.map((object) => object.name.toLowerCase());
  return things.length > 0 ? `${room} You can make out ${listed(things)}.` : room;
}

export function mockAdjudicate(
  context: AdjudicationContext,
  notes: MockNotes = {},
): AdjudicationDecision {
  const parts = splitRoomRequest(context.intent.text);
  if (!parts) {
    return roomRequestDetails(context.intent.text) !== undefined
      ? answerObservation(context, notes)
      : adjudicateOne(context, notes);
  }

  // One ruling at a time. Keep the original declaration in the session and wait
  // for an explicit choice before using either clause or its targets.
  const answer = context.intent.clarification?.answer
    ?.trim()
    .toLowerCase()
    .replace(/[.!]+$/, '');
  if (!context.intent.clarification) {
    return {
      kind: 'ask_clarification',
      question:
        'Which should we do first? Reply “look” for your observation or “second” for your next request. Send the other separately.',
    };
  }
  const first = answer === 'look' || answer === 'first';
  if (!first && answer !== 'second')
    return { kind: 'decline', reason: 'Please send just the one action you want to try first.' };
  const text = first ? parts.look : parts.followUp;
  const chosen = {
    ...context,
    intent: { ...context.intent, text, targetIds: first ? [] : context.intent.targetIds },
  };
  if (first || isQuestion(text) || roomRequestDetails(text) !== undefined) {
    return answerObservation(chosen, notes);
  }
  if (!splitRoomRequest(text) && !QUALIFIES.test(text)) {
    return adjudicateOne(chosen, notes);
  }
  return { kind: 'decline', reason: 'Please send just the one action you want to try first.' };
}

/** An observation can request information, never an operation. An explicit listener
 * receives the question. Someone mentioned as a landmark is not a listener. */
function answerObservation(chosen: AdjudicationContext, notes: MockNotes): AdjudicationDecision {
  const text = lower(chosen.intent.text);
  // Match the session's dealsWith rule. A name alone cannot reach across rooms.
  const npcs = chosen.scene.creatures.filter(
    (c) => c.kind === 'npc' && (c.inRoom || (c.canHear && chosen.intent.targetIds.includes(c.id))),
  );
  const selected = npcs.filter((c) => chosen.intent.targetIds.includes(c.id));
  const listeners = selected.length ? selected : addressedListeners(text, npcs);
  const npc = listeners?.length === 1 ? listeners[0] : undefined;
  const a = { ...analyze(chosen), text };
  if (npc) {
    const reply = askAbout(chosen, { ...a, npc }, npc, notes);
    if (reply) return reply;
  }
  if (listeners || /\b(?:you|your)\b/.test(text)) {
    return { kind: 'decline', reason: 'Please ask that person directly in a separate action.' };
  }
  if (roomRequestDetails(text) === undefined && !asksAboutSurroundings(chosen)) {
    return {
      kind: 'decline',
      reason: 'Do you want to try that? Send the action separately if you do.',
    };
  }
  notes.answer = surroundingsAnswer(chosen, a);
  return resolve([], a, 'other');
}

function adjudicateOne(context: AdjudicationContext, notes: MockNotes): AdjudicationDecision {
  const a = analyze(context);
  const type = context.intent.type;
  const { npc, object } = a;

  const authored = authoredInteraction(context, a);
  if (authored === 'other') return resolve([], a, 'other');
  if (authored) {
    return authored.resolution === 'no-roll'
      ? {
          kind: 'resolve_without_roll',
          purpose: 'other',
          consequences: [],
          interactionId: authored.id,
        }
      : { kind: 'request_check', interactionId: authored.id };
  }

  if (npc && has(a.text, W.violence)) return violence(context, a, npc);
  if (npc && has(a.text, W.steal)) return steal(context, a, npc);
  if (npc) {
    const request = dialogueRequest(a);
    if (request) return dialogue(context, a, npc, request);
  }
  if (
    npc &&
    (type === 'talk' || type === 'persuade' || type === 'insight' || type === 'improvise')
  ) {
    const asked = askAbout(context, a, npc, notes);
    if (asked) return asked;
  }
  if (!npc && asksAboutSurroundings(context)) {
    notes.answer = surroundingsAnswer(context, a);
    return resolve([], a, 'other');
  }
  if (npc && type === 'insight') return insight(context, a, npc);
  if (npc && type === 'talk') return conversation(context, a, npc);
  if (npc && (type === 'persuade' || type === 'deceive' || type === 'intimidate')) {
    return social(context, a, npc);
  }
  if (object && (type === 'interact' || type === 'improvise' || type === 'search')) {
    if (type === 'search' && object.state !== 'locked') return searchHere(context, a);
    return objectInteraction(context, a, object);
  }
  if (type === 'search') return searchHere(context, a);
  if (npc && has(a.text, W.talk)) return social(context, a, npc);
  const improvised = improvise(context, a);
  if (improvised) return improvised;
  if (!context.intent.clarification) {
    return { kind: 'ask_clarification', question: line(a, a.voice.clarify, 'clarify') };
  }
  return { kind: 'decline', reason: line(a, a.voice.decline, 'decline') };
}

/**
 * The mock GM's interpretation (paths A and C): the committed outcome for the result, plus what
 * this GM's style adds inside the committed bounds.
 */
export function mockInterpret(context: InterpretationContext): Consequence[] {
  const { check, roll } = context;
  const a = analyze(context);
  const chosen: Consequence[] = [
    ...(roll.success ? check.outcomes.success : check.outcomes.failure),
  ];
  const traits = context.gm.traits;
  const within = (consequence: Consequence): boolean => {
    const npcAttitude =
      consequence.category === 'npc-attitude'
        ? context.scene.creatures.find((c) => c.id === consequence.npcId)?.attitude
        : undefined;
    return check.permitted.some((bound) => consequenceWithinBound(consequence, bound, npcAttitude));
  };
  const add = (consequence: Consequence): void => {
    if (!within(consequence)) return;
    if (chosen.some((existing) => JSON.stringify(existing) === JSON.stringify(consequence))) return;
    if (chosen.length >= 6) return;
    chosen.push(consequence);
  };

  if (roll.success && roll.margin >= 5) {
    // A great success: cinematic GMs push an attitude one more step and celebrate the actor.
    const attitudeIndex = chosen.findIndex((c) => c.category === 'npc-attitude');
    const shift = chosen[attitudeIndex];
    if (
      shift?.category === 'npc-attitude' &&
      traits.ruleOfCool >= 80 &&
      shift.attitude !== 'friendly'
    ) {
      const npc = context.scene.creatures.find((c) => c.id === shift.npcId);
      const better: Consequence = { ...shift, attitude: shiftedAttitude(shift.attitude, 1) };
      if (npc && within(better)) {
        chosen[attitudeIndex] = better;
        if (better.attitude === 'friendly') {
          for (const gift of friendlyGifts(context, a, npc)) add(gift as Consequence);
        }
      }
    }
    if (traits.ruleOfCool >= 70 && !context.actor.effects.includes('inspired')) {
      add({
        category: 'temporary-effect',
        targetId: context.actor.id,
        effect: 'inspired',
        apply: true,
      });
    }
  }
  if (roll.success && a.npc && traits.humor >= 80 && a.voice.nicknames.length > 0) {
    if (!a.voice.nicknames.includes(a.npc.name)) {
      add({ category: 'rename-entity', entityId: a.npc.id, name: pick(a.voice.nicknames, a.seed) });
    }
  }
  if (!roll.success && roll.margin <= -5 && harsh(context)) {
    add({
      category: 'temporary-effect',
      targetId: context.actor.id,
      effect: 'hindered',
      apply: true,
    });
  }
  return chosen;
}
