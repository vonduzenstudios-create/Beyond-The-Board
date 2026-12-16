import { adventureObjectives } from '@btb/content';
import type { SessionState, SessionWorld } from '@btb/session';
import {
  creatureName,
  personaOf,
  requireProfile,
  sceneRoom,
  type GmPersona,
  type SceneRoom,
} from './context';

/**
 * What the GM may say when it opens an adventure for the table (the slice, issue #95): the
 * portal introduction of the world and the scenario. Narration-safe by construction: the
 * adventure's title and player-facing summary, the primer's tone (player-safe, ADR 0024 R4b),
 * the starting room as the party sees it, and the objectives the party may see. Never the
 * premise, GM notes, module rules, secrets or GM-only state.
 */
export interface IntroductionContext {
  readonly gm: GmPersona;
  readonly adventure: {
    readonly title: string;
    readonly summary: string;
    readonly tone?: string;
  };
  /** The character the player pilots, by the name the table knows. */
  readonly actor: { readonly id: string; readonly name: string } | null;
  readonly scene: { readonly locationName: string; readonly room: SceneRoom | null };
  /** Party objectives not yet complete, required ones first. */
  readonly objectives: readonly { readonly text: string; readonly optional: boolean }[];
}

/** The introduction context for the selected GM and adventure, from the actor's starting place. */
export function introductionContext(
  world: SessionWorld,
  state: SessionState,
  actorId?: string,
): IntroductionContext {
  const adventure = world.adventure;
  const actor = actorId ? state.creatures[actorId] : undefined;
  const tone = adventure.primer?.tone;
  const done = new Set(state.objectivesCompleted);
  const objectives = adventureObjectives(adventure)
    .filter((objective) => objective.visibility === 'party' && !done.has(objective.id))
    .map((objective) => ({ text: objective.text, optional: objective.optional }))
    .sort((a, b) => Number(a.optional) - Number(b.optional));
  const locationId = actor?.locationId ?? adventure.startLocationId;
  return {
    gm: personaOf(requireProfile(world, state)),
    adventure: {
      title: adventure.title,
      summary: adventure.summary,
      ...(tone !== undefined ? { tone } : {}),
    },
    actor: actor ? { id: actor.entityId, name: creatureName(world, state, actor) } : null,
    scene: {
      locationName: world.locations.get(locationId)?.definition.name ?? locationId,
      room: actor ? sceneRoom(world, state, actor.entityId) : null,
    },
    objectives,
  };
}
