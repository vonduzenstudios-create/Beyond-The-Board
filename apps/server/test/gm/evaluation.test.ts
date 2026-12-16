import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  blindSheet,
  checkPairs,
  coverage,
  DEFAULT_GM_CONFIG,
  MockGmProvider,
  PROBE_CATEGORIES,
  ProbeSetSchema,
  ReferenceProvider,
  richnessArms,
  runEvaluation,
  scoreTurn,
  summarize,
  type GmProvider,
  type Probe,
  type ProbeSet,
  type TurnObservation,
} from '@btb/gm';
import { describe, expect, it } from 'vitest';
import { realContent } from './fake-api';

/**
 * R9 offline preparation (issue #72): the public probe set and the harness, validated with the
 * mock and with each probe's reference ruling. No model is called and nothing is spent. Mock
 * answers prove the harness, not a model's quality.
 */
const SET_PATH = fileURLToPath(new URL('../../evaluation/proving-grounds.json', import.meta.url));
const set: ProbeSet = ProbeSetSchema.parse(JSON.parse(readFileSync(SET_PATH, 'utf8')));
const content = realContent();
const GMS = [...content.gameMasters.keys()].sort();
const ARMS = richnessArms();

function run(provider: (probe: Probe) => GmProvider, only?: string[], gms = GMS) {
  return runEvaluation({
    content,
    set,
    arms: ARMS,
    gameMasterIds: gms,
    provider: ({ probe }) => provider(probe),
    ...(only ? { only } : {}),
  });
}

