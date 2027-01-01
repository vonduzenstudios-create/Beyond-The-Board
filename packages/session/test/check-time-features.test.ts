import { loadContent, type ContentBundle, type RawContentFile } from '@btb/content';
import { classFiles, creatureData, originFiles, rawContent } from '@btb/content/testing';
import { CommandSchema, GameEventSchema, PlayerViewSchema } from '@btb/protocol';
import {
  CHECK_FEATURE_ADVANTAGES_MAX,
  CHECK_FEATURE_BONUSES_MAX,
  DiceRequestSchema,
  ROLL_EDGE_LABEL_MAX,
  ROLL_EDGES_MAX,
  ROLL_MODIFIER_LABEL_MAX,
  ROLL_MODIFIERS_MAX,
  totalOf,
  type CheckSpecInput,
  type DiceRequest,
} from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createSaveFile, restoreSession } from '../src';
import greatsword from '../../../content/items/greatsword.json';
import handaxe from '../../../content/items/handaxe.json';
import longbow from '../../../content/items/longbow.json';
import longsword from '../../../content/items/longsword.json';
import { Table } from './table';

/**
 * C3h: features that change one kind of ability check reach the one check resolution path from
 * the character's build (ADR 0031), with no GM involvement. Expected numbers are worked out by
 * hand from SRD 5.2.1: Remarkable Athlete (Champion, p. 49), Divine Order: Thaumaturge (Cleric,
 * p. 37), Advantage and Disadvantage "Don't Stack" (p. 8).
 */

/**
 * A level-5 Soldier Human Champion: Standard Array for a Fighter (Str 15), +2 Str from Soldier
 * and +2 Str from Ability Score Improvement: Str 19 (+4). Athletics from Soldier.
 */
function champion(): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'fighter', level: 5 }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'fighter.skills': ['acrobatics', 'survival'],
        'fighter.fighting-style': 'defense',
        'fighter.weapon-mastery': ['longsword', 'greatsword', 'longbow'],
        'fighter.weapon-mastery-4': ['handaxe'],
        'fighter.subclass': 'champion',
        'fighter.feat-4': 'ability-score-improvement',
        'fighter.feat-4.increase': { strength: 2 },
      },
    },
  });
}

/**
 * A Soldier Dwarf Cleric of the Life Domain with the Divine Order `order`: Wis 15, +2 Wis from
 * Ability Score Improvement at level 4. Int 10 (+0), no Arcana or Religion proficiency.
 */
function cleric(
  order: 'thaumaturge' | 'protector',
  level: 1 | 5,
  skills: string[] = ['insight', 'medicine'],
): Record<string, unknown> {
  const thaumaturge = order === 'thaumaturge';
  const cantrips = ['guidance', 'sacred-flame', 'thaumaturgy', 'light', 'spare-the-dying'];
  const prepared = [
    'shield-of-faith',
    'guiding-bolt',
    'healing-word',
    'command',
    'sanctuary',
    'spiritual-weapon',
    'hold-person',
    'spirit-guardians',
    'dispel-magic',
  ];
  return creatureData('hero', {
    abilities: {
      strength: 14,
      dexterity: 8,
      constitution: 13,
      intelligence: 10,
      wisdom: 15,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'cleric', level }],
      background: 'soldier',
      species: 'dwarf',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { constitution: 2, strength: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'cleric.skills': skills,
        'cleric.divine-order': order,
        'cleric.cantrips': cantrips.slice(0, (level === 5 ? 4 : 3) + (thaumaturge ? 1 : 0)),
        'cleric.prepared': prepared.slice(0, level === 5 ? 9 : 4),
        ...(level === 5
          ? {
              'cleric.subclass': 'life-domain',
              'cleric.feat-4': 'ability-score-improvement',
              'cleric.feat-4.increase': { wisdom: 2 },
            }
          : {}),
      },
    },
  });
}

type Feature = { name: string; grants?: Record<string, unknown>[] } & Record<string, unknown>;

/** Changes the features of one class or subclass file, on a copy (C3h review regressions). */
type FeatureEdit = { id: string; edit: (features: Feature[]) => Feature[] };

function edited(files: RawContentFile[], change?: FeatureEdit): RawContentFile[] {
  return files.map((file) => {
    const data = JSON.parse(JSON.stringify(file.data)) as { id: string; features: Feature[] };
    if (change && data.id === change.id) data.features = change.edit(data.features);
    return { path: file.path, data };
  });
}

