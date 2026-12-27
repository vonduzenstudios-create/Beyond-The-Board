import { spokenIntroduction } from '@btb/core';
import type { SessionState } from './state';

type Introductions = SessionState['introductions'];
type Speech = SessionState['chronicle'][number]['conversation'];

/** The server records only a player's explicit introduction to the addressed
 * NPC. Do not mine names from the GM's answer, an offer or a reported quote. */
export function withIntroduction(current: Introductions, speech: Speech): Introductions {
  if (!speech) return current;
  const name = speech.said
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((part) => spokenIntroduction(part)?.name)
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
export function restoreIntroductions(state: SessionState): SessionState {
  if (state.introductions !== undefined) return state;
  let entries: Introductions;
  for (const entry of state.chronicle) {
    if (entry.holder.kind === 'party') entries = withIntroduction(entries, entry.conversation);
  }
  return entries ? { ...state, introductions: entries } : state;
}
