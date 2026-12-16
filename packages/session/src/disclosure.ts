import type { TopicDisclosure } from '@btb/content';
import { conditionHolds } from './adventure-state';
import type { SessionState } from './state';
import type { SessionWorld } from './world';

/**
 * How an NPC would share a topic now (ADR 0024, task #74), from its authored `shareWhen` and
 * `guarded`. `free`: told for the asking, with no roll (an unguarded topic with no `shareWhen`
 * keeps the R4 rules: a hostile NPC still guards one that reveals a secret). `check`: only a
 * successful check gets it told. `withheld`: not told at all until the circumstances change.
 * Server-only: the condition and the answer never reach a client.
 */
export type TopicDisclosureNow = 'free' | 'check' | 'withheld';

export function topicDisclosure(
  world: SessionWorld,
  state: SessionState,
  entry: TopicDisclosure,
): TopicDisclosureNow {
  const free =
    entry.shareWhen === undefined
      ? entry.guarded !== true
      : conditionHolds(world, state, entry.shareWhen);
  if (free) return 'free';
  return entry.guarded === true ? 'check' : 'withheld';
}
