import { loadContent, type ContentBundle } from '@btb/content';
import { describe, expect, it } from 'vitest';
import {
  adventureNarrationSafe,
  checkNamesHiddenState,
  interpretationContext,
} from '../src/context';
import { narrationSafe, Playtest, type GmConfigInput, type NarrationContext } from '../src';
import { predictedComplete } from '../src/mock/narrate';
import { realContent } from './content';
import { answer, ScriptedProvider } from './scripted';
import provingGrounds from '../../../content/adventures/proving-grounds/adventure.json';

/**
 * Narration secrecy with declared adventure state (ADR 0024 R2, review finding 1): combined
 * calls (paths C and D) must never carry GM-only state, hidden objectives, hidden references in
 * visible objective conditions or ending conditions. The Old Crypt map and NPCs, with neutral
 * declarations added here for the test only; the shipped Old Crypt stays at schema version 1.
 */
const CANARIES = [
  'warden-deal',
  'hidden-goal',
  'CANARY-HIDDEN-GOAL',
  'canary-ending',
  'CANARY-ENDING',
  'warden-bribe',
];

function declaredContent(): ContentBundle {
  const real = realContent();
  const { objective: _objective, ...base } = provingGrounds as Record<string, unknown>;
  const result = loadContent({
    gameMasters: [...real.gameMasters.values()].map((data) => ({
      path: `game-masters/${data.id}.json`,
      data,
    })),
    comparisonScenarios: [...real.comparisonScenarios.values()].map((data) => ({
      path: `game-masters/scenarios/${data.id}.json`,
      data,
    })),
    creatures: [...real.creatures.values()].map((data) => ({
      path: `creatures/${data.id}.json`,
      data,
    })),
    adventures: [
      {
        path: 'adventures/declared/adventure.json',
        data: {
          ...base,
          schemaVersion: 2,
          state: [
            {
              id: 'lantern',
              label: 'Lantern',
              values: ['dark', 'lit'],
              initial: 'dark',
              visibility: 'party',
              setBy: 'gm',
            },
            {
              id: 'warden-deal',
              label: 'Deal',
              values: ['none', 'agreed'],
              initial: 'none',
              visibility: 'gm',
              setBy: 'gm',
            },
          ],
          objectives: [
            {
              id: 'light',
              text: 'Light the lantern.',
              completeWhen: { 'state-is': ['lantern', 'lit'] },
            },
            {
              id: 'learn',
              text: 'Learn what the warden hides.',
              optional: true,
              completeWhen: { 'knows-secret': 'warden-bribe' },
            },
            {
              id: 'hidden-goal',
              text: 'CANARY-HIDDEN-GOAL',
              visibility: 'gm',
              completeWhen: { 'state-is': ['warden-deal', 'agreed'] },
            },
          ],
          endings: [
            {
              id: 'canary-ending',
              when: { 'state-is': ['warden-deal', 'agreed'] },
              text: 'CANARY-ENDING',
            },
          ],
        },
      },
    ],
  });
  if (!result.ok) throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  return result.bundle;
}

const content = declaredContent();
const PERSUADE = 'I ask Tobin for a quiet word.';

function table(provider: ScriptedProvider, config: GmConfigInput) {
  return new Playtest({
    content,
    adventureId: 'proving-grounds',
    gameMasterId: 'seraphina',
    provider,
    config,
  });
}

/** A check on the warden whose stakes are one declared state value. */
function checkOn(id: string, value: string, endingOn?: 'success' | 'failure') {
  const proposed = 'The iron-bound door opens. The stone door is behind you.';
  const effect = [{ category: 'set-state', id, value }];
  return answer({
    kind: 'request_check',
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      dc: 10,
      purpose: 'converse',
      successText: endingOn === 'success' ? proposed : 'It works.',
      failureText: endingOn === 'failure' ? proposed : 'It does not.',
      permitted: [{ category: 'set-state', id, values: [value] }],
      outcomes:
        endingOn === 'failure'
          ? { success: [], failure: effect }
          : { success: effect, failure: [] },
      interpretation: 'gm',
      preconditions: [],
    },
  });
}

/** Records every narration-bearing context a provider receives. */
function recording(provider: ScriptedProvider): unknown[] {
  const seen: unknown[] = [];
  const interpretAndNarrate = provider.interpretAndNarrate.bind(provider);
  provider.interpretAndNarrate = (context) => {
    seen.push(context);
    return interpretAndNarrate(context);
  };
  const narrate = provider.narrate.bind(provider);
  provider.narrate = (context: NarrationContext) => {
    seen.push(context);
    return narrate(context);
  };
  return seen;
}

const leaks = (value: unknown): string[] =>
  CANARIES.filter((canary) => JSON.stringify(value).includes(canary));

