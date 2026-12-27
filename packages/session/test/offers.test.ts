import { loadContent, type Offer } from '@btb/content';
import { interactionRawContent } from '@btb/content/testing';
import { offerPrice } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  createSaveFile,
  restoreSession,
  offerRequest,
  offersFor,
  createWorld,
  createInitialState,
} from '../src';
import { conditionHolds } from '../src/adventure-state';
import { Table } from './table';

const job: Offer = {
  id: 'haul',
  kind: 'reward',
  npc: 'guard',
  label: 'Hauling',
  terms: 'Free the winch.',
  amount: 15,
  unit: 'sp',
  scope: 'party',
  haggle: { dc: 13, maxPercent: 15 },
  settleWhen: { 'state-is': ['winch', 'freed'] },
};
const goods: Offer = {
  id: 'buckler',
  kind: 'goods',
  npc: 'guard',
  itemId: 'shield',
  label: 'Shield',
  terms: 'One shield.',
  amount: 8,
  unit: 'gp',
  scope: 'character',
};
const service: Offer = {
  ...goods,
  id: 'repair',
  kind: 'service',
  label: 'Repairs',
  terms: 'Mend a strap.',
  amount: 5,
  unit: 'ep',
  haggle: { maxPercent: 20, dc: 12 },
};
delete service.itemId;
function load(offers: unknown[] = [job, goods, service], overrides: Record<string, unknown> = {}) {
  return loadContent({
    ...interactionRawContent({ offers, ...overrides }),
    items: [
      {
        path: 'items/shield.json',
        data: {
          schemaVersion: 1,
          id: 'shield',
          name: 'Shield',
          kind: 'shield',
          provenance: 'srd-5.2.1',
          weightLb: 6,
          costCp: 1000,
          shield: { armorClassBonus: 2 },
        },
      },
    ],
  });
}
function content(...args: Parameters<typeof load>) {
  const r = load(...args);
  if (!r.ok) throw Error(r.problems.map((p) => p.message).join('\n'));
  return r.bundle;
}
const start = () => new Table({ content: content() });
const quotes = (t: Table, player = 'host') => t.session.projectFor(player).offers!;
function transact(t: Table, text: string, roll?: number, player = 'host', target = 'guard') {
  const a = t.declare(player, player === 'host' ? 'hero-1' : 'hero-2', 'talk', [target], text)!;
  const terms = offerRequest(t.session.world, t.state, t.record(a));
  const ref = t.start(a, 'adjudication');
  const interactionId = terms?.interaction?.id;
  if (roll !== undefined) {
    t.ok(t.gm({ type: 'CommitCheck', payload: { ref, interactionId } }));
    t.ok(t.roll(player, a, { method: 'manual', dice: [{ sides: 20, value: roll }] }));
  } else {
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref,
          purpose: interactionId ? 'converse' : 'question',
          consequences: [],
          ...(interactionId ? { interactionId } : {}),
        },
      }),
    );
  }
  t.narrateAndComplete(a);
  return t.record(a);
}
function reload(t: Table) {
  const saved: unknown = JSON.parse(JSON.stringify(createSaveFile(t.session)));
  const r = restoreSession(saved, content());
  if (!r.ok) throw Error(r.problems.join('\n'));
  return Object.assign(start(), { session: r.session });
}