/** Replaces the feature named `name`. */
function replaceFeature(name: string, by: (feature: Feature) => Feature[]) {
  return (features: Feature[]) => features.flatMap((f) => (f.name === name ? by(f) : [f]));
}

function load(hero: Record<string, unknown>, change?: FeatureEdit) {
  const raw = rawContent();
  const origins = originFiles();
  const classes = classFiles();
  return loadContent({
    ...raw,
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json' ? { ...file, data: hero } : file,
    ),
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    classes: edited(classes.classes, change),
    subclasses: edited(classes.subclasses, change),
    items: [greatsword, handaxe, longbow, longsword].map((data) => ({
      path: `items/${data.id}.json`,
      data,
    })),
  });
}

function problemsOf(hero: Record<string, unknown>, change?: FeatureEdit): string[] {
  const result = load(hero, change);
  return result.ok ? [] : result.problems.map((p) => `${p.path ?? ''}: ${p.message}`);
}

function content(hero: Record<string, unknown>, change?: FeatureEdit): ContentBundle {
  const result = load(hero, change);
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const NO_OUTCOMES = {
  permitted: [],
  outcomes: { success: [], failure: [] },
} satisfies Partial<CheckSpecInput>;

/** Commits a check for hero-1 and returns its id and dice request. */
function commit(table: Table, check: Partial<CheckSpecInput>) {
  const id = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
  table.ok(table.commit(id, { ...NO_OUTCOMES, ...check }));
  return { id, request: table.record(id).request! };
}

const d20 = (request: DiceRequest): string => {
  const term = request.terms[0]!;
  if (!term.keep) return 'normal';
  return term.keep.which === 'highest' ? 'advantage' : 'disadvantage';
};
const labels = (request: DiceRequest): string[] =>
  (request.edges ?? []).map((edge) => `${edge.effect}: ${edge.label}`);
const parts = (request: DiceRequest): string[] =>
  request.modifiers.map((m) => `${m.label} ${m.value >= 0 ? '+' : ''}${m.value}`);

describe('Tactical Mind on closed prompts (#468)', () => {
  const bundle = content(champion());
  const manual = (adjudicationId: number, tacticalMind: number | 'virtual', value = 9) => ({
    id: 'try-mind',
    type: 'RollCheck' as const,
    payload: {
      adjudicationId,
      tacticalMind,
      input: { method: 'manual' as const, dice: [{ sides: 20 as const, value }] },
    },
  });
  const used = (t: Table) => t.state.creatures['hero-1']!.expended?.uses['second-wind'] ?? 0;

  it('applies the changed outcome just once and preserves the hidden DC and manual RNG', () => {
    const t = new Table({ content: bundle });
    const id = t.declare('host', 'hero-1', 'persuade', ['guard'])!;
    t.ok(t.commit(id, { dc: 13, interpretation: 'committed', revealDc: false }));
    expect(
      PlayerViewSchema.parse(t.session.projectFor('host')).adjudication?.roll?.tacticalMind,
    ).toBe(true);
    expect(t.session.projectFor('guest').adjudication?.roll?.tacticalMind).toBeUndefined();
    const rng = t.state.rng;
    const cmd = manual(id, 3);
    t.rejected(t.player('guest', cmd), 'not-authorized');
    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!restored.ok) throw Error(restored.problems.join(', '));
    const result = t.ok(t.player('host', cmd));
    for (const batch of result.batches) restored.session.replay(batch);
    expect(restored.session.getState()).toEqual(t.state);
    expect(t.state.rng).toEqual(rng);
    expect(used(t)).toBe(1);
    expect(t.state.creatures['guard']!.attitude).toBe('friendly');
    expect(t.record(id).roll).toMatchObject({
      kept: [9],
      tacticalMindDie: 3,
      total: 13,
      success: true,
    });
    const item = t.session.projectFor('guest').transcript.find((e) => e.item.kind === 'roll')!.item;
    expect(item).toMatchObject({ tacticalMindDie: 3, modifierTotal: 4, total: 13, success: true });
    expect(item).not.toHaveProperty('dc');
    expect(t.player('host', cmd).outcome).toBe('duplicate');
    t.rejected(t.player('host', { ...cmd, id: 'again' }), 'not-awaiting-roll');
    expect(used(t)).toBe(1);
    const saved = restoreSession(JSON.parse(JSON.stringify(createSaveFile(t.session))), bundle);
    if (!saved.ok) throw Error(saved.problems.join(', '));
    expect(saved.session.getState()).toEqual(t.state);
  });

  it('retains Second Wind on ordinary success or remaining failure', () => {
    for (const [face, expected] of [
      [14, 15],
      [1, 5],
    ] as const) {
      const t = new Table({ content: bundle }),
        { id } = commit(t, { dc: 13 });
      t.ok(t.player('host', manual(id, 3, face)));
      expect(t.record(id).roll!.total).toBe(expected);
      expect(t.record(id).roll!.tacticalMindDie).toBe(face === 1 ? 3 : undefined);
      expect(used(t)).toBe(0);
    }
  });

  it('keeps Advantage d20s separate from the virtual d10 and does not trigger on automatic rolls', () => {
    for (const automatic of [true, false]) {
      const t = new Table({ content: bundle }),
        { id } = commit(t, { dc: 30, ability: 'strength', skill: 'athletics' });
      if (automatic)
        t.ok(
          t.system({
            id: 'auto',
            type: 'AutoRoll',
            payload: { adjudicationId: id, reason: 'disconnect' },
          }),
        );
      else
        t.ok(
          t.player('host', {
            type: 'RollCheck',
            payload: { adjudicationId: id, tacticalMind: 'virtual', input: { method: 'virtual' } },
          }),
        );
      const roll = t.record(id).roll!;
      expect(roll.rawDice.map((d) => d.sides)).toEqual([20, 20]);
      const high = Math.max(...roll.rawDice.map((d) => d.value));
      expect(roll.kept).toEqual([high]);
      if (automatic) expect(roll.tacticalMindDie).toBeUndefined();
      else {
        expect(roll.tacticalMindDie).toBeGreaterThanOrEqual(1);
        expect(roll.tacticalMindDie).toBeLessThanOrEqual(10);
      }
      expect(roll.total).toBe(high + 7 + (roll.tacticalMindDie ?? 0));
      expect(used(t)).toBe(roll.success ? 1 : 0);
    }
  });

  it('refuses a forged bonus for other characters, information gathering and spent resources', () => {
    for (const mode of ['other', 'search', 'question', 'spent']) {
      const t = mode === 'other' ? new Table() : new Table({ content: bundle });
      if (mode === 'spent')
        t.ok(
          t.player('host', {
            type: 'CorrectCharacterResource',
            payload: {
              characterId: 'hero-1',
              resource: { kind: 'uses', resourceId: 'second-wind' },
              expended: 3,
            },
          }),
        );
      const { id } = commit(t, mode === 'search' || mode === 'question' ? { purpose: mode } : {});
      expect(t.session.projectFor('host').adjudication?.roll?.tacticalMind).toBeUndefined();
      t.rejected(t.player('host', manual(id, 10)), 'invalid-dice-entry');
      expect(t.record(id).status).toBe('awaiting-roll');
    }
  });

  it('requires matching dice methods and valid d10 faces', () => {
    const t = new Table({ content: bundle }),
      { id } = commit(t, {});
    for (const face of [0, 11, 2.5])
      expect(CommandSchema.safeParse(manual(id, face)).success).toBe(false);
    t.rejected(t.player('host', manual(id, 'virtual')), 'invalid-dice-entry');
    t.rejected(
      t.player('host', {
        type: 'RollCheck',
        payload: { adjudicationId: id, tacticalMind: 10, input: { method: 'virtual' } },
      }),
      'invalid-dice-entry',
    );
    expect(used(t)).toBe(0);
  });
});

