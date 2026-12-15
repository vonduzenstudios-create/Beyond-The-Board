import { describe, expect, it } from 'vitest';
import { Table } from './table';

/** Consequences, knowledge holders (audit F8), engine limits and execution path B. */

function resolveWithoutRoll(
  table: Table,
  adjudicationId: number,
  consequences: Parameters<Table['interpret']>[1],
) {
  const ref = table.start(adjudicationId, 'adjudication');
  return table.gm({ type: 'ResolveWithoutRoll', payload: { ref, consequences } });
}

describe('discoveries and knowledge holders (F8)', () => {
  it('a secret door found by searching opens the way and reveals the room behind it', () => {
    const table = new Table();
    // Walk into the den, where the vault door can be found.
    table.ok(
      table.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 5, row: 2 } },
      }),
    );
    table.ok(
      table.player('host', {
        type: 'MoveCharacter',
        payload: { characterId: 'hero-1', destination: { col: 7, row: 1 } },
      }),
    );
    expect(table.session.projectFor('host').location.map.regions.map((r) => r.id)).not.toContain(
      'vault',
    );
    const a1 = table.declare('host', 'hero-1', 'search', [], 'I tap the floor for hollow spots.')!;
    const result = table.ok(
      resolveWithoutRoll(table, a1, [{ category: 'discovery', secretId: 'vault-door' }]),
    );
    expect(table.eventTypes(result)).toEqual([
      'SecretDiscovered',
      'RegionsRevealed',
      'AdjudicationEnded',
    ]);
    const view = table.session.projectFor('guest');
    expect(view.location.map.regions.map((r) => r.id)).toContain('vault');
    expect(view.location.map.walls).not.toContain('6,3:s');
    expect(view.journal).toContainEqual({
      kind: 'discovery',
      title: 'Vault door',
      text: 'A door hides in the den floor.',
      private: false,
    });
    expect(view.objects.map((object) => object.id)).toContain('chest');
  });

  it('a discovery that nothing here could reveal is rejected whole, with the reason', () => {
    const table = new Table();
    // The guard knows the secret but is not who the action is aimed at. A direct ruling that
    // cannot happen is rejected rather than partly applied (ADR 0023).
    const a1 = table.declare('host', 'hero-1', 'search', [])!;
    const result = resolveWithoutRoll(table, a1, [
      { category: 'discovery', secretId: 'vault-door' },
    ]);
    expect(result.outcome).toBe('rejected');
    expect(result.outcome === 'rejected' && result.rejection.message).toMatch(
      /^Not possible now: discovery vault-door\. Nothing here could reveal/,
    );
    expect(table.state.knowledge['party']?.discoveredSecrets ?? []).not.toContain('vault-door');
  });

  it('an NPC who knows a secret can tell it anywhere', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    const result = table.ok(
      resolveWithoutRoll(table, a1, [{ category: 'discovery', secretId: 'vault-door' }]),
    );
    expect(table.eventTypes(result)).toContain('SecretDiscovered');
  });

  it('private lore reaches only the character who learned it, and follows that character', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'insight', ['guard'])!;
    table.ok(
      resolveWithoutRoll(table, a1, [
        { category: 'discovery', secretId: 'guard-debt', knownBy: 'actor' },
      ]),
    );
    expect(table.state.knowledge['character:hero-1']?.discoveredSecrets).toEqual(['guard-debt']);
    expect(table.session.projectFor('host').journal).toContainEqual(
      expect.objectContaining({ title: 'Guard debt', private: true }),
    );
    expect(JSON.stringify(table.session.projectFor('guest'))).not.toContain('owes the goblin');
    expect(table.session.eventsFor('guest', 0).map((event) => event.type)).not.toContain(
      'SecretDiscovered',
    );
    expect(table.session.eventsFor('host', 0).map((event) => event.type)).toContain(
      'SecretDiscovered',
    );
  });

  it('facts are remembered by the NPCs they concern', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(
      resolveWithoutRoll(table, a1, [
        {
          category: 'promise',
          subjectIds: ['guard'],
          text: 'Wren promised to pay the guard’s debt.',
        },
      ]),
    );
    expect(table.state.creatures['guard']!.memory).toEqual([
      'Wren promised to pay the guard’s debt.',
    ]);
    expect(table.session.projectFor('guest').journal).toContainEqual(
      expect.objectContaining({ kind: 'fact', title: 'promise' }),
    );
  });

  it('renames a creature for everyone who can see it', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'improvise', ['guard'])!;
    table.ok(
      resolveWithoutRoll(table, a1, [
        { category: 'rename-entity', entityId: 'guard', name: 'Gerald' },
      ]),
    );
    expect(
      table.session.projectFor('guest').creatures.find((c) => c.entityId === 'guard')?.name,
    ).toBe('Gerald');
  });
});

