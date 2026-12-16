import { describe, expect, it } from 'vitest';
import { loadContent, npcKnows, npcTopic } from '../src';
import { knowledgeAdventureData, knowledgeRawContent, rawContent } from './fixtures';

/** ADR 0024 R4: NPC knowledge in content, with version 1 adventures unchanged. Neutral fixtures. */
function problems(raw = knowledgeRawContent()): string[] {
  const result = loadContent(raw);
  return result.ok ? [] : result.problems.map((problem) => problem.message);
}

function withGuard(npc: Record<string, unknown>) {
  const raw = knowledgeRawContent();
  const data = raw.adventures[0]!.data as Record<string, unknown>;
  const placements = (data['placements'] as Record<string, unknown>[]).map((placement) =>
    placement['entityId'] === 'guard'
      ? { ...placement, npc: { ...(placement['npc'] as object), ...npc } }
      : placement,
  );
  return {
    ...raw,
    adventures: [{ ...raw.adventures[0]!, data: { ...data, placements } }],
  };
}

describe('NPC knowledge in content (ADR 0024 R4)', () => {
  it('loads structured knowledge, and reads version 1 secret ids as topics', () => {
    expect(problems()).toEqual([]);
    const v1 = loadContent(rawContent());
    if (!v1.ok) throw new Error('version 1 fixture should load');
    const guard = v1.bundle.adventures
      .get('test-dungeon')!
      .placements.find((p) => p.entityId === 'guard')!;
    expect(npcKnows(guard.npc)).toEqual([{ topic: 'vault-door', secretId: 'vault-door' }]);
    expect(npcTopic(guard.npc, 'vault-door')?.kind).toBe('knows');
    expect(guard.npc?.believes).toEqual([]);
  });

  it('needs schemaVersion 2 for the new fields', () => {
    const raw = knowledgeRawContent({ schemaVersion: 1 });
    expect(problems(raw)).toContain(
      'state, objectives, endings, interactions, NPC knowledge, the primer and room lines, notes or finds need schemaVersion 2',
    );
  });

  it('rejects unknown secrets, repeated topics and a topic both held and not known', () => {
    expect(
      problems(
        withGuard({
          knows: [
            { topic: 'flood', text: 'A.' },
            { topic: 'flood', text: 'B.' },
            { topic: 'x', secretId: 'no-such-secret' },
          ],
          doesNotKnow: ['bell'],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        'NPC "guard" has topic "flood" twice',
        'NPC "guard" knows unknown secret "no-such-secret"',
        'NPC "guard" both holds and does not know topic "bell"',
      ]),
    );
    expect(problems(withGuard({ knows: [{ topic: 'empty' }] })).join()).toMatch(
      /needs text, a secretId or both/,
    );
  });

  it('checks that an authored tell names a topic the NPC holds', () => {
    const raw = knowledgeRawContent({
      interactions: [
        {
          id: 'ask-keeper',
          on: { npc: 'keeper' },
          label: 'Ask the keeper',
          resolution: 'no-roll',
          success: [{ category: 'tell', npcId: 'keeper', topic: 'vault door' }],
          provenance: 'homebrew',
        },
      ],
    });
    expect(problems(raw)).toContain(
      'interaction "ask-keeper": "keeper" holds nothing on topic "vault door"',
    );
  });

  it('keeps the fixture generic', () => {
    expect(JSON.stringify(knowledgeAdventureData())).not.toMatch(/ratcatcher/i);
  });
});
