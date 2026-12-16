import { loadContent, type ContentBundle } from '@btb/content';
import {
  disclosureAdventureData,
  disclosureRawContent,
  knowledgeRawContent,
} from '@btb/content/testing';
import type { ConsequenceInput } from '@btb/rules';
import { describe, expect, it } from 'vitest';
import { topicDisclosure } from '../src';
import { Table } from './table';

/**
 * Task #74 (owner-approved 2026-12-16): NPC topic disclosure fields `about`, `shareWhen` and
 * `guarded`, on the neutral fixture `disclosureAdventureData`. The session enforces the authored
 * condition; the GM judges relevance. Nothing of the fields reaches a client.
 */
function content(): ContentBundle {
  const result = loadContent(disclosureRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

const table = () => new Table({ content: content() });

function message(result: ReturnType<Table['gm']>): string {
  return result.outcome === 'rejected' ? result.rejection.message : '';
}

const tell = (topic: string) =>
  ({ category: 'tell', npcId: 'guard', topic, knownBy: 'party' }) as const;

function say(t: Table, adjudicationId: number, consequences: ConsequenceInput[]) {
  const ref = t.start(adjudicationId, 'adjudication');
  return t.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences, purpose: 'converse' } });
}

const d20 = (value: number) => ({
  method: 'manual' as const,
  dice: [{ sides: 20 as const, value }],
});

const persuade = (
  topic: string,
  success: ConsequenceInput[],
  failure: ConsequenceInput[] = [],
) => ({
  dc: 12,
  purpose: 'converse' as const,
  interpretation: 'gm' as const,
  permitted: [{ category: 'tell' as const, npcId: 'guard', topics: [topic] }],
  outcomes: { success, failure },
});

const told = (t: Table) => (t.state.knowledge['party']?.told ?? []).map((entry) => entry.topic);

/** Make the guard friendly: the players changed the circumstances. */
function befriend(t: Table): void {
  const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'I offer to cover his debt.')!;
  t.ok(say(t, a, [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }]));
  t.narrateAndComplete(a);
  expect(t.state.creatures['guard']?.attitude).toBe('friendly');
}

describe('NPC disclosure fields (task #74)', () => {
  it('tells a topic freely, with no roll, while its shareWhen holds', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'How often does the watch go round?')!;
    t.ok(say(t, a, [tell('patrols')]));
    expect(t.record(a).check).toBeNull();
    expect(told(t)).toEqual(['patrols']);
  });

  it('keeps a topic with no fields as it was (compatibility)', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'What happened to the mill?')!;
    t.ok(say(t, a, [tell('flood')]));
    expect(told(t)).toEqual(['flood']);
  });

  it('refuses a guarded topic for the asking while its condition is unmet', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Is there another way down?')!;
    expect(message(say(t, a, [tell('vault door')]))).toMatch(
      /would not share "vault door" for the asking.*check/,
    );
    // Nor as a discovery by talking: the secret stays protected.
    expect(
      message(say(t, a, [{ category: 'discovery', secretId: 'vault-door', knownBy: 'party' }])),
    ).toMatch(/would not share "vault door"/);
    expect(told(t)).toEqual([]);
    expect(t.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('vault-door');
  });

  it('lets a successful check get a guarded topic told, revealing its secret', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Is there another way down?')!;
    t.ok(t.commit(a, persuade('vault door', [tell('vault door')])));
    t.ok(t.roll('host', a, d20(18)));
    t.ok(t.interpret(a, [tell('vault door')]));
    expect(told(t)).toEqual(['vault door']);
    expect(t.state.knowledge['party']?.discoveredSecrets).toContain('vault-door');
  });

  it('never lets a failed check get a guarded topic told', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'persuade', ['guard'], 'Is there another way down?')!;
    // A failure outcome that tells it is refused before anyone rolls.
    expect(
      message(t.commit(a, persuade('vault door', [tell('vault door')], [tell('vault door')]))),
    ).toMatch(/failure outcome.*failed check does not get "vault door"/i);
    t.ok(t.commit(a, persuade('vault door', [tell('vault door')])));
    t.ok(t.roll('host', a, d20(2)));
    expect(t.record(a).roll?.success).toBe(false);
    // Nor can the GM's interpretation of the failure tell it: the roll stands, the tell is
    // recorded as not applied.
    t.ok(t.interpret(a, [tell('vault door')]));
    expect(told(t)).toEqual([]);
    expect(t.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('vault-door');
  });

  it('keeps an unguarded topic untold, with no check route, until the circumstances change', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'Why did the bell ring?')!;
    expect(message(say(t, a, [tell('bell')]))).toMatch(/will not share "bell".*no check/);
    expect(message(t.commit(a, persuade('bell', [tell('bell')])))).toMatch(/will not share "bell"/);
    expect(told(t)).toEqual([]);

    // The players change the circumstances: now both topics are shared freely, with no roll.
    const t2 = table();
    befriend(t2);
    const c = t2.declare('host', 'hero-1', 'talk', ['guard'], 'Why did the bell ring?')!;
    t2.ok(say(t2, c, [tell('bell')]));
    t2.narrateAndComplete(c);
    const d = t2.declare('host', 'hero-1', 'talk', ['guard'], 'Any other way down?')!;
    t2.ok(say(t2, d, [tell('vault door')]));
    expect(told(t2)).toEqual(['bell', 'vault door']);
  });

  it('reads the conditions as they are now', () => {
    const t = table();
    const [guard] = t.session.world.adventure.placements.filter((p) => p.entityId === 'guard');
    const topics = guard!.npc!.knows.filter((entry) => typeof entry !== 'string');
    const now = () =>
      Object.fromEntries(
        [...topics, ...guard!.npc!.believes].map((entry) => [
          entry.topic,
          topicDisclosure(t.session.world, t.state, entry),
        ]),
      );
    expect(now()).toEqual({
      flood: 'free',
      patrols: 'free',
      'vault door': 'check',
      bell: 'withheld',
    });
    befriend(t);
    expect(now()).toEqual({ flood: 'free', patrols: 'free', 'vault door': 'free', bell: 'free' });
  });

  it('keeps every disclosure field out of every client', () => {
    const t = table();
    const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'How often does the watch go round?')!;
    t.ok(say(t, a, [tell('patrols')]));
    t.narrateAndComplete(a);
    for (const playerId of ['host', 'guest']) {
      const seen = JSON.stringify([
        t.session.projectFor(playerId),
        t.session.eventsFor(playerId, 0),
      ]);
      for (const secret of [
        'watch rounds on the wall',
        'another way down below the den',
        'shareWhen',
        'guarded',
        'attitude-at-least',
        'CANARY-GUARD-VAULT',
        'CANARY-GUARD-BELIEF',
      ]) {
        expect(seen, `${playerId}: ${secret}`).not.toContain(secret);
      }
    }
  });

  it('rejects a shareWhen that names something the adventure does not have', () => {
    const data = disclosureAdventureData();
    const placements = (data['placements'] as Record<string, unknown>[]).map((placement) => {
      if (placement['entityId'] !== 'guard') return placement;
      const npc = placement['npc'] as Record<string, unknown>;
      return {
        ...placement,
        npc: {
          ...npc,
          knows: [{ topic: 'flood', text: 'Water.', shareWhen: { 'state-is': ['nope', 'x'] } }],
          believes: [],
        },
      };
    });
    const raw = knowledgeRawContent({ placements });
    const result = loadContent(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.map((p) => p.message).join('\n')).toMatch(
        /topic "flood" shareWhen: unknown state "nope"/,
      );
    }
  });
});