describe('Remarkable Athlete in check resolution (C3h)', () => {
  const bundle = content(champion());

  it('gives Advantage on Strength (Athletics) checks, labelled with its source', () => {
    const table = new Table({ content: bundle });
    const { request } = commit(table, { ability: 'strength', skill: 'athletics' });
    expect(d20(request)).toBe('advantage');
    expect(request.edges).toEqual([
      { effect: 'advantage', label: 'Remarkable Athlete', provenance: 'srd-5.2.1' },
    ]);
    // Str 19 after both increases (+4, applied once) and Athletics from Soldier (+3).
    expect(parts(request)).toEqual(['Strength +4', 'Proficiency (Athletics) +3']);
  });

  it('leaves other checks alone, including a Strength check without Athletics', () => {
    for (const check of [
      { ability: 'strength', skill: undefined },
      { ability: 'strength', skill: 'intimidation' },
      { ability: 'dexterity', skill: 'athletics' },
      { ability: 'dexterity', skill: 'acrobatics' },
    ] as const) {
      const table = new Table({ content: bundle });
      const { request } = commit(table, check);
      expect(d20(request), JSON.stringify(check)).toBe('normal');
      expect(request.edges, JSON.stringify(check)).toBeUndefined();
    }
  });

  it('cancels against a Disadvantage, with both sources listed (they never stack)', () => {
    const table = new Table({ content: bundle });
    const { request } = commit(table, {
      ability: 'strength',
      skill: 'athletics',
      advantage: 'disadvantage',
    });
    expect(d20(request)).toBe('normal');
    expect(labels(request)).toEqual([
      'disadvantage: Game Master ruling',
      'advantage: Remarkable Athlete',
    ]);
  });

  it('adds nothing when the GM also rules Advantage: one Advantage, two sources', () => {
    const table = new Table({ content: bundle });
    const { request } = commit(table, {
      ability: 'strength',
      skill: 'athletics',
      advantage: 'advantage',
    });
    expect(request.terms).toEqual([{ count: 2, sides: 20, keep: { which: 'highest', count: 1 } }]);
    expect(labels(request)).toEqual([
      'advantage: Game Master ruling',
      'advantage: Remarkable Athlete',
    ]);
  });

  it('stays persistent: a second Athletics check has Advantage again', () => {
    const table = new Table({ content: bundle });
    const first = commit(table, { ability: 'strength', skill: 'athletics' });
    table.ok(table.roll('host', first.id));
    table.ok(table.interpret(first.id, []));
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    const second = commit(table, { ability: 'strength', skill: 'athletics', dc: 14 });
    expect(d20(second.request)).toBe('advantage');
  });
});

