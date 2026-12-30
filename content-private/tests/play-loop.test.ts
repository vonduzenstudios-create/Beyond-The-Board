import { describe, expect, it } from 'vitest';
import { Steps, table } from './table';

function play() {
  const { t, gm } = table('aldric');
  return new Steps(t, gm);
}

describe('Unscripted desktop actions', () => {
  it('accepts the same aisle in both directions without stepping onto the furniture', () => {
    const s = play();
    s.walk([6, 27], [6, 26], [6, 25], [6, 24], [6, 23], [6, 24], [6, 25], [6, 26], [6, 27]);
    expect(s.t.move(5, 25).outcome).toBe('rejected');
    expect(s.t.move(8, 25).outcome).toBe('rejected');
  });
  it('toggles the street door without crossing it, blocks tables and reaches the bridge and its far bank', async () => {
    const s = play();
    const start = s.state.creatures.hero!.position;
    expect(s.t.move(5, 25).outcome).toBe('rejected');
    expect(s.t.move(8, 25).outcome).toBe('rejected');
    for (const verb of ['open', 'close', 'open']) {
      await s.act('I ' + verb + ' the street door.', 'interact', ['front-door']);
      expect(s.state.objects['front-door']?.state).toBe(verb === 'open' ? 'open' : 'closed');
      expect(s.state.creatures.hero!.position).toEqual(start);
    }
    s.walk([7, 29], [5, 30]);
    const hello = await s.act('Hello!', 'talk', ['villager-moss']);
    expect(hello.narration).toMatch(/bread|loaves|notice|inn/i);
    s.walk([5, 44], [5, 48]);
  });
  it('invites a companion without a roll, hears the acceptance, and traverses both stair landings', async () => {
    const s = play();
    await s.act('I examine the job notice.', 'search', ['job-board']);
    expect(s.knows('job-notice')).toBe(true);
    await s.act('I might take the job if you pay me more.', 'talk', ['mabel']);
    expect(s.value('job')).toBe('open');
    const reply = await s.act("Mabel, I'll take the job.", 'talk', ['mabel']);
    expect(s.t.metrics.filter((m) => m.adjudicationId === reply.id)).toEqual([]);
    expect(s.value('job')).toBe('accepted');
    expect(s.state.creatures.hilda?.escortedBy).toBe('hero');
    expect(reply.narration).toMatch(/Hilda.*coming/i);
    await s.act('I open the cellar hatch.', 'interact', ['cellar-hatch']);
    s.walk([10, 22]);
    expect(s.state.creatures.hero!.position.z).toBe(18.5 * 600);
    for (const id of ['hero', 'hilda'])
      expect(s.state.creatures[id]!.locationId).toBe('copper-hen-below');
    await s.act('I close the cellar hatch.', 'interact', ['cellar-hatch']);
    expect(s.state.objects['cellar-hatch']?.state).toBe('closed');
    expect(s.t.move(10, 21).outcome).toBe('rejected');
    await s.act('I open the cellar hatch.', 'interact', ['cellar-hatch']);
    expect(s.state.objects['cellar-hatch']?.state).toBe('open');
    expect(s.state.creatures.hilda?.escortedBy).toBe('hero');
    expect(s.state.encounter).toBeNull();
    s.walk([10, 21]);
    expect(s.state.creatures.hero!.position.z).toBe(23.5 * 600);
    for (const id of ['hero', 'hilda'])
      expect(s.state.creatures[id]!.locationId).toBe('copper-hen');
    await s.act('I open the street door.', 'interact', ['front-door']);
    s.walk([7, 29], [10, 22]);
    expect(s.state.creatures.hero!.position.z).toBe(18.5 * 600);
  });
  it('answers a direct party invitation without inventing a topic', async () => {
    const s = play();
    const reply = await s.act('Hilda, will you join my party?', 'talk', ['hilda']);
    expect(s.state.creatures.hilda?.escortedBy).toBe('hero');
    expect(reply.narration).toMatch(/coming with you/i);
  });
  it('recognizes a spoken commitment and a follow-up to the companion', async () => {
    const s = play();
    await s.act('I decline the job.', 'talk', ['mabel']);
    expect(s.value('job')).toBe('refused');
    await s.act('Okay, so Ill head down to the cellar and look for him.', 'search', ['mabel']);
    expect(s.value('job')).toBe('accepted');
    const reply = await s.act('Hilda are you coming with me?', 'talk', ['hilda']);
    expect(reply.narration).toMatch(/lead on/i);
  });
  it('records a witnessed improvised fire, never for a hypothetical', async () => {
    const s = play();
    await s.act('What if I pour lamp oil on the floor and light it?', 'improvise');
    const fire = () => s.state.knowledge.party?.facts.find((f) => /oil caught fire/.test(f.text));
    expect(fire()).toBeUndefined();
    const separate = play();
    await separate.act('I pour oil on the floor and light a match.', 'improvise');
    expect(
      separate.state.knowledge.party?.facts.some((f) => /oil caught fire/.test(f.text)) ?? false,
    ).toBe(false);
    const result = await s.act(
      'I pour lamp oil on the floor and stirke a match and toss it onto the oil.',
      'improvise',
    );
    expect(result.narration).toMatch(/smoke/i);
    expect(fire()).toBeDefined();
  });
});
