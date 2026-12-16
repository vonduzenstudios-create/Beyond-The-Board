import { conditionHolds, createSaveFile, restoreSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import {
  downTheHatch,
  feedTheChestForTheKey,
  findTheBox,
  intoTheHall,
  outByTheCulvert,
  pastTheAlarm,
  solveTheHens,
  takeTheJob,
  throughTheCellar,
  throughThePanelToTheStrongroom,
  toTheWorkshop,
  upToTheCountingRoom,
} from './route';
import {
  cite,
  citeCheck,
  content,
  gameMasterIds,
  rule,
  Steps,
  table,
  type Richness,
} from './table';

/**
 * The Ratcatcher's paper walkthroughs (Start-Here packet, checked against manuscript v1.1) as
 * offline tests: the mock GM, with the GM's choice scripted where a model would pick an authored
 * interaction or make a ruling. Each runs under every GM profile and under both context richness
 * settings (owner decision D2), and the mechanics must come out identical across all ten runs.
 * Walkthroughs 4 (Oswald killed) and 6 (split group, alarm while another watches) need combat
 * and the clock, which are outside the R8 text trial (owner decision D4): see README.
 */
const RICHNESS: Richness[] = ['full', 'lean'];

/** What must not differ between GMs or context richness: every mechanical outcome. */
function mechanics(s: Steps) {
  const { adventureState, objectivesCompleted, endingId, interactionsSucceeded, objects, keys } =
    s.state;
  return {
    adventureState,
    objectivesCompleted,
    endingId,
    interactionsSucceeded,
    objects: Object.fromEntries(
      Object.entries(objects).map(([id, o]) => [id, [o.state, o.carriedBy]]),
    ),
    keys,
  };
}

function every(name: string, body: (s: Steps, where: string) => Promise<void>) {
  it(name, async () => {
    let first: { where: string; mechanics: unknown } | undefined;
    for (const gameMasterId of gameMasterIds()) {
      for (const richness of RICHNESS) {
        const { t, gm } = table(gameMasterId, richness);
        const s = new Steps(t, gm);
        const where = `${gameMasterId}/${richness}`;
        await body(s, where);
        const now = mechanics(s);
        if (first) expect(now, `${where} differs from ${first.where}`).toEqual(first.mechanics);
        else first = { where, mechanics: now };
      }
    }
  });
}

/** Whether an authored interaction's requirement holds now (so citing it would be accepted). */
function available(s: Steps, interactionId: string): boolean {
  const interaction = s.world.adventure.interactions.find((entry) => entry.id === interactionId);
  if (!interaction) throw new Error(`No interaction ${interactionId}`);
  return (
    interaction.requires === undefined || conditionHolds(s.world, s.state, interaction.requires)
  );
}

describe('The Ratcatcher walkthroughs', () => {
  every(
    '1. solo direct: Hilda joins, bait the rats, follow the arrow, step past the alarm, bargain, exit with Edmund, paid once',
    async (s, where) => {
      await takeTheJob(s);
      expect(s.value('job'), where).toBe('accepted');
      expect(s.knows('job-notice'), where).toBe(true);
      expect(s.state.creatures['hilda']!.escortedBy, where).toBe('hero');

      await downTheHatch(s);
      expect(s.regionOf('hero'), where).toBe('cask-cellar');
      expect(s.regionOf('hilda'), where).toBe('cask-cellar');
      await throughTheCellar(s);
      expect(s.value('cellar-rats'), where).toBe('lured');
      expect(s.knows('edmunds-trail'), where).toBe(true);

      await toTheWorkshop(s);
      await pastTheAlarm(s);
      expect(s.value('warning-line'), where).toBe('silenced');
      expect(s.value('bells'), where).toBe('quiet');
      expect(s.value('oswald-alert'), where).toBe('unwarned');
      expect(s.regionOf('hero'), where).toBe('strongroom');

      // Offer privacy and repair: a feasible plan needs no roll. Oswald warns of the chest.
      await s.act(
        'I tell Oswald: Edmund mortars the gap, nobody hears where you live, and you call off the rats and let him go.',
        'talk',
        ['oswald'],
        cite('offer-oswald-a-plan', 'converse'),
      );
      expect(s.value('oswald-terms'), where).toBe('truce');
      expect(s.value('cellar-rats'), where).toBe('recalled');
      expect(s.value('edmund-bonds'), where).toBe('untied');
      expect(s.knows('chest-breathes'), where).toBe(true);

      await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
      expect(s.state.creatures['edmund']!.escortedBy, where).toBe('hero');

      // Edmund mortars the gap on the way out, with Mabel's supplies.
      s.walk([29, 16], [17, 16], [12, 17]);
      expect(s.regionOf('edmund'), where).toBe('cask-cellar');
      await s.act(
        'Edmund, would you mortar that gap?',
        'talk',
        ['edmund'],
        cite('mortar-the-gap', 'operate'),
      );
      expect(s.value('cellar-seal'), where).toBe('mortared');
      s.walk([9, 24]);
      expect(s.regionOf('edmund'), where).toBe('common-room');
      expect(s.state.objectivesCompleted, where).toContain('rescue-edmund');
      expect(s.state.objectivesCompleted, where).toContain('stop-the-thefts');

      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      expect(s.value('rescue-fee'), where).toBe('paid');
      await s.act(
        'The gap is mortared and the rats are called off.',
        'talk',
        ['mabel'],
        cite('collect-pest-fee', 'converse'),
      );
      expect(s.value('pest-fee'), where).toBe('paid');
      // Nothing is paid twice: neither payment can be claimed again.
      expect(available(s, 'collect-rescue-fee'), where).toBe(false);
      expect(available(s, 'collect-pest-fee'), where).toBe(false);

      await s.act(
        'That settles it. Goodnight, Mabel.',
        'talk',
        ['mabel'],
        rule('converse', [{ category: 'set-state', id: 'job-closed', value: 'yes' }]),
      );
      expect(s.state.endingId, where).toBe('safe-and-settled');
    },
  );

  every(
    '2. optional loop: badge, hens, the key fed out of the chest opens the box; the rest of the hoard stays put',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      s.walk([21, 18]);
      await s.act('I examine the bent badge among the counters.', 'search', ['guild-badge']);
      expect(s.knows('guild-badge-face'), where).toBe(true);
      await upToTheCountingRoom(s);
      expect(s.regionOf('hero'), where).toBe('counting-room');

      await solveTheHens(s);
      expect(s.knows('hen-plinth'), where).toBe(true);
      expect(s.value('hens'), where).toBe('released');
      expect(s.knows('counting-panel-found'), where).toBe(true);
      expect(s.state.objects['counting-room-panel']!.state, where).toBe('open');

      await throughThePanelToTheStrongroom(s);
      expect(s.knows('strongroom-panel-found'), where).toBe(true);
      expect(s.regionOf('hero'), where).toBe('strongroom');

      await feedTheChestForTheKey(s);
      expect(s.value('chest-key'), where).toBe('dropped');
      expect(s.knows('chest-breathes'), where).toBe(true);
      expect(s.state.keys?.['floor-box'], where).toContain('hero');
      expect(s.state.keys?.['floor-box'], where).not.toContain('strongroom-chest');
      // Only the key has dropped: the rest of the hoard stays swallowed until the chest is released.
      expect(s.value('chest-hoard'), where).toBe('swallowed');
      expect(available(s, 'gather-the-hoard'), where).toBe(false);

      // Back through the open panel to the counting room and the box.
      s.walk([30, 4], [19, 4], [20, 8]);
      expect(s.regionOf('hero'), where).toBe('counting-room');
      await findTheBox(s);
      expect(s.knows('loose-board'), where).toBe(true);
      await s.act('I unlock the box with the brass key.', 'interact', ['floor-box']);
      expect(s.state.objects['floor-box']!.state, where).toBe('closed');
      await s.act('I open the box.', 'interact', ['floor-box']);
      expect(s.state.objects['floor-box']!.state, where).toBe('open');
      await s.act(
        'I read the letter in the box.',
        'interact',
        ['iven-letter'],
        cite('read-iven-letter', 'search'),
      );
      expect(s.knows('iven-letter-read'), where).toBe(true);
      expect(s.state.objectivesCompleted, where).toContain('guild-betrayal');
    },
  );

  every(
    '3. outside first: the yard prints and the culvert lead in; only the rescue fee is due; the cellar keeps its rats',
    async (s, where) => {
      await takeTheJob(s);
      await s.act('I open the front door.', 'interact', ['front-door']);
      s.walk([7, 29], [11, 28], [5, 22]);
      expect(s.regionOf('hero'), where).toBe('rear-yard');
      await s.act('I examine the paw prints by the drain.', 'search', ['yard-drain']);
      expect(s.knows('yard-slab-found'), where).toBe(true);
      await s.act('I press the slab by its pivoting edge.', 'interact', ['yard-slab']);
      expect(s.state.objects['yard-slab']!.state, where).toBe('open');

      s.walk([4, 20], [4, 3], [30, 2], [30, 4]);
      await s.act('I examine the thumb bar on the back of the panel.', 'search', []);
      expect(s.knows('strongroom-panel-found'), where).toBe(true);
      await s.act('I press the thumb bar.', 'interact', ['strongroom-panel']);
      s.walk([28, 6]);
      expect(s.regionOf('hero'), where).toBe('strongroom');

      // No deal this time: Oswald, frightened, lets the hero cut Edmund loose.
      await s.act('I cut Edmund loose.', 'interact', ['edmund'], cite('untie-edmund'));
      expect(s.value('edmund-bonds'), where).toBe('untied');
      await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
      expect(s.state.creatures['edmund']!.escortedBy, where).toBe('hero');

      outByTheCulvert(s);
      expect(s.regionOf('edmund'), where).toBe('common-room');
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      expect(s.value('rescue-fee'), where).toBe('paid');
      // The unvisited cellar still has all its rats: no pest fee, no badge, no papers.
      expect(s.value('cellar-rats'), where).toBe('raiding');
      expect(available(s, 'collect-pest-fee'), where).toBe(false);
      expect(s.knows('guild-badge-face'), where).toBe(false);
      expect(s.knows('iven-letter-read'), where).toBe(false);
      await s.act(
        'That settles it. Goodnight, Mabel.',
        'talk',
        ['mabel'],
        rule('converse', [{ category: 'set-state', id: 'job-closed', value: 'yes' }]),
      );
      expect(s.state.endingId, where).toBe('saved-still-infested');
    },
  );

  every('5. failed lock: a jammed pick does not disable the brass key', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    await upToTheCountingRoom(s);
    await findTheBox(s);
    const pick = await s.act(
      'I pick the lock on the box.',
      'interact',
      ['floor-box'],
      citeCheck('pick-the-box'),
    );
    await s.roll(pick.id, 1);
    expect(s.value('box-lock'), where).toBe('jammed');
    expect(s.state.objects['floor-box']!.state, where).toBe('locked');
    // A second try with the jammed pick is no longer on offer.
    expect(available(s, 'pick-the-box'), where).toBe(false);

    await solveTheHens(s);
    await throughThePanelToTheStrongroom(s);
    await feedTheChestForTheKey(s);
    s.walk([30, 4], [19, 4], [20, 8]);
    await s.act('I unlock the box with the brass key.', 'interact', ['floor-box']);
    expect(s.state.objects['floor-box']!.state, where).not.toBe('locked');
    expect(s.value('oswald-alert'), where).toBe('unwarned');
  });

  every('5b. forcing the box makes noise that warns Oswald', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    await upToTheCountingRoom(s);
    await findTheBox(s);
    await s.act(
      'I lever the box open with my dagger.',
      'interact',
      ['floor-box'],
      cite('pry-the-box', 'force'),
    );
    expect(s.state.objects['floor-box']!.state, where).toBe('broken');
    expect(s.value('oswald-alert'), where).toBe('alerted');
  });

  every(
    '7. save and return: a cut cord, an open panel and a taken key survive; nothing repeats',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      await upToTheCountingRoom(s);
      await solveTheHens(s);
      await throughThePanelToTheStrongroom(s);
      await feedTheChestForTheKey(s);
      // Out through the strongroom door to the workshop, then cut the cord: unsecured, it rings once.
      s.walk([30, 11]);
      await s.act('I open the strongroom door.', 'interact', ['strongroom-door']);
      s.walk([30, 13]);
      await s.act('I open the door at the end of the passage.', 'interact', [
        'workshop-north-door',
      ]);
      s.walk([31, 16]);
      await s.act(
        'I look at the floor by the door for anything strung across it.',
        'search',
        [],
        rule('search', [{ category: 'discovery', secretId: 'warning-line-found' }]),
      );
      await s.act('I cut the cord.', 'interact', ['warning-line'], cite('cut-the-line', 'force'));
      expect(s.value('warning-line'), where).toBe('cut');
      expect(s.value('bells'), where).toBe('rung');

      const before = s.t.session.projectFor('player');
      const saved = createSaveFile(s.t.session);
      const restored = restoreSession(JSON.parse(JSON.stringify(saved)), content());
      if (!restored.ok) throw new Error(restored.problems.join('\n'));
      const back = restored.session.getState();
      expect(back.adventureState, where).toEqual(s.state.adventureState);
      expect(back.objects['counting-room-panel']!.state, where).toBe('open');
      expect(back.objects['strongroom-panel']!.state, where).toBe('open');
      expect(back.keys?.['floor-box'], where).toContain('hero');
      expect(restored.session.projectFor('player'), where).toEqual(before);
      // Nothing replays after the return: no second ring, no reset panel or hens, no respawned key.
      const after = { world: restored.session.world, state: back };
      const can = (id: string) => {
        const interaction = after.world.adventure.interactions.find((entry) => entry.id === id)!;
        return (
          interaction.requires === undefined ||
          conditionHolds(after.world, after.state, interaction.requires)
        );
      };
      for (const id of [
        'cut-the-line',
        'muffle-the-bells',
        'press-hens-in-order',
        'feed-the-chest',
        'take-the-dropped-key',
        'accept-the-job',
      ]) {
        expect(can(id), `${where}: ${id}`).toBe(false);
      }
    },
  );

  every(
    '8. early seal: plugged with raiders inside earns nothing; sealed after they flee earns 5 gp, once',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      s.walk([12, 17]);
      await s.act(
        'I wedge a cask into the gap.',
        'interact',
        ['brick-gap'],
        cite('plug-the-gap', 'operate'),
      );
      expect(s.value('cellar-seal'), where).toBe('plugged');
      expect(s.value('cellar-rats'), where).toBe('raiding');
      expect(available(s, 'collect-pest-fee'), where).toBe(false);

      // Access is preserved: the plug comes out again.
      await s.act(
        'I pull the cask back out of the gap.',
        'interact',
        ['brick-gap'],
        cite('unplug-the-gap', 'operate'),
      );
      expect(s.value('cellar-seal'), where).toBe('open');
      expect(s.state.objects['brick-gap']!.state, where).toBe('open');
      await s.act(
        'I stamp and shout to drive the rats back through the gap.',
        'interact',
        [],
        rule('other', [{ category: 'set-state', id: 'cellar-rats', value: 'fled' }]),
      );
      expect(s.value('cellar-rats'), where).toBe('fled');
      await s.act(
        'I wedge the cask back into the gap.',
        'interact',
        ['brick-gap'],
        cite('plug-the-gap', 'operate'),
      );
      expect(s.value('cellar-seal'), where).toBe('plugged');

      s.walk([10, 21], [9, 24]);
      await s.act(
        'Mabel, the cellar is sealed and the rats are out.',
        'talk',
        ['mabel'],
        cite('collect-pest-fee', 'converse'),
      );
      expect(s.value('pest-fee'), where).toBe('paid');
      expect(s.value('rescue-fee'), where).toBe('unpaid');
      expect(available(s, 'collect-pest-fee'), where).toBe(false);
      expect(available(s, 'collect-rescue-fee'), where).toBe(false);
    },
  );

  every(
    '9a. no deal: a failed bluff leaves a counteroffer, and a fair plan still settles it without a fight',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      await toTheWorkshop(s);
      await pastTheAlarm(s);
      const bluff = await s.act(
        'I tell Oswald the watch is on its way.',
        'talk',
        ['oswald'],
        citeCheck('bluff-oswald'),
      );
      await s.roll(bluff.id, 1);
      expect(s.value('oswald-terms'), where).toBe('counteroffer');
      expect(s.value('edmund-bonds'), where).toBe('tied');
      await s.act(
        'Then here is a fair offer: Edmund mends the gap, we keep your secret, you let him go.',
        'talk',
        ['oswald'],
        cite('offer-oswald-a-plan', 'converse'),
      );
      expect(s.value('oswald-terms'), where).toBe('truce');
      expect(s.value('edmund-bonds'), where).toBe('untied');
    },
  );

  every(
    '9b. no deal: frightened off, Oswald escapes; Edmund still comes home',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      await toTheWorkshop(s);
      await pastTheAlarm(s);
      const threat = await s.act(
        'I tell Oswald to get out of my sight.',
        'talk',
        ['oswald'],
        citeCheck('intimidate-oswald'),
      );
      await s.roll(threat.id, 20);
      expect(s.value('oswald-whereabouts'), where).toBe('fled');
      await s.act('I cut Edmund loose.', 'interact', ['edmund'], cite('untie-edmund'));
      await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
      s.walk([29, 16], [17, 16], [11, 18], [9, 24]);
      expect(s.regionOf('edmund'), where).toBe('common-room');
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      await s.act(
        'That settles it. Goodnight, Mabel.',
        'talk',
        ['mabel'],
        rule('converse', [{ category: 'set-state', id: 'job-closed', value: 'yes' }]),
      );
      expect(s.state.endingId, where).toBe('oswald-gone');
    },
  );

  every(
    '10. companion: Hilda shares what she knows and cannot report what she does not',
    async (s, where) => {
      await takeTheJob(s);
      await s.act(
        'Hilda, anything about how Edmund marks his way?',
        'talk',
        ['hilda'],
        rule('converse', [{ category: 'tell', npcId: 'hilda', topic: "Edmund's chalk marks" }]),
      );
      const told = [
        ...(s.state.knowledge['party']?.told ?? []),
        ...(s.state.knowledge['character:hero']?.told ?? []),
      ];
      expect(
        told.map((entry) => entry.topic),
        where,
      ).toContain("Edmund's chalk marks");
      // She does not know where Edmund is: no ruling can make her say so.
      await s.act(
        'Hilda, where is Edmund?',
        'talk',
        ['hilda'],
        rule('converse', [{ category: 'tell', npcId: 'hilda', topic: 'where Edmund is' }]),
      );
      const all = [
        ...(s.state.knowledge['party']?.told ?? []),
        ...(s.state.knowledge['character:hero']?.told ?? []),
      ];
      expect(
        all.map((entry) => entry.topic),
        where,
      ).not.toContain('where Edmund is');
    },
  );
});
