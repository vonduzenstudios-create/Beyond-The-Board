import { createHash } from 'node:crypto';
import {
  adjudicationContext,
  isNarrationSafe,
  localRuling,
  MockGmProvider,
  narrationContext,
  narrationSafe,
  Playtest,
  type InterpretationContext,
} from '@btb/gm';
import { describe, expect, it } from 'vitest';
import { narrationPrompt, rulingPrompt } from '../../src/gm/prompts';
import { realContent } from './fake-api';
import { tableFixture } from './table-fixture';

const request = 'Which of my abilities could help?';
function fixture(key: string, text = request) {
  const content = realContent();
  const rooms = tableFixture();
  const creatures = new Map([...content.creatures, ...rooms.creatures]);
  creatures.set('hero', { ...creatures.get(key)!, id: 'hero' });
  const t = new Playtest({
    content: { ...content, creatures, adventures: rooms.adventures },
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    gameMasterId: 'aldric',
    provider: new MockGmProvider({}),
  });
  const id = t.declare(text, 'improvise', [], 'hero-1');
  const record = t.state.adjudications[id]!;
  const world = t.session.world;
  const context = adjudicationContext(world, t.state, record, 1, 'C').context;
  return { t, record, world, context, sheet: context.sheet! };
}

describe('built character inputs to Aldric', () => {
  it.each([
    ['demo-fighter', 'Fighter', 'Champion', 'Second Wind'],
    ['demo-rogue', 'Rogue', 'Thief', 'Sneak Attack'],
    ['demo-cleric', 'Cleric', 'Life Domain', 'Channel Divinity'],
    ['demo-wizard', 'Wizard', 'Evoker', 'Arcane Recovery'],
    ['test-rogue', 'Rogue', 'Thief', 'Fast Hands: Healer’s Kit'],
  ])('derives %s from the acting character only', (key, name, subclass, feature) => {
    const { sheet, context } = fixture(key);
    expect(sheet.classes).toEqual([{ name, subclass, level: key === 'test-rogue' ? 3 : 5 }]);
    expect(sheet.abilities).toEqual(context.actor.abilities);
    expect(sheet.skills).toEqual(context.actor.skills);
    expect(sheet.passivePerception).toBe(10 + context.actor.skills.perception);
    expect(Object.keys(sheet.saves)).toHaveLength(6);
    expect(sheet.features).toContainEqual(expect.objectContaining({ name: feature }));
    if (subclass === 'Thief') {
      expect(sheet.features).toContainEqual(
        expect.objectContaining({ name: 'Fast Hands: Other uses' }),
      );
    }
    expect(sheet.languages.length).toBeGreaterThan(0);
    expect(sheet.species).toBeTruthy();
    expect(sheet.background).toBeTruthy();
    const prompt = rulingPrompt('adjudication', context);
    expect(prompt.turn).toContain('Never infer remaining uses');
    expect(JSON.stringify(sheet)).not.toContain('CANARY');
    expect(JSON.stringify(sheet)).not.toContain(context.actor.description);
  });

  it('uses rest preparation, feat grants, expended slots, and actual engine support independently', () => {
    const { t, world, record, sheet } = fixture('demo-wizard');
    const spells = sheet.spells!.flatMap((s) => s.prepared);
    expect(spells).toContainEqual(
      expect.objectContaining({ name: 'Find Familiar', mode: 'extended', freeCast: true }),
    );
    expect(spells).toContainEqual(
      expect.objectContaining({ name: 'Magic Missile', mode: 'combat' }),
    );
    expect(spells).toContainEqual(
      expect.objectContaining({ name: 'Fireball', mode: 'combat', castLevels: [3] }),
    );
    expect(spells).toContainEqual(
      expect.objectContaining({ name: 'Counterspell', mode: 'unavailable' }),
    );
    const wizard = sheet.spells!.find((s) => s.source === 'Wizard')!;
    expect(wizard.bookOnly).toContain('Sleep');
    const actor = t.state.creatures[record.actorId]!;
    const ids = [
      'detect-magic',
      'mage-armor',
      'sleep',
      'shield',
      'thunderwave',
      'misty-step',
      'scorching-ray',
      'fireball',
      'counterspell',
    ];
    const changed = {
      ...actor,
      preparation: { key: 'wizard.prepared' as const, ids },
      spentInitiate: ['background.feat'],
      exhaustion: 1,
      expended: {
        hitPointsLost: 3,
        spellSlots: { '1': 4, '2': 3, '3': 2 },
        uses: { 'arcane-recovery': 1 },
      },
    };
    const state = { ...t.state, creatures: { ...t.state.creatures, [actor.entityId]: changed } };
    const now = adjudicationContext(world, state, record, 1, 'C').context.sheet!;
    expect(now.tracked?.slotBalances.map((s) => s.left)).toEqual([0, 0, 0]);
    expect(now.tracked?.uses).toContainEqual({ name: 'Arcane Recovery', left: 0 });
    expect(now.tracked!.hitPoints).toBe(sheet.tracked!.hitPoints - 3);
    expect(now.saves.dexterity).toBe(sheet.saves.dexterity! - 2);
    expect(now.speedFeet).toBe(sheet.speedFeet! - 5);
    const current = now.spells!.find((s) => s.source === 'Wizard')!;
    expect(current.prepared.map((s) => s.name)).toContain('Sleep');
    expect(current.bookOnly).toContain('Magic Missile');
    expect(current.bookOnly).not.toContain('Sleep');
    expect(JSON.stringify(now)).not.toContain('freeCast');
    expect(current.prepared).toContainEqual(
      expect.objectContaining({ name: 'Shield', castLevels: [] }),
    );
    expect(current.prepared).toContainEqual(
      expect.objectContaining({ name: 'Fireball', mode: 'combat', castLevels: [] }),
    );
    const cleric = fixture('demo-cleric').sheet;
    expect(cleric.spells!.flatMap((s) => s.prepared)).toContainEqual(
      expect.objectContaining({ name: 'Bless', alwaysPrepared: true }),
    );
    for (const name of ['Channel Divinity', 'Divine Spark', 'Preserve Life'])
      expect(cleric.features).toContainEqual({ name, status: 'applied' });
    for (const name of ['Turn Undead', 'Sear Undead'])
      expect(cleric.features).toContainEqual({ name, status: 'unavailable' });
  });

  it('keeps the sheet out of interpretation, shared narration and both combined paths', () => {
    const { context, world, t, record, sheet } = fixture('demo-fighter', 'I reach for the latch.');
    const marked = { ...context, sheet: { ...sheet, background: 'PRIVATE-SHEET' } };
    expect(rulingPrompt('adjudication', marked).turn).toContain('PRIVATE-SHEET');
    expect(isNarrationSafe(marked)).toBe(false);
    const interpretation = {
      ...marked,
      check: { permitted: [] },
    } as unknown as InterpretationContext;
    expect(narrationSafe(interpretation)).not.toHaveProperty('sheet');
    expect(rulingPrompt('interpret-and-narrate', interpretation).turn).not.toContain(
      'PRIVATE-SHEET',
    );
    expect(rulingPrompt('interpretation', interpretation).turn).not.toContain('PRIVATE-SHEET');
    const shared = narrationContext(world, t.state, { ...record, status: 'resolved' }, []);
    expect(shared.audience.kind).toBe('party');
    expect(shared).not.toHaveProperty('advice');
    expect(narrationPrompt({ ...shared, advice: marked.sheet }).turn).not.toContain(
      'PRIVATE-SHEET',
    );
    expect(
      narrationPrompt({
        ...shared,
        advice: marked.sheet,
        audience: { kind: 'character', characterId: 'another' },
      }).turn,
    ).not.toContain('PRIVATE-SHEET');
  });

  it('routes a whole request privately with no roll, resource spend or world effect', async () => {
    const { world, t, record } = fixture(
      'demo-rogue',
      'Aldric, which skills could help with the crossing?',
    );
    expect(localRuling(world, t.state, record)).toMatchObject({
      rule: 'sheet-question',
      decision: { kind: 'resolve_without_roll', consequences: [] },
    });
    const before = t.state.creatures;
    await t.settle();
    expect(t.state.creatures).toEqual(before);
    const entry = t.diagnostics.find((e) => e.kind === 'narration');
    if (entry?.kind !== 'narration') throw new Error('missing narration');
    const holder = { kind: 'character', characterId: record.actorId };
    expect(entry.context.audience).toEqual(holder);
    expect(t.narration.length).toBeGreaterThan(0);
    for (const chunk of t.narration) expect(chunk.holder).toEqual(holder);
    const delivered = t.session.getEventLog().find((e) => e.event.type === 'NarrationDelivered');
    expect(delivered?.event.payload).toMatchObject({ holder });
    const prompt = narrationPrompt(entry.context);
    expect(prompt.instructions).toContain('Leave the plan');
    expect(prompt.turn).toContain('Sneak Attack');
    expect(prompt.turn).not.toContain('CANARY-PRIVATE');
    expect(prompt.turn).not.toContain('openObjectives');
  });

  it('preserves a real declaration, an addressed listener and ordinary hint requests', () => {
    const { world, t, record } = fixture('demo-fighter');
    for (const patch of [
      { text: 'What skills could help? Then I jump.' },
      { text: 'I use Second Wind.' },
      { targetIds: ['porter'], intentType: 'talk' as const },
    ])
      expect(localRuling(world, t.state, { ...record, ...patch })?.rule).not.toBe('sheet-question');
    const stuck = { ...record, text: "We're stuck." };
    expect(localRuling(world, t.state, stuck)?.rule).toBe('lead-question');
    const lead = narrationPrompt(
      narrationContext(world, t.state, { ...stuck, status: 'resolved' }, []),
    );
    expect(lead.instructions).toContain('one possible next step');
    expect(lead.turn).not.toContain('Second Wind');
  });

  it('keeps Wren’s complete stage prompts byte-identical to the pre-sheet inputs', () => {
    const t = new Playtest({
      content: realContent(),
      gameMasterId: 'aldric',
      provider: new MockGmProvider({}),
    });
    const id = t.declare(request, 'improvise', [], 'hero');
    const record = t.state.adjudications[id]!;
    const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
    const narration = narrationContext(
      t.session.world,
      t.state,
      { ...record, status: 'resolved' },
      [],
    );
    const prompts = [
      rulingPrompt('adjudication', context),
      rulingPrompt('interpretation', context),
      rulingPrompt('interpret-and-narrate', context),
      narrationPrompt(narration),
    ];
    expect(
      prompts.map((p) => createHash('sha256').update(JSON.stringify(p)).digest('hex')),
    ).toEqual([
      '3c922a50662112534ee85f7509da7566cbce0d183d8c20481c393e83e84ca970',
      '38f6d02b132f83fc73cdf7648243f540e499a21f3eb316fe0b952f8ea95410bf',
      'c7ea8bd0c08c370576e92b88da819057bd7ee0f08bbf05b8f0234d7c6f62a62a',
      '2337823e8dd517c3cdfe2a51e865d695befb99fa95ba8d12ea8ed372f768fea2',
    ]);
  });
});
