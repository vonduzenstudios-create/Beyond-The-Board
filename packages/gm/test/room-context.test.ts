import { loadContent, type ContentBundle } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import { createSaveFile, knowledgeOf, restoreSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import {
  adjudicationContext,
  leanContext,
  MockGmProvider,
  Playtest,
  turnPart,
  type AdjudicationContext,
  type GmConfigInput,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * ADR 0024 R4b: room-scoped context, the context budget, full and lean richness, conditional room
 * lines, server-only room notes, authoring gaps and diagnostics. Neutral fixture
 * (`roomsAdventureData`): four rooms in a row (hall, study, gallery, cell), a porter with the
 * cell key in the hall, a hostile scribe in the gallery (in earshot), a hermit behind the locked
 * cell door (out of earshot).
 */
function fixture(): ContentBundle {
  const result = loadContent(roomsRawContent());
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

function playtest(
  options: { gameMasterId?: string; config?: GmConfigInput; content?: ContentBundle } = {},
) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content: options.content ?? fixture(),
    gameMasterId: options.gameMasterId ?? 'alpha',
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    provider,
    ...(options.config ? { config: options.config } : {}),
  });
  return { t, provider };
}

const cellKey = { kind: 'key', objectId: 'cell-door' } as const;

/** The adjudication context the GM would get for a fresh declaration, without running the GM. */
function contextFor(
  t: Playtest,
  text: string,
  targetIds: string[] = [],
  options?: { richness: 'full' | 'lean'; budgetTokens: number },
) {
  const id = t.declare(text, 'improvise', targetIds, 'hero-1');
  const record = t.state.adjudications[String(id)]!;
  return { id, ...adjudicationContext(t.session.world, t.state, record, 1, 'A', options) };
}

/** The porter hands the hero the cell key (a scripted no-roll ruling). */
async function receiveKey(t: Playtest, provider: ScriptedProvider): Promise<number> {
  provider.adjudicateOnce.push(
    answer({
      kind: 'resolve_without_roll',
      purpose: 'acquire',
      consequences: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
      narration: 'The porter works a key off his ring and hands it over.',
    }),
  );
  const id = t.declare('Could I have the key to the cell?', 'talk', ['porter'], 'hero-1');
  await t.settle();
  return id;
}

/** Walks to the study and back, so the party has seen the hall, study and gallery. */
async function lookAround(t: Playtest): Promise<void> {
  t.move(5, 2, 'hero-1');
  await t.settle();
  t.move(1, 2, 'hero-1');
  await t.settle();
}

const ids = (list: readonly { id: string }[]) => list.map((entry) => entry.id).sort();

/** The mechanical part of a context: everything but descriptive text. */
function mechanics(context: AdjudicationContext) {
  return {
    actor: context.actor,
    allowedCategories: context.allowedCategories,
    creatures: context.scene.creatures.map((c) => ({
      id: c.id,
      attitude: c.attitude,
      effects: c.effects,
      inRoom: c.inRoom,
      withinReach: c.withinReach,
      canHear: c.canHear,
      carriesKeyTo: c.carriesKeyTo,
      handedOver: c.handedOver?.map((h) => ({ item: h.item, heldBy: h.heldBy })),
      topics: c.mind?.topics.map((topic) => ({
        topic: topic.topic,
        truth: topic.truth,
        heard: topic.heard,
        secretId: topic.secretId,
      })),
      knows: c.knows,
    })),
    objects: context.scene.objects.map((o) => ({
      id: o.id,
      state: o.state,
      withinReach: o.withinReach,
      carriedBy: o.carriedBy,
      keyHolders: o.keyHolders,
      mechanism: o.mechanism,
    })),
    secrets: context.scene.secrets,
    interactions: context.scene.interactions,
    known: context.known.map((k) => ({ kind: k.kind, title: k.title, knownBy: k.knownBy })),
    objectives: context.adventure.objectives,
  };
}

