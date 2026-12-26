import { loadContent, type ContentBundle } from '@btb/content';
import { escortAdventureData, escortRawContent } from '@btb/content/testing';
import { describe, expect, it } from 'vitest';
import {
  deterministicSummary,
  isNarrationSafe,
  narrationSafe,
  Playtest,
  type AdjudicationContext,
  type InterpretationContext,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
} from '../src';
import { regionIdsOf } from '@btb/session';
import { GM_IDS, realContent } from './content';
import { answer, says, ScriptedProvider } from './scripted';

/**
 * ADR 0024 §2 R6 through the orchestrator with the mock GM and all five real GM profiles, on the
 * neutral escort fixture (`escortAdventureData`): asking an NPC to come along, the session walking
 * it after its leader, asking it to stay, and what the GM and the narration are told.
 */
function content(overrides: Record<string, unknown> = {}): ContentBundle {
  const result = loadContent(escortRawContent(overrides));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const real = realContent();
  return {
    ...result.bundle,
    gameMasters: real.gameMasters,
    comparisonScenarios: real.comparisonScenarios,
  };
}

class Recording extends ScriptedProvider {
  readonly ruled: AdjudicationContext[] = [];
  readonly narrated: NarrationContext[] = [];
  override adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.ruled.push(context);
    return super.adjudicate(context);
  }
  override narrate(context: NarrationContext): NarrationStream {
    this.narrated.push(context);
    return super.narrate(context);
  }
}

function table(gameMasterId: string, bundle = content()) {
  const provider = new Recording();
  const t = new Playtest({
    content: bundle,
    gameMasterId,
    adventureId: 'test-dungeon',
    characterIds: ['hero-1', 'hero-2'],
    provider,
  });
  return { t, provider };
}

function walk(t: Playtest, col: number, row: number) {
  const moved = t.move(col, row, 'hero-1');
  if (moved.outcome !== 'accepted') throw new Error(JSON.stringify(moved));
}

describe('escort through the GM (ADR 0024 R6)', () => {
  it('asks, follows and stays under every GM, with the mock GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      // Make the guard friendly the way a ruling would, then ask him along in plain words.
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'converse',
          consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        }),
      );
      t.declare('Thank you for your help, friend.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      const asked = t.declare('Come with me, please.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBe('hero-1');
      expect(t.narrationFor(asked), gameMasterId).toBeTruthy();
      const told = provider.narrated.at(-1)!;
      expect(told.scene.creatures.find((c) => c.id === 'guard')?.followingActor).toBe(true);
      expect(told.scene.creatures.find((c) => c.id === 'guard')?.canHearActor).toBe(true);
      expect(told.outcomes, gameMasterId).toContainEqual({
        kind: 'escort',
        name: 'hero',
        leader: 'hero',
        change: 'started',
      });

      walk(t, 5, 2);
      walk(t, 6, 1);
      // The engine walked him after hero-1, whatever the GM.
      expect(regionIdsOf(t.session.world, t.state.creatures['guard']!), gameMasterId).toEqual([
        'den',
      ]);
      t.declare('Wait here for me.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      // The GM sees who follows whom before it rules.
      expect(
        provider.ruled.at(-1)!.scene.creatures.find((c) => c.id === 'guard')?.following,
        gameMasterId,
      ).toBe('hero-1');
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBeUndefined();
      expect(
        provider.narrated.at(-1)?.scene.creatures.find((c) => c.id === 'guard')?.followingActor,
      ).toBeUndefined();
    }
  });

  it('asks an unwilling NPC for a check whose success may bring them along', async () => {
    const { t, provider } = table(GM_IDS[0]);
    const id = t.declare('Come with me, will you?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    const ruled = provider.ruled.at(-1)!;
    expect(ruled.scene.creatures.find((c) => c.id === 'guard')?.wouldGo).toBeUndefined();
    const check = t.state.adjudications[String(id)]?.check;
    expect(check?.permitted).toContainEqual({
      category: 'escort',
      npcId: 'guard',
      leaderIds: ['hero-1'],
    });
    t.rollManual(id, 20);
    await t.settle();
    expect(t.state.creatures['guard']!.attitude).toBe('friendly');
    expect(t.state.creatures['guard']!.escortedBy).toBe('hero-1');
  });

  it('tells the GM whether an NPC with authored willingness would go, and keeps it from narration', async () => {
    const { t, provider } = table(GM_IDS[1]);
    walk(t, 5, 2);
    walk(t, 8, 1);
    t.declare('Come with me.', 'talk', ['scout'], 'hero-1');
    await t.settle();
    const ruled = provider.ruled.at(-1)!;
    const scout = ruled.scene.creatures.find((c) => c.id === 'scout');
    expect(scout?.wouldGo).toBe(false);
    // The scout said no in words: nothing changed.
    expect(t.state.creatures['scout']!.escortedBy).toBeUndefined();
    expect(isNarrationSafe(ruled)).toBe(false);
    const safe = narrationSafe({
      ...ruled,
      stage: 'interpretation',
      check: { permitted: [] },
    } as unknown as InterpretationContext);
    expect(JSON.stringify(safe.scene)).not.toContain('wouldGo');

    // The authored interaction hires the scout and starts the escort with the actor.
    t.declare('I hire the scout.', 'interact', ['scout'], 'hero-1');
    await t.settle();
    expect(t.state.creatures['scout']!.escortedBy).toBe('hero-1');
  });

  it('summarizes escort outcomes plainly when narration falls back', () => {
    const lines = deterministicSummary({
      adjudicationId: 1,
      outcomes: [
        { kind: 'escort', name: 'Guard', leader: 'Wren', change: 'started' },
        { kind: 'escort', name: 'Scout', leader: 'Wren', change: 'ended', reason: 'unwilling' },
      ],
      ending: { status: 'resolved', reason: 'no-roll', notice: '' },
      scene: { creatures: [], objects: [], locationName: 'Cave', room: null },
      known: [],
      objectivesCompleted: [],
      adventureEnding: null,
      unapplied: 0,
    } as unknown as NarrationContext);
    expect(lines).toContain('Guard goes with Wren.');
    expect(lines).toContain('Scout no longer goes with Wren and stays behind.');
  });
});