describe('Divine Order: Thaumaturge in check resolution (C3h)', () => {
  const thaumaturge = content(cleric('thaumaturge', 5));

  it('adds the final Wisdom modifier to Intelligence (Arcana) and (Religion) checks', () => {
    for (const skill of ['arcana', 'religion'] as const) {
      const table = new Table({ content: thaumaturge });
      const { request } = commit(table, { ability: 'intelligence', skill });
      // Wis 15 + 2 (Ability Score Improvement) = 17: +3, not the +2 of the base score.
      expect(parts(request), skill).toEqual(['Intelligence +0', 'Divine Order: Thaumaturge +3']);
      expect(request.modifiers[1]!.provenance).toBe('srd-5.2.1');
      expect(request.edges).toBeUndefined();
    }
  });

  it('counts the bonus once in the rolled total', () => {
    const table = new Table({ content: thaumaturge });
    const { id, request } = commit(table, { ability: 'intelligence', skill: 'arcana', dc: 12 });
    expect(totalOf(request.modifiers)).toBe(3);
    const rolled = table.ok(
      table.roll('host', id, { method: 'manual', dice: [{ sides: 20, value: 9 }] }),
    );
    expect(rolled.batches[0]!.events[0]!.event).toMatchObject({
      type: 'CheckRolled',
      payload: { modifierTotal: 3, total: 12, success: true },
    });
  });

  it('reads the Wisdom of the level: +2 at level 1, before the increase', () => {
    const table = new Table({ content: content(cleric('thaumaturge', 1)) });
    const { request } = commit(table, { ability: 'intelligence', skill: 'religion' });
    expect(parts(request)).toEqual(['Intelligence +0', 'Divine Order: Thaumaturge +2']);
  });

  it('leaves other checks alone, and gives a Protector nothing', () => {
    for (const check of [
      { ability: 'intelligence', skill: undefined },
      { ability: 'intelligence', skill: 'history' },
      { ability: 'wisdom', skill: 'religion' },
    ] as const) {
      const table = new Table({ content: thaumaturge });
      const { request } = commit(table, check);
      expect(
        request.modifiers.map((m) => m.label),
        JSON.stringify(check),
      ).not.toContain('Divine Order: Thaumaturge');
    }
    const table = new Table({ content: content(cleric('protector', 5)) });
    const { request } = commit(table, { ability: 'intelligence', skill: 'arcana' });
    expect(parts(request)).toEqual(['Intelligence +0']);
  });
});