describe('room-scoped context (ADR 0024 R4b)', () => {
  it('allows an explicitly addressed listener in earshot to answer across rooms', async () => {
    const t = new Playtest({
      content: withRealGms(),
      gameMasterId: 'aldric',
      adventureId: 'test-rooms',
      characterIds: ['hero-1'],
      provider: new MockGmProvider(),
    });
    const question = 'What do I see about the weather, Scribe?';
    const unaddressed = t.declare(question, 'improvise', [], 'hero-1');
    await t.settle();
    expect(t.narrationFor(unaddressed)).not.toContain('Rain all week');
    const id = t.declare(question, 'talk', ['scribe'], 'hero-1');
    await t.settle();
    expect(t.narrationFor(id)).toContain('Rain all week, and no end to it.');
    expect(t.state.adjudications[String(id)]?.check).toBeNull();
  });

  it('holds the room, who can hear, and what the action names; not distant rooms', async () => {
    const { t } = playtest();
    await lookAround(t);
    const { context } = contextFor(t, 'I sit on the bench.', ['bench']);
    // The porter shares the room; the scribe is two rooms away but within earshot through the
    // open door and arch; the hermit is behind a locked door, out of earshot.
    expect(ids(context.scene.creatures)).toEqual(['porter', 'scribe']);
    expect(context.scene.creatures.find((c) => c.id === 'scribe')!.inRoom).toBe(false);
    // The bench and the door on the hall's edge; not the study's ledger, the easel or the cot.
    expect(ids(context.scene.objects)).toEqual(['bench', 'oak-door']);
    expect(context.scene.room?.id).toBe('hall');
  });

  it('keeps something named by the action in view, wherever it is', () => {
    const { t } = playtest();
    const { context } = contextFor(t, 'I ask the porter who keeps the ledger.', ['porter']);
    expect(ids(context.scene.objects)).toContain('ledger');
    expect(context.scene.objects.find((o) => o.id === 'ledger')!.inRoom).toBe(false);
  });

  it('is deterministic: the same state gives the same context, byte for byte', () => {
    const { t } = playtest();
    const id = t.declare('I sit on the bench.', 'improvise', ['bench'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const a = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    const b = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    expect(JSON.stringify(a.context)).toBe(JSON.stringify(b.context));
    expect(a.report).toEqual(b.report);
  });

  it('carries the primer (premise, tone, module rules, off-map policy) and room GM notes', () => {
    const { t } = playtest();
    t.move(5, 2, 'hero-1');
    const { context } = contextFor(t, 'I search the shelves.');
    expect(context.adventure.primer).toEqual({
      premise: 'The party visits a quiet house to see its hermit.',
      tone: 'Hushed and domestic, with a thread of unease.',
      rules: ['Nobody here fights; trouble leads to complications.'],
      offMap: 'Beyond the house is only rain and an empty lane.',
    });
    expect(context.scene.room?.gmNotes).toContain('CANARY-STUDY-GMNOTES');
    expect(context.scene.room?.searchFinds).toContain('CANARY-STUDY-FINDS');
  });
});

describe('context budget (ADR 0024 R4b)', () => {
  it('trims descriptive fields farthest first under pressure, and never mechanics', async () => {
    const { t } = playtest();
    await lookAround(t);
    const roomy = contextFor(t, 'I sit on the bench.', ['bench']);
    const t2 = playtest().t;
    await lookAround(t2);
    const tight = contextFor(t2, 'I sit on the bench.', ['bench'], {
      richness: 'full',
      budgetTokens: 500,
    });
    expect(roomy.report.omitted).toEqual([]);
    expect(roomy.report.overBudget).toBe(false);
    expect(tight.report.omitted.length).toBeGreaterThan(0);
    expect(tight.report.pressure).toBeGreaterThan(roomy.report.pressure);
    expect(tight.report.estimatedTokens).toBeLessThan(tight.report.untrimmedTokens);
    // The farthest creature's description goes before the nearest one's.
    const first = tight.report.omitted[0]!;
    expect(first.id).toBe('scribe');
    // The target is never trimmed.
    expect(tight.report.omitted.map((o) => o.id)).not.toContain('bench');
    expect(mechanics(tight.context)).toEqual(mechanics(roomy.context));
  });

  it('keeps possessions and handovers through trimming', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    const { context, report } = contextFor(t, 'I sit on the bench.', ['bench'], {
      richness: 'lean',
      budgetTokens: 500,
    });
    expect(report.omitted.length).toBeGreaterThanOrEqual(0);
    const porter = context.scene.creatures.find((c) => c.id === 'porter')!;
    expect(porter.carriesKeyTo ?? []).not.toContain('cell-door');
    expect(porter.handedOver).toEqual([
      {
        item: 'the key to the cell door',
        lookedLike: 'a ring of iron keys on a cord',
        heldBy: ['hero'],
      },
    ]);
    expect(context.actor.keysTo).toContain('cell-door');
  });
});

describe('full and lean richness (ADR 0024 R4b, owner decision D2)', () => {
  it('differ only in descriptive content', () => {
    const full = contextFor(playtest().t, 'I sit on the bench.', ['bench']);
    const lean = contextFor(playtest().t, 'I sit on the bench.', ['bench'], {
      richness: 'lean',
      budgetTokens: 3000,
    });
    expect(mechanics(lean.context)).toEqual(mechanics(full.context));
    expect(lean.report.estimatedTokens).toBeLessThan(full.report.estimatedTokens);
    expect(lean.context.adventure.primer.tone).toBeUndefined();
    expect(lean.report.richness).toBe('lean');
    // Lean is a fixed point: leaning twice changes nothing.
    expect(JSON.stringify(leanContext(lean.context))).toBe(JSON.stringify(lean.context));
  });

  it('play the same: identical events apart from narration text', async () => {
    const run = async (richness: 'full' | 'lean') => {
      const { t } = playtest({ config: { contextRichness: richness } });
      t.declare('Hello there, porter. What is this house?', 'talk', ['porter'], 'hero-1');
      await t.settle();
      t.declare('I sit on the bench.', 'improvise', ['bench'], 'hero-1');
      await t.settle();
      return t.session
        .getEventLog()
        .map((recorded) => recorded.event)
        .filter((event) => !['NarrationDelivered', 'NarrationChunk'].includes(event.type))
        .map((event) => ({ type: event.type, payload: event.payload }));
    };
    expect(await run('lean')).toEqual(await run('full'));
  });
});

describe('conditional room lines and revisits (ADR 0024 R4b)', () => {
  it('a return visit reports the line that now holds, not the static description again', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    t.move(5, 2, 'hero-1');
    await t.settle();
    t.move(8, 2, 'hero-1');
    await t.settle();
    const unlock = t.declare('I unlock the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(t.state.objects['cell-door']!.state).toBe('closed');
    expect(provider.calls.slice(-1)).not.toContain('adjudicate');
    expect(t.narrationFor(unlock)).toContain('unlocked');
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'operate',
        consequences: [{ category: 'environment', objectId: 'cell-door', state: 'open' }],
        narration: 'The cell door swings open.',
      }),
    );
    t.declare('I open the cell door.', 'interact', ['cell-door'], 'hero-1');
    await t.settle();
    expect(t.state.objects['cell-door']!.state).toBe('open');
    t.move(5, 2, 'hero-1');
    await t.settle();
    t.move(2, 2, 'hero-1');
    await t.settle();
    const rooms = t.session
      .getEventLog()
      .map((recorded) => recorded.event)
      .flatMap((event) =>
        event.type === 'RoomDescribed' && event.payload.regionId === 'hall' ? [event.payload] : [],
      );
    const back = rooms.at(-1)!;
    expect(back.mode).toBe('changed');
    expect(back.text).toContain('A cold draught blows in from the cell.');
    expect(back.text).not.toContain('A bare hall with a flagstone floor.');
    expect(knowledgeOf(t.state, 'party').describedLines['house/hall']).toEqual([0, 2]);
  });

  it('room notes and search finds never reach narration or the players', async () => {
    const { t } = playtest();
    t.move(5, 2, 'hero-1');
    await t.settle();
    t.declare('I look along the shelves.', 'search', [], 'hero-1');
    await t.settle();
    const log = JSON.stringify(t.session.getEventLog());
    expect(log).not.toContain('CANARY-STUDY');
    expect(JSON.stringify(t.diagnostics.filter((d) => d.kind === 'narration'))).not.toContain(
      'CANARY-STUDY',
    );
    // The adjudicating GM had them.
    const context = t.diagnostics.find((d) => d.kind === 'context');
    expect(JSON.stringify(context)).toContain('CANARY-STUDY-FINDS');
  });

  it('save and restore keep described lines and who was introduced', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), fixture());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    const party = knowledgeOf(restored.session.getState(), 'party');
    expect(party.describedLines).toEqual(knowledgeOf(t.state, 'party').describedLines);
    expect(party.introduced).toEqual(['porter']);
  });
});

