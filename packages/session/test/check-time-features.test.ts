import { loadContent, type ContentBundle } from '@btb/content';
import { classFiles, creatureData, originFiles, rawContent } from '@btb/content/testing';
import { totalOf, type CheckSpecInput, type DiceRequest } from '@btb/rules';
import { describe, expect, it } from 'vitest';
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
function cleric(order: 'thaumaturge' | 'protector', level: 1 | 5): Record<string, unknown> {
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
        'cleric.skills': ['insight', 'medicine'],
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

function content(hero: Record<string, unknown>): ContentBundle {
  const raw = rawContent();
  const origins = originFiles();
  const classes = classFiles();
  const result = loadContent({
    ...raw,
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json' ? { ...file, data: hero } : file,
    ),
    backgrounds: origins.backgrounds,
    feats: [...origins.feats, ...classes.feats],
    species: origins.species,
    spells: origins.spells,
    classes: classes.classes,
    subclasses: classes.subclasses,
    items: [greatsword, handaxe, longbow, longsword].map((data) => ({
      path: `items/${data.id}.json`,
      data,
    })),
  });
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
