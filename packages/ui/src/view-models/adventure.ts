import type { PlayerView } from '@btb/protocol';
import { computed, signal, type ReadonlySignal } from '@preact/signals-core';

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

export type HandoutView = PlayerView['handouts'][number];

/**
 * The handout reader (task #87): a handout's text comes into view the first time this viewer
 * learns of it, and any known handout can be opened again from the Handouts list. It never blocks
 * play, and it is fed only views: nothing new on a first view (a reload or a join), so a handout
 * already known is never shown again on its own, and a change of scope (one character's copy
 * becoming the party's) keeps its id, so it is not new either.
 */
export interface HandoutReader {
  /** The handout being read, if any: always its latest text from the view. */
  readonly current: ReadonlySignal<HandoutView | undefined>;
  /** How many more newly revealed handouts wait after this one. */
  readonly waiting: ReadonlySignal<number>;
  /**
   * Whether the player asked for the current one (Read): then it takes the keyboard focus. One
   * that opens by itself never does, so nobody typing or reading is interrupted.
   */
  readonly requested: ReadonlySignal<boolean>;
  /** Feeds the latest view: queues handouts that are new since the last one. */
  receive(view: PlayerView | undefined): void;
  /** Opens a known handout now (from the Handouts list). */
  show(id: string): void;
  /** Puts the current handout away and shows the next one waiting, if any. */
  next(): void;
  /** Puts every waiting handout away; they stay in the Handouts list. */
  close(): void;
}

export function createHandoutReader(): HandoutReader {
  const queue = signal<readonly string[]>([]);
  const latest = signal<PlayerView | undefined>(undefined);
  const asked = signal<string | undefined>(undefined);
  const current = computed(() => {
    const id = queue.value[0];
    return id === undefined
      ? undefined
      : latest.value?.handouts.find((handout) => handout.id === id);
  });
  return {
    current,
    waiting: computed(() => Math.max(0, queue.value.length - 1)),
    requested: computed(() => asked.value !== undefined && asked.value === queue.value[0]),
    receive(view) {
      const previous = latest.value;
      latest.value = view;
      if (!view) return;
      // Another game: whatever waited belongs to the old one.
      if (previous && previous.sessionId !== view.sessionId) queue.value = [];
      const known = new Set(view.handouts.map((handout) => handout.id));
      const fresh = newHandouts(previous, view)
        .map((handout) => handout.id)
        .filter((id) => !queue.value.includes(id));
      const kept = queue.value.filter((id) => known.has(id));
      if (fresh.length > 0 || kept.length !== queue.value.length) queue.value = [...kept, ...fresh];
    },
    show(id) {
      asked.value = id;
      queue.value = [id, ...queue.value.filter((queued) => queued !== id)];
    },
    next() {
      queue.value = queue.value.slice(1);
    },
    close() {
      queue.value = [];
    },
  };
}