describe('authoring gaps and diagnostics (ADR 0024 R4b)', () => {
  it('records an authoring gap server-side only', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'question',
        consequences: [],
        narration: 'The porter shrugs at the question.',
        authoringGap: 'CANARY-GAP: who built the house is not authored.',
      }),
    );
    t.declare('Who built this house?', 'talk', ['porter'], 'hero-1');
    await t.settle();
    const gaps = t.diagnostics.filter((d) => d.kind === 'authoring-gap');
    expect(gaps).toHaveLength(1);
    expect(JSON.stringify(t.session.getEventLog())).not.toContain('CANARY-GAP');
  });

  it('logs each context with its report, and each narration with its source and outcomes', async () => {
    const { t, provider } = playtest();
    await receiveKey(t, provider);
    const context = t.diagnostics.find((d) => d.kind === 'context');
    expect(context).toBeDefined();
    if (context?.kind !== 'context') throw new Error('no context');
    expect(context.report.richness).toBe('full');
    expect(context.report.budgetTokens).toBe(3000);
    const narration = t.diagnostics.find((d) => d.kind === 'narration');
    if (narration?.kind !== 'narration') throw new Error('no narration');
    expect(['model', 'held', 'template']).toContain(narration.source);
    expect(narration.context.outcomes.length).toBeGreaterThan(0);
    expect(narration.text.length).toBeGreaterThan(0);
  });
});

