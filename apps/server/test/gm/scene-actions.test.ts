import { adjudicationContext, MockGmProvider, narrationContext, Playtest } from '@btb/gm';
import { describe, expect, it } from 'vitest';
import { narrationPrompt, rulingPrompt } from '../../src/gm/prompts';
import { realContent } from './fake-api';
import { tableFixture } from './table-fixture';

// Only inspect provider inputs. No ruling, generated text or provider call is needed.
function scene(built = true) {
  const rooms = tableFixture();
  const catalog = realContent();
  const creatures = new Map([...catalog.creatures, ...rooms.creatures]);
  if (built) creatures.set('hero', { ...creatures.get('test-rogue')!, id: 'hero' });
  const adventures = new Map(rooms.adventures);
  const adventure = adventures.get('test-rooms')!;
  adventures.set('test-rooms', {
    ...adventure,
    objects: adventure.objects.map((o) =>
      o.id === 'bench'
        ? { ...o, name: 'Plaque', description: 'Letters cut into stone.', use: 'read' as const }
        : o,
    ),
  });
  const t = new Playtest({
    content: { ...catalog, creatures, adventures },
    gameMasterId: 'aldric',
    adventureId: 'test-rooms',
    characterIds: ['hero-1'],
    provider: new MockGmProvider({}),
  });
  const id = t.declare('I lift the plaque.', 'interact', ['bench'], 'hero-1');
  const record = t.state.adjudications[id]!;
  const { context } = adjudicationContext(t.session.world, t.state, record, 1, 'C');
  const narration = narrationContext(
    t.session.world,
    t.state,
    { ...record, status: 'resolved' },
    [],
  );
  return { context, narration };
}

function sceneTurn(json: string) {
  return JSON.parse(json) as {
    scene: { objects: { id: string; looksLike?: string; description?: string }[] };
    scenery?: string;
    improvisation?: string;
  };
}

describe('Aldric scene inputs', () => {
  it('keeps the engine state but omits false affordances in rulings, combined replies and descriptions', () => {
    const { context, narration } = scene();
    const observation = narrationPrompt({
      ...narration,
      intent: { ...narration.intent, type: 'improvise', text: 'Describe the plaque.' },
    });
    expect(observation.instructions).toContain('visible scene');
    for (const prompt of [
      rulingPrompt('adjudication', context),
      rulingPrompt('interpretation', context),
      rulingPrompt('interpret-and-narrate', context),
      narrationPrompt(narration),
      observation,
    ]) {
      const turn = sceneTurn(prompt.turn);
      const plaque = turn.scene.objects.find((o) => o.id === 'bench')!;
      expect(plaque).toMatchObject({ fixed: true, use: 'read' });
      expect(plaque).not.toHaveProperty('state');
      expect(plaque.looksLike ?? plaque.description).toBe('Letters cut into stone.');
      expect(turn.scene.objects).toContainEqual(
        expect.objectContaining({ id: 'oak-door', state: 'open' }),
      );
      expect(turn.scenery).toContain('confirmed effects');
      expect(turn.scenery).toContain('observable obstacle');
      expect(turn).not.toHaveProperty('sceneActions');
    }
    expect(context.scene.objects.find((o) => o.id === 'bench')?.state).toBe('closed');
  });

  it('keeps working controls and passages distinct from inert features', () => {
    const { context } = scene();
    const { use: _use, fixed, ...feature } = context.scene.objects.find((o) => o.id === 'bench')!;
    const objects = [
      { ...feature, fixed: fixed!, mechanism: { name: 'wheel', opensTo: 'open' as const } },
      { ...feature, fixed: fixed!, use: 'passage' as const },
      feature,
    ];
    const turn = rulingPrompt('adjudication', { ...context, scene: { ...context.scene, objects } });
    expect(sceneTurn(turn.turn).scene.objects).toEqual(objects);
    expect(sceneTurn(turn.turn)).not.toHaveProperty('scenery');
  });

  it('allows unrelated ordinary attempts while reserving costs, real obstacles and committed checks', () => {
    const { context } = scene();
    const attempt = {
      ...context,
      intent: { type: 'improvise' as const, text: 'I kick up dust with my boot.', targetIds: [] },
    };
    const turn = sceneTurn(rulingPrompt('adjudication', attempt).turn);
    expect(turn.improvisation).toContain('independently of the current objective');
    expect(turn.improvisation).toContain('without a model or inventory entry');
    expect(turn.improvisation).toContain('tracked costs');
    expect(turn.improvisation).toContain('meaningful uncertainty');
    expect(rulingPrompt('interpretation', attempt).turn).not.toContain('"improvisation"');
  });

  it('keeps legacy prompt shapes for an actor without a build', () => {
    const { context, narration } = scene(false);
    expect(context).not.toHaveProperty('sceneActions');
    expect(narration).not.toHaveProperty('sceneActions');
    expect(rulingPrompt('adjudication', context).turn).not.toContain('"improvisation"');
    expect(narrationPrompt(narration).turn).not.toContain('"scenery"');
  });
});