/**
 * R6 review: only a plain request to come or to stay acts. Negated, conditional and asked-about
 * phrases change nothing under every GM: no escort events, no change of leader, no check, no
 * attitude change, whether the NPC is friendly or indifferent.
 */
describe('escort requests are read conservatively (ADR 0024 R6 review)', () => {
  const NOT_COME = [
    'Please do not follow me.',
    'What happens if you follow me?',
    'Follow me if the way is clear.',
    'Why would you come with me?',
    // Roles reversed, or another leader named (R6 review round 2).
    'Can I come with you?',
    'I will follow you.',
    'Could you come with the scout?',
    'Come along with the scout.',
  ];
  const NOT_STAY = [
    "Don't stay here.",
    'What if you wait here?',
    'Why did you stop following me?',
    // Roles reversed: the speaker would stay, or would follow.
    'I will wait here.',
    'Can I come with you?',
  ];

  function escortEvents(t: Playtest, from: number): string[] {
    return t.session
      .getEventLog()
      .slice(from)
      .map((recorded) => recorded.event.type)
      .filter((type) => type.startsWith('Escort'));
  }

  function befriend(t: Playtest, provider: Recording) {
    provider.adjudicateOnce.push(
      answer({
        kind: 'resolve_without_roll',
        purpose: 'converse',
        consequences: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
      }),
    );
    t.declare('Thank you for your help, friend.', 'talk', ['guard'], 'hero-1');
  }

  it.each([true, false])(
    'checks the full counterproposal reply before delivery (terms present = %s)',
    async (include) => {
      const terms = 'Bring a letter and I will let you through.';
      const placements = escortAdventureData().placements as Record<string, unknown>[];
      const guard = placements.find((p) => p.entityId === 'guard')!;
      guard.npc = { ...(guard.npc as object), knows: [{ topic: 'my offer', text: terms }] };
      const { t, provider } = table('aldric', content({ placements }));
      provider.adjudicateOnce.push(
        answer({
          kind: 'resolve_without_roll',
          purpose: 'converse',
          consequences: [
            {
              category: 'tell',
              npcId: 'guard',
              topic: 'my offer',
              knownBy: 'party',
              private: false,
            },
          ],
        }),
      );
      const line = include
        ? 'I cannot take that. ' + terms
        : 'I have another idea. Bring a horse instead.';
      provider.narrateOnce.push(says(line));
      const id = t.declare('What if I bring food instead?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.narrationFor(id)).toContain(terms);
      expect(t.narrationFor(id)).not.toContain('another idea');
      expect(t.metrics.some((m) => m.outcome === 'ungrounded')).toBe(!include);
      if (include) expect(t.narrationFor(id)).toBe(line);
    },
  );

  it('keeps unspoken plans out of an authored bluff result and later conversation', async () => {
    const { t, provider } = table(
      'aldric',
      content({
        interactions: [
          {
            id: 'bluff-guard',
            on: { npc: 'guard' },
            label: 'Bluff the guard',
            words: ['bluff'],
            purpose: 'converse',
            resolution: { check: { ability: 'charisma', skill: 'deception', dc: 14 } },
            success: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
            text: { success: 'The guard nods.', failure: 'The guard asks for proof.' },
            provenance: 'homebrew',
          },
        ],
      }),
    );
    provider.adjudicateOnce.push(answer({ kind: 'request_check', interactionId: 'bluff-guard' }));
    const id = t.declare(
      'I bluff the guard. I promise to stay, but secretly plan to slip away.',
      'deceive',
      ['guard'],
      'hero-1',
    );
    await t.settle();
    expect(t.rollManual(id, 1).outcome).toBe('accepted');
    await t.settle();
    expect(provider.narrated).toHaveLength(0);
    expect(t.narrationFor(id)).toBe('The guard asks for proof.');
    const next = t.declare('What proof do you need?', 'talk', ['guard'], 'hero-1');
    await t.settle();
    const recent = provider.narrated.find((c) => c.adjudicationId === next)?.recent;
    expect(recent).toContainEqual(
      expect.objectContaining({ said: '', heard: 'The guard asks for proof.' }),
    );
  });

  it.each(['available', 'gated', 'check'])(
    'honors an authored invitation when %s',
    async (mode) => {
      const { t, provider } = table(
        'aldric',
        content({
          interactions: [
            {
              id: 'invite-guard',
              on: { npc: 'guard' },
              label: 'Invite the guard',
              words: ['join'],
              purpose: 'other',
              requires: { 'state-is': ['scout-hired', mode === 'gated' ? 'yes' : 'no'] },
              resolution:
                mode === 'check'
                  ? { check: { ability: 'charisma', skill: 'persuasion', dc: 14 } }
                  : 'no-roll',
              success: [
                { category: 'set-state', id: 'scout-hired', value: 'yes' },
                { category: 'escort', npcId: 'guard', leaderId: 'actor' },
              ],
              text: {
                success: 'The guard falls in beside you.',
                ...(mode === 'check' ? { failure: 'The guard stands firm.' } : {}),
              },
              provenance: 'homebrew',
            },
          ],
        }),
      );
      befriend(t, provider);
      await t.settle();
      const status = t.declare('Are you coming with me?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.adjudications[String(status)]?.check).toBeNull();
      expect(t.state.creatures.guard?.escortedBy).toBeUndefined();
      const id = t.declare('Will you join my party?', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures.guard?.escortedBy).toBe(mode === 'available' ? 'hero-1' : undefined);
      expect(t.state.adventureState['scout-hired']?.value).toBe(
        mode === 'available' ? 'yes' : 'no',
      );
      if (mode === 'check')
        expect(t.state.adjudications[String(id)]?.check).toMatchObject({ skill: 'persuasion' });
    },
  );

  async function nothingChanges(
    t: Playtest,
    text: string,
    label: string,
    expected: { attitude: string; leader: string | undefined },
  ) {
    const from = t.session.getEventLog().length;
    const id = t.declare(text, 'talk', ['guard'], 'hero-1');
    await t.settle();
    const guard = t.state.creatures['guard']!;
    expect(escortEvents(t, from), label).toEqual([]);
    expect(guard.escortedBy, label).toBe(expected.leader);
    expect(guard.attitude, label).toBe(expected.attitude);
    const record = t.state.adjudications[String(id)];
    expect(record, label).toBeDefined();
    expect(record!.check ?? null, label).toBeNull();
    expect(record!.status, label).toBe('resolved');
  }

  it('starts no escort and no check for words that do not ask, under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      for (const attitude of ['indifferent', 'friendly'] as const) {
        const { t, provider } = table(gameMasterId, bundle);
        if (attitude === 'friendly') {
          befriend(t, provider);
          await t.settle();
        }
        for (const text of NOT_COME) {
          await nothingChanges(t, text, `${gameMasterId} ${attitude}: ${text}`, {
            attitude,
            leader: undefined,
          });
        }
        // A plain request still acts: a check for the indifferent guard, the escort for the
        // friendly one.
        const id = t.declare('Could you come with me?', 'talk', ['guard'], 'hero-1');
        await t.settle();
        if (attitude === 'friendly') {
          expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBe('hero-1');
        } else {
          expect(t.state.adjudications[String(id)]?.check?.permitted, gameMasterId).toContainEqual({
            category: 'escort',
            npcId: 'guard',
            leaderIds: ['hero-1'],
          });
        }
      }
    }
  });

  it('keeps plain positive phrasings: come along, and an offer to take them home', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      for (const text of ['Come along.', 'Let me take you home.']) {
        const { t, provider } = table(gameMasterId, bundle);
        befriend(t, provider);
        await t.settle();
        t.declare(text, 'talk', ['guard'], 'hero-1');
        await t.settle();
        expect(t.state.creatures['guard']!.escortedBy, `${gameMasterId}: ${text}`).toBe('hero-1');
      }
    }
  });

  it('never hands an escort to another leader by asking, under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      befriend(t, provider);
      await t.settle();
      t.declare('Could you come with me?', 'talk', ['guard'], 'hero-2');
      await t.settle();
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBe('hero-2');
      for (const text of [
        'Could you come with me?',
        'Come along.',
        'Can I come with you?',
        'Wait here.',
      ]) {
        await nothingChanges(t, text, `${gameMasterId}: ${text}`, {
          attitude: 'friendly',
          leader: 'hero-2',
        });
      }
    }
  });

  it('ends no escort for words that do not ask, under every GM', async () => {
    const bundle = content();
    for (const gameMasterId of GM_IDS) {
      const { t, provider } = table(gameMasterId, bundle);
      befriend(t, provider);
      await t.settle();
      t.declare('I ask the guard to follow me.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBe('hero-1');
      for (const text of NOT_STAY) {
        await nothingChanges(t, text, `${gameMasterId}: ${text}`, {
          attitude: 'friendly',
          leader: 'hero-1',
        });
      }
      t.declare('You can stop following me now.', 'talk', ['guard'], 'hero-1');
      await t.settle();
      expect(t.state.creatures['guard']!.escortedBy, gameMasterId).toBeUndefined();
    }
  });
});
