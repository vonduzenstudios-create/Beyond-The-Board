import { loadContent } from '@btb/content';
import { handoutTellRawContent } from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { createSaveFile, restoreSession } from '../src';
import { Table } from './table';

/**
 * Task #87: each viewer sees one discovery per secret they know, whoever else knows it too. The
 * knowledge records stay separate (ADR 0027): only the view lists a secret once, as the party's
 * when the whole table shares it. Neutral fixture: the guard can tell of his debt, which is the
 * lore secret behind the IOU handout.
 */
function content() {
  const result = loadContent(handoutTellRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function table(): Table {
  return new Table({ content: content() });
}

function rule(t: Table, playerId: string, actorId: string, consequences: ConsequenceInput[]) {
  const a = t.declare(playerId, actorId, 'talk', ['guard'], 'What do you owe?')!;
  const ref = t.start(a, 'adjudication');
  t.ok(t.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences, purpose: 'converse' } }));
  t.narrateAndComplete(a);
  return a;
}

const learnAlone = (secretId = 'guard-debt', isPrivate = false): ConsequenceInput => ({
  category: 'discovery',
  secretId,
  knownBy: 'actor',
  private: isPrivate,
});
const toldToParty: ConsequenceInput = {
  category: 'tell',
  npcId: 'guard',
  topic: 'debt',
  knownBy: 'party',
};

const discoveries = (t: Table, playerId: string) =>
  t.session.projectFor(playerId).journal.filter((entry) => entry.kind === 'discovery');

describe('one discovery per secret for each viewer (task #87)', () => {
  it('personal, then the party: one entry, now the party’s, and one handout', () => {
    const t = table();
    rule(t, 'host', 'hero-1', [learnAlone()]);
    expect(discoveries(t, 'host')).toEqual([
      {
        kind: 'discovery',
        title: 'Guard debt',
        text: 'The guard owes the goblin money.',
        private: true,
      },
    ]);
    rule(t, 'host', 'hero-1', [toldToParty]);
    // Both records still hold it (ADR 0027): the view lists it once.
    expect(t.state.knowledge['character:hero-1']?.discoveredSecrets).toContain('guard-debt');
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('guard-debt');
    for (const playerId of ['host', 'guest']) {
      expect(discoveries(t, playerId)).toEqual([
        {
          kind: 'discovery',
          title: 'Guard debt',
          text: 'The guard owes the goblin money.',
          private: false,
        },
      ]);
      const view = t.session.projectFor(playerId);
      expect(view.handouts.map((handout) => [handout.id, handout.private])).toEqual([
        ['debt-note', false],
      ]);
      // What the guard said stays as its own entry: it is his speech, not the discovery.
      expect(view.journal.filter((entry) => entry.kind === 'told')).toHaveLength(1);
    }
  });

  it('the party, then personal: still one entry, the party’s', () => {
    const t = table();
    rule(t, 'host', 'hero-1', [toldToParty]);
    rule(t, 'host', 'hero-1', [learnAlone()]);
    expect(discoveries(t, 'host')).toEqual([expect.objectContaining({ private: false })]);
    expect(discoveries(t, 'guest')).toEqual([expect.objectContaining({ private: false })]);
  });

  it('different players: each sees their own character’s discovery once, and no one else’s', () => {
    const t = table();
    rule(t, 'guest', 'hero-2', [learnAlone()]);
    expect(discoveries(t, 'guest')).toEqual([expect.objectContaining({ private: true })]);
    expect(discoveries(t, 'host')).toEqual([]);
    rule(t, 'host', 'hero-1', [learnAlone()]);
    expect(discoveries(t, 'host')).toEqual([expect.objectContaining({ private: true })]);
    expect(discoveries(t, 'guest')).toHaveLength(1);
    // Then the table learns it: everyone has one entry, the party's.
    rule(t, 'host', 'hero-1', [toldToParty]);
    for (const playerId of ['host', 'guest']) {
      expect(discoveries(t, playerId)).toEqual([expect.objectContaining({ private: false })]);
    }
  });

  it('an explicitly private discovery stays with its player alone', () => {
    const t = table();
    rule(t, 'host', 'hero-1', [learnAlone('guard-debt', true)]);
    expect(discoveries(t, 'host')).toEqual([expect.objectContaining({ private: true })]);
    expect(discoveries(t, 'guest')).toEqual([]);
    expect(t.session.projectFor('guest').handouts).toEqual([]);
  });

  it('keeps two secrets with the same name apart, and a discovery with no handout', () => {
    const t = table();
    rule(t, 'host', 'hero-1', [toldToParty]);
    rule(t, 'host', 'hero-1', [learnAlone('old-debt')]);
    expect(discoveries(t, 'host').map((entry) => [entry.title, entry.text])).toEqual([
      ['Guard debt', 'The guard owes the goblin money.'],
      ['Guard debt', 'The guard owed the goblin before, too.'],
    ]);
    // The second has no handout: the handouts are unchanged.
    expect(t.session.projectFor('host').handouts.map((handout) => handout.id)).toEqual([
      'debt-note',
    ]);
  });

  it('lists it once again after a save and restore', () => {
    const t = table();
    rule(t, 'host', 'hero-1', [learnAlone()]);
    rule(t, 'host', 'hero-1', [toldToParty]);
    const save = createSaveFile(t.session);
    const restored = restoreSession(JSON.parse(JSON.stringify(save)), content());
    if (!restored.ok) throw new Error(restored.problems.join('\n'));
    expect(
      restored.session.projectFor('host').journal.filter((entry) => entry.kind === 'discovery'),
    ).toHaveLength(1);
  });
});
