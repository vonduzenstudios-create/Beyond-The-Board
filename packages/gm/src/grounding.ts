import type { InteractiveObject } from '@btb/content';
import type { GameEvent, Holder } from '@btb/protocol';
import { objectBlocksPassage } from '@btb/rules';
import {
  disguiseHolds,
  disguiseOf,
  isObjectVisibleToParty,
  trueName,
  objectConcealed,
  regionIdsOf,
  type AdjudicationRecord,
  type SessionState,
  type SessionWorld,
} from '@btb/session';
import { creatureName } from './context';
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
  /\b(?:outcomes? (?:list|array)|consequences? (?:list|array)|the engine|schema|json|adjudications?|preconditions?|successtext|failuretext|targetids|stageref|permitted consequences?|ruling notice)\b/;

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
  const opened = new Set(
    outcomes.flatMap((event) =>
      event.type === 'ObjectStateChanged' && !objectBlocksPassage(event.payload.to)
        ? [event.payload.objectId]
        : [],
    ),
  );

  for (const object of world.adventure.objects) {
    if (object.locationId !== actor.locationId) continue;
    const words = wordsFor(object);
    if (words.length === 0) continue;
    const named = new RegExp(`\\b${anyOf(words)}\\b`);
    const hidden = objectConcealed(world, state, object);
    if (hidden) {
      if (named.test(prose)) return `It names ${object.id}, which the party has not found.`;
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
 * (ADR 0024, R5): its true name, or the name of its kind, as whole words. A word the disguise itself
 * uses never counts ("the old woman" may be both what it seems and part of what it is). The truth
 * reaches the table only when the secret that reveals it is found.
 */
function disguiseProblem(
  world: SessionWorld,
  state: SessionState,
  prose: string,
  audience: Holder,
): string | undefined {
  const holders =
    audience.kind === 'party'
      ? (['party'] as const)
      : (['party', `character:${audience.characterId}`] as const);
  for (const creature of Object.values(state.creatures)) {
    if (!disguiseHolds(world, state, creature.entityId, holders)) continue;
    const disguise = disguiseOf(world, creature.entityId)!;
    const cover = `${disguise.name} ${disguise.description}`.toLowerCase();
    const names = [
      trueName(world, creature),
      world.content.creatures.get(creature.templateId)?.name,
    ]
      .filter((name): name is string => name !== undefined)
      .map((name) => name.toLowerCase().replace(/[’']/g, "'"))
      .filter((name) => name.length >= 3 && !new RegExp(`\\b${esc(name)}\\b`).test(cover));
    if (names.length > 0 && new RegExp(`\\b${anyOf(names)}\\b`).test(prose)) {
      return `It names what ${creature.entityId} really is, which the audience has not discovered.`;
    }
  }
  return undefined;
}