/** Every event, both projections and a save round-trip are schema-valid (as in C2c). */
function expectValid(table: Table, bundle: ContentBundle, id: number) {
  const request = table.record(id).request!;
  expect(DiceRequestSchema.safeParse(request).success).toBe(true);
  for (const recorded of table.session.getEventLog()) {
    expect(GameEventSchema.safeParse(recorded.event).success, recorded.event.type).toBe(true);
  }
  for (const playerId of ['host', 'guest']) {
    expect(PlayerViewSchema.safeParse(table.session.projectFor(playerId)).success).toBe(true);
  }
  const restored = restoreSession(
    JSON.parse(JSON.stringify(createSaveFile(table.session))),
    bundle,
  );
  if (!restored.ok) throw new Error(restored.problems.join('\n'));
  expect(restored.session.getState()).toEqual(table.session.getState());
  expect(restored.session.getState().adjudications[String(id)]?.request).toEqual(request);
}

const renamed = (name: string, to: string) =>
  replaceFeature(name, (feature) => [{ ...feature, name: to }]);
const thaumaturgeNamed = (to: string): FeatureEdit => ({
  id: 'cleric',
  edit: renamed('Divine Order: Thaumaturge', to),
});
const athleteNamed = (to: string): FeatureEdit => ({
  id: 'champion',
  edit: renamed('Remarkable Athlete', to),
});
const codePoints = (text: string) => [...text].length;

describe('C3h requests always fit their schema (review round 1)', () => {
  it('shortens a long bonus label to the modifier limit, also with non-BMP text', () => {
    for (const name of ['A'.repeat(81), '\u{1D504}'.repeat(81)]) {
      const bundle = content(cleric('thaumaturge', 5), thaumaturgeNamed(name));
      const table = new Table({ content: bundle });
      const { id, request } = commit(table, { ability: 'intelligence', skill: 'arcana' });
      const bonus = request.modifiers[1]!;
      expect(codePoints(bonus.label)).toBe(ROLL_MODIFIER_LABEL_MAX);
      expect(bonus.label.endsWith('…')).toBe(true);
      expect(bonus).toMatchObject({ value: 3, provenance: 'srd-5.2.1' });
      table.ok(table.roll('host', id));
      expectValid(table, bundle, id);
    }
  });

  it('keeps a bonus label of exactly the limit as it is', () => {
    const name = '\u{1D504}'.repeat(ROLL_MODIFIER_LABEL_MAX);
    const table = new Table({ content: content(cleric('thaumaturge', 5), thaumaturgeNamed(name)) });
    const { request } = commit(table, { ability: 'intelligence', skill: 'religion' });
    expect(request.modifiers[1]!.label).toBe(name);
  });

  it('shortens a long Advantage label to the edge limit, also with non-BMP text', () => {
    for (const name of ['B'.repeat(121), '\u{1D505}'.repeat(121)]) {
      const bundle = content(champion(), athleteNamed(name));
      const table = new Table({ content: bundle });
      const { id, request } = commit(table, { ability: 'strength', skill: 'athletics' });
      const edge = request.edges![0]!;
      expect(codePoints(edge.label)).toBe(ROLL_EDGE_LABEL_MAX);
      expect(edge.label.endsWith('…')).toBe(true);
      expect(edge).toMatchObject({ effect: 'advantage', provenance: 'srd-5.2.1' });
      expect(d20(request)).toBe('advantage');
      table.ok(table.roll('host', id));
      expectValid(table, bundle, id);
    }
    const exact = 'B'.repeat(ROLL_EDGE_LABEL_MAX);
    const table = new Table({ content: content(champion(), athleteNamed(exact)) });
    expect(
      commit(table, { ability: 'strength', skill: 'athletics' }).request.edges![0]!.label,
    ).toBe(exact);
  });
});

