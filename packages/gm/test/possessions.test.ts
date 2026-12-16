import { loadContent, type ContentBundle } from '@btb/content';
import { knowledgeRawContent } from '@btb/content/testing';
import { createSaveFile, restoreSession, visiblePossessions } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { adjudicationContext, Playtest, type NarrationContext } from '../src';
import { GM_IDS, realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * ADR 0024 R4, from a live regression: after an NPC handed over (or lost) an item, later turns
 * described them still holding it, because the descriptions said so and the narration context did
 * not say otherwise. Who holds what is read from the one ownership record (objects' `carriedBy`,
 * `keys`) for every creature and item, on every later turn, and outranks descriptions. Neutral
 * fixture (`knowledgeAdventureData`): a guard who starts with a key, a keeper, a lantern.
 */
function fixture(): ContentBundle {
  const result = loadContent(knowledgeRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

/** The same fixture where the keeper holds a second, undescribed copy of the chest key. */
function twoCopies(): ContentBundle {
  const raw = knowledgeRawContent();
  const result = loadContent({
    ...raw,
    adventures: raw.adventures.map((entry) => {
      const data = entry.data as Record<string, unknown>;
      return {
        ...entry,
        data: {
          ...data,
          objects: (data['objects'] as Record<string, unknown>[]).map((object) =>
            object['id'] === 'chest' ? { ...object, keyHolders: ['guard', 'keeper'] } : object,
          ),
        },
      };
    }),
  });
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function withRealGms(): ContentBundle {
  const real = realContent();
  return {
    ...fixture(),
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

function playtest(gameMasterId = 'alpha', content = fixture()) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  return { t, provider };
}

const chestKey = { kind: 'key', objectId: 'chest' } as const;

/** Turn 1: hero-1 lifts the guard's key with a check, rolled high. */
async function liftKey(t: Playtest, provider: ScriptedProvider): Promise<number> {
  provider.adjudicateOnce.push(
    answer({
      kind: 'request_check',
      check: {
        ability: 'dexterity',
        skill: 'sleight-of-hand',
        dc: 10,
        purpose: 'acquire',
        advantage: 'none',
        revealDc: false,
        successText: 'The key slips free.',
        failureText: 'He notices.',
        permitted: [{ category: 'custody', items: [chestKey], recipients: ['hero-1'] }],
        outcomes: {
          success: [{ category: 'custody', item: chestKey, from: 'guard', to: 'hero-1' }],
          failure: [],
        },
        interpretation: 'committed',
        preconditions: [],
      },
    }),
  );
  const id = t.declare('I lift the key off his chain.', 'improvise', ['guard'], 'hero-1');
  await t.settle();
  t.rollManual(id, 20);
  await t.settle();
  return id;
}

describe('possessions follow the ownership record, not descriptions (ADR 0024 R4)', () => {
  it('after a handover, later turns see who has it, and narration that says otherwise is not shown', async () => {
    const { t, provider } = playtest();
    // Before: the guard visibly carries it, as authored.
    expect(visiblePossessions(t.session.world, t.state, 'guard').carrying).toEqual([
      { item: chestKey, label: 'a brass key on a chain' },
    ]);
    await liftKey(t, provider);
    expect(t.state.keys?.['chest']).toEqual(['hero-1']);

    // Turn 2: a conversation about something else. The narrator is told the guard no longer has
    // it and who does, and a narration that keeps it in his hand is not shown.
    let seen: NarrationContext | undefined;
    provider.narrateOnce.push((context) => {
      seen = context;
      return says('The guard clutches the brass key against his chest and glares.')();
    });
    const talk = t.declare('Will you give me your blessing?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    const guard = seen!.scene.creatures.find((creature) => creature.id === 'guard')!;
    expect(guard.carrying).toBeUndefined();
    expect(guard.handedOver).toEqual([
      { item: 'the key to the chest', lookedLike: 'a brass key on a chain', heldBy: ['hero'] },
    ]);
    expect(t.narrationFor(talk)).not.toContain('clutches');
    // The adjudicating GM sees the same, with the authoritative key holders.
    const record = t.state.adjudications[String(talk)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    const adjGuard = context.scene.creatures.find((creature) => creature.id === 'guard')!;
    expect(adjGuard.carriesKeyTo ?? []).not.toContain('chest');
    expect(adjGuard.handedOver).toEqual([
      { item: 'the key to the chest', lookedLike: 'a brass key on a chain', heldBy: ['hero'] },
    ]);
    expect(context.actor.keysTo).toContain('chest');

    // Turn 3: the key goes back. He carries it again, as authored, and has given nothing up.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: chestKey, from: 'hero-1', to: 'guard' }],
      }),
    );
    t.declare('I hand the key back to him.', 'interact', ['guard'], 'hero-1');
    await t.settle();
    expect(t.state.keys?.['chest']).toEqual(['guard']);
    const after = visiblePossessions(t.session.world, t.state, 'guard');
    expect(after.carrying.map((entry) => entry.label)).toEqual(['a brass key on a chain']);
    expect(after.handedOver).toEqual([]);

    // Persistence: the same after save and restore.
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), fixture());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect(visiblePossessions(restored.session.world, state, 'guard')).toEqual(after);
  });

  it('holds for other creatures and items: a lantern from one hero to the keeper and back', async () => {
    const { t, provider } = playtest();
    const lantern = { kind: 'object', objectId: 'lantern' } as const;
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'acquire',
        consequences: [{ category: 'custody', item: lantern, to: 'hero-2' }],
      }),
    );
    t.declare('I pick up the lantern.', 'interact', ['lantern'], 'hero-2');
    await t.settle();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: lantern, from: 'hero-2', to: 'keeper' }],
      }),
    );
    t.declare('Here, keeper, take the lantern.', 'interact', ['keeper'], 'hero-2');
    await t.settle();
    expect(visiblePossessions(t.session.world, t.state, 'keeper').carrying).toEqual([
      { item: lantern, label: 'the lantern' },
    ]);
    expect(visiblePossessions(t.session.world, t.state, 'hero-2').handedOver).toEqual([
      { item: lantern, label: 'the lantern', heldBy: ['keeper'] },
    ]);
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: lantern, from: 'keeper', to: 'hero-1' }],
      }),
    );
    t.declare('Could you pass it to my friend?', 'talk', ['keeper'], 'hero-1');
    await t.settle();
    expect(visiblePossessions(t.session.world, t.state, 'keeper')).toEqual({
      carrying: [],
      handedOver: [{ item: lantern, label: 'the lantern', heldBy: ['hero-1'] }],
    });
  });

  it("never tells narration what an NPC holds unseen, and keeps a robbed NPC's attitude", async () => {
    const { t, provider } = playtest();
    // The keeper holds nothing visible; the guard's key is visible only because it is authored so.
    let seen: NarrationContext | undefined;
    provider.narrateOnce.push((context) => {
      seen = context;
      return says('The keeper nods.')();
    });
    t.declare('Good evening.', 'talk', ['keeper'], 'hero-1');
    await t.settle();
    const keeper = seen!.scene.creatures.find((creature) => creature.id === 'keeper')!;
    expect(keeper.carrying).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain('CANARY');

    // Robbed, the guard turns hostile and stays so; he is never described with the key again.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'hostile' }],
      }),
    );
    t.declare('I mock his uniform.', 'talk', ['guard'], 'hero-1');
    await t.settle();
    expect(t.state.creatures['guard']?.attitude).toBe('hostile');
    await liftKey(t, provider);
    let later: NarrationContext | undefined;
    provider.narrateOnce.push((context) => {
      later = context;
      return says('"Give it back, thief," he snarls.')();
    });
    t.declare('What are you staring at?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    const guard = later!.scene.creatures.find((creature) => creature.id === 'guard')!;
    expect(guard).toMatchObject({
      attitude: 'hostile',
      handedOver: [
        { item: 'the key to the chest', lookedLike: 'a brass key on a chain', heldBy: ['hero'] },
      ],
    });
    expect(guard.carrying).toBeUndefined();
  });

  it('every GM profile gets the same ownership facts in its contexts', async () => {
    const content = withRealGms();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = playtest(gameMasterId, content);
      await liftKey(t, provider);
      let seen: NarrationContext | undefined;
      provider.narrateOnce.push((context) => {
        seen = context;
        return says('He scowls.')();
      });
      t.declare('Are you angry with me?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      const guard = seen!.scene.creatures.find((creature) => creature.id === 'guard')!;
      expect(guard.handedOver, gameMasterId).toEqual([
        { item: 'the key to the chest', lookedLike: 'a brass key on a chain', heldBy: ['hero'] },
      ]);
      expect(guard.carrying, gameMasterId).toBeUndefined();
    }
  });

  it('seeing one copy of a key change hands discloses no other holder of a copy', async () => {
    const content = twoCopies();
    const { t, provider } = playtest('alpha', content);
    const keeperSees = () => visiblePossessions(t.session.world, t.state, 'keeper');
    expect(keeperSees()).toEqual({ carrying: [], handedOver: [] });

    // The guard's copy is lifted, in view. The keeper's copy stays unknown to the party.
    await liftKey(t, provider);
    expect(t.state.keys?.['chest']?.slice().sort()).toEqual(['hero-1', 'keeper']);
    expect(keeperSees()).toEqual({ carrying: [], handedOver: [] });
    expect(visiblePossessions(t.session.world, t.state, 'guard').handedOver).toEqual([
      {
        item: chestKey,
        label: 'the key to the chest',
        looks: 'a brass key on a chain',
        heldBy: ['hero-1'],
      },
    ]);
    let seen: NarrationContext | undefined;
    provider.adjudicateOnce.push(
      answer({ kind: 'resolve_without_roll', purpose: 'converse', consequences: [] }),
    );
    provider.narrateOnce.push((context) => {
      seen = context;
      return says('The keeper shrugs.')();
    });
    const talk = t.declare('Do you have a key, keeper?', 'talk', ['keeper'], 'hero-2');
    await t.settle();
    const keeper = seen!.scene.creatures.find((creature) => creature.id === 'keeper')!;
    expect(keeper.carrying).toBeUndefined();
    expect(seen!.scene.creatures.find((c) => c.id === 'guard')!.handedOver).toEqual([
      { item: 'the key to the chest', lookedLike: 'a brass key on a chain', heldBy: ['hero'] },
    ]);
    // The adjudicating GM, which is authorized, still sees the keeper's copy.
    const record = t.state.adjudications[String(talk)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    expect(context.scene.creatures.find((c) => c.id === 'keeper')!.carriesKeyTo).toContain('chest');

    // The keeper hands over their copy in view: now that handover is known, and nothing more.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: chestKey, from: 'keeper', to: 'hero-2' }],
      }),
    );
    t.declare('Could I borrow your key?', 'talk', ['keeper'], 'hero-2');
    await t.settle();
    expect(keeperSees()).toEqual({
      carrying: [],
      handedOver: [
        {
          item: chestKey,
          label: 'the key to the chest',
          heldBy: ['hero-1', 'hero-2'],
        },
      ],
    });

    // Returned in view: the keeper visibly holds it again; the guard's loss is unchanged.
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'give',
        consequences: [{ category: 'custody', item: chestKey, from: 'hero-2', to: 'keeper' }],
      }),
    );
    t.declare('Here is your key back.', 'interact', ['keeper'], 'hero-2');
    await t.settle();
    const after = {
      keeper: keeperSees(),
      guard: visiblePossessions(t.session.world, t.state, 'guard'),
    };
    expect(after.keeper).toEqual({
      carrying: [{ item: chestKey, label: 'the key to the chest' }],
      handedOver: [],
    });
    expect(after.guard.handedOver).toEqual([
      {
        item: chestKey,
        label: 'the key to the chest',
        looks: 'a brass key on a chain',
        heldBy: ['hero-1', 'keeper'],
      },
    ]);

    // The same after save and restore.
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), content);
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect({
      keeper: visiblePossessions(restored.session.world, state, 'keeper'),
      guard: visiblePossessions(restored.session.world, state, 'guard'),
    }).toEqual(after);
  });
});
