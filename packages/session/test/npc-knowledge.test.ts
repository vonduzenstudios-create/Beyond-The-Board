import { loadContent, type ContentBundle } from '@btb/content';
import { knowledgeAdventureData, knowledgeRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * ADR 0024 R4 on the fixture cave (`knowledgeAdventureData`): NPCs tell only what the adventure
 * gives them, the holder keeps it for good, and nothing an NPC holds reaches a client before it
 * is told. Neutral content; canaries mark every server-only text.
 */
function content(overrides: Record<string, unknown> = {}): ContentBundle {
  const result = loadContent(knowledgeRawContent(overrides));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(): Table {
  return new Table({ content: content() });
}

function message(result: ReturnType<Table['gm']>): string {
  return result.outcome === 'rejected' ? result.rejection.message : '';
}

const tell = (npcId: string, topic: string, knownBy: 'party' | 'actor' = 'party') =>
  ({ category: 'tell', npcId, topic, knownBy }) as const;

/** The GM answers with no roll, with these consequences. */
function say(t: Table, adjudicationId: number, consequences: ConsequenceInput[]) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({
    type: 'ResolveWithoutRoll',
    payload: { ref, consequences, purpose: 'converse' },
  });
}

const d20 = (value: number) => ({
  method: 'manual' as const,
  dice: [{ sides: 20 as const, value }],
});

function seenBy(t: Table, playerId: string): string {
  return JSON.stringify([t.session.projectFor(playerId), t.session.eventsFor(playerId, 0)]);
}

const SERVER_ONLY = [
  'CANARY-GUARD-NOTES',
  'CANARY-GUARD-VAULT',
  'CANARY-GUARD-BELIEF',
  'CANARY-GUARD-GOAL',
  'CANARY-GUARD-LIMITS',
  'CANARY-GUARD-MOVED',
  'CANARY-GUARD-VOICE',
  'CANARY-KEEPER-NOTES',
  'CANARY-KEEPER-LIE',
  'sincere',
  'doesNotKnow',
  'believes',
];

describe('NPC knowledge and tell (ADR 0024 R4)', () => {
  it('tells a topic in routine conversation, with no roll, and the party keeps it', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'What happened to the mill?')!;
    const result = t.ok(say(t, a, [tell('guard', 'flood')]));
    expect(t.eventTypes(result)).toContain('TopicTold');
    expect(t.state.knowledge['party']?.told).toEqual([
      expect.objectContaining({
        npcId: 'guard',
        topic: 'flood',
        text: 'The river came over the wall at night and took the mill.',
      }),
    ]);
    t.narrateAndComplete(a);
    // Both players see it in the journal, under the NPC's name.
    for (const playerId of ['host', 'guest']) {
      expect(t.session.projectFor(playerId).journal).toContainEqual({
        kind: 'told',
        title: 'Guard',
        text: 'The river came over the wall at night and took the mill.',
        private: false,
      });
    }
    // Asking again needs no roll and changes nothing: it is already known.
    const b = t.declare('guest', 'hero-2', 'talk', ['guard'], 'Tell me again about the flood.')!;
    t.ok(say(t, b, [tell('guard', 'flood')]));
    expect(t.state.knowledge['party']?.told).toHaveLength(1);
    expect(t.record(b).status).not.toBe('awaiting-roll');
  });

  it("refuses a topic the NPC does not hold: unknown, another NPC's, or the GM's", () => {
    for (const [npcId, topic] of [
      ['guard', 'bell ringer'], // he honestly does not know
      ['keeper', 'vault door'], // only the guard knows it
      ['guard', 'treasure'], // nobody does
      ['goblin', 'flood'], // not an NPC with knowledge at all
    ] as const) {
      const t = table();
      const a = t.declare('host', 'hero-1', 'talk', [npcId], `Ask about the ${topic}.`)!;
      expect(message(say(t, a, [tell(npcId, topic)])), `${npcId}/${topic}`).toMatch(
        /does not follow|not permitted|not possible|knows nothing|not an NPC|not in the actor's room/i,
      );
      expect(t.state.knowledge['party']?.told ?? []).toEqual([]);
    }
  });

  it('tells a belief or a lie the same way, and never marks which it is', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Who flooded the mill?')!;
    t.ok(say(t, a, [tell('keeper', 'flood')]));
    t.narrateAndComplete(a);
    const told = t.session.projectFor('host').journal.find((entry) => entry.kind === 'told');
    expect(told?.title).toBe('Keeper');
    expect(told?.text).toContain('opened the sluice');
    // Two NPCs, two accounts of the same event, both kept.
    const b = t.declare('host', 'hero-1', 'talk', ['guard'], 'And what do you say?')!;
    t.ok(say(t, b, [tell('guard', 'flood')]));
    expect(t.state.knowledge['party']?.told.map((entry) => entry.npcId)).toEqual([
      'keeper',
      'guard',
    ]);
    expect(seenBy(t, 'host')).not.toMatch(/sincere|believes|"lie"|truth/);
  });

  it('keeps a private word with the character who heard it', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Quietly: who rang the bell?')!;
    t.ok(say(t, a, [tell('keeper', 'bell ringer', 'actor')]));
    t.narrateAndComplete(a);
    expect(t.state.knowledge['character:hero-1']?.told).toHaveLength(1);
    expect(t.state.knowledge['party']?.told ?? []).toEqual([]);
    expect(seenBy(t, 'host')).toContain('the miller who rang the bell');
    expect(seenBy(t, 'guest')).not.toContain('miller');
    // Telling the party later still adds it for everyone.
    const b = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Tell everyone.')!;
    t.ok(say(t, b, [tell('keeper', 'bell ringer', 'party')]));
    t.narrateAndComplete(b);
    expect(seenBy(t, 'guest')).toContain('miller');
  });

  it('a whisper is narrated to the table, while only the character learns it (ADR 0027)', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Quietly: who rang the bell?')!;
    t.ok(say(t, a, [tell('keeper', 'bell ringer', 'actor')]));
    t.narrateAndComplete(a, 'The keeper leans close to whisper.');
    // Everyone hears the narration ...
    for (const playerId of ['host', 'guest']) {
      expect(t.session.projectFor(playerId).chronicle.map((entry) => entry.text)).toContain(
        'The keeper leans close to whisper.',
      );
    }
    // ... but the knowledge, its event and its journal entry are hero-1's alone.
    expect(t.state.adjudications[String(a)]?.confidedTo).toEqual(['hero-1']);
    expect(seenBy(t, 'host')).toContain('the miller who rang the bell');
    expect(seenBy(t, 'guest')).not.toContain('miller');
    expect(t.session.projectFor('guest').journal).toEqual([]);
  });

  it('presents privately only what the acting character alone learns (ADR 0027)', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Who rang the bell?')!;
    expect(
      message(say(t, a, [{ ...tell('keeper', 'bell ringer', 'party'), private: true }])),
    ).toMatch(/narrated privately/);
    const result = t.ok(say(t, a, [{ ...tell('keeper', 'bell ringer', 'actor'), private: true }]));
    const told = result.batches
      .flatMap((batch) => batch.events)
      .find((recorded) => recorded.event.type === 'TopicTold')!;
    expect(told.event.payload).toMatchObject({ private: true });
    expect(t.state.knowledge['character:hero-1']?.told[0]).toMatchObject({ private: true });
    expect(seenBy(t, 'guest')).not.toContain('miller');
  });

  describe('a private tell that would reveal a secret (ADR 0027)', () => {
    /** The keeper also knows a hidden object and a piece of lore; the guard knows the vault door. */
    function linked(): Table {
      const data = knowledgeAdventureData();
      const secrets = [
        ...(data['secrets'] as unknown[]),
        {
          id: 'hidden-cache',
          name: 'Hidden cache',
          kind: 'hidden-object',
          locationId: 'cave',
          discoverableFrom: ['hall'],
          clue: 'A loose flagstone hides a cache.',
          gmNotes: 'Investigation DC 13.',
        },
      ];
      const objects = [
        ...(data['objects'] as unknown[]),
        {
          id: 'flagstone',
          name: 'Flagstone',
          description: 'A flagstone a little proud of the others.',
          locationId: 'cave',
          place: { kind: 'feature', cell: [1, 3] },
          state: 'closed',
          concealedBy: 'hidden-cache',
        },
      ];
      const placements = (data['placements'] as Record<string, unknown>[]).map((placement) => {
        if (placement['entityId'] !== 'keeper') return placement;
        const npc = placement['npc'] as Record<string, unknown>;
        return {
          ...placement,
          npc: {
            ...npc,
            knows: [
              ...(npc['knows'] as unknown[]),
              {
                topic: 'cache',
                text: 'Under the loose stone, by the wall.',
                secretId: 'hidden-cache',
              },
              { topic: 'debt', text: 'The guard owes the goblin money.', secretId: 'guard-debt' },
            ],
          },
        };
      });
      return new Table({ content: content({ secrets, objects, placements }) });
    }

    const whisper = (npcId: string, topic: string) => ({
      ...tell(npcId, topic, 'actor'),
      private: true,
    });

    function unchanged(t: Table, before: ReturnType<Table['session']['getState']>) {
      expect(t.state.knowledge).toEqual(before.knowledge);
      expect(t.state.creatures).toEqual(before.creatures);
      expect(t.state.objects).toEqual(before.objects);
    }

    it('is refused for an undiscovered secret door, with nothing applied', () => {
      const t = linked();
      const before = t.state;
      const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Quietly: is there a way down?')!;
      expect(message(say(t, a, [tell('guard', 'flood'), whisper('guard', 'vault door')]))).toMatch(
        /narrated privately/,
      );
      unchanged(t, before);
      expect(seenBy(t, 'guest')).not.toContain('den floor');
    });

    it('is refused for an undiscovered hidden object, with nothing applied', () => {
      const t = linked();
      const before = t.state;
      const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Quietly: anything hidden here?')!;
      expect(message(say(t, a, [whisper('keeper', 'cache')]))).toMatch(/narrated privately/);
      unchanged(t, before);
    });

    it('is accepted for lore the character alone learns', () => {
      const t = linked();
      const a = t.declare('host', 'hero-1', 'talk', ['keeper'], 'Quietly: what about the guard?')!;
      t.ok(say(t, a, [whisper('keeper', 'debt')]));
      expect(t.state.knowledge['character:hero-1']?.discoveredSecrets).toEqual(['guard-debt']);
      expect(t.state.knowledge['party']?.discoveredSecrets ?? []).toEqual([]);
      expect(t.state.knowledge['character:hero-1']?.told[0]).toMatchObject({ private: true });
      expect(seenBy(t, 'guest')).not.toContain('owes the goblin');
    });

    it('a whisper that is not private reveals the door to the shared map, narrated to all', () => {
      const t = linked();
      const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Quietly: is there a way down?')!;
      t.ok(say(t, a, [tell('guard', 'vault door', 'actor')]));
      t.narrateAndComplete(a, 'The guard mutters something to the hero.');
      expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
      expect(t.state.knowledge['character:hero-1']?.told[0]).toMatchObject({ private: false });
      expect(t.state.adjudications[String(a)]?.confidedTo).toEqual(['hero-1']);
      for (const playerId of ['host', 'guest']) {
        expect(t.session.projectFor(playerId).chronicle.map((entry) => entry.text)).toContain(
          'The guard mutters something to the hero.',
        );
      }
    });
  });

  it('takes persuading for a guarded topic, and telling it reveals its secret', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Is there another way down?')!;
    t.ok(
      t.commit(a, {
        dc: 12,
        purpose: 'converse',
        interpretation: 'gm',
        permitted: [{ category: 'tell', npcId: 'guard', topics: ['vault door'] }],
        outcomes: { success: [tell('guard', 'vault door')], failure: [] },
      }),
    );
    // Nothing about the topic reaches a client before the roll.
    for (const playerId of ['host', 'guest']) {
      for (const canary of SERVER_ONLY) expect(seenBy(t, playerId)).not.toContain(canary);
    }
    t.ok(t.roll('host', a, d20(18)));
    t.ok(t.interpret(a, [tell('guard', 'vault door')]));
    t.narrateAndComplete(a);
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
    expect(t.state.knowledge['party']?.told).toEqual([
      expect.objectContaining({ topic: 'vault door' }),
    ]);
    // A tell outside the committed bounds is refused at interpretation, like any consequence.
    const b = t.declare('host', 'hero-1', 'persuade', ['guard'], 'And the bell?')!;
    t.ok(
      t.commit(b, {
        dc: 12,
        purpose: 'converse',
        interpretation: 'gm',
        permitted: [{ category: 'tell', npcId: 'guard', topics: ['flood'] }],
        outcomes: { success: [tell('guard', 'flood')], failure: [] },
      }),
    );
    t.ok(t.roll('host', b, d20(18)));
    expect(message(t.interpret(b, [tell('guard', 'bell')]))).toMatch(/outside|permitted|bound/i);
  });

  it('refuses to commit a check that bounds a topic the NPC does not hold', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['keeper'], 'Tell me of the vault.')!;
    expect(
      message(
        t.commit(a, {
          dc: 12,
          purpose: 'converse',
          permitted: [{ category: 'tell', npcId: 'keeper', topics: ['vault door'] }],
          outcomes: { success: [], failure: [] },
        }),
      ),
    ).toMatch(/holds nothing on topic "vault door"/);
  });

  it('keeps what was told across save and restore, and loads saves from before R4', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'The flood?')!;
    t.ok(say(t, a, [tell('guard', 'flood')]));
    t.narrateAndComplete(a);
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), content());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(restored.session.getState().knowledge['party']?.told).toHaveLength(1);
    expect(restored.session.projectFor('guest').journal).toContainEqual(
      expect.objectContaining({ kind: 'told', title: 'Guard' }),
    );

    const legacy = JSON.parse(JSON.stringify(save)) as {
      state: { knowledge: Record<string, Record<string, unknown>> };
    };
    for (const record of Object.values(legacy.state.knowledge)) delete record['told'];
    const old = restoreSession(legacy, content());
    if (!old.ok) throw new Error(old.problems.join('\n'));
    expect(old.session.getState().knowledge['party']?.told).toEqual([]);
  });

  it('keeps every untold topic, belief, goal and note out of every client', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Hello there.')!;
    t.ok(say(t, a, []));
    t.narrateAndComplete(a);
    for (const playerId of ['host', 'guest']) {
      const seen = seenBy(t, playerId);
      for (const canary of SERVER_ONLY) expect(seen).not.toContain(canary);
      expect(seen).not.toContain('The river came over the wall');
    }
  });
});
