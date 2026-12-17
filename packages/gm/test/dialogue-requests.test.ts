import { loadContent, type ContentBundle } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  AdjudicationDecisionSchema,
  adjudicationContext,
  isNarrationSafe,
  mockAdjudicate,
  narrationSafe,
  parseDecision,
  Playtest,
  type GmConfigInput,
  type InterpretationContext,
} from '../src';
import { GM_IDS, realContent } from './content';
import { answer, ScriptedProvider } from './scripted';

/**
 * Post-R4b live regression (two recorded adjudications): requests made in dialogue, null where a
 * model meant "absent", and a lock outside the room. Neutral fixture (`roomsAdventureData`): a
 * friendly porter in the hall holds the key to the cell door two rooms away, out of his reach;
 * the oak door on the hall's edge is within it.
 */
function fixture(): ContentBundle {
  const result = loadContent(roomsRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: new Map([...result.bundle.gameMasters, ...real.gameMasters]),
    comparisonScenarios: real.comparisonScenarios,
  };
}

function playtest(gameMasterId = 'alpha', config?: GmConfigInput) {
  const provider = new ScriptedProvider();
  const t = new Playtest({
    content: fixture(),
    gameMasterId,
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    provider,
    ...(config ? { config } : {}),
  });
  return { t, provider };
}

const cellKey = { kind: 'key', objectId: 'cell-door' } as const;

/** What the world looks like, for "nothing changed". */
function world(t: Playtest): string {
  const creatures = Object.fromEntries(
    Object.entries(t.state.creatures).map(([id, c]) => [
      id,
      { at: c.position, attitude: c.attitude },
    ]),
  );
  const objects = Object.fromEntries(
    Object.entries(t.state.objects).map(([id, o]) => [id, { state: o.state, by: o.carriedBy }]),
  );
  return JSON.stringify({ creatures, objects, keys: t.state.keys });
}

