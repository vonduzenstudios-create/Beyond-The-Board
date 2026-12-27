import { introductionFor } from '@btb/core';
import { shownNameOf } from './disguise';
import type { SessionWorld } from './world';
import type { SessionState } from './state';

type Introductions = SessionState['introductions'];
type Speech = SessionState['chronicle'][number]['conversation'];

/** The server records only a player's explicit introduction to the addressed
 * NPC. Do not mine names from the GM's answer, an offer or a reported quote. */
export function withIntroduction(
  current: Introductions,
  speech: Speech,
  listenerName?: string,
): Introductions {
  if (!speech) return current;
  const name = speech.said
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((part) => introductionFor(part, listenerName)?.name)
    .filter(Boolean)
    .at(-1);
  if (!name) return current;
  const { actorId, listenerId } = speech;
  return [
    ...(current ?? []).filter((x) => x.actorId !== actorId || x.listenerId !== listenerId),
    { actorId, listenerId, name },
  ];
}

/** Older snapshots may still have explicitly attributed public dialogue.
 * A missing entry is unknown. Never infer the listener from prose. */
export function restoreIntroductions(state: SessionState, world: SessionWorld): SessionState {
  if (state.introductions !== undefined) return state;
  let entries: Introductions;
  for (const entry of state.chronicle) {
    const speech = entry.conversation;
    if (entry.holder.kind !== 'party' || !speech) continue;
    const id = speech.listenerId;
    const listener = state.creatures[id] ?? state.departed?.[id];
    entries = withIntroduction(
      entries,
      speech,
      listener ? shownNameOf(world, state, id) : undefined,
    );
  }
  return entries ? { ...state, introductions: entries } : state;
}
