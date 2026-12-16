import { describe, expect, it } from 'vitest';
import { loadContent } from '../src';
import { escortAdventureData, escortRawContent } from './fixtures';

/** ADR 0024 §2 R6: escort settings and escort outcomes in content, checked on load. Neutral. */
function problems(overrides: Record<string, unknown> = {}): string[] {
  const result = loadContent(escortRawContent(overrides));
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

function placementsWith(
  entityId: string,
  change: (placement: Record<string, unknown>) => Record<string, unknown>,
) {
  return {
    placements: (escortAdventureData()['placements'] as Record<string, unknown>[]).map(
      (placement) => (placement['entityId'] === entityId ? change(placement) : placement),
    ),
  };
}

function interactionsWith(id: string, success: unknown[]) {
  return {
    interactions: (escortAdventureData()['interactions'] as Record<string, unknown>[]).map(
      (interaction) => (interaction['id'] === id ? { ...interaction, success } : interaction),
    ),
  };
}

describe('escort in content (ADR 0024 R6)', () => {
  it('loads escort settings and an interaction that starts an escort with the actor', () => {
    expect(problems()).toEqual([]);
    const result = loadContent(escortRawContent());
    if (!result.ok) throw new Error('fixture should load');
    const adventure = result.bundle.adventures.get('test-dungeon')!;
    expect(adventure.placements.find((p) => p.entityId === 'scout')?.escort).toEqual({
      willingWhen: { 'state-is': ['scout-hired', 'yes'] },
    });
    expect(adventure.interactions.find((i) => i.id === 'hire-scout')?.success).toContainEqual({
      category: 'escort',
      npcId: 'scout',
      leaderId: 'actor',
    });
  });

  it('needs schemaVersion 2 for escort settings', () => {
    const v1 = loadContent({
      ...escortRawContent(),
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: {
            ...escortAdventureData(),
            schemaVersion: 1,
            state: [],
            interactions: [],
            objectives: [],
            endings: [],
            placements: (escortAdventureData()['placements'] as Record<string, unknown>[]).map(
              (placement) =>
                placement['entityId'] === 'captive'
                  ? {
                      ...placement,
                      escort: { willingWhen: { 'attitude-at-least': ['captive', 'friendly'] } },
                    }
                  : placement['entityId'] === 'scout'
                    ? (({ escort: _escort, ...rest }) => rest)(placement)
                    : placement,
            ),
          },
        },
      ],
    });
    expect(v1.ok).toBe(false);
    if (!v1.ok) {
      expect(v1.problems.map((p) => p.message)).toContain('escort settings need schemaVersion 2');
    }
  });

  it('rejects escort settings on a creature that is not an NPC, and unknown references', () => {
    expect(
      problems(placementsWith('hero-1', (placement) => ({ ...placement, escort: {} }))),
    ).toContainEqual(expect.stringContaining('escort of "hero-1": only an NPC can be escorted'));
    expect(
      problems(
        placementsWith('scout', (placement) => ({
          ...placement,
          escort: { willingWhen: { 'state-is': ['no-such-state', 'yes'] } },
        })),
      ),
    ).toContainEqual(expect.stringContaining('escort of "scout" willingWhen: unknown state'));
    expect(
      problems(
        placementsWith('captive', (placement) => ({
          ...placement,
          escort: { restrainedWhen: { 'state-is': ['captive-bonds', 'knotted'] } },
        })),
      ),
    ).toContainEqual(expect.stringContaining('has no value "knotted"'));
  });

  it('rejects unknown escort settings fields (closed vocabulary)', () => {
    expect(
      problems(
        placementsWith('scout', (placement) => ({
          ...placement,
          escort: { willingWhen: { 'state-is': ['scout-hired', 'yes'] }, loyalty: 5 },
        })),
      ).length,
    ).toBeGreaterThan(0);
  });

  it('checks escort outcomes: an NPC, and a party leader or the actor', () => {
    expect(
      problems(
        interactionsWith('hire-scout', [{ category: 'escort', npcId: 'gate', leaderId: 'actor' }]),
      ),
    ).toContainEqual(expect.stringContaining('"gate" is not an NPC'));
    expect(
      problems(
        interactionsWith('hire-scout', [{ category: 'escort', npcId: 'scout', leaderId: 'guard' }]),
      ),
    ).toContainEqual(expect.stringContaining('escort leader "guard" is not a party character'));
    expect(
      problems(
        interactionsWith('hire-scout', [
          { category: 'escort', npcId: 'scout', leaderId: 'hero-2' },
        ]),
      ),
    ).toEqual([]);
    expect(
      problems(interactionsWith('hire-scout', [{ category: 'end-escort', npcId: 'nobody' }])),
    ).toContainEqual(expect.stringContaining('"nobody" is not an NPC'));
  });
});