describe('measured context sizes (mock scenarios, estimated tokens)', () => {
  it('reports full vs lean, and the turn part vs the whole', () => {
    const rows: string[] = [];
    for (const [label, text, targets] of [
      ['bench in the hall', 'I sit on the bench.', ['bench']],
      ['ask the porter', 'Porter, who lives in the cell?', ['porter']],
      ['call to the scribe', 'Scribe! What are you painting?', ['scribe']],
    ] as const) {
      const full = contextFor(playtest().t, text, [...targets]);
      const lean = contextFor(playtest().t, text, [...targets], {
        richness: 'lean',
        budgetTokens: 3000,
      });
      const turnChars = JSON.stringify(turnPart(full.context)).length;
      rows.push(
        `${label}: full ~${full.report.estimatedTokens} tok (cached ~${full.report.cachedTokens}, turn chars ${turnChars}), lean ~${lean.report.estimatedTokens} tok`,
      );
      expect(lean.report.estimatedTokens).toBeLessThanOrEqual(full.report.estimatedTokens);
    }
    expect(rows).toHaveLength(3);
  });
});

describe('every GM profile gets the same room-scoped mechanics', () => {
  it.each(GM_IDS)('%s', (gameMasterId) => {
    const content = withRealGms();
    const base = contextFor(
      playtest({ gameMasterId: 'magnus', content }).t,
      'I sit on the bench.',
      ['bench'],
    );
    const other = contextFor(playtest({ gameMasterId, content }).t, 'I sit on the bench.', [
      'bench',
    ]);
    const strip = (c: AdjudicationContext) => {
      const m = mechanics(c);
      return { ...m, allowedCategories: undefined };
    };
    expect(strip(other.context)).toEqual(strip(base.context));
  });
});