describe('provider output: null where a field is absent (recorded shapes)', () => {
  // The shape a model wrote for a spoken request: interactionId null beside a full check.
  const recorded = {
    kind: 'request_check',
    interactionId: null,
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      tool: null,
      purpose: 'acquire',
      dc: 12,
      advantage: 'none',
      revealDc: false,
      situational: { value: 0, label: 'none' },
      successText: 'He relents.',
      failureText: 'He refuses.',
      permitted: [{ category: 'custody', items: [cellKey], recipients: ['hero-1'] }],
      outcomes: {
        success: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
        failure: [],
      },
      interpretation: 'gm',
      preconditions: [],
    },
  };

  it('reads null optional fields as absent, and says so', () => {
    const parsed = parseDecision(AdjudicationDecisionSchema, recorded);
    expect(parsed.success).toBe(true);
    expect([...parsed.normalized].sort()).toEqual(['check.tool', 'interactionId']);
    if (!parsed.success) return;
    expect(parsed.data).not.toHaveProperty('interactionId');
    expect(parsed.data.kind === 'request_check' && parsed.data.check).not.toHaveProperty('tool');
  });

  it('handles exactly empty optional interaction ids while still requiring a valid ruling', () => {
    const simple = {
      kind: 'resolve_without_roll',
      purpose: 'operate',
      consequences: [],
      interactionId: '',
    };
    for (const reply of [simple, { ...recorded, interactionId: '' }]) {
      const result = parseDecision(AdjudicationDecisionSchema, reply);
      expect(result.success).toBe(true);
      expect(result.normalized).toContain('interactionId');
      if (result.success) expect(result.data).not.toHaveProperty('interactionId');
    }
    for (const interactionId of [' ', 'Not valid!'])
      expect(parseDecision(AdjudicationDecisionSchema, { ...simple, interactionId }).success).toBe(
        false,
      );
    expect(
      parseDecision(AdjudicationDecisionSchema, { kind: 'request_check', interactionId: '' })
        .success,
    ).toBe(false);
  });

  it('moves a purpose written beside the check into it', () => {
    const { purpose, ...check } = recorded.check;
    const parsed = parseDecision(AdjudicationDecisionSchema, {
      kind: 'request_check',
      purpose,
      check,
    });
    expect(parsed.success).toBe(true);
    expect(parsed.normalized).toContain('purpose -> check.purpose');
  });

  it('still refuses a null where a value is required, and malformed answers', () => {
    const noDc = parseDecision(AdjudicationDecisionSchema, {
      ...recorded,
      check: { ...recorded.check, dc: null },
    });
    expect(noDc.success).toBe(false);
    const noKind = parseDecision(AdjudicationDecisionSchema, { ...recorded, kind: null });
    expect(noKind.success).toBe(false);
    const badConsequence = parseDecision(AdjudicationDecisionSchema, {
      ...recorded,
      check: {
        ...recorded.check,
        outcomes: { success: [{ category: 'custody', item: null, to: 'hero-1' }], failure: [] },
      },
    });
    expect(badConsequence.success).toBe(false);
    expect(parseDecision(AdjudicationDecisionSchema, undefined).success).toBe(false);
  });

  it('costs no second call: a normalized answer is ruled on at once', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(answer(recorded));
    const id = t.declare('Please lend me the key to the cell.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(provider.calls.filter((c) => c === 'adjudicate')).toHaveLength(1);
    expect(t.state.adjudications[String(id)]?.status).toBe('awaiting-roll');
    const problems = t.diagnostics.flatMap((d) =>
      d.kind === 'provider-output' ? [d.problem] : [],
    );
    expect(problems).toEqual(['normalized']);
  });

  it('an invalid id is still rejected by the session, not normalized away', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({
        ...recorded,
        check: {
          ...recorded.check,
          permitted: [],
          outcomes: {
            success: [
              {
                category: 'custody',
                item: { kind: 'key', objectId: 'no-such-door' },
                from: 'porter',
                to: 'hero-1',
              },
            ],
            failure: [],
          },
        },
      }),
    );
    const before = world(t);
    t.declare('Please lend me the key to the cell.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(provider.calls.filter((c) => c === 'adjudicate').length).toBeGreaterThan(1);
    expect(world(t)).not.toBe(before); // the mock's own valid ruling followed on retry
  });

  it('reports a missing answer with its raw text, and tries again', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(() =>
      Promise.resolve({
        output: undefined,
        rawText: '{"kind": "request_check", "check": {',
        stopReason: 'max_tokens',
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
      }),
    );
    t.declare('Where did you get that key?', 'talk', ['porter'], 'hero-1');
    await t.settle();
    const seen = t.diagnostics.flatMap((d) =>
      d.kind === 'provider-output' ? [{ problem: d.problem, rawText: d.rawText }] : [],
    );
    expect(seen[0]).toEqual({
      problem: 'missing',
      rawText: '{"kind": "request_check", "check": {',
    });
    expect(provider.calls.filter((c) => c === 'adjudicate')).toHaveLength(2);
  });
});