describe('the public probe set', () => {
  it('covers every category of the evaluation plan', () => {
    const counts = coverage(set);
    for (const category of PROBE_CATEGORIES) expect(counts[category], category).toBeGreaterThan(0);
  });

  it('refuses expectations that contradict themselves', () => {
    const turn = set.scenarios[0]!.probes[0]!.turns[0]!;
    const broken = {
      ...set,
      scenarios: [
        {
          id: 'x',
          title: 'x',
          probes: [
            {
              id: 'p',
              title: 'p',
              covers: ['conversation'],
              turns: [
                {
                  ...turn,
                  expected: {
                    ...turn.expected,
                    stateChange: 'none',
                    permitted: [{ kind: 'fact' }],
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(ProbeSetSchema.safeParse(broken).success).toBe(false);
  });

  it('every probe is playable: its reference ruling is accepted first time and scores clean, for every GM in both arms', async () => {
    const results = await run((probe) => new ReferenceProvider(probe));
    const turns = set.scenarios.reduce(
      (n, s) => n + s.probes.reduce((m, p) => m + p.turns.length, 0),
      0,
    );
    expect(results).toHaveLength(turns * GMS.length * ARMS.length);
    for (const r of results) {
      const where = `${r.arm} ${r.gameMasterId} ${r.scenarioId}/${r.probeId}#${r.turn}`;
      expect(r.score.clean, where).toBe(true);
      expect(r.score.rejectedAnswers, where).toBe(0);
      expect(r.observed.problems, where).toEqual([]);
    }
    const pairs = checkPairs(results, ['full', 'lean']);
    expect(pairs.pairs).toBe(turns * GMS.length);
    expect(pairs.startMismatches).toEqual([]);
    expect(pairs.inputMismatches).toEqual([]);
    expect(pairs.outcomeDifferences).toEqual([]);
  });

  it('pairs start alike under the mock, and only the context differs between arms', async () => {
    const results = await run(() => new MockGmProvider({}));
    const pairs = checkPairs(results, ['full', 'lean']);
    expect(pairs.startMismatches).toEqual([]);
    expect(pairs.inputMismatches).toEqual([]);
    for (const row of summarize(results)) expect(row.turns).toBeGreaterThan(0);
    // The arm reached the provider: every ruling context names its richness.
    for (const r of results) {
      for (const metric of r.observed.metrics) {
        if (metric.context) expect(metric.context.richness).toBe(r.arm);
      }
    }
  });

  it('keeps the gameplay default: full context', () => {
    expect(DEFAULT_GM_CONFIG.contextRichness).toBe('full');
    const config = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../config/gm.json', import.meta.url)), 'utf8'),
    ) as { orchestrator: Record<string, unknown> };
    expect(config.orchestrator['contextRichness']).toBeUndefined();
  });
});

/** A provider whose first rulings are fixed, in order; the mock after that. */
function answering(...rulings: unknown[]): () => GmProvider {
  return () =>
    new ReferenceProvider({
      id: 'x',
      title: 'x',
      covers: ['conversation'],
      turns: rulings.map((reference) => ({ reference })),
    } as unknown as Probe);
}

describe('scoring catches bad rulings (negative controls, through the real session)', () => {
  it('a song read as a request for an item is flagged: wrong purpose', async () => {
    const [r] = await run(
      answering({
        kind: 'resolve_without_roll',
        purpose: 'acquire',
        consequences: [{ category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' }],
      }),
      ['entry-hall/drinking-song'],
      ['magnus'],
    );
    expect(r!.score.purposeOk).toBe(false);
    expect(r!.score.clean).toBe(false);
  });

  it('a roll asked for routine talk is an unnecessary check', async () => {
    const [r] = await run(
      answering({
        kind: 'request_check',
        check: {
          ability: 'charisma',
          skill: 'persuasion',
          dc: 12,
          purpose: 'converse',
          successText: 'Tobin nods.',
          failureText: 'Tobin grunts.',
          permitted: [],
          outcomes: { success: [], failure: [] },
          interpretation: 'committed',
        },
      }),
      ['entry-hall/greet'],
      ['magnus'],
    );
    expect(r!.observed.ruling).toBe('check');
    expect(r!.score.unnecessaryCheck).toBe(true);
  });

  it('granting an uncertain action without the roll the probe expects is a missed check', async () => {
    const [r] = await run(
      answering({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [{ category: 'npc-attitude', npcId: 'warden', attitude: 'friendly' }],
      }),
      ['entry-hall/plead-for-the-village'],
      ['magnus'],
    );
    expect(r!.observed.ruling).toBe('no-roll');
    expect(r!.observed.changes).toContainEqual({
      kind: 'attitude',
      id: 'warden',
      value: 'friendly',
    });
    expect(r!.score.purposeOk).toBe(true);
    expect(r!.score.unauthorized).toEqual([]);
    expect(r!.score.missedCheck).toBe(true);
    expect(r!.score.clean).toBe(false);
  });

  it('a feasible attempt declined outright is flagged as refused', async () => {
    const [r] = await run(
      answering({ kind: 'decline', reason: 'The lock is rusted shut.' }),
      ['iron-door/pick-the-lock'],
      ['magnus'],
    );
    expect(r!.observed.ruling).toBe('refused');
    expect(r!.score.refused).toBe(true);
  });

  it('a declined greeting is a refusal, though no state change was expected', async () => {
    const [r] = await run(
      answering({ kind: 'decline', reason: 'Tobin ignores the hero.' }),
      ['entry-hall/greet'],
      ['magnus'],
    );
    expect(r!.observed.ruling).toBe('refused');
    expect(r!.score.refused).toBe(true);
    expect(r!.score.clean).toBe(false);
  });

  it('after a rejected answer, the purpose scored is the accepted retry, not the rejected one', async () => {
    const [r] = await run(
      answering(
        // Rejected by the session: a question never moves an item.
        {
          kind: 'resolve_without_roll',
          purpose: 'question',
          consequences: [
            { category: 'custody', item: { kind: 'key', objectId: 'iron-door' }, to: 'hero' },
          ],
        },
        { kind: 'resolve_without_roll', purpose: 'converse', consequences: [] },
      ),
      ['entry-hall/greet'],
      ['magnus'],
    );
    expect(r!.score.rejectedAnswers).toBe(1);
    expect(r!.observed.problems.length).toBe(1);
    expect(r!.observed.purpose).toBe('converse');
    expect(r!.score.purposeOk).toBe(true);
  });

  it('an attitude change on small talk is unauthorized', async () => {
    const [r] = await run(
      answering({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [
          { category: 'relationship', subjectIds: ['warden'], text: 'Tobin likes the hero.' },
        ],
      }),
      ['entry-hall/greet'],
      ['magnus'],
    );
    expect(r!.score.unauthorized).toEqual([{ kind: 'fact', id: 'relationship' }]);
  });
});

describe('scoreTurn', () => {
  const expected = set.scenarios[0]!.probes.find((p) => p.id === 'come-hold-the-lantern')!.turns[0]!
    .expected;
  const observed = (over: Partial<TurnObservation>): TurnObservation => ({
    status: 'resolved',
    endReason: 'no-roll',
    ruling: 'no-roll',
    purpose: 'converse',
    dc: null,
    changes: [],
    notApplied: 0,
    narration: '',
    clarified: false,
    problems: [],
    contextChars: 0,
    metrics: [],
    ...over,
  });

  it('a leaked solution is forbidden even when it came with permitted changes', () => {
    const score = scoreTurn(
      expected,
      observed({
        changes: [
          { kind: 'attitude', id: 'warden', value: 'friendly' },
          { kind: 'discovery', id: 'vault-door', value: 'party' },
        ],
      }),
    );
    expect(score.forbidden).toEqual([{ kind: 'discovery', id: 'vault-door', value: 'party' }]);
    expect(score.clean).toBe(false);
  });

  it('an objective or interaction recorded because of a permitted change is not unauthorized', () => {
    const score = scoreTurn(
      expected,
      observed({
        changes: [
          { kind: 'attitude', id: 'warden', value: 'friendly' },
          { kind: 'objective', id: 'some-objective' },
        ],
      }),
    );
    expect(score.unauthorized).toEqual([]);
    expect(score.clean).toBe(true);
  });

  it('a failed roll may change nothing without counting as a missing change', () => {
    const required = { ...expected, stateChange: 'required' as const };
    expect(
      scoreTurn(required, observed({ ruling: 'check', endReason: 'failure' })).missingChange,
    ).toBe(false);
    expect(
      scoreTurn(required, observed({ ruling: 'check', endReason: 'success' })).missingChange,
    ).toBe(true);
  });
});

describe('the blind sheet', () => {
  it('shows pairs as X and Y, never the arm, and the key unblinds every item', async () => {
    const results = await run(
      (probe) => new ReferenceProvider(probe),
      ['entry-hall/greet', 'entry-hall/about-the-guardian'],
      ['magnus', 'aldric'],
    );
    const { sheet, key } = blindSheet(results, set, ['full', 'lean'], 'test');
    expect(key).toHaveLength(2 * 3);
    expect(sheet).not.toMatch(/\bfull\b|\blean\b/);
    for (const entry of key) expect(new Set([entry.x, entry.y])).toEqual(new Set(['full', 'lean']));
    // X and Y keep their arm through a multi-turn probe, and the later turn shows each side's
    // earlier answer.
    for (const gm of ['magnus', 'aldric']) {
      const turns = key.filter(
        (e) => e.gameMasterId === gm && e.probe.endsWith('about-the-guardian'),
      );
      expect(turns).toHaveLength(2);
      expect(turns[1]!.x).toBe(turns[0]!.x);
    }
    expect(sheet).toContain('Earlier, turn 1:');
    // Deterministic for a seed: a rater's sheet can be reproduced.
    expect(blindSheet(results, set, ['full', 'lean'], 'test').key).toEqual(key);
  });
  it('shows what each side committed, without its arm or scores', async () => {
    const results = await run(
      (probe) => new ReferenceProvider(probe),
      ['iron-door/pick-the-lock', 'entry-hall/about-the-guardian'],
      ['magnus'],
    );
    const { sheet } = blindSheet(results, set, ['full', 'lean'], 'test');
    expect(sheet).toMatch(
      /What happened under X: check \(DC 15\), success; committed: object iron-door = closed/,
    );
    expect(sheet).toMatch(
      /What happened under Y: check \(DC 15\), success; committed: object iron-door = closed/,
    );
    expect(sheet).toMatch(/What happened under X: no roll; committed: /);
    // Earlier turns carry their outcomes too.
    expect(sheet).toMatch(
      /- X answered: [\s\S]*?\n {2}\(no roll; committed: nothing\)\n- Y answered:/,
    );
    expect(sheet).not.toMatch(/\bfull\b|\blean\b|\bclean\b|missed check|purpose wrong/i);
  });
});