describe('C3h sources are validated before play (review round 1)', () => {
  /** The Thaumaturge with `count` bonuses to Intelligence (Religion) checks on one benefit. */
  const religionBonuses = (count: number): FeatureEdit => ({
    id: 'cleric',
    edit: replaceFeature('Divine Order: Thaumaturge', (feature) => [
      {
        ...feature,
        grants: Array.from({ length: count }, () => ({
          kind: 'check-bonus',
          ability: 'intelligence',
          skills: ['religion'],
          modifierOf: 'wisdom',
          minimum: 1,
        })),
      },
    ]),
  });
  /** Remarkable Athlete's Athletics Advantage `count` times, split across two benefits. */
  const athleticsAdvantages = (count: number): FeatureEdit => ({
    id: 'champion',
    edit: replaceFeature('Remarkable Athlete', (feature) => {
      const grant = { kind: 'check-advantage', ability: 'strength', skill: 'athletics' };
      const first = Math.ceil(count / 2);
      return [
        { ...feature, grants: Array.from({ length: first }, () => grant) },
        {
          ...feature,
          name: 'Remarkable Athlete (again)',
          grants: Array.from({ length: count - first }, () => grant),
        },
      ];
    }),
  });

  it('rejects a skill repeated in one check bonus, at its path', () => {
    const problems = problemsOf(cleric('thaumaturge', 5), {
      id: 'cleric',
      edit: replaceFeature('Divine Order: Thaumaturge', (feature) => [
        {
          ...feature,
          grants: feature.grants!.map((g) => ({ ...g, skills: ['arcana', 'arcana'] })),
        },
      ]),
    });
    // The class file is rejected at the grant's path; the character then has no Cleric to build.
    expect(problems[0]).toBe(
      'classes/cleric.json: features.3.grants.0.skills: a check bonus lists each skill once',
    );
  });

  it('rejects more feature bonuses on one kind of check than a roll can list', () => {
    const over = CHECK_FEATURE_BONUSES_MAX + 1;
    const problems = problemsOf(
      cleric('thaumaturge', 5, ['insight', 'religion']),
      religionBonuses(over),
    );
    expect(problems.join('\n')).toContain(
      `${over} bonuses to Intelligence (Religion) checks; a roll lists at most ${CHECK_FEATURE_BONUSES_MAX}`,
    );
  });

  it('lists every allowed bonus beside the ability, proficiency and GM modifier', () => {
    const bundle = content(
      cleric('thaumaturge', 5, ['insight', 'religion']),
      religionBonuses(CHECK_FEATURE_BONUSES_MAX),
    );
    const table = new Table({ content: bundle });
    const { id, request } = commit(table, {
      ability: 'intelligence',
      skill: 'religion',
      situational: { value: 2, label: 'Old texts at hand' },
    });
    expect(request.modifiers).toHaveLength(ROLL_MODIFIERS_MAX);
    expect(request.modifiers.filter((m) => m.label === 'Divine Order: Thaumaturge')).toHaveLength(
      CHECK_FEATURE_BONUSES_MAX,
    );
    // Intelligence +0, Proficiency +3, five bonuses of +3, GM +2.
    expect(totalOf(request.modifiers)).toBe(3 + 3 * CHECK_FEATURE_BONUSES_MAX + 2);
    table.ok(table.roll('host', id));
    expectValid(table, bundle, id);
  });

  it('rejects more Advantage sources on one kind of check than a roll can list', () => {
    const over = CHECK_FEATURE_ADVANTAGES_MAX + 1;
    expect(problemsOf(champion(), athleticsAdvantages(over)).join('\n')).toContain(
      `${over} sources of Advantage on Strength (Athletics) checks; a roll lists at most ${CHECK_FEATURE_ADVANTAGES_MAX}`,
    );
    // Thirteen, as in the review, is rejected too.
    expect(problemsOf(champion(), athleticsAdvantages(13))).not.toEqual([]);
  });

  it('lists every allowed Advantage source with the GM ruling and Help, and they cancel', () => {
    const bundle = content(champion(), athleticsAdvantages(CHECK_FEATURE_ADVANTAGES_MAX));
    const table = new Table({ content: bundle });
    const id = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(
      table.player('guest', {
        type: 'Assist',
        payload: { adjudicationId: id, characterId: 'hero-2', kind: 'assist', text: 'I help.' },
      }),
    );
    table.ok(
      table.commit(id, {
        ...NO_OUTCOMES,
        ability: 'strength',
        skill: 'athletics',
        advantage: 'disadvantage',
      }),
    );
    const request = table.record(id).request!;
    expect(request.edges).toHaveLength(CHECK_FEATURE_ADVANTAGES_MAX + 2);
    expect(request.edges!.length).toBeLessThanOrEqual(ROLL_EDGES_MAX);
    // One Disadvantage cancels any number of Advantages (p. 8).
    expect(d20(request)).toBe('normal');
    table.ok(table.roll('host', id));
    expectValid(table, bundle, id);
  });
});