describe('engine limits on rulings', () => {
  it('refuses categories the GM may not use', () => {
    const table = new Table({ gm: 'beta' });
    const a1 = table.declare('host', 'hero-1', 'improvise', ['guard'])!;
    table.rejected(
      resolveWithoutRoll(table, a1, [
        { category: 'rename-entity', entityId: 'guard', name: 'Gerald' },
      ]),
      'out-of-bounds',
    );
  });

  it('limits attitude changes by rules leniency', () => {
    const table = new Table();
    table.ok(
      table.player('host', {
        type: 'ChangeCampaignSettings',
        payload: { overrides: { rulesLeniency: 'strict' } },
      }),
    );
    const a1 = table.declare('host', 'hero-1', 'intimidate', ['guard'])!;
    // indifferent → hostile is one step: allowed. friendly → hostile would be two.
    table.ok(
      resolveWithoutRoll(table, a1, [
        { category: 'npc-attitude', npcId: 'guard', attitude: 'hostile' },
      ]),
    );
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    const a2 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.rejected(
      resolveWithoutRoll(table, a2, [
        { category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' },
      ]),
      'out-of-bounds',
    );
  });

  it('refuses intents whose engine preconditions fail', () => {
    const table = new Table();
    table.rejected(
      table.player('host', {
        type: 'DeclareIntent',
        payload: {
          actorId: 'hero-1',
          intentType: 'interact',
          targetIds: ['gate'],
          text: 'I rattle the gate.',
        },
      }),
      'precondition-failed',
    );
    table.rejected(
      table.player('host', {
        type: 'DeclareIntent',
        payload: { actorId: 'hero-2', intentType: 'search', targetIds: [], text: 'Not mine.' },
      }),
      'not-authorized',
    );
  });
});

describe('checks', () => {
  it('path B: outcomes committed per result apply in the same batch as the roll', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1, { interpretation: 'committed' }));
    const rolled = table.ok(
      table.roll('host', a1, { method: 'manual', dice: [{ sides: 20, value: 12 }] }),
    );
    expect(table.eventTypes(rolled)).toEqual([
      'CheckRolled',
      'NpcAttitudeChanged',
      'AdjudicationEnded',
    ]);
    expect(table.record(a1)).toMatchObject({
      status: 'resolved',
      terminal: { reason: 'committed-outcome' },
    });
    expect(table.state.attention?.phase).toBe('presenting');
  });

  it('an inspired character rolls with advantage once; a committed disadvantage keeps the lowest', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'improvise', [])!;
    table.ok(
      resolveWithoutRoll(table, a1, [
        { category: 'temporary-effect', targetId: 'hero-1', effect: 'inspired' },
      ]),
    );
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    const a2 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a2));
    expect(table.record(a2).request?.terms[0]).toMatchObject({
      count: 2,
      keep: { which: 'highest' },
    });
    expect(table.state.creatures['hero-1']!.effects).toEqual([]);

    table.ok(table.roll('host', a2));
    table.ok(table.interpret(a2, []));
    table.ok(table.player('host', { type: 'SkipPresentation', payload: {} }));
    const a3 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a3, { advantage: 'disadvantage' }));
    expect(table.record(a3).request?.terms[0]).toMatchObject({
      count: 2,
      keep: { which: 'lowest' },
    });
  });

  it('shows the DC only as the campaign allows', () => {
    const table = new Table();
    const a1 = table.declare('host', 'hero-1', 'persuade', ['guard'])!;
    table.ok(table.commit(a1));
    expect(table.session.projectFor('host').adjudication?.roll?.dc).toBeUndefined();

    const open = new Table();
    open.ok(
      open.player('host', {
        type: 'ChangeCampaignSettings',
        payload: { overrides: { dcVisibility: 'always-visible' } },
      }),
    );
    const b1 = open.declare('host', 'hero-1', 'persuade', ['guard'])!;
    open.ok(open.commit(b1, { dc: 15 }));
    expect(open.session.projectFor('guest').adjudication?.roll?.dc).toBe(15);
  });

  it('refuses host settings changes while the GM is busy', () => {
    const table = new Table();
    table.declare('host', 'hero-1', 'persuade', ['guard']);
    table.rejected(
      table.player('host', {
        type: 'ChangeCampaignSettings',
        payload: { overrides: { difficulty: 'hard' } },
      }),
      'not-now',
    );
  });
});