describe('a lock outside the room, held by the NPC the action addresses', () => {
  function contextFor(t: Playtest, text: string, targets: string[]) {
    const id = t.declare(text, 'talk', targets, 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    return adjudicationContext(t.session.world, t.state, record, 1, 'C').context;
  }

  it('is in the adjudication context with who can reach it, and never narration-safe', () => {
    const { t } = playtest();
    const context = contextFor(t, 'Please unlock the cell for me.', ['porter']);
    const door = context.scene.objects.find((o) => o.id === 'cell-door');
    expect(door).toBeDefined();
    expect(door!.inRoom).toBe(false);
    expect(door!.withinReach).toBe(false);
    expect(door!.reachableBy ?? []).not.toContain('porter');
    expect(door!.keyHolders).toEqual(['porter']);
    // The oak door on the hall's edge is within the porter's reach.
    expect(context.scene.objects.find((o) => o.id === 'oak-door')?.reachableBy).toContain('porter');
    expect(door!.unseen).toBe(true);
    const safe = narrationSafe({
      ...context,
      check: { permitted: [] },
    } as unknown as InterpretationContext);
    expect(safe.scene.objects.map((o) => o.id)).not.toContain('cell-door');
    for (const object of safe.scene.objects) {
      expect(object.unseen).toBeUndefined();
      expect(object).not.toHaveProperty('keyHolders');
    }
    expect(isNarrationSafe(context)).toBe(false);
  });

  it('stays out of an action addressed to no key holder (room scope kept)', () => {
    const { t } = playtest();
    const context = contextFor(t, 'I sit on the bench.', ['bench']);
    expect(context.scene.objects.map((o) => o.id)).not.toContain('cell-door');
  });
});

describe('requests made in dialogue, every GM', () => {
  const cases = GM_IDS;

  it.each(cases)(
    '%s: asking the NPC to unlock a door he cannot reach hands over nothing',
    async (gm) => {
      const { t } = playtest(gm);
      const before = world(t);
      const id = t.declare('Please unlock the cell door for me.', 'talk', ['porter'], 'hero-1');
      await t.settle();
      const record = t.state.adjudications[String(id)]!;
      expect(record.terminal?.reason).not.toBe('declined');
      expect(world(t)).toBe(before);
      expect(t.state.objects['cell-door']?.state).toBe('locked');
    },
  );

  it.each(cases)('%s: asking the NPC to close a door he can reach: he does it', async (gm) => {
    const { t } = playtest(gm);
    t.declare('Could you close the oak door for me?', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(t.state.objects['oak-door']?.state).toBe('closed');
    expect(t.state.keys).toEqual(playtest(gm).t.state.keys);
  });

  it.each(cases)('%s: asking to borrow the key is a request for the item', async (gm) => {
    const { t } = playtest(gm);
    t.declare('Please lend me the key to the cell.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(t.state.objects['cell-door']?.state).toBe('locked');
    const holders = t.state.keys?.['cell-door'] ?? [];
    expect(holders).toContain('hero-1');
  });

  it.each(cases)('%s: questions and negotiation change nothing', async (gm) => {
    const { t } = playtest(gm);
    const before = world(t);
    for (const text of [
      'Where did you get the key?',
      'Could that key open the cell door?',
      'What would convince you to lend me the key?',
    ]) {
      t.declare(text, 'talk', ['porter'], 'hero-1');
      await t.settle();
    }
    expect(world(t)).toBe(before);
  });
});

describe('purpose feedback', () => {
  it('a rejected "converse" with custody names the valid alternatives for the retry', async () => {
    const { t, provider } = playtest();
    const problems: string[][] = [];
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
      }),
      (context) => {
        problems.push([...(context.retry?.problems ?? [])]);
        return answer({
          kind: 'resolve_without_roll',
          purpose: 'acquire',
          consequences: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
        })();
      },
    );
    t.declare('I need to borrow the key.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(problems[0]!.join(' ')).toMatch(/"acquire"/);
    expect(problems[0]!.join(' ')).toMatch(/"operate"/);
    expect(provider.calls.filter((c) => c === 'adjudicate')).toHaveLength(2);
  });
});

describe('when every answer was invalid', () => {
  const garbage = answer({ kind: 'request_check', check: { dc: 99 } });

  it('asks what the player wants from the NPC, then rules on the answer', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(garbage, garbage, garbage);
    const before = world(t);
    const id = t.declare('I really need your help with the cell.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(t.state.adjudications[String(id)]?.status).toBe('clarifying');
    expect(world(t)).toBe(before);
    t.answer(id, 'Please lend me the key to the cell.');
    await t.settle();
    expect(t.state.keys?.['cell-door']).toContain('hero-1');
    expect(t.state.objects['cell-door']?.state).toBe('locked');
  });
});

describe('an item request names the item before anything changes hands (review round 1)', () => {
  it.each(GM_IDS)('%s: requests that name nothing the NPC holds hand nothing over', async (gm) => {
    const { t } = playtest(gm);
    const before = world(t);
    for (const text of [
      'Can you give me some advice?',
      'Can I borrow your lantern?',
      'Give me a moment to explain.',
      'Could you unlock the door for me?',
    ]) {
      t.declare(text, 'talk', ['porter'], 'hero-1');
      await t.settle();
    }
    expect(world(t)).toBe(before);
  });

  it('several keys and none named: the GM asks which, and moves nothing', () => {
    const { t } = playtest();
    const id = t.declare('Please lend me the key.', 'talk', ['porter'], 'hero-1');
    const record = t.state.adjudications[String(id)]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'A');
    const porter = context.scene.creatures.find((c) => c.id === 'porter')!;
    const twoKeys = {
      ...context,
      scene: {
        ...context.scene,
        creatures: context.scene.creatures.map((c) =>
          c === porter ? { ...c, carriesKeyTo: ['cell-door', 'oak-door'] } : c,
        ),
      },
    };
    expect(mockAdjudicate(twoKeys).kind).toBe('ask_clarification');
    const named = mockAdjudicate({
      ...twoKeys,
      intent: { ...twoKeys.intent, text: 'Please lend me the key to the cell door.' },
    });
    expect(named).toMatchObject({
      kind: 'resolve_without_roll',
      purpose: 'acquire',
      consequences: [{ category: 'custody', item: { kind: 'key', objectId: 'cell-door' } }],
    });
  });
});

