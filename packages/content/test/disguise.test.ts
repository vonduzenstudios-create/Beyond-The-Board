import { describe, expect, it } from 'vitest';
import { loadContent } from '../src';
import { disguiseAdventureData, disguiseRawContent } from './fixtures';

/** ADR 0024 R5: disguises in content, checked when the adventure loads. Neutral fixtures. */
function problems(overrides: Record<string, unknown> = {}): string[] {
  const result = loadContent(disguiseRawContent(overrides));
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

/** The fixture with the figure's placement changed. */
function figure(change: (placement: Record<string, unknown>) => Record<string, unknown>) {
  const placements = (disguiseAdventureData()['placements'] as Record<string, unknown>[]).map(
    (placement) => (placement['entityId'] === 'figure' ? change(placement) : placement),
  );
  return { placements };
}

const revealedBy = (secretId: string) =>
  figure((placement) => ({
    ...placement,
    disguise: { ...(placement['disguise'] as object), revealedBy: secretId },
  }));

describe('disguises in content (ADR 0024 R5)', () => {
  it('loads a disguise revealed by a lore secret', () => {
    expect(problems()).toEqual([]);
    const result = loadContent(disguiseRawContent());
    if (!result.ok) throw new Error('fixture should load');
    const placement = result.bundle.adventures
      .get('test-dungeon')
      ?.placements.find((candidate) => candidate.entityId === 'figure');
    expect(placement?.disguise).toEqual({
      name: 'Weathered statue',
      description: 'A weathered statue of a kneeling knight, moss in its joints.',
      revealedBy: 'figure-alive',
    });
  });

  it('needs schemaVersion 2', () => {
    expect(problems({ schemaVersion: 1, rooms: [] })).toContain('disguises need schemaVersion 2');
  });

  it('needs a lore or hidden-object secret in the same location', () => {
    expect(problems(revealedBy('nothing'))).toContain(
      'disguise of "figure" is revealed by unknown secret "nothing"',
    );
    expect(problems(revealedBy('vault-door'))).toContain(
      'disguise of "figure" is revealed by secret door "vault-door"; use a lore or hidden-object secret',
    );
    const elsewhere = disguiseAdventureData();
    const secrets = (elsewhere['secrets'] as Record<string, unknown>[]).map((secret) =>
      secret['id'] === 'figure-alive'
        ? { ...secret, locationId: 'yard', discoverableFrom: [] }
        : secret,
    );
    const locations = [
      ...(elsewhere['locations'] as Record<string, unknown>[]),
      {
        ...(elsewhere['locations'] as Record<string, unknown>[])[0]!,
        id: 'yard',
        name: 'Yard',
      },
    ];
    expect(problems({ secrets, locations })).toContain(
      'disguise of "figure" is revealed by "figure-alive" in another location',
    );
  });

  it('lets a hidden-object secret unmask a creature without concealing an object', () => {
    const data = disguiseAdventureData();
    const secrets = (data['secrets'] as Record<string, unknown>[]).map((secret) =>
      secret['id'] === 'figure-alive' ? { ...secret, kind: 'hidden-object' } : secret,
    );
    expect(problems({ secrets })).toEqual([]);
  });

  it('never disguises a party character, and keeps the disguise strict', () => {
    expect(problems(figure((placement) => ({ ...placement, faction: 'party' })))).toContain(
      'party character "figure" cannot be disguised',
    );
    const extra = figure((placement) => ({
      ...placement,
      disguise: { ...(placement['disguise'] as object), templateId: 'hero' },
    }));
    expect(problems(extra).length).toBeGreaterThan(0);
  });
});
