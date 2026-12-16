import type { PlayerView } from '@btb/protocol';

/**
 * Adventure-level helpers for the play interface (ADR 0024, R7). The client knows an adventure
 * only through the player view and the list of titles; nothing here reads adventure content.
 */

/** Handouts in `next` that were not in `previous`: the ones to announce. None on the first view. */
export function newHandouts(
  previous: PlayerView | undefined,
  next: PlayerView,
): PlayerView['handouts'] {
  if (!previous || previous.sessionId !== next.sessionId) return [];
  const known = new Set(previous.handouts.map((handout) => handout.id));
  return next.handouts.filter((handout) => !known.has(handout.id));
}

/** The creature template of your first character in view, for its character card. */
export function ownTemplateId(
  view: PlayerView | undefined,
): { readonly entityId: string; readonly templateId: string } | undefined {
  if (!view) return undefined;
  for (const entityId of view.you.characterIds) {
    const creature = view.creatures.find((candidate) => candidate.entityId === entityId);
    if (creature?.templateId) return { entityId, templateId: creature.templateId };
  }
  return undefined;
}

/** Paragraphs of a handout's plain text: blank lines separate them. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}