describe('the recorded live proposals, replayed through the real validation', () => {
  const unlockRequest =
    'Hello there, I know you have a job to do, but I need you to unlock the cell door for me.';
  // Adjudication 3, attempt 1 as the model wrote it (neutral ids): a persuasion check whose
  // success hands over the key, labelled "other", with interactionId null.
  const attempt1 = {
    kind: 'request_check',
    interactionId: null,
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      purpose: 'other',
      dc: 15,
      advantage: 'none',
      revealDc: false,
      situational: { value: 0, label: 'none' },
      successText: 'He relents.',
      failureText: 'He refuses.',
      permitted: [
        { category: 'custody', items: [cellKey], recipients: ['hero-1'] },
        { category: 'npc-attitude', npcId: 'porter', maxSteps: 1 },
      ],
      outcomes: {
        success: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
        failure: [{ category: 'npc-attitude', npcId: 'porter', attitude: 'indifferent' }],
      },
      interpretation: 'gm',
      preconditions: [],
    },
  };
  // Attempt 3: the same handover, labelled "converse", with tool null.
  const attempt3 = {
    ...attempt1,
    check: { ...attempt1.check, purpose: 'converse', dc: 12, tool: null },
  };

  it.each([
    ['attempt 1 (purpose other)', attempt1],
    ['attempt 3 (purpose converse)', attempt3],
  ])('%s: normalized, then refused; no key changes hands', async (_label, recorded) => {
    const { t, provider } = playtest();
    const retries: string[][] = [];
    provider.adjudicateOnce.push(answer(recorded), (context) => {
      retries.push([...(context.retry?.problems ?? [])]);
      return provider.mockAnswer(context);
    });
    const id = t.declare(unlockRequest, 'interact', ['porter'], 'hero-1');
    await t.settle();
    expect(t.state.adjudications[String(id)]?.check).toBeNull();
    expect(t.state.keys?.['cell-door']).toEqual(['porter']);
    expect(t.state.objects['cell-door']?.state).toBe('locked');
    const feedback = retries[0]!.join(' ');
    expect(feedback).toMatch(/"acquire"/);
    expect(feedback).toMatch(/"operate"/);
    expect(
      t.diagnostics.some((d) => d.kind === 'provider-output' && d.problem === 'normalized'),
    ).toBe(true);
  });

  it('a handover the player asked for still goes through, as acquire', async () => {
    const { t, provider } = playtest();
    provider.adjudicateOnce.push(
      answer({ ...attempt1, check: { ...attempt1.check, purpose: 'acquire' } }),
    );
    const id = t.declare('Please lend me the key to the cell.', 'talk', ['porter'], 'hero-1');
    await t.settle();
    expect(t.state.adjudications[String(id)]?.status).toBe('awaiting-roll');
  });
});

describe('abbreviated check answers (schema simplification tier A)', () => {
  const abbreviated = {
    kind: 'request_check',
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      purpose: 'acquire',
      dc: 12,
      successText: 'He hands it over.',
      failureText: 'He keeps it.',
      permitted: [{ category: 'custody', items: [cellKey], recipients: ['hero-1'] }],
      outcomes: {
        success: [{ category: 'custody', item: cellKey, from: 'porter', to: 'hero-1' }],
        failure: [],
      },
    },
  };
  const full = {
    ...abbreviated,
    check: {
      ...abbreviated.check,
      advantage: 'none',
      revealDc: false,
      interpretation: 'gm',
      preconditions: [],
    },
  };

  it.each(GM_IDS)('%s: commits the same check from either form', async (gm) => {
    const committed = [];
    for (const form of [abbreviated, full]) {
      const { t, provider } = playtest(gm);
      provider.adjudicateOnce.push(answer(form));
      const id = t.declare('Please lend me the key to the cell.', 'talk', ['porter'], 'hero-1');
      await t.settle();
      const record = t.state.adjudications[String(id)]!;
      expect(record.status).toBe('awaiting-roll');
      expect(provider.calls.filter((c) => c === 'adjudicate')).toHaveLength(1);
      committed.push(record.check);
    }
    expect(committed[0]).toEqual(committed[1]);
    expect(committed[0]).toMatchObject({ advantage: 'none', revealDc: false, preconditions: [] });
  });
});
