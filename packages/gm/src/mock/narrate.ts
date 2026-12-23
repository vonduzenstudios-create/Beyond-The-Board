import { attitudeRank, type Consequence } from '@btb/rules';
import type { Condition } from '@btb/content';
import type { InterpretationContext } from '../context';
import {
  combatGuidance,
  leadGuidance,
  handoutPointer,
  outcomeLine,
  type NarratedOutcome,
  type NarrationContext,
} from '../narration';
import { isQuestion } from '../local-rulings';
import type { MockNotes } from './brain';
import { fill, pick, voiceFor, type Voice } from './voices';

/**
 * The mock GM's narration: the GM's voice around the confirmed facts. Reads only the narration
 * context, so it can say nothing the recipients may not know.
 */
export function mockNarration(context: NarrationContext, notes: MockNotes = {}): string {
  const guidance = combatGuidance(context) ?? leadGuidance(context);
  if (guidance) return guidance;
  const recall = notes.recall;
  const voice = voiceFor(context.gm);
  const seed = `${context.gm.id}:${context.adjudicationId}`;
  const aimed = new Set(context.intent.targetIds);
  const target =
    context.scene.creatures.find((c) => aimed.has(c.id))?.name ??
    context.scene.objects.find((o) => aimed.has(o.id))?.name ??
    'it';
  const values = {
    actor: context.actor.name,
    location: context.scene.locationName,
    target,
    object: (
      context.scene.objects.find((o) => aimed.has(o.id))?.name ??
      context.scene.objects[0]?.name ??
      'door'
    ).toLowerCase(),
  };
  const say: Say = (bank, slot, extra = {}) =>
    fill(pick(bank, `${seed}:${slot}`), { ...values, ...extra });
  const concise = context.verbosity === 'concise';
  const descriptive = context.verbosity === 'descriptive';
  // Paragraphs: the scene, the roll and what it meant, what changed, and the hand-back.
  const lead: string[] = [];
  const result: string[] = [];
  const changes: string[] = [];
  const end: string[] = [];
  const paragraphs = (): string =>
    [lead, result, changes, end]
      .map((part) => part.filter((line) => line.length > 0).join(' '))
      .filter((paragraph) => paragraph.length > 0)
      .join('\n\n');

  const conversation = context.intent.type === 'talk';
  if (!concise && !conversation) lead.push(say(voice.opener, 'opener'));

  if (context.ending.reason === 'declined') {
    result.push(context.declineReason ?? say(voice.decline, 'decline'));
    end.push(say(voice.closer, 'closer'));
    return paragraphs();
  }
  if (context.ending.status !== 'resolved') {
    result.push(context.ending.notice);
    end.push(say(voice.closer, 'closer'));
    return paragraphs();
  }

  // The dice are already on the table (the transcript shows the roll once); the GM says what
  // the result means.
  const rolled = context.roll !== undefined && context.check !== undefined;
  if (context.roll && context.check) {
    if (descriptive) {
      lead.push(say(context.roll.success ? voice.diceSuccess : voice.diceFailure, 'dice'));
    }
    if (context.interactionText === undefined) {
      result.push(context.roll.success ? context.check.successText : context.check.failureText);
    }
  }
  // The author's words for what happened are read as written (ADR 0024, R3).
  if (context.interactionText !== undefined) result.push(context.interactionText);

  for (const outcome of context.outcomes) {
    changes.push(narrateOutcome(outcome, voice, say));
  }
  const repeated =
    !rolled && context.outcomes.length === 0 && context.interactionText === undefined
      ? repeatedTopic(context, recall)
      : undefined;
  if (repeated) {
    result.push(`${repeated.name}: "${repeated.text}"`);
  } else if (
    notes.answer !== undefined &&
    !rolled &&
    context.outcomes.length === 0 &&
    context.interactionText === undefined
  ) {
    result.push(notes.answer);
  } else if (!rolled && context.outcomes.length === 0 && context.interactionText === undefined) {
    result.push(
      context.intent.type === 'search'
        ? say(voice.nothingFound, 'nothing')
        : context.intent.type === 'talk' && context.scene.creatures.length > 0
          ? isQuestion(context.intent.text)
            ? say(voice.conversation, 'conversation')
            : say(voice.acknowledge, 'acknowledge')
          : say(voice.success, 'no-roll'),
    );
  }
  for (const objective of context.objectivesCompleted) {
    end.push(say(voice.objective, 'objective', { objective }));
  }
  if (context.adventureEnding) end.push(context.adventureEnding);
  if (!conversation) end.push(say(voice.closer, 'closer'));
  return paragraphs();
}

type MockRecall = NonNullable<MockNotes['recall']>;

type Say = (bank: readonly string[], slot: string, extra?: Record<string, string>) => string;

