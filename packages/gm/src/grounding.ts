import { adventureAt } from '@btb/session';
import type { InteractiveObject } from '@btb/content';
import { isCombatQuestion } from '@btb/core';
import type { GameEvent, Holder } from '@btb/protocol';
import { objectBlocksPassage } from '@btb/rules';
import {
  isObjectVisibleToParty,
  proseUnmasks,
  objectConcealed,
  regionIdsOf,
  type AdjudicationRecord,
  type HolderKey,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import { creatureName, knownThings } from './context';
import { possessionProblem } from './possession-prose';

/**
 * A check of GM prose against engine facts, before the table reads it (docs/AI_GM_SPEC.md,
 * "Grounding"). Engine facts outrank prose: a reply that contradicts them is not shown, and the
 * orchestrator falls back to a narration built from the facts. It is deliberately narrow, a few
 * contradictions the playtests showed, and errs towards the fallback:
 *
 * - naming a hidden door the party has not found;
 * - saying a shut door opened, or that a door the party knows is still hidden;
 * - moving an NPC who is in another room into this one;
 * - having a creature still hold an item the party saw it hand over (ADR 0024, R4: the ownership
 *   record outranks descriptions and earlier prose);
 * - naming what a disguised creature really is before the audience has seen through it (ADR 0024,
 *   R5);
 * - talking about the GM in the third person;
 * - using the engine's own vocabulary (outcome lists, schemas, field names) inside the fiction.
 *
 * Provenance: `implementation`.
 */

const SENTENCE = '[^.!?\\n]{0,60}';
const esc = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function wordsFor(object: InteractiveObject): string[] {
  return [object.name.toLowerCase(), ...object.aliases].filter((word) => word.length >= 4);
}

function anyOf(words: readonly string[]): string {
  return `(?:${words.map(esc).join('|')})`;
}

const OPENED =
  '(?:swings? open|stands? open|is open|was open|slides? (?:aside|open)|opens|opened|lies open|grinds open|gives way)';
const HIDDEN =
  "(?:still hidden|remains? hidden|stays? hidden|no sign|nowhere to be|cannot find|can't find|could not find|couldn't find|is not there|isn't there|vanishe[sd]|hidden again|undiscovered)";
const ARRIVES =
  '(?:walks|steps|comes|crosses|hurries|shuffles|kneels|crouches|joins you|stands beside you|is beside you|next to you|at your side|runs (?:his|her|their) hands?|presses|examines|studies the)';

/** Words of the machinery, never of the world. Generic, not tied to any adventure. */
const INTERNAL =
  /\b(?:outcomes? (?:list|array)|consequences? (?:list|array)|the engine|schema|json|adjudications?|preconditions?|successtext|failuretext|targetids|stageref|yourattack|sneakattacknow|sneakonlyaftersteadyaim|cansteadyaim|inreachof|actorturn|actionused|movementleftfeet|canmovenow|availabledash|speedfeet|declaredaction|distancefeet|hit:\s*(?:false|true)|permitted consequences?|ruling notice)\b/;

export function groundingProblem(
  world: SessionWorld,
  state: SessionState,
  record: AdjudicationRecord,
  text: string,
  outcomes: readonly GameEvent[] = [],
  audience: Holder = { kind: 'party' },
): string | undefined {
  const prose = text.toLowerCase().replace(/[’']/g, "'");
  const actor = state.creatures[record.actorId];
  if (!actor) return undefined;
  const paralyzed = state.encounter?.effects?.some(
    (e) => e.kind === 'paralyzed' && e.targetId === record.actorId,
  );
  // Catch a stale answer after Dash or an attack before it reaches chat or speech.
  // A general SRD explanation may mention either action, so reject only direct offers.
  const turn = state.encounter?.turn;
  if (
    turn?.creatureId === record.actorId &&
    (paralyzed || !turn.movementLeftFeet) &&
    record.intentType === 'talk' &&
    !record.targetIds.length &&
    isCombatQuestion(record.text)
  ) {
    const fixed =
      paralyzed ||
      turn.aimed ||
      state.encounter?.effects?.some((e) => e.kind === 'grapple' && e.targetId === record.actorId);
    const offer =
      /\byou (?:still )?(?:can|may|could) (?:still |now )?(?:move|walk|step|reposition|retreat)\b|\b(?:move|walk|reposition) or end your turn\b/;
    if (
      prose
        .split(/[.!?]/)
        .some(
          (sentence) =>
            offer.test(sentence) &&
            !/\b(?:next turn|on your next|if|once|after|when|teleport|misty step)\b/.test(
              sentence,
            ) &&
            (fixed || !/\bdash\b/.test(sentence)),
        )
    )
      return 'It offers movement with zero feet remaining this turn.';
  }
  if (
    turn?.creatureId === record.actorId &&
    turn.actionUsed &&
    !(turn.lightWeapon && /\b(?:light weapon|nick|off[ -]?hand)\b/.test(prose)) &&
    record.intentType === 'talk' &&
    !record.targetIds.length &&
    isCombatQuestion(record.text) &&
    /\b(?:your action (?:is |remains )(?:still )?(?:unspent|unused|available)|you (?:still )?(?:can|may) (?:still )?(?:attack|dash|take (?:the |an? )?(?:attack|dash) action))\b/.test(
      prose,
    )
  ) {
    return 'It offers an action already spent this turn.';
  }
  // Spell selection also works through text and Dictate. Never tell a player
  // that the only way to cast is to click through the Spellbook.
  if (
    turn?.creatureId === record.actorId &&
    record.intentType === 'talk' &&
    !record.targetIds.length &&
    isCombatQuestion(record.text) &&
    /\b(?:cast|casting|spells?|cantrips?|spellbook)\b/i.test(record.text) &&
    /\b(?:you (?:can't|cannot) cast [^.!?\n]{0,55}by (?:speaking|saying|typing|dictating)|(?:must|have to|can only|need to) click|only (?:works? )?by clicking|(?:can't|cannot) (?:type|dictate|tell me|say) [^.!?\n]{0,32}(?:cast|spell))\b/.test(
      prose,
    )
  ) {
    return 'It incorrectly requires clicking to cast.';
  }
  const opened = new Set(
    outcomes.flatMap((event) =>
      event.type === 'ObjectStateChanged' && !objectBlocksPassage(event.payload.to)
        ? [event.payload.objectId]
        : [],
    ),
  );

  // What the audience already knows word for word (an NPC's told line, a found clue) is not news,
  // and a word that also names something the party can see ("board", "gold") names that instead.
  const unheard = withoutKnownText(world, state, record.actorId, prose, audience, outcomes);
  const seenWords = new Set(
    adventureAt(world, actor.locationId)
      .objects.filter(
        (object) =>
          object.locationId === actor.locationId &&
          !objectConcealed(world, state, object) &&
          isObjectVisibleToParty(world, state, object),
      )
      .flatMap(wordsFor),
  );

  for (const object of adventureAt(world, actor.locationId).objects) {
    if (object.locationId !== actor.locationId) continue;
    const words = wordsFor(object);
    if (words.length === 0) continue;
    const hidden = objectConcealed(world, state, object);
    if (hidden) {
      const own = words.filter((word) => !seenWords.has(word));
      if (own.length > 0 && new RegExp(`\\b${anyOf(own)}\\b`).test(unheard)) {
        return `It names ${object.id}, which the party has not found.`;
      }
      continue;
    }
    if (!isObjectVisibleToParty(world, state, object) && !record.targetIds.includes(object.id)) {
      continue;
    }
    const current = state.objects[object.id]?.state ?? object.state;
    if (
      object.place.kind === 'door' &&
      objectBlocksPassage(current) &&
      !opened.has(object.id) &&
      new RegExp(`\\b${anyOf(words)}\\b${SENTENCE}\\b${OPENED}`).test(prose)
    ) {
      return `It says ${object.id} opened, but it is ${current}.`;
    }
    if (
      object.concealedBy !== undefined &&
      (new RegExp(`\\b${anyOf(words)}\\b${SENTENCE}${HIDDEN}`).test(prose) ||
        new RegExp(`${HIDDEN}${SENTENCE}\\b${anyOf(words)}\\b`).test(prose))
    ) {
      return `It says ${object.id} is hidden, but the party already knows it.`;
    }
  }

  const here = new Set(regionIdsOf(world, actor));
  for (const creature of Object.values(state.creatures)) {
    if (creature.faction === 'party' || creature.locationId !== actor.locationId) continue;
    if (regionIdsOf(world, creature).some((id) => here.has(id))) continue;
    const name = creatureName(world, state, creature).toLowerCase();
    const first = name.split(/\s+/).filter((word) => !['old', 'the', 'a'].includes(word))[0];
    const names = [name, ...(first && first.length >= 3 ? [first] : [])];
    if (new RegExp(`\\b${anyOf(names)}\\b${SENTENCE}\\b${ARRIVES}`).test(prose)) {
      return `It moves ${creature.entityId}, who is in another room.`;
    }
  }

  const unmasked = disguiseProblem(world, state, prose, audience);
  if (unmasked) return unmasked;

  const possession = possessionProblem(world, state, actor.locationId, text);
  if (possession) return possession;

  const internal = INTERNAL.exec(prose);
  if (internal) return `It uses internal wording ("${internal[0]}").`;

  const gm = state.gameMasterId ? world.content.gameMasters.get(state.gameMasterId) : undefined;
  if (
    /\bthe (?:gm|game master)\b/.test(prose) ||
    (gm && new RegExp(`\\b${esc(gm.name.toLowerCase())}\\b`).test(prose))
  ) {
    return 'It talks about the GM in the third person.';
  }
  return undefined;
}

/**
 * Prose that names what a disguised creature really is while the disguise still fools the audience
 * (ADR 0024, R5). The truth reaches the table only when the secret that reveals it is found.
 */
function disguiseProblem(
  world: SessionWorld,
  state: SessionState,
  prose: string,
  audience: Holder,
): string | undefined {
  const id = proseUnmasks(world, state, prose, holdersFor(audience));
  return id ? `It names what ${id} really is, which the audience has not discovered.` : undefined;
}

/** Whose knowledge counts for a narration heard by this audience. */
export function holdersFor(audience: Holder): HolderKey[] {
  return audience.kind === 'party' ? ['party'] : ['party', `character:${audience.characterId}`];
}

/** A text's sentences, each with its closing punctuation and any closing quote. */
function sentencesOf(text: string): string[] {
  return text.match(/[^.!?]+(?:[.!?]+["”']?|$)/g) ?? [];
}

/**
 * A sentence as said, split for comparing with what the audience knows: `body`, lower case and
 * without a leading "Name:" tag, quotation marks or surrounding space, and `tag`, the text before
 * that colon ('' if none). The tag is never exempt: it is grounded like any other prose, so
 * "Behind the loose stone: <a known line>" still names the stone.
 */
function splitSentence(sentence: string): { tag: string; body: string } {
  const said = sentence.toLowerCase().replace(/[’']/g, "'").trim();
  const tagged = /^([a-z][a-z' -]{0,40}):\s*/.exec(said);
  const tag = tagged ? tagged[1]! : '';
  const body = (tagged ? said.slice(tagged[0].length) : said)
    .replace(/^["“”']+|["“”']+$/g, '')
    .trim();
  return { tag, body };
}

/**
 * The prose without the sentences the audience already knows word for word: a whole sentence of
 * a line an NPC told them, or of a clue they found (the slice, issue #95). Repeating an NPC's own
 * line, which may mention gold or a box in passing, reveals nothing new. Only whole sentences are
 * exempt: a sentence that embeds or extends a known one ("The hidden switch is under a loose
 * stone." when the party knows "A loose stone.") is still checked. Known means known to this
 * narration's audience: the party, or the party and the one character a private narration is for.
 */
function withoutKnownText(
  world: SessionWorld,
  state: SessionState,
  actorId: string,
  prose: string,
  audience: Holder,
  outcomes: readonly GameEvent[],
): string {
  const holder = audience.kind === 'character' ? audience.characterId : actorId;
  const lines = knownThings(world, state, holder)
    .filter((thing) => audience.kind === 'character' || thing.knownBy === 'party')
    .map((thing) => thing.text);
  // ADR 0027: the table hears a non-private line addressed to one character.
  // Only that adjudication's exact testimony or clue is public here. Do not
  // carry it over or grant the party that character's in-world knowledge.
  if (
    audience.kind === 'party' &&
    !outcomes.some(
      (event) =>
        (event.type === 'TopicTold' ||
          event.type === 'SecretDiscovered' ||
          event.type === 'FactRecorded') &&
        event.payload.private,
    )
  ) {
    for (const event of outcomes) {
      if (event.type === 'TopicTold' || event.type === 'SecretDiscovered') {
        if (
          event.payload.holder.kind !== 'character' ||
          event.payload.holder.characterId !== actorId ||
          event.payload.private !== false
        )
          continue;
        lines.push(event.type === 'TopicTold' ? event.payload.text : event.payload.clue);
      }
    }
  }
  const known = new Set(
    lines
      .flatMap((text) => sentencesOf(text).map((sentence) => splitSentence(sentence).body))
      .filter((sentence) => sentence.length > 0),
  );
  return sentencesOf(prose)
    .map((sentence) => {
      const { tag, body } = splitSentence(sentence);
      // A known line is dropped; whatever tags it stays and is checked.
      return known.has(body) ? tag : sentence;
    })
    .join(' ');
}