describe('narration-safe contexts with declared state (ADR 0024)', () => {
  it('path C strips GM-only state, hidden objectives, hidden condition references and endings', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(checkOn('lantern', 'lit'));
    const t = table(provider, { rollPath: 'A' });
    const a = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a, 15);
    const record = t.state.adjudications[String(a)]!;
    const { context } = interpretationContext(t.session.world, t.state, record, 1, 'C');
    // The full context keeps everything authoritative interpretation needs (ending conditions,
    // not their text, which is read only when an ending is reached).
    expect(leaks(context)).toEqual(CANARIES.filter((canary) => canary !== 'CANARY-ENDING'));
    const safe = narrationSafe(context);
    expect(leaks(safe)).toEqual([]);
    expect(safe.adventure.objectives.map((objective) => objective.id)).toEqual(['light', 'learn']);
    // A condition that names only what is in view stays; one naming a secret is dropped.
    expect(safe.adventure.objectives[0]?.completeWhen).toEqual({ 'state-is': ['lantern', 'lit'] });
    expect(safe.adventure.objectives[1]?.completeWhen).toBeUndefined();
    expect(safe.adventure.state.map((variable) => variable.id)).toEqual(['lantern']);
    expect(safe.adventure.endings).toEqual([]);
    expect(safe.adventure.progress.state).toEqual({ lantern: 'dark' });
  });

  it('path C combines a check about party state, with a safe context', async () => {
    const provider = new ScriptedProvider();
    const seen = recording(provider);
    provider.adjudicateOnce.push(checkOn('lantern', 'lit'));
    const t = table(provider, { rollPath: 'C' });
    const a = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a, 15);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'interpretAndNarrate']);
    expect(t.state.adventureState['lantern']?.value).toBe('lit');
    expect(seen.map(leaks)).toEqual([[]]);
  });

  it.each(['success', 'failure'] as const)(
    'path C presents only the confirmed ending on %s',
    async (result) => {
      const provider = new ScriptedProvider();
      const seen = recording(provider);
      provider.adjudicateOnce.push(checkOn('warden-deal', 'agreed', result));
      const t = table(provider, { rollPath: 'C' });
      const a = t.declare(PERSUADE, 'persuade', ['warden']);
      await t.settle();
      t.rollManual(a, result === 'success' ? 15 : 1);
      await t.settle();
      expect(provider.calls).toEqual(['adjudicate', 'interpret']);
      expect(t.state.adjudications[a]?.roll?.success).toBe(result === 'success');
      expect(t.state.adventureState['warden-deal']?.value).toBe('agreed');
      expect(t.state.endingId).toBe('canary-ending');
      // The ending reached is told; nothing else hidden is.
      expect(seen).toEqual([]);
      expect(leaks(t.narrationFor(a))).toEqual(['CANARY-ENDING']);
      expect(t.narrationFor(a)).not.toMatch(
        /warden-deal|CANARY-HIDDEN-GOAL|iron-bound door|stone door/i,
      );
    },
  );

  it('path D keeps no combined narration while the adventure declares anything hidden', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'other',
        consequences: [{ category: 'set-state', id: 'lantern', value: 'lit' }],
        narration: 'CANARY-HELD narration.',
      }),
    );
    const t = table(provider, { rollPath: 'C' });
    expect(adventureNarrationSafe(t.session.world, t.state)).toBe(false);
    const a = t.declare('I light the lantern.', 'improvise', []);
    await t.settle();
    expect(provider.calls).toEqual(['adjudicate', 'narrate']);
    expect(t.narrationFor(a)).not.toContain('CANARY-HELD');
  });

  it('the shipped Old Crypt has no path D: its GM briefing is GM information (R4b review)', () => {
    const t = new Playtest({
      content: realContent(),
      gameMasterId: 'seraphina',
      provider: new ScriptedProvider(),
    });
    expect(adventureNarrationSafe(t.session.world, t.state)).toBe(false);
  });

  it('a check names hidden state in bounds, outcomes or preconditions', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(checkOn('lantern', 'lit'));
    const t = table(provider, { rollPath: 'A' });
    const a = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a, 15);
    const record = t.state.adjudications[String(a)]!;
    const { context } = interpretationContext(t.session.world, t.state, record, 1, 'C');
    expect(checkNamesHiddenState(context.check, context.adventure)).toBe(false);
    expect(
      checkNamesHiddenState(
        {
          ...context.check,
          preconditions: [{ kind: 'state-is', id: 'warden-deal', values: ['none'] }],
        },
        context.adventure,
      ),
    ).toBe(true);
  });
});

describe('the mock narrator announces only completions it can prove (review finding 2)', () => {
  it('reads compound and negated conditions three-valued', async () => {
    const provider = new ScriptedProvider();
    provider.adjudicateOnce.push(checkOn('lantern', 'lit'));
    const t = table(provider, { rollPath: 'A' });
    const a = t.declare(PERSUADE, 'persuade', ['warden']);
    await t.settle();
    t.rollManual(a, 15);
    const record = t.state.adjudications[String(a)]!;
    const { context } = interpretationContext(t.session.world, t.state, record, 1, 'A');
    const lit = [{ category: 'set-state' as const, id: 'lantern', value: 'lit' }];
    const lantern = { 'state-is': ['lantern', 'lit'] as [string, string] };
    const secret = { 'knows-secret': 'warden-bribe' };
    expect(predictedComplete(context, lit, lantern)).toBe(true);
    expect(predictedComplete(context, [], lantern)).toBe(false);
    // One matching part of an `all` is not completion while another part is unknown or false.
    expect(predictedComplete(context, lit, { all: [lantern, secret] })).toBeUndefined();
    expect(
      predictedComplete(context, lit, {
        all: [lantern, { 'state-is': ['warden-deal', 'agreed'] }],
      }),
    ).toBe(false);
    // A negated match is the opposite of completion.
    expect(predictedComplete(context, lit, { not: lantern })).toBe(false);
    expect(predictedComplete(context, lit, { not: secret })).toBeUndefined();
    expect(predictedComplete(context, lit, { any: [secret, lantern] })).toBe(true);
    // An object leaf for an object out of view is unknown, never assumed.
    expect(
      predictedComplete(
        context,
        [{ category: 'environment', objectId: 'reliquary', state: 'open' }],
        { all: [{ 'object-state': ['reliquary', 'open'] }, { not: lantern }] },
      ),
    ).toBe(true);
  });
});