describe('adventure prices and agreements', () => {
  it('separates module prices, public words and the common catalog', () => {
    for (const [id, npc, amount, fee] of [
      ['canal', 'locksmith', 9, 7],
      ['mountain', 'guide', 2, 12],
    ] as const) {
      for (const description of ['A quiet tradesman.', 'A lively trader with a booming voice.']) {
        const b = content(
          [
            {
              id: 'route',
              kind: 'reward',
              npc,
              label: 'Hauling',
              scope: 'party',
              unit: 'sp',
              amount,
              terms: 'Finish the ' + id + ' route.',
            },
            { ...goods, npc, amount: fee },
          ],
          {
            id,
            title: id,
            startLocationId: id,
            locations: [
              {
                id,
                name: id,
                map: {
                  layout: ['#####', '#AAA#', '#####'],
                  regions: { A: { id, name: id } },
                  edges: [],
                },
              },
            ],
            placements: [
              {
                entityId: 'hero-1',
                templateId: 'hero',
                locationId: id,
                cell: [1, 1],
                faction: 'party',
              },
              {
                entityId: npc,
                templateId: 'hero',
                locationId: id,
                cell: [3, 1],
                faction: 'neutral',
                npc: {
                  attitude: 'indifferent',
                  description,
                  gmNotes: 'Quote only the agreed terms.',
                },
              },
            ],
            objective: undefined,
            objects: [],
            secrets: [],
            state: [],
            interactions: [],
          },
        );
        const world = createWorld(b, id);
        const state = createInitialState(world, {
          sessionId: id,
          seed: 1,
          players: [
            { playerId: 'host', isHost: true, displayName: 'Host', characterIds: ['hero-1'] },
          ],
        });
        expect(offersFor(world, state, 'hero-1').map(offerPrice)).toEqual([
          amount + ' SP',
          fee + ' GP',
        ]);
        expect(b.items.get('shield')?.costCp).toBe(1000);
      }
    }
  });
  it('rejects broken, ambiguous and unreachable terms', () => {
    for (const patch of [
      { haggle: { dc: 12 } },
      { haggle: { dc: 0, maxPercent: 5 } },
      { haggle: { dc: 10, maxPercent: 101 } },
      { unit: 'cp', amount: 1 },
      { amount: 0 },
      { label: 'Hauling at 15 SP' },
      { npc: 'hero-2' },
      { itemId: 'unknown' },
      { settleWhen: { 'offer-is': ['imaginary', 'accepted'] } },
    ])
      expect(load([{ ...job, ...patch }]).ok, JSON.stringify(patch)).toBe(false);
    expect(load([goods, { ...job, label: 'SHIELD' }]).ok).toBe(false);
    expect(
      load([goods, { ...job, availableWhen: { 'offer-is': ['buckler', 'accepted'] } }]).ok,
    ).toBe(false);
  });
  it('does not publish keys, check limits, conditions or a closed listing', () => {
    const view = quotes(start());
    expect(view[0]).toEqual({
      actorId: 'hero-1',
      npcId: 'guard',
      kind: 'reward',
      label: 'Hauling',
      terms: job.terms,
      scope: 'party',
      unit: 'sp',
      amountCp: 150,
      status: 'open',
      canHaggle: true,
      canSettle: false,
    });
    const hidden = new Table({
      content: content([{ ...job, availableWhen: { 'state-is': ['winch', 'freed'] } }]),
    });
    expect(quotes(hidden)).toBeUndefined();
  });
  it('leaves unrelated actions involving an item or a volunteering speaker alone', () => {
    for (const text of ['I raise my shield.', 'I offer to help.', 'Pay attention to the door.']) {
      const t = start();
      const a = t.declare('host', 'hero-1', 'talk', ['guard'], text)!;
      expect(offerRequest(t.session.world, t.state, t.record(a))).toBeUndefined();
    }
  });
  it('will only authorize the exact action and blocks a substituted check or payment', () => {
    for (const text of [
      'I accept Hauling?',
      'I accept Hauling at 90 GP.',
      'I decline Hauling.',
      'What if we settle Hauling?',
      'How about 40 gold?',
      'I haggle over Shield.',
      'I settle Hauling.',
    ]) {
      const t = start();
      const a = t.declare('host', 'hero-1', 'talk', ['guard'], text)!;
      expect(
        offerRequest(t.session.world, t.state, t.record(a))?.interaction,
        text,
      ).toBeUndefined();
      const ref = t.start(a, 'adjudication');
      expect(
        t.gm({ type: 'CommitCheck', payload: { ref, interactionId: 'bribe-guard' } }).outcome,
      ).toBe('rejected');
      expect(
        t.gm({
          type: 'ResolveWithoutRoll',
          payload: {
            ref,
            purpose: 'converse',
            consequences: [],
            interactionId: 'terms-accept-150-haul',
          },
        }).outcome,
      ).toBe('rejected');
      expect(t.state.offers).toBeUndefined();
    }
  });
  it('rolls the authored Persuasion check once and rounds toward the original quote', () => {
    const t = start();
    expect(transact(t, 'I haggle over Hauling.', 19).check).toMatchObject({
      ability: 'charisma',
      skill: 'persuasion',
      dc: 13,
      revealDc: false,
    });
    expect(quotes(t, 'guest')[0]).toMatchObject({
      amountCp: 172,
      status: 'improved',
      canHaggle: false,
    });
    expect(transact(t, 'I haggle over Hauling.').check).toBeNull();
    transact(t, 'I haggle over Repairs.', 1);
    expect(quotes(t)[2]).toMatchObject({ status: 'firm', amountCp: 250, canHaggle: false });
    expect(quotes(t, 'guest')[2]?.canHaggle).toBe(true);
    transact(t, 'I haggle over Repairs.', 19, 'guest');
    expect(quotes(t, 'guest')[2]).toMatchObject({ status: 'improved', amountCp: 200 });
    expect(quotes(t)[2]?.amountCp).toBe(250);
  });
  it('keeps one party agreement across reloads and never settles until earned or twice', () => {
    let t = start();
    transact(t, 'I haggle over Hauling.', 19);
    transact(t, 'I accept Hauling at 15 SP.');
    expect(quotes(t)[0]?.status).toBe('improved');
    transact(t, 'I accept Hauling at 172 CP.');
    t = reload(t);
    expect(conditionHolds(t.session.world, t.state, { 'offer-is': ['haul', 'accepted'] })).toBe(
      true,
    );
    expect(transact(t, 'I settle Hauling.').interactionId).toBeNull();
    const a = t.declare('host', 'hero-1', 'interact', ['winch'], 'I oil the winch.')!;
    t.ok(
      t.gm({
        type: 'ResolveWithoutRoll',
        payload: {
          ref: t.start(a, 'adjudication'),
          purpose: 'operate',
          interactionId: 'oil-winch',
          consequences: [],
        },
      }),
    );
    t.narrateAndComplete(a);
    expect(quotes(t, 'guest')[0]?.canSettle).toBe(true);
    transact(t, 'I settle Hauling at 172 CP.', undefined, 'guest');
    t = reload(t);
    expect(conditionHolds(t.session.world, t.state, { 'offer-is': ['haul', 'settled'] })).toBe(
      true,
    );
    expect(transact(t, 'I settle Hauling.').interactionId).toBeNull();
    expect(t.state.offers).toMatchObject([{ amountCp: 172, status: 'settled' }]);
    expect(
      t.session
        .getEventLog()
        .filter(
          ({ event: e }) =>
            e.type === 'InteractionResolved' && e.payload.offer?.status === 'settled',
        ),
    ).toHaveLength(1);
  });
});
it('accepts only the targeted seller when two nearby NPCs list the same goods', () => {
  const raw = interactionRawContent().adventures[0]!.data as { placements: unknown[] };
  const second = {
    entityId: 'trader',
    locationId: 'cave',
    templateId: 'brute',
    cell: [3, 3],
    faction: 'neutral',
    npc: { attitude: 'indifferent', description: 'An armorer.', gmNotes: 'Sells shields.' },
  };
  const t = new Table({
    content: content([goods, { ...goods, id: 'spare', npc: 'trader' }], {
      placements: [...raw.placements, second],
    }),
  });
  expect(quotes(t).map((q) => q.npcId)).toEqual(['guard', 'trader']);
  const other = t.session.projectFor('host').creatures.find((c) => c.entityId === 'trader')!;
  transact(t, other.name + ', I accept Shield at 8 GP.', undefined, 'host', 'trader');
  expect(t.state.offers).toMatchObject([{ npcId: 'trader', offerId: 'spare', status: 'accepted' }]);
  expect(quotes(t).map((q) => q.status)).toEqual(['open', 'accepted']);
  expect(quotes(t, 'guest').map((q) => q.status)).toEqual(['open', 'open']);
});
it('preserves the authored bribe when the guard also lists prices', () => {
  const t = start();
  const a = t.declare('host', 'hero-1', 'talk', ['guard'], 'I bribe you with five silver.')!;
  expect(offerRequest(t.session.world, t.state, t.record(a))).toBeUndefined();
  t.ok(
    t.gm({
      type: 'CommitCheck',
      payload: { ref: t.start(a, 'adjudication'), interactionId: 'bribe-guard' },
    }),
  );
  t.ok(t.roll('host', a, { method: 'manual', dice: [{ sides: 20, value: 19 }] }));
  expect(t.state.creatures['guard']?.attitude).toBe('friendly');
  expect(t.state.offers).toBeUndefined();
});
