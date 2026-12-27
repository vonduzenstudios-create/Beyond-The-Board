import { loadContent, type ContentBundle } from '@btb/content';
import { knowledgeRawContent } from '@btb/content/testing';
import { CHRONICLE_KEPT, createSaveFile, restoreSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { conversationMemory, knownThings } from '../src/context';
import {
  adjudicationContext,
  isNarrationSafe,
  localRuling,
  narrationSafe,
  Playtest,
  type InterpretationContext,
  type NarrationContext,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * ADR 0027, shared storytelling: who hears a narration (the presentation audience) is kept apart
 * from who learns what (character knowledge) and from what is true (world state). By default the
 * whole table hears a whisper to one character; only that character learns it. Explicitly private
 * outcomes reach their player alone. Neutral fixture (`knowledgeAdventureData`): two heroes, a
 * guard and a keeper with authored topics.
 */
function fixture(): ContentBundle {
  const result = loadContent(knowledgeRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function withRealGms(): ContentBundle {
  const real = realContent();
  return { ...fixture(), gameMasters: real.gameMasters };
}

function playtest(gameMasterId = 'alpha', content = fixture()) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    limits: { requestsPerMinute: 100 },
    provider,
  });
  return { t, provider };
}

const tell = (npcId: string, topic: string, knownBy: 'party' | 'actor', isPrivate = false) => ({
  category: 'tell',
  npcId,
  topic,
  knownBy,
  private: isPrivate,
});

/** One no-roll conversation turn whose ruling is these consequences; returns what narration saw. */
async function talk(
  t: Playtest,
  provider: ScriptedProvider,
  actorId: string,
  npcId: string,
  text: string,
  consequences: unknown[],
): Promise<{ id: number; narration: NarrationContext }> {
  let seen: NarrationContext | undefined;
  // An introduction has no adjudication request. A queued empty ruling
  // would otherwise mask the next turn’s private consequences.
  const id = t.declare(text, 'talk', [npcId], actorId);
  if (localRuling(t.session.world, t.state, t.state.adjudications[id]!)?.rule === 'introduction') {
    expect(consequences).toEqual([]);
  } else {
    provider.adjudicateOnce.push(
      answer({ kind: 'resolve_without_roll', purpose: 'converse', consequences }),
    );
  }
  provider.narrateOnce.push((context) => {
    seen = context;
    return says('The answer comes, low and quick.')();
  });
  await t.settle();
  if (!seen) throw new Error(`No narration for ${text}`);
  return { id, narration: seen };
}

const MILLER = 'It was the miller who rang the bell, to warn us.';

describe('shared storytelling: audience, character knowledge and world state (ADR 0027)', () => {
  it('persists an explicit form of address per character and listener past the shared history limit', async () => {
    const content = withRealGms();
    const { t, provider } = playtest('aldric', content);
    const start = createSaveFile(t.session);
    const say = (actor: string, npc: string, text: string) =>
      talk(t, provider, actor, npc, text, []);
    await say('hero-1', 'keeper', 'Keeper, call me Ash. Guard, call me Rowan.');
    expect(t.state.introductions).toEqual([
      { actorId: 'hero-1', listenerId: 'keeper', name: 'Ash' },
    ]);
    await say('hero-1', 'keeper', "Actually, my name's Brook.");
    expect(t.state.introductions?.[0]?.name).toBe('Brook');
    await say('hero-1', 'keeper', 'Guard, call me Robin.');
    expect(t.state.introductions?.[0]?.name).toBe('Brook');
    expect(JSON.stringify(t.session.eventsFor('player', 0))).not.toContain('listenerName');

    await say('hero-1', 'guard', 'My name is River.');
    await say('hero-2', 'keeper', 'I go by Meadow.');
    await say('hero-1', 'keeper', 'I changed my mind. Call me Finch instead.');
    const expected = [
      { actorId: 'hero-1', listenerId: 'guard', name: 'River' },
      { actorId: 'hero-2', listenerId: 'keeper', name: 'Meadow' },
      { actorId: 'hero-1', listenerId: 'keeper', name: 'Finch' },
    ];
    const old = JSON.parse(JSON.stringify(createSaveFile(t.session))) as ReturnType<
      typeof createSaveFile
    >;
    delete old.state.introductions;
    const migrated = restoreSession(old, content);
    if (!migrated.ok) throw Error(migrated.problems.join('\n'));
    expect(migrated.session.getState().introductions).toEqual(expected);
    // Questions, reported names and private exchanges cannot update a public introduction.
    const secret = await talk(
      t,
      provider,
      'hero-1',
      'keeper',
      'Call me Winter. Who rang the bell?',
      [tell('keeper', 'bell ringer', 'actor', true)],
    );
    expect(secret.narration.audience.kind).toBe('character');
    await say('hero-1', 'keeper', 'Did I ask you to call me Rowan?');
    await say('hero-1', 'keeper', 'The guard asked you to call me Reed.');
    for (let i = 0; i < CHRONICLE_KEPT; i++) await say('hero-2', 'guard', 'How is the weather?');
    const last = await say('hero-1', 'keeper', 'What name did I give you?');
    expect(t.state.chronicle.some((e) => e.conversation?.said.includes('Finch'))).toBe(false);
    expect(t.state.introductions).toEqual(expected);
    expect(t.session.projectFor('player')).not.toHaveProperty('introductions');
    expect(t.state.creatures['hero-1']?.name).toBe(start.state.creatures['hero-1']?.name);
    expect(last.narration.playerStatements).toBeUndefined();
    expect(last.narration.addressPlayerAs).toBe('Finch');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content);
    const fresh = restoreSession(start, content);
    if (!restored.ok || !fresh.ok) throw Error('Save must restore');
    fresh.session.replay({
      issuer: { kind: 'system' },
      commandId: 'replay',
      at: 0,
      events: t.session.getEventLog().slice(start.events.length),
      ledgerChanges: [],
    });
    for (const session of [fresh.session, restored.session]) {
      const state = session.getState();
      expect(state.introductions).toEqual(expected);
      const record = state.adjudications[last.id]!;
      const recall = (actorId: string, id: string) =>
        adjudicationContext(session.world, state, { ...record, actorId, targetIds: [id] }, 1, 'C')
          .context.addressPlayerAs;
      expect(recall('hero-1', 'keeper')).toBe('Finch');
      expect(recall('hero-1', 'guard')).toBe('River');
      expect(recall('hero-2', 'keeper')).toBe('Meadow');
      expect(recall('hero-2', 'guard')).toBeUndefined();
    }
  });
  it('marks only omissions from this conversation at either memory limit', async () => {
    const { t, provider } = playtest('aldric', withRealGms());
    await talk(t, provider, 'hero-2', 'keeper', 'I promised you a map.', []);
    await talk(t, provider, 'hero-1', 'guard', 'I promised you a key.', []);
    for (const name of [
      'Ash',
      'Elm',
      'Oak',
      'Yew',
      'Larch',
      'Birch',
      'Maple',
      'Pine',
      'Beech',
      'Cedar',
      'Pear',
      'Reed',
    ])
      await talk(t, provider, 'hero-1', 'keeper', 'Call me ' + name + '.', []);
    const last = await talk(t, provider, 'hero-1', 'keeper', 'Which name did I use?', []);
    const record = t.state.adjudications[last.id]!;
    const state = t.state;
    const entry = state.chronicle.find((e) => e.conversation?.said === 'Call me Ash.')!;
    const earlier = (said: string) =>
      conversationMemory(
        {
          ...state,
          chronicle: [
            { ...entry, conversation: { ...entry.conversation!, said } },
            ...state.chronicle,
          ],
        },
        record,
      );
    expect(last.narration.playerStatements).toHaveLength(12);
    expect(last.narration.playerStatementsIncomplete).toBeUndefined();
    expect(earlier('Call me Ash.').playerStatementsIncomplete).toBeUndefined();
    // A promise to the keeper can fall out of the shared chronicle even
    // when only one statement to that keeper remains in view.
    const unrelated = state.chronicle.find(
      (e) => e.conversation?.said === 'I promised you a key.',
    )!;
    const retained = Array.from({ length: CHRONICLE_KEPT - 1 }, () => unrelated);
    const full = conversationMemory({ ...state, chronicle: [...retained, entry] }, record);
    expect(full).toEqual({ playerStatements: ['Call me Ash.'], playerStatementsIncomplete: true });
    expect(conversationMemory({ ...state, chronicle: retained }, record)).toEqual({});
    expect(conversationMemory({ ...state, chronicle: [...retained, unrelated] }, record)).toEqual({
      playerStatementsIncomplete: true,
    });
    const limited = earlier('I promised you a ring.');
    expect(limited.playerStatementsIncomplete).toBe(true);
    expect(limited.playerStatements).toHaveLength(12);
    expect(limited.playerStatements?.[0]).toBe('I promised you a ring.');
    expect(limited.playerStatements?.at(-1)).toBe('Call me Reed.');
    expect(earlier('Call me Ash. I won’t hurt anyone.').playerStatements?.[0]).toBe(
      'Call me Ash. I won’t hurt anyone.',
    );
    expect(earlier('Call me Fern.').playerStatements).not.toContain('Call me Fern.');
    const background = state.chronicle.map((e, i) =>
      e.conversation?.said.startsWith('Call me')
        ? { ...e, conversation: { ...e.conversation, said: 'I grew up near field ' + i + '.' } }
        : e,
    );
    const remembered = conversationMemory({ ...state, chronicle: [entry, ...background] }, record);
    expect(remembered.playerStatements?.[0]).toBe('Call me Ash.');
    expect(remembered.playerStatementsIncomplete).toBe(true);
    expect(limited.playerStatements?.join(' ')).not.toMatch(/key|map/);
    for (const [text, said] of [
      ['Keeper, what did I tell you about my family?', 'My family runs a print shop.'],
      ['Where did I tell you I grew up?', 'I grew up beside a canal.'],
    ] as const) {
      const family = { ...entry, conversation: { ...entry.conversation!, said } };
      const details = conversationMemory(
        { ...state, chronicle: [family, ...state.chronicle] },
        { ...record, text },
      );
      expect(details.playerStatements?.[0]).toBe(said);
      expect(details.playerStatements).toHaveLength(12);
      expect(details.playerStatements?.at(-1)).toBe('Call me Reed.');
      expect(details.playerStatementsIncomplete).toBe(true);
    }
    const backgroundDetails = ['My family runs a print shop.', 'My brother thinks we should wait.'];
    const withSibling = conversationMemory(
      {
        ...state,
        chronicle: [
          ...backgroundDetails.map((said) => ({
            ...entry,
            conversation: { ...entry.conversation!, said },
          })),
          ...state.chronicle,
        ],
      },
      { ...record, text: 'What did I tell you about my family?' },
    );
    expect(withSibling.playerStatements?.slice(0, 2)).toEqual(backgroundDetails);
    expect(withSibling.playerStatements).toHaveLength(12);
    const earlierGift = 'I promised you a blue ribbon.';
    const laterGift = 'I promised the baker a loaf.';
    const both = conversationMemory(
      {
        ...state,
        chronicle: [
          ...[earlierGift, laterGift].map((said) => ({
            ...entry,
            conversation: { ...entry.conversation!, said },
          })),
          ...state.chronicle,
        ],
      },
      record,
    );
    expect(both.playerStatements?.slice(0, 2)).toEqual([earlierGift, laterGift]);
    expect(both.playerStatementsIncomplete).toBe(true);
    expect(both.playerStatements).toHaveLength(12);
    const withdrawn = (correction: string) =>
      conversationMemory(
        {
          ...state,
          chronicle: [
            ...[earlierGift, correction, laterGift].map((said) => ({
              ...entry,
              conversation: { ...entry.conversation!, said },
            })),
            ...state.chronicle,
          ],
        },
        { ...record, text: 'What did I promise you?' },
      );
    for (const correction of [
      'I take that back.',
      'Forget the ribbon.',
      'Actually I meant the blue scarf.',
    ]) {
      const canceled = withdrawn(correction);
      expect(canceled.playerStatements?.slice(0, 3)).toEqual([earlierGift, correction, laterGift]);
      expect(canceled.playerStatementsIncomplete).toBe(true);
    }
    const detail = 'My family runs a print shop.';
    const takeBack = 'I take that back.';
    const beforeAliases = (lines: string[]) =>
      conversationMemory(
        {
          ...state,
          chronicle: [
            ...lines.map((said) => ({ ...entry, conversation: { ...entry.conversation!, said } })),
            ...state.chronicle,
          ],
        },
        { ...record, text: 'What did I promise you?' },
      );
    const grouped = [earlierGift, detail, takeBack];
    for (const sequence of [
      grouped,
      [earlierGift, takeBack, detail, takeBack],
      [...grouped, detail],
    ]) {
      const kept = beforeAliases(sequence);
      expect(kept.playerStatements?.slice(0, sequence.length)).toEqual(sequence);
      expect(kept.playerStatements).toHaveLength(12);
      expect(kept.playerStatementsIncomplete).toBe(true);
    }
    const asked = beforeAliases([earlierGift, 'Did I promise you a book?', takeBack]);
    expect(asked.playerStatements).toContain(earlierGift);
    expect(asked.playerStatements?.join(' ')).not.toMatch(/book|take that back/);
    expect(asked.playerStatementsIncomplete).toBe(true);
    const cannotPair = beforeAliases([earlierGift, detail.repeat(80), takeBack, laterGift]);
    expect(cannotPair.playerStatements).not.toContain(earlierGift);
    expect(cannotPair.playerStatements).not.toContain(takeBack);
    expect(cannotPair.playerStatements).toContain(laterGift);
    expect(cannotPair.playerStatementsIncomplete).toBe(true);
    const tooLong = withdrawn('I take that back. ' + 'Whatever '.repeat(215));
    expect(tooLong.playerStatements).not.toContain(earlierGift);
    expect(tooLong.playerStatements).toContain(laterGift);
    expect(tooLong.playerStatementsIncomplete).toBe(true);
    const oversized = conversationMemory(
      {
        ...state,
        chronicle: [
          entry,
          {
            ...entry,
            conversation: {
              ...entry.conversation!,
              said: 'I promised you a ring. ' + 'extra '.repeat(310),
            },
          },
        ],
      },
      record,
    );
    expect(oversized).toEqual({
      playerStatements: ['Call me Ash.'],
      playerStatementsIncomplete: true,
    });
  });
  it('retains the speaker and listener through pruning and restore without projecting their memory', async () => {
    const content = withRealGms();
    const { t, provider } = playtest('aldric', content);
    const first = await talk(
      t,
      provider,
      'hero-1',
      'keeper',
      'Call me Archer. Why are you here?',
      [],
    );
    await talk(t, provider, 'hero-1', 'guard', 'Call me River.', []);
    await talk(t, provider, 'hero-2', 'keeper', 'Call me Meadow.', []);
    await talk(t, provider, 'hero-1', 'keeper', 'This is private.', [
      tell('keeper', 'bell ringer', 'actor', true),
    ]);
    for (let i = 0; i < 17; i++) await talk(t, provider, 'hero-1', 'guard', 'I am still here.', []);
    expect(t.state.adjudications[first.id]).toBeUndefined();
    const last = await talk(t, provider, 'hero-1', 'keeper', 'Which name did I use?', []);
    expect(last.narration.playerStatements).toEqual(['Call me Archer.']);
    const record = t.state.adjudications[last.id]!;
    expect(
      adjudicationContext(t.session.world, t.state, record, 1, 'C').context.playerStatements,
    ).toEqual(['Call me Archer.']);
    expect(t.session.projectFor('player').chronicle.some((e) => 'conversation' in e)).toBe(false);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), content);
    if (!saved.ok) throw new Error(saved.problems.join('\n'));
    expect(conversationMemory(saved.session.getState(), record).playerStatements).toEqual([
      'Call me Archer.',
    ]);
  });
  it('a whisper to one character is narrated to the table and learned by that character alone', async () => {
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = playtest(gameMasterId, withRealGms());
      const whisper = await talk(t, provider, 'hero-1', 'keeper', 'Quietly: who rang the bell?', [
        tell('keeper', 'bell ringer', 'actor'),
      ]);
      // The table hears it ...
      expect(whisper.narration.audience).toEqual({ kind: 'party' });
      const told = whisper.narration.outcomes.find((o) => o.kind === 'told')!;
      expect(told).toMatchObject({ text: MILLER, knownBy: 'hero', private: false });
      const chronicle = t.state.chronicle.find((e) => e.adjudicationId === whisper.id)!;
      expect(chronicle.holder).toEqual({ kind: 'party' });
      // ... and only hero-1 learns it, mechanically and in the journal.
      expect(t.state.knowledge['character:hero-1']?.told).toHaveLength(1);
      expect(t.state.knowledge['character:hero-2']?.told ?? []).toEqual([]);
      expect(t.state.knowledge['party']?.told ?? []).toEqual([]);
      expect(t.state.adjudications[String(whisper.id)]?.confidedTo).toEqual(['hero-1']);

      // Next, hero-2 acts. The GM sees that turn in the conversation, marked as known to hero-1
      // alone; hero-2 does not know it, and the keeper has not told hero-2.
      const next = t.declare('Who rang the bell?', 'talk', ['keeper'], 'hero-2');
      const record = t.state.adjudications[String(next)]!;
      const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
      const exchange = context.recent.find((e) => e.heard.length > 0 && e.said.includes('Quietly'));
      expect(exchange?.onlyKnownBy).toEqual(['hero']);
      expect(context.known.some((thing) => thing.text === MILLER)).toBe(false);
      const keeper = context.scene.creatures.find((c) => c.id === 'keeper')!;
      expect(keeper.mind?.topics.find((topic) => topic.topic === 'bell ringer')?.heard).toBe(false);
      // For hero-1 it is their own knowledge.
      expect(knownThings(t.session.world, t.state, 'hero-1')).toContainEqual(
        expect.objectContaining({ kind: 'told', text: MILLER, knownBy: 'actor' }),
      );
      await t.settle();
    }
  });

  it('an explicitly private word reaches its player alone and stays out of the table conversation', async () => {
    const { t, provider } = playtest();
    const secret = await talk(t, provider, 'hero-1', 'keeper', 'Who rang the bell?', [
      tell('keeper', 'bell ringer', 'actor', true),
    ]);
    expect(secret.narration.audience).toEqual({ kind: 'character', characterId: 'hero-1' });
    expect(t.state.chronicle.find((e) => e.adjudicationId === secret.id)?.holder).toEqual({
      kind: 'character',
      characterId: 'hero-1',
    });
    expect(t.state.knowledge['character:hero-1']?.told[0]).toMatchObject({ private: true });
    // A later table narration for hero-1 does not repeat it; hero-2's context never shows it.
    const later = await talk(t, provider, 'hero-1', 'guard', 'Nice evening.', []);
    expect(later.narration.audience).toEqual({ kind: 'party' });
    expect(JSON.stringify(later.narration)).not.toContain('miller');
    const next = t.declare('Anything new?', 'talk', ['keeper'], 'hero-2');
    const record = t.state.adjudications[String(next)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    expect(context.recent.some((e) => e.heard === 'The answer comes, low and quick.')).toBe(true);
    expect(context.recent.some((e) => e.said === 'Who rang the bell?')).toBe(false);
    await t.settle();
  });

  it('a turn mixing party knowledge and a private word is narrated privately', async () => {
    const { t, provider } = playtest();
    const mixed = await talk(t, provider, 'hero-1', 'keeper', 'Tell us everything.', [
      tell('keeper', 'flood', 'party'),
      tell('keeper', 'bell ringer', 'actor', true),
    ]);
    expect(mixed.narration.audience).toEqual({ kind: 'character', characterId: 'hero-1' });
    // The party still learns the party topic, the character alone the private one.
    expect(t.state.knowledge['party']?.told.map((e) => e.topic)).toEqual(['flood']);
    expect(t.state.knowledge['character:hero-1']?.told.map((e) => e.topic)).toEqual([
      'bell ringer',
    ]);
  });

  it('a party topic and a whisper in one turn: the table hears both, each learned by its holder', async () => {
    const { t, provider } = playtest();
    const mixed = await talk(t, provider, 'hero-1', 'keeper', 'Tell us everything.', [
      tell('keeper', 'flood', 'party'),
      tell('keeper', 'bell ringer', 'actor'),
    ]);
    expect(mixed.narration.audience).toEqual({ kind: 'party' });
    const told = mixed.narration.outcomes.filter((o) => o.kind === 'told');
    expect(told.map((o) => ('knownBy' in o ? o.knownBy : undefined))).toEqual([undefined, 'hero']);
  });

  it('refuses private presentation of what the whole party learns', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [tell('keeper', 'bell ringer', 'party', true)],
      }),
    );
    t.declare('Who rang the bell?', 'talk', ['keeper'], 'hero-1');
    await t.settle();
    expect(t.state.knowledge['party']?.told ?? []).toEqual([]);
    expect(
      t.errors.some((error) => String(error).includes('narrated privately')) ||
        t.metrics.some((metric) => metric.outcome === 'rejected'),
    ).toBe(true);
  });

  it('a combined call never sees what the actor alone knows', async () => {
    const { t, provider } = playtest();
    await talk(t, provider, 'hero-1', 'keeper', 'Quietly: who rang the bell?', [
      tell('keeper', 'bell ringer', 'actor'),
    ]);
    const id = t.declare('I look around.', 'improvise', [], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    expect(context.known.some((thing) => thing.knownBy === 'actor')).toBe(true);
    expect(isNarrationSafe(context)).toBe(false);
    const safe = narrationSafe({
      ...context,
      check: { permitted: [] },
    } as unknown as InterpretationContext);
    expect(safe.known.every((thing) => thing.knownBy === 'party')).toBe(true);
    await t.settle();
  });

  it('keeps who learned what, and who heard it, across save and restore', async () => {
    const { t, provider } = playtest();
    const whisper = await talk(t, provider, 'hero-1', 'keeper', 'Quietly: who rang the bell?', [
      tell('keeper', 'bell ringer', 'actor'),
    ]);
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), fixture());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const state = restored.session.getState();
    expect(state.adjudications[String(whisper.id)]?.confidedTo).toEqual(['hero-1']);
    expect(state.knowledge['character:hero-1']?.told).toEqual(
      t.state.knowledge['character:hero-1']?.told,
    );
    expect(state.chronicle).toEqual(t.state.chronicle);
  });
});