/**
 * A question to an NPC about something it already told (ADR 0024, R4): its words again, for the
 * NPC and topic the adjudication matched (`recall`), never a second reading of the question, and
 * whether the NPC was picked on the board or named in the words. Eligibility is that exact telling
 * (ADR 0027): one the actor alone heard in private is repeated only in a private narration, never
 * at the table, whoever else may have said the same words. The words must also be among what this
 * narration's audience knows. In a `lean` context the adjudication has no authored words, and the
 * generic lines are used.
 */
function repeatedTopic(
  context: NarrationContext,
  recall: MockRecall | undefined,
): { name: string; text: string } | undefined {
  if (!recall?.says) return undefined;
  if (recall.inPrivate && context.audience.kind !== 'character') return undefined;
  const npc = context.scene.creatures.find((c) => c.id === recall.npcId);
  if (!npc) return undefined;
  return context.known.some((thing) => thing.text === recall.says)
    ? { name: npc.name, text: recall.says }
    : undefined;
}
/** One outcome in the GM's voice, followed by the plain fact so the result is never ambiguous. */
function narrateOutcome(outcome: NarratedOutcome, voice: Voice, say: Say): string {
  switch (outcome.kind) {
    case 'attitude': {
      const warmer = attitudeRank(outcome.to) > attitudeRank(outcome.from);
      const flourish = say(warmer ? voice.warmer : voice.colder, `attitude:${outcome.name}`, {
        target: outcome.name,
      });
      return `${flourish} (${outcomeLine(outcome)})`;
    }
    case 'discovery':
      // Its clue, or only its name when an NPC's words just said it (task #87).
      return `${say(voice.discovery, 'discovery')} ${outcome.clue ?? `${outcome.name}.`}${handoutPointer(outcome)}`;
    case 'object':
      return outcome.to === 'open' || outcome.to === 'broken'
        ? `${say(voice.door, `door:${outcome.name}`, { object: outcome.name.toLowerCase(), state: outcome.to })} ${outcomeLine(outcome)}`
        : outcomeLine(outcome);
    default:
      return outcomeLine(outcome);
  }
}

/**
 * Path C: the mock writes narration together with its interpretation, from the narration-safe
 * interpretation context and the consequences it chose. The orchestrator holds it back until the
 * consequences are committed and drops it if any of them did not apply.
 */
