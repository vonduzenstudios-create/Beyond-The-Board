import { conditionHolds } from '@btb/session';
import { expect, it } from 'vitest';
import { gameMasterIds, Steps, table, type Richness } from './table';

const RICHNESS: Richness[] = ['full', 'lean'];

/** What must not differ between GMs or context richness: every mechanical outcome. */
export function mechanics(s: Steps) {
  const { adventureState, objectivesCompleted, endingId, interactionsSucceeded, objects, keys } =
    s.state;
  return {
    adventureState,
    objectivesCompleted,
    endingId,
    interactionsSucceeded,
    objects: Object.fromEntries(
      Object.entries(objects).map(([id, o]) => [id, [o.state, o.carriedBy]]),
    ),
    keys,
  };
}

export function every(name: string, body: (s: Steps, where: string) => Promise<void>) {
  // One test compares a complete playthrough under all ten GM/context combinations.
  it(name, { timeout: 15_000 }, async () => {
    let first: { where: string; mechanics: unknown } | undefined;
    for (const gameMasterId of gameMasterIds()) {
      for (const richness of RICHNESS) {
        const { t, gm } = table(gameMasterId, richness);
        const s = new Steps(t, gm);
        const where = `${gameMasterId}/${richness}`;
        await body(s, where);
        const now = mechanics(s);
        if (first) expect(now, `${where} differs from ${first.where}`).toEqual(first.mechanics);
        else first = { where, mechanics: now };
      }
    }
  });
}

/** Whether an authored interaction's requirement holds now (so citing it would be accepted). */
export function available(s: Steps, interactionId: string): boolean {
  const interaction = s.world.adventure.interactions.find((entry) => entry.id === interactionId);
  if (!interaction) throw new Error(`No interaction ${interactionId}`);
  return (
    interaction.requires === undefined || conditionHolds(s.world, s.state, interaction.requires)
  );
}
