import { loadContent, type ContentBundle, type RawContent } from '@btb/content';
import { knowledgeRawContent, narrowRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import { Playtest, type NarrationContext, type NarrationStream } from '../src';
import { GM_IDS, realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * Engine PR A (after the R8 readiness review), through the orchestrator under all five GM
 * profiles, on neutral fixtures: an escort in a one-square way, a mechanism among others that
 * share its words (ambiguous targets), and the mock GM asked again about what an NPC already told,
 * including what it told one character in private.
 */
function withRealGms(raw: RawContent): ContentBundle {
  const result = loadContent(raw);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

class Recording extends ScriptedProvider {
  readonly narrated: NarrationContext[] = [];
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
}

function table(gameMasterId: string, bundle: ContentBundle) {
  const provider = new Recording();
  const t = new Playtest({
    content: bundle,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  return { t, provider };
}

const cellOf = (t: Playtest, id: string) => {
  const position = t.state.creatures[id]!.position;
  return { col: Math.floor(position.x / 600), row: Math.floor(position.z / 600) };
};

/** The event types committed while `act` ran. */
async function eventsDuring(t: Playtest, act: () => Promise<void>): Promise<string[]> {
  const before = t.session.getEventLog().length;
  await act();
  return t.session
    .getEventLog()
    .slice(before)
    .map((recorded) => recorded.event.type);
}

/** Events that would mean something was learned or changed. */
const CHANGES = [
  'TopicTold',
  'SecretDiscovered',
  'FactRecorded',
  'AdventureStateChanged',
  'NpcAttitudeChanged',
  'ItemTransferred',
  'ObjectStateChanged',
  'CheckCommitted',
];

describe('an escort in a one-square way, under every GM (Engine PR A)', () => {
  function openNarrow(): RawContent {
    const raw = narrowRawContent();
    const adventure = raw.adventures[0]!.data as Record<string, unknown>;
    adventure['objects'] = (adventure['objects'] as Record<string, unknown>[]).map((object) => ({
      ...object,
      state: 'open',
    }));
    return raw;
  }

  it('follows past its leader, and the leader passes it both ways', async () => {
    const bundle = withRealGms(openNarrow());
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'other',
          consequences: [
            { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
            { category: 'escort', npcId: 'guard', leaderId: 'hero-1' },
          ],
        }),
      );
      t.declare('Come with me, guard.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBe('hero-1');
      for (const [col, row] of [
        [5, 2],
        [6, 2],
      ]) {
        expect(t.move(col!, row!, 'hero-1').outcome, gameMasterId).toBe('accepted');
      }
      expect(cellOf(t, 'guard'), gameMasterId).toEqual({ col: 7, row: 2 });
      expect(t.move(8, 2, 'hero-1').outcome, gameMasterId).toBe('accepted');
      expect(t.move(7, 2, 'hero-1').outcome, gameMasterId).toBe('accepted');
      expect(cellOf(t, 'guard'), gameMasterId).toEqual({ col: 6, row: 2 });
      expect(t.move(5, 2, 'hero-1').outcome, gameMasterId).toBe('accepted');
    }
  });
});

describe('a mechanism among others that share its words, under every GM (Engine PR A)', () => {
  /** hero-1 at (4,2): the floor grate at (3,3), the gate's ring at (4,1), the gate beyond the arch. */
  function setUp(gameMasterId: string, bundle: ContentBundle) {
    const { t, provider } = table(gameMasterId, bundle);
    expect(t.move(4, 2, 'hero-1').outcome).toBe('accepted');
    return { t, provider };
  }
  const doors = (t: Playtest) => [t.state.objects['grate']!.state, t.state.objects['gate']!.state];
  const NOTHING = answer({ kind: 'resolve_without_roll', purpose: 'operate', consequences: [] });

  it('opens the aimed one, even when the words also name the other', async () => {
    const bundle = withRealGms(narrowRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = setUp(gameMasterId, bundle);
      t.declare('I pull the bar.', 'interact', ['gate'], 'hero-1');
      await t.settle();
      expect(doors(t), gameMasterId).toEqual(['closed', 'open']);
      const u = setUp(gameMasterId, bundle);
      // "ring" is the gate's word; the player aimed at the grate.
      u.t.declare('I pull the ring.', 'interact', ['grate'], 'hero-1');
      await u.t.settle();
      expect(doors(u.t), gameMasterId).toEqual(['open', 'closed']);
      // Both settled by the engine's own ruling: the GM was not asked.
      expect(provider.calls.concat(u.provider.calls), gameMasterId).not.toContain('adjudicate');
    }
  });

  it('works the aimed mechanism for a bare "it"', async () => {
    const bundle = withRealGms(narrowRawContent());
    for (const gameMasterId of GM_IDS) {
      for (const [target, expected] of [
        ['gate', ['closed', 'open']],
        ['grate', ['open', 'closed']],
      ] as const) {
        const { t, provider } = setUp(gameMasterId, bundle);
        t.declare('I pull it.', 'interact', [target], 'hero-1');
        await t.settle();
        expect(provider.calls, `${gameMasterId} ${target}`).not.toContain('adjudicate');
        expect(doors(t), `${gameMasterId} ${target}`).toEqual(expected);
      }
    }
  });

  it('leaves words that fit both to the GM, and one that fits one to the engine', async () => {
    const bundle = withRealGms(narrowRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = setUp(gameMasterId, bundle);
      provider.adjudicateOnce.push(NOTHING);
      t.declare('I pull the bar.', 'interact', [], 'hero-1');
      await t.settle();
      expect(provider.calls, gameMasterId).toContain('adjudicate');
      expect(doors(t), gameMasterId).toEqual(['closed', 'closed']);

      const u = setUp(gameMasterId, bundle);
      u.t.declare('I pull the lever.', 'interact', [], 'hero-1');
      await u.t.settle();
      expect(u.provider.calls, gameMasterId).not.toContain('adjudicate');
      expect(doors(u.t), gameMasterId).toEqual(['open', 'closed']);
    }
  });

  it('leaves negated, conditional and compound actions to the GM, aimed or not', async () => {
    const bundle = withRealGms(narrowRawContent());
    const sentences = [
      'I do not pull the ring.',
      "I don't pull the lever.",
      'If everyone agrees, I pull the ring.',
      'Once the guard looks away I pull the ring.',
      'I pull the ring and run.',
      'Should I pull the ring?',
      'I pull no lever.',
      'I pull the ring only on your signal.',
      "I pull the ring on the guard's signal.",
      'I pull the ring at the signal from the arch.',
      'I pull my hand away from the ring.',
      'I press my ear to the gate.',
    ];
    for (const gameMasterId of GM_IDS) {
      for (const text of sentences) {
        for (const targets of [['gate'], ['grate'], []]) {
          const { t, provider } = setUp(gameMasterId, bundle);
          // A GM that changes nothing: whatever changes would be the shortcut's.
          provider.adjudicateOnce.push(NOTHING);
          const where = `${gameMasterId}: ${text} [${targets.join()}]`;
          const events = await eventsDuring(t, async () => {
            t.declare(text, 'interact', targets, 'hero-1');
            await t.settle();
          });
          expect(provider.calls, where).toContain('adjudicate');
          expect(doors(t), where).toEqual(['closed', 'closed']);
          expect(events, where).not.toContain('ObjectStateChanged');
        }
      }
    }
  });

  it('leaves a mechanism out of reach to the GM, with nothing refused', async () => {
    // hero-1 starts in the passage, beside the gate, with the ring that works it beyond the gate.
    const raw = narrowRawContent();
    const adventure = raw.adventures[0]!.data as Record<string, unknown>;
    adventure['placements'] = (adventure['placements'] as Record<string, unknown>[]).map(
      (placement) =>
        placement['entityId'] === 'hero-1' ? { ...placement, cell: [7, 2] } : placement,
    );
    const bundle = withRealGms(raw);
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      provider.adjudicateOnce.push(NOTHING);
      const id = t.declare('I pull the ring.', 'interact', ['gate'], 'hero-1');
      await t.settle();
      expect(provider.calls, gameMasterId).toContain('adjudicate');
      expect(doors(t), gameMasterId).toEqual(['closed', 'closed']);
      expect(t.state.adjudications[String(id)]?.status, gameMasterId).toBe('resolved');
      expect(
        t.metrics.filter((metric) => metric.adjudicationId === id).map((m) => m.outcome),
        gameMasterId,
      ).not.toContain('rejected');
    }
  });
});

describe('the mock GM asked again about what an NPC told, under every GM (Engine PR A)', () => {
  const told = (t: Playtest) => JSON.stringify(t.state.knowledge);

  it('repeats the same words, with no check, no knowledge event and no state change', async () => {
    const bundle = withRealGms(knowledgeRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t } = table(gameMasterId, bundle);
      t.declare('What do you know about the flood?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      const vault = t.declare('Tell me about the vault door.', 'persuade', ['guard'], 'hero-1');
      await t.settle();
      t.rollManual(vault, 20);
      await t.settle();
      const knowledge = told(t);
      const world = JSON.stringify([t.state.adventureState, t.state.creatures, t.state.objects]);
      for (const [text, type, actor] of [
        ['Tell me about the flood again.', 'talk', 'hero-1'],
        ['What did you say about the flood?', 'talk', 'hero-1'],
        ['Remind me about the flood.', 'persuade', 'hero-1'],
        ['Tell me about the vault door again.', 'persuade', 'hero-1'],
        // The party heard both, so another party character asking gets the same words.
        ['What about the vault door?', 'talk', 'hero-2'],
      ] as const) {
        let id = 0;
        const events = await eventsDuring(t, async () => {
          id = t.declare(text, type, ['guard'], actor);
          await t.settle();
        });
        const where = `${gameMasterId}: ${text}`;
        expect(t.state.adjudications[String(id)]?.check, where).toBeNull();
        expect(
          events.filter((type) => CHANGES.includes(type)),
          where,
        ).toEqual([]);
        const expected = text.includes('vault') ? 'CANARY-GUARD-VAULT' : 'took the mill';
        expect(t.narrationFor(id), where).toContain(expected);
      }
      expect(told(t), gameMasterId).toBe(knowledge);
      expect(
        JSON.stringify([t.state.adventureState, t.state.creatures, t.state.objects]),
        gameMasterId,
      ).toBe(world);
    }
  });

  it('repeats only the topic the ruling matched, never a near one it heard', async () => {
    const bundle = withRealGms(knowledgeRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t } = table(gameMasterId, bundle);
      t.declare('What about the bell?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(
        (t.state.knowledge['party']?.told ?? []).map((e) => e.topic),
        gameMasterId,
      ).toEqual(['bell']);
      const knowledge = told(t);
      // The guard does not know who rang it: that is not the bell answer again.
      let unknown = 0;
      const notKnown = await eventsDuring(t, async () => {
        unknown = t.declare('Who was the bell ringer?', 'talk', ['guard'], 'hero-1');
        await t.settle();
      });
      expect(t.state.adjudications[String(unknown)]?.check, gameMasterId).toBeNull();
      expect(
        notKnown.filter((type) => CHANGES.includes(type)),
        gameMasterId,
      ).toEqual([]);
      expect(t.narrationFor(unknown), gameMasterId).not.toContain('CANARY-GUARD-BELIEF');
      // A real repeat still gives the same words, once, with nothing new.
      let again = 0;
      const repeated = await eventsDuring(t, async () => {
        again = t.declare('Tell me about the bell again.', 'talk', ['guard'], 'hero-1');
        await t.settle();
      });
      expect(t.state.adjudications[String(again)]?.check, gameMasterId).toBeNull();
      expect(
        repeated.filter((type) => CHANGES.includes(type)),
        gameMasterId,
      ).toEqual([]);
      expect(t.narrationFor(again), gameMasterId).toContain('CANARY-GUARD-BELIEF');
      expect(told(t), gameMasterId).toBe(knowledge);
    }
  });

  it('names the NPC in words: the same words again, with no board target', async () => {
    const bundle = withRealGms(knowledgeRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t } = table(gameMasterId, bundle);
      t.declare('What do you know about the flood?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      const knowledge = told(t);
      let again = 0;
      const events = await eventsDuring(t, async () => {
        again = t.declare('Guard, tell me about the flood again.', 'talk', [], 'hero-1');
        await t.settle();
      });
      expect(t.state.adjudications[String(again)]?.check, gameMasterId).toBeNull();
      expect(
        events.filter((type) => CHANGES.includes(type)),
        gameMasterId,
      ).toEqual([]);
      expect(t.narrationFor(again), gameMasterId).toContain('took the mill');
      expect(told(t), gameMasterId).toBe(knowledge);
    }
  });

  it('checks the exact telling, not matching words: another NPC saying the same is no licence', async () => {
    // The keeper and the guard give the same reply on the flood.
    const FLOOD = 'The river came over the wall at night and took the mill.';
    const raw = knowledgeRawContent();
    const adventure = raw.adventures[0]!.data as Record<string, unknown>;
    adventure['placements'] = (adventure['placements'] as Record<string, unknown>[]).map(
      (placement) => {
        if (placement['entityId'] !== 'keeper') return placement;
        const npc = placement['npc'] as Record<string, unknown>;
        return {
          ...placement,
          npc: {
            ...npc,
            believes: [{ topic: 'flood', text: FLOOD, sincere: false }],
          },
        };
      },
    );
    const bundle = withRealGms(raw);
    for (const gameMasterId of GM_IDS) {
      for (const confided of [true, false]) {
        const where = `${gameMasterId}: ${confided ? 'private' : 'actor-only'}`;
        const { t, provider } = table(gameMasterId, bundle);
        const telling = (npcId: string, extra: Record<string, unknown>) =>
          answer({
            kind: 'resolve_without_roll',
            purpose: 'converse',
            consequences: [{ category: 'tell', npcId, topic: 'flood', ...extra }],
          });
        // The keeper tells the party; the guard tells hero-1 alone, in private or not.
        provider.adjudicateOnce.push(
          telling('keeper', { knownBy: 'party' }),
          telling('guard', { knownBy: 'actor', ...(confided ? { private: true } : {}) }),
        );
        t.declare('Keeper, what of the flood?', 'talk', ['keeper'], 'hero-1');
        await t.settle();
        t.declare('(quietly) And you, guard, what of the flood?', 'talk', ['guard'], 'hero-1');
        await t.settle();
        expect(
          (t.state.knowledge['party']?.told ?? []).map((e) => e.npcId),
          where,
        ).toEqual(['keeper']);
        const knowledge = told(t);

        // hero-1 asks the guard again, at the table.
        let again = 0;
        const events = await eventsDuring(t, async () => {
          again = t.declare('Tell me about the flood again.', 'talk', ['guard'], 'hero-1');
          await t.settle();
        });
        expect(t.state.adjudications[String(again)]?.check, where).toBeNull();
        expect(
          events.filter((type) => CHANGES.includes(type)),
          where,
        ).toEqual([]);
        const guard = provider.narrated.at(-1)!.scene.creatures.find((c) => c.id === 'guard')!;
        const quoted = `${guard.name}: "${FLOOD}"`;
        if (confided) expect(t.narrationFor(again), where).not.toContain(quoted);
        else expect(t.narrationFor(again), where).toContain(quoted);
        // Nobody else learned anything (ADR 0027).
        expect(t.state.knowledge['character:hero-2']?.told ?? [], where).toEqual([]);
        expect(told(t), where).toBe(knowledge);
      }
    }
  });

  it('keeps a private telling private: never read back to the table, never recalled for another', async () => {
    const bundle = withRealGms(knowledgeRawContent());
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'converse',
          consequences: [
            { category: 'tell', npcId: 'guard', topic: 'flood', knownBy: 'actor', private: true },
          ],
        }),
      );
      t.declare('(quietly) What do you know about the flood?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(
        t.state.knowledge['character:hero-1']?.told.map((e) => e.topic),
        gameMasterId,
      ).toEqual(['flood']);
      expect(t.state.knowledge['party']?.told ?? [], gameMasterId).toEqual([]);

      // hero-1 asks again aloud: no roll, nothing learned, and the table does not hear the words.
      let again = 0;
      const repeated = await eventsDuring(t, async () => {
        again = t.declare('Tell me about the flood again.', 'talk', ['guard'], 'hero-1');
        await t.settle();
      });
      expect(t.state.adjudications[String(again)]?.check, gameMasterId).toBeNull();
      expect(
        repeated.filter((type) => CHANGES.includes(type)),
        gameMasterId,
      ).toEqual([]);
      expect(t.narrationFor(again), gameMasterId).not.toContain('took the mill');
      const context = provider.narrated.at(-1)!;
      expect(JSON.stringify(context), gameMasterId).not.toContain('took the mill');

      // hero-2 never heard it: no recall, an ordinary first telling to the party.
      const first = t.declare('What do you know about the flood?', 'talk', ['guard'], 'hero-2');
      await t.settle();
      expect(
        (t.state.knowledge['party']?.told ?? []).map((e) => e.topic),
        gameMasterId,
      ).toEqual(['flood']);
      expect(t.narrationFor(first), gameMasterId).toContain('took the mill');
    }
  });
});
