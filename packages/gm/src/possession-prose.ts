import { itemKey, type AdventureItemRef as ItemRef } from '@btb/rules';
import {
  shownName,
  trueName,
  visiblePossessions,
  type CreatureRecord,
  type SessionState,
  type SessionWorld,
} from '@btb/session';

/**
 * Prose that has a creature still holding something it was seen to hand over (ADR 0024, R4b).
 * The ownership record outranks every description and every earlier line of prose. The check is
 * generic: it reads the creature names, the item's own name and the words its authored `looks`
 * used ("a ring of keys at the belt"), and it follows a pronoun back to the creature last named.
 * It knows no adventure, no character and no item by name. Provenance: `implementation`.
 */

const HOLDS =
  '(?:holds?|holding|clutch(?:es|ing|ed)?|grips?|gripping|gripped|grip on|clasps?|clasping|clasped|carr(?:y|ies|ying|ied)|cradles?|cradling|jangles?|jangling|wears?|wearing|keeps?|keeping|still has|has still|clings? to|held|fiddles with)';

/** Words after which an authored `looks` stops naming the thing and says where it is. */
const WHERE =
  /\s(?:at|on|in|around|round|from|under|over|by|with|beside|behind|across|against|upon|inside|tucked|hanging|hung|tied|slung|about)\s/;

const PRONOUN = /\b(?:he|she|they|his|her|their|him|them)\b/;
/** "you" (or "your hand") as the subject just before the verb: the party holds it. */
const PARTY_TALK = /\byour?(?:\s+\w+)?\s+$/;
const STOP = new Set(['the', 'and', 'with', 'that', 'this', 'from', 'some', 'small', 'large']);

const esc = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((word) => word.length >= 4 && !STOP.has(word));
}

/**
 * How prose can refer to a creature: its whole name and its first proper word, both what the party
 * calls it and, for a disguised creature, what it really is (ADR 0024, R5).
 */
function namesOf(world: SessionWorld, state: SessionState, creature: CreatureRecord): string[] {
  const names = new Set<string>();
  for (const whole of [shownName(world, state, creature), trueName(world, creature)]) {
    const name = whole.toLowerCase();
    const first = name.split(/\s+/).filter((word) => !['old', 'the', 'a', 'an'].includes(word))[0];
    names.add(name);
    if (first && first.length >= 3 && first !== name) names.add(first);
  }
  return [...names];
}

/** The words that can name an item: its object's name and aliases, "key" for a key, its looks. */
function itemWords(world: SessionWorld, item: ItemRef, looks: string | undefined): string[] {
  const object = world.adventure.objects.find((candidate) => candidate.id === item.objectId);
  const own =
    item.kind === 'key'
      ? ['key', 'keys']
      : object
        ? [object.name.toLowerCase(), ...object.aliases].filter((word) => word.length >= 4)
        : [];
  const described = looks ? words(` ${looks.toLowerCase()} `.split(WHERE)[0] ?? '') : [];
  return [...new Set([...own, ...described])];
}

/** What a creature was authored as carrying, by item key (its `looks`). */
function authoredLooks(world: SessionWorld, creatureId: string): Map<string, string> {
  const placement = world.adventure.placements.find((p) => p.entityId === creatureId);
  return new Map(
    (placement?.npc?.carrying ?? []).map((entry) => [itemKey(entry.item), entry.looks]),
  );
}

interface Giver {
  readonly id: string;
  readonly names: readonly string[];
  readonly items: readonly { readonly key: string; readonly words: readonly string[] }[];
}

/** The creatures at this location that the party saw hand something over, and what. */
function giversAt(
  world: SessionWorld,
  state: SessionState,
  locationId: string | undefined,
): Giver[] {
  const givers: Giver[] = [];
  for (const creature of Object.values(state.creatures)) {
    if (locationId !== undefined && creature.locationId !== locationId) continue;
    const { handedOver } = visiblePossessions(world, state, creature.entityId);
    if (handedOver.length === 0) continue;
    const looks = authoredLooks(world, creature.entityId);
    const items = handedOver
      .map(({ item }) => ({
        key: itemKey(item),
        words: itemWords(world, item, looks.get(itemKey(item))),
      }))
      .filter((entry) => entry.words.length > 0);
    if (items.length > 0)
      givers.push({ id: creature.entityId, names: namesOf(world, state, creature), items });
  }
  return givers;
}

function sentencesOf(text: string): string[] {
  return text.match(/[^.!?\n]+[.!?]*["”’']?\s*|\n+/g) ?? [];
}

/**
 * Finds the sentences that have a giver still holding what it handed over. A sentence names its
 * holder outright, or refers to the creature last named with a pronoun. Text the party speaks
 * ("you hold the ring") is never about the giver.
 */
function contradictions(
  world: SessionWorld,
  state: SessionState,
  locationId: string | undefined,
  text: string,
): { sentence: string; giver: string; item: string }[] {
  const givers = giversAt(world, state, locationId);
  if (givers.length === 0) return [];
  const everyone = Object.values(state.creatures).map((creature) => ({
    id: creature.entityId,
    pattern: new RegExp(`\\b(?:${namesOf(world, state, creature).map(esc).join('|')})\\b`),
  }));
  const holds = new RegExp(`\\b${HOLDS}\\b`);
  const found: { sentence: string; giver: string; item: string }[] = [];
  let lastNamed: string | undefined;
  for (const sentence of sentencesOf(text)) {
    const lower = sentence.toLowerCase().replace(/[’']/g, "'");
    const named = everyone.filter((entry) => entry.pattern.test(lower)).map((entry) => entry.id);
    const subject =
      named.length > 0 ? named : lastNamed !== undefined && PRONOUN.test(lower) ? [lastNamed] : [];
    if (named.length > 0) lastNamed = named.at(-1);
    const verb = holds.exec(lower);
    if (!verb) continue;
    const after = lower.slice(verb.index);
    for (const giver of givers) {
      if (!subject.includes(giver.id)) continue;
      // The holder comes before the verb (or is a pronoun), and no "you" sits between them.
      const ref = new RegExp(`\\b(?:${giver.names.map(esc).join('|')})\\b`).exec(lower);
      const start = ref ? ref.index : (PRONOUN.exec(lower)?.index ?? verb.index);
      if (start > verb.index || PARTY_TALK.test(lower.slice(start, verb.index))) continue;
      for (const item of giver.items) {
        if (new RegExp(`\\b(?:${item.words.map(esc).join('|')})\\b`).test(after)) {
          found.push({ sentence, giver: giver.id, item: item.key });
          break;
        }
      }
    }
  }
  return found;
}

/** The first contradiction of the ownership record in this prose, as a retry reason. */
export function possessionProblem(
  world: SessionWorld,
  state: SessionState,
  locationId: string,
  text: string,
): string | undefined {
  const [first] = contradictions(world, state, locationId, text);
  return first
    ? `It has ${first.giver} still holding ${first.item}, which it handed over.`
    : undefined;
}

/**
 * Earlier prose with every sentence the ownership record now contradicts left out, so a stale
 * line ("he grips his keys", true before the handover or simply wrong) is never fed back to the
 * GM as part of the conversation and repeated. Everything else is kept as the table heard it.
 */
export function withoutStalePossessions(
  world: SessionWorld,
  state: SessionState,
  text: string,
): string {
  const stale = new Set(contradictions(world, state, undefined, text).map((c) => c.sentence));
  if (stale.size === 0) return text;
  return sentencesOf(text)
    .filter((sentence) => !stale.has(sentence))
    .join('')
    .trim();
}