export function predictedNarrationContext(
  context: InterpretationContext,
  consequences: readonly Consequence[],
): NarrationContext {
  const nameOf = (id: string): string =>
    context.scene.creatures.find((c) => c.id === id)?.name ??
    context.scene.objects.find((o) => o.id === id)?.name ??
    (id === context.actor.id ? context.actor.name : id);
  const outcomes: NarratedOutcome[] = [];
  for (const consequence of consequences) {
    switch (consequence.category) {
      case 'npc-attitude': {
        const from = context.scene.creatures.find((c) => c.id === consequence.npcId)?.attitude;
        if (from)
          outcomes.push({
            kind: 'attitude',
            name: nameOf(consequence.npcId),
            from,
            to: consequence.attitude,
          });
        break;
      }
      case 'discovery': {
        const secret = context.scene.secrets.find((s) => s.id === consequence.secretId);
        if (secret) {
          outcomes.push({
            kind: 'discovery',
            name: secret.name,
            clue: secret.clue,
            ...(consequence.knownBy === 'actor' ? { knownBy: context.actor.name } : {}),
            private: consequence.private,
          });
        }
        break;
      }
      case 'environment':
        outcomes.push({
          kind: 'object',
          name: nameOf(consequence.objectId),
          to: consequence.state,
        });
        break;
      case 'temporary-effect':
        outcomes.push({
          kind: 'effect',
          name: nameOf(consequence.targetId),
          effect: consequence.effect,
          applied: consequence.apply,
        });
        break;
      case 'rename-entity':
        outcomes.push({
          kind: 'renamed',
          from: nameOf(consequence.entityId),
          to: consequence.name,
        });
        break;
      case 'custody': {
        const objectName = nameOf(consequence.item.objectId).toLowerCase();
        outcomes.push({
          kind: 'custody',
          item:
            consequence.item.kind === 'key' ? `the key to the ${objectName}` : `the ${objectName}`,
          from: consequence.from ? nameOf(consequence.from) : null,
          to: nameOf(consequence.to),
        });
        break;
      }
      case 'set-state': {
        const variable = context.adventure.state.find((v) => v.id === consequence.id);
        if (variable?.visibility === 'party') {
          outcomes.push({ kind: 'state', label: variable.label, value: consequence.value });
        }
        break;
      }
      case 'tell':
        // Never combined: a told topic's text is not in a narration-safe context.
        break;
      case 'escort':
        outcomes.push({
          kind: 'escort',
          name: nameOf(consequence.npcId),
          leader: nameOf(consequence.leaderId),
          change: 'started',
        });
        break;
      case 'end-escort': {
        const leader = context.scene.creatures.find((c) => c.id === consequence.npcId)?.following;
        outcomes.push({
          kind: 'escort',
          name: nameOf(consequence.npcId),
          leader: leader ? nameOf(leader) : 'the party',
          change: 'ended',
          reason: 'released',
        });
        break;
      }
      default:
        outcomes.push({
          kind: 'fact',
          category: consequence.category,
          text: consequence.text,
          ...(consequence.knownBy === 'actor' ? { knownBy: context.actor.name } : {}),
          private: consequence.private,
        });
    }
  }
  return {
    adjudicationId: context.adjudicationId,
    gm: context.gm,
    tone: context.settings.narrativeTone,
    verbosity: context.settings.verbosity,
    actor: { id: context.actor.id, name: context.actor.name },
    intent: {
      type: context.intent.type,
      text: context.intent.text,
      targetIds: [...context.intent.targetIds],
    },
    ending: { status: 'resolved', reason: 'resolved', notice: '' },
    check: {
      ability: context.check.ability,
      ...(context.check.skill ? { skill: context.check.skill } : {}),
      ...(context.roll.shownDc !== undefined ? { dc: context.roll.shownDc } : {}),
      successText: context.check.successText,
      failureText: context.check.failureText,
    },
    roll: {
      total: context.roll.total,
      success: context.roll.success,
      kept: context.roll.kept,
      method: context.roll.method,
      initiatedBy: context.roll.initiatedBy,
    },
    outcomes,
    unapplied: 0,
    scene: {
      locationName: context.scene.locationName,
      room: context.scene.room,
      creatures: context.scene.creatures
        .filter((c) => context.intent.targetIds.includes(c.id) || c.inRoom)
        .map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description,
          effects: [...c.effects],
          inRoom: c.inRoom,
          regionNames: [...c.regionNames],
          ...(c.carrying ? { carrying: [...c.carrying] } : {}),
          ...(c.handedOver
            ? { handedOver: c.handedOver.map((h) => ({ item: h.item, heldBy: [...h.heldBy] })) }
            : {}),
          ...(c.following ? { following: nameOf(c.following) } : {}),
        })),
      objects: context.scene.objects
        .filter((o) => context.intent.targetIds.includes(o.id) || o.inRoom)
        .map((o) => ({
          id: o.id,
          name: o.name,
          state: o.state,
          inRoom: o.inRoom,
          regionNames: [...o.regionNames],
        })),
    },
    known: context.known
      .filter((thing) => thing.kind === 'discovery' && thing.knownBy === 'party')
      .map((thing) => ({ title: thing.title, text: thing.text })),
    // Announced only when the proposal provably completes it (see predictedComplete); the
    // engine records the real completion (ADR 0023, ADR 0024).
    objectivesCompleted: context.adventure.objectives
      .filter(
        (objective) =>
          objective.visibility === 'party' &&
          !context.adventure.progress.objectivesCompleted.includes(objective.id) &&
          objective.completeWhen !== undefined &&
          predictedComplete(context, consequences, objective.completeWhen) === true,
      )
      .map((objective) => objective.text),
    adventureEnding: null,
    recent: context.recent,
    audience: { kind: 'party' },
  };
}

/**
 * Whether a condition will hold once the proposal applies, as far as the context can tell:
 * `true`, `false`, or `undefined` when it cannot tell (three-valued, so `not` of an unknown stays
 * unknown). Reads declared state, object states in the scene and completed objectives, with the
 * proposal's own changes; anything else (custody, knowledge, attitudes, presence) is unknown. A
 * preview for the mock narrator only: it never announces what it cannot prove.
 */
export function predictedComplete(
  context: InterpretationContext,
  consequences: readonly Consequence[],
  condition: Condition,
): boolean | undefined {
  const recurse = (inner: Condition) => predictedComplete(context, consequences, inner);
  if ('all' in condition) {
    const results = condition.all.map(recurse);
    if (results.includes(false)) return false;
    return results.every((result) => result === true) ? true : undefined;
  }
  if ('any' in condition) {
    const results = condition.any.map(recurse);
    if (results.includes(true)) return true;
    return results.every((result) => result === false) ? false : undefined;
  }
  if ('not' in condition) {
    const inner = recurse(condition.not);
    return inner === undefined ? undefined : !inner;
  }
  if ('state-is' in condition) {
    const [id, value] = condition['state-is'];
    const set = consequences.filter((c) => c.category === 'set-state' && c.id === id).at(-1);
    const now = set?.category === 'set-state' ? set.value : context.adventure.progress.state[id];
    return now === undefined ? undefined : now === value;
  }
  if ('object-state' in condition) {
    const [id, value] = condition['object-state'];
    const changed = consequences
      .filter((c) => c.category === 'environment' && c.objectId === id)
      .at(-1);
    const now =
      changed?.category === 'environment'
        ? changed.state
        : context.scene.objects.find((object) => object.id === id)?.state;
    return now === undefined ? undefined : now === value;
  }
  if ('objective-done' in condition) {
    return context.adventure.progress.objectivesCompleted.includes(condition['objective-done'])
      ? true
      : undefined;
  }
  return undefined;
}
