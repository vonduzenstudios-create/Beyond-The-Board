import { createSaveFile, restoreSession } from '@btb/session';
import { describe, expect, it } from 'vitest';
import { available, every } from './every';
import {
  downTheHatch,
  findTheBox,
  findTheCountingRoomPanel,
  homeFromTheStrongroom,
  intoTheHall,
  outByTheCulvert,
  pastTheAlarm,
  takeThePryBar,
  takeTheJob,
  throughTheCellar,
  toTheWorkshop,
  upToTheCountingRoom,
  workshopToCountingRoom,
} from './route';
import { cite, citeCheck, close, content, rule, Steps, table } from './table';

/**
 * The module's own rules where play can go more than one way (review round 1 of PR #1): the
 * workshop pry bar, Oswald's departure, contact with the chest, the letter in the box, earned pay
 * and the closing images. Same harness and the same five GMs × two context settings as the
 * walkthroughs. Engine limitations at the pinned commit are reproduced with `it.fails`: each
 * asserts what the module needs and fails on the pin, so CI stays green until the engine changes,
 * then turns red to say the reproduction can become an ordinary test.
 */

/** In the strongroom from the ordinary way in, past a found but still armed warning line. */
async function intoTheStrongroomLeavingTheLineArmed(s: Steps) {
  await takeTheJob(s);
  await downTheHatch(s);
  await throughTheCellar(s);
  await toTheWorkshop(s);
  await s.act(
    'I look at the floor ahead for the bells I heard.',
    'search',
    [],
    rule('search', [{ category: 'discovery', secretId: 'warning-line-found' }]),
  );
  s.walk([30, 15]);
  await s.act('I open the north door.', 'interact', ['workshop-north-door']);
  // Stepping over the located cord (page 9): no ring.
  s.walk([30, 12]);
  await s.act('I open the strongroom door.', 'interact', ['strongroom-door']);
  s.walk([31, 10]);
}

/** Truce, Edmund mortars the gap on the way out, and everyone is back in the common room. */
async function rescueWithATruce(s: Steps) {
  await takeTheJob(s);
  await downTheHatch(s);
  await throughTheCellar(s);
  await toTheWorkshop(s);
  await pastTheAlarm(s);
  await s.act(
    'I tell Oswald: Edmund mortars the gap, nobody hears where you live, and you call off the rats and let him go.',
    'talk',
    ['oswald'],
    cite('offer-oswald-a-plan', 'converse'),
  );
  await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
  s.walk([29, 16], [17, 16], [12, 17]);
  await s.act(
    'Edmund, would you mortar that gap?',
    'talk',
    ['edmund'],
    cite('mortar-the-gap', 'operate'),
  );
  s.walk([9, 24]);
}

const OPEN_THE_BOX = rule('operate', [
  { category: 'environment', objectId: 'floor-box', state: 'open' },
]);

function restored(s: Steps) {
  const back = restoreSession(JSON.parse(JSON.stringify(createSaveFile(s.t.session))), content());
  if (!back.ok) throw new Error(back.problems.join('\n'));
  return back.session;
}

describe('The workshop pry bar', () => {
  every(
    'forces nothing without the bar; with it, a jammed box gives and the first noise warns Oswald',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      await upToTheCountingRoom(s);
      await findTheBox(s);
      // No bar: neither authored forcing is on offer (a dagger or other tool is the GM's own
      // ruling, never these outcomes).
      expect(available(s, 'pry-the-box'), where).toBe(false);
      expect(s.value('oswald-alert'), where).toBe('unwarned');
      // Jam the pick route.
      const pick = await s.act(
        'I pick the lock on the box.',
        'interact',
        ['floor-box'],
        citeCheck('pick-the-box'),
      );
      await s.roll(pick.id, 1);
      expect(s.value('box-lock'), where).toBe('jammed');

      // Fetch the bar from the workshop and come back.
      s.walk([19, 11], [17, 16], [21, 17]);
      await s.act('I open the east door.', 'interact', ['receiving-hall-east-door']);
      s.walk([25, 17], [27, 16]);
      await takeThePryBar(s);
      expect(s.state.objects['workshop-pry-bar']!.carriedBy, where).toBe('hero');
      await workshopToCountingRoom(s);
      s.walk([20, 8]);
      expect(available(s, 'pry-the-box'), where).toBe(true);
      await s.act(
        'I lever the jammed box open with the pry bar.',
        'interact',
        ['floor-box'],
        cite('pry-the-box', 'force'),
      );
      expect(s.state.objects['floor-box']!.state, where).toBe('broken');
      expect(s.value('oswald-alert'), where).toBe('alerted');

      // The panel still yields to the bar once Oswald is already warned.
      await findTheCountingRoomPanel(s);
      expect(s.knows('counting-panel-found'), where).toBe(true);
      expect(available(s, 'pry-the-panel'), where).toBe(true);
      await s.act(
        'I break the panel open with the pry bar.',
        'interact',
        ['counting-room-panel'],
        cite('pry-the-panel', 'force'),
      );
      expect(s.state.objects['counting-room-panel']!.state, where).toBe('broken');
    },
  );

  every(
    'works in the other order and after the alarm: panel first, then the box',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      await toTheWorkshop(s);
      await takeThePryBar(s);
      // Ring the alarm: cut the armed line while Oswald is home.
      await s.act(
        'I look at the floor ahead for the bells I heard.',
        'search',
        [],
        rule('search', [{ category: 'discovery', secretId: 'warning-line-found' }]),
      );
      s.walk([30, 15]);
      await s.act('I cut the cord.', 'interact', ['warning-line'], cite('cut-the-line', 'force'));
      expect(s.value('oswald-alert'), where).toBe('alerted');

      await workshopToCountingRoom(s);
      await findTheCountingRoomPanel(s);
      await s.act(
        'I break the panel open with the pry bar.',
        'interact',
        ['counting-room-panel'],
        cite('pry-the-panel', 'force'),
      );
      expect(s.state.objects['counting-room-panel']!.state, where).toBe('broken');
      s.walk([20, 8]);
      await findTheBox(s);
      await s.act(
        'I lever the box open with the pry bar.',
        'interact',
        ['floor-box'],
        cite('pry-the-box', 'force'),
      );
      expect(s.state.objects['floor-box']!.state, where).toBe('broken');
    },
  );
});

describe("Oswald's departure", () => {
  every(
    'driven off, he leaves by the north panel in sight: found, open, shut later, no answer to the bells',
    async (s, where) => {
      await intoTheStrongroomLeavingTheLineArmed(s);
      expect(s.value('warning-line'), where).toBe('armed');
      const threat = await s.act(
        'I tell Oswald to get out while he can.',
        'talk',
        ['oswald'],
        citeCheck('intimidate-oswald'),
      );
      await s.roll(threat.id, 20);
      expect(s.value('oswald-whereabouts'), where).toBe('fled');
      expect(s.knows('strongroom-panel-found'), where).toBe(true);
      expect(s.state.objects['strongroom-panel']!.state, where).toBe('open');
      const panel = s.t.session
        .projectFor('player')
        .objects.find((object) => object.id === 'strongroom-panel');
      expect(panel?.state, where).toBe('open');

      // Gone means gone: no bargaining with him.
      for (const id of ['offer-oswald-a-plan', 'bluff-oswald', 'assure-oswald']) {
        expect(available(s, id), `${where}: ${id}`).toBe(false);
      }
      await s.act('I cut Edmund loose.', 'interact', ['edmund'], cite('untie-edmund'));
      await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);

      // On the way back the armed line rings once and nobody answers. (Cut from a step back, so
      // the two following do not stop in the one-square doorway: README, engine findings.)
      s.walk([30, 12], [31, 16]);
      expect(available(s, 'cut-the-line'), where).toBe(false);
      const cut = await s.act(
        'I cut the cord.',
        'interact',
        ['warning-line'],
        cite('cut-the-line-nobody-home', 'force'),
      );
      expect(s.value('bells'), where).toBe('rung');
      expect(cut.narration ?? '', where).not.toMatch(/expecting anyone/);

      // A later deliberate shutting stands, and the reload keeps all of it.
      s.walk([30, 12], [31, 6]);
      await s.act(
        'I swing the panel shut behind us.',
        'interact',
        ['strongroom-panel'],
        rule('operate', [
          { category: 'environment', objectId: 'strongroom-panel', state: 'closed' },
        ]),
      );
      expect(s.state.objects['strongroom-panel']!.state, where).toBe('closed');
      const back = restored(s).getState();
      expect(back.adventureState, where).toEqual(s.state.adventureState);
      expect(back.objects['strongroom-panel']!.state, where).toBe('closed');
      expect(restored(s).projectFor('player'), where).toEqual(s.t.session.projectFor('player'));

      homeFromTheStrongroom(s);
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      await s.act('That settles it. Goodnight, Mabel.', 'talk', ['mabel'], close('leaving'));
      expect(s.state.endingId, where).toBe('oswald-gone-panel-shut');
    },
  );

  it.fails(
    'PIN LIMITATION: a fled NPC leaves the board (no consequence removes or moves an NPC)',
    async () => {
      const { t, gm } = table('aldric');
      const s = new Steps(t, gm);
      await intoTheStrongroomLeavingTheLineArmed(s);
      const threat = await s.act(
        'I tell Oswald to get out while he can.',
        'talk',
        ['oswald'],
        citeCheck('intimidate-oswald'),
      );
      await s.roll(threat.id, 20);
      expect(s.value('oswald-whereabouts')).toBe('fled');
      expect(s.regionOf('oswald')).not.toBe('strongroom');
    },
  );
});

describe('Contact with the chest', () => {
  every(
    'grab, then feed: feeding releases the grip without a roll and drops the one key; taking it is the player’s',
    async (s, where) => {
      await intoTheStrongroomLeavingTheLineArmed(s);
      s.walk([33, 7]);
      await s.act(
        'I grab the brass key sticking out of the chest.',
        'interact',
        ['strongroom-chest'],
        cite('grab-at-the-chest', 'force'),
      );
      expect(s.value('chest-grip'), where).toBe('holding');
      expect(s.knows('chest-breathes'), where).toBe(true);
      await s.act(
        'I toss it a strip of dried fish with my free hand.',
        'interact',
        ['strongroom-chest'],
        cite('feed-the-chest'),
      );
      expect(s.value('chest-grip'), where).toBe('none');
      expect(s.value('chest-key'), where).toBe('dropped');
      expect(s.state.keys?.['floor-box'], where).toEqual(['strongroom-chest']);
      await s.act(
        'I pick up the brass key it dropped.',
        'interact',
        ['strongroom-chest'],
        cite('take-the-dropped-key', 'acquire'),
      );
      expect(s.state.keys?.['floor-box'], where).toEqual(['hero']);
      expect(available(s, 'take-the-dropped-key'), where).toBe(false);

      // A deal now that the chest is exposed: Oswald offers a distraction, not the warning.
      expect(available(s, 'offer-oswald-a-plan'), where).toBe(false);
      await s.act(
        'Oswald, a fair deal: Edmund mortars the gap, we keep quiet, you let him go.',
        'talk',
        ['oswald'],
        cite('offer-oswald-a-plan-chest-exposed', 'converse'),
      );
      expect(s.value('oswald-terms'), where).toBe('truce');
      const told = [
        ...(s.state.knowledge['party']?.told ?? []),
        ...(s.state.knowledge['character:hero']?.told ?? []),
      ].map((entry) => entry.topic);
      expect(told, where).toContain('distracting the chest');
      expect(told, where).not.toContain('the chest');
      // The offer feeds nothing by itself.
      expect(s.value('chest-fed'), where).toBe('fed-once');
    },
  );

  every(
    'deal first: the warning, then a distraction only when asked; the key is not taken for the player',
    async (s, where) => {
      await intoTheStrongroomLeavingTheLineArmed(s);
      await s.act(
        'Oswald, a fair deal: Edmund mortars the gap, we keep quiet, you let him go.',
        'talk',
        ['oswald'],
        cite('offer-oswald-a-plan', 'converse'),
      );
      expect(s.knows('chest-breathes'), where).toBe(true);
      expect(s.value('chest-fed'), where).toBe('hungry');
      expect(s.value('chest-key'), where).toBe('in-lips');
      await s.act(
        'Oswald, could you keep the chest busy with some supper?',
        'talk',
        ['oswald'],
        cite('ask-oswald-to-distract-the-chest'),
      );
      expect(s.value('chest-fed'), where).toBe('fed-once');
      expect(s.value('chest-key'), where).toBe('dropped');
      expect(s.state.keys?.['floor-box'], where).toEqual(['strongroom-chest']);
      expect(available(s, 'ask-oswald-to-distract-the-chest'), where).toBe(false);
    },
  );
});

describe('The letter in the box', () => {
  every(
    'is read only once the box is open, by the reader, and the slip and record survive a reload',
    async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      await upToTheCountingRoom(s);
      await findTheBox(s);
      // Locked: the authored read is refused.
      await s.act(
        'I read the letter in the box.',
        'interact',
        ['iven-letter'],
        cite('read-iven-letter', 'search'),
      );
      expect(s.knows('iven-letter-read'), where).toBe(false);
      const pick = await s.act(
        'I pick the lock on the box.',
        'interact',
        ['floor-box'],
        citeCheck('pick-the-box'),
      );
      await s.roll(pick.id, 20);
      expect(s.state.objects['floor-box']!.state, where).toBe('closed');
      // Unlocked but shut: still refused.
      await s.act(
        'I read the letter in the box.',
        'interact',
        ['iven-letter'],
        cite('read-iven-letter', 'search'),
      );
      expect(s.knows('iven-letter-read'), where).toBe(false);
      expect(
        s.t.session.projectFor('player').handouts.map((handout) => handout.id),
        where,
      ).not.toContain('unsent-letter');
      expect(s.state.objectivesCompleted, where).not.toContain('guild-betrayal');

      await s.act('I lift the lid.', 'interact', ['floor-box'], OPEN_THE_BOX);
      expect(s.state.objects['floor-box']!.state, where).toBe('open');
      await s.act(
        'I read the letter in the box.',
        'interact',
        ['iven-letter'],
        cite('read-iven-letter', 'search'),
      );
      expect(s.state.knowledge['character:hero']?.discoveredSecrets, where).toContain(
        'iven-letter-read',
      );
      expect(s.state.knowledge['party']?.discoveredSecrets, where).not.toContain(
        'iven-letter-read',
      );
      expect(
        s.t.session.projectFor('player').handouts.map((handout) => handout.id),
        where,
      ).toContain('unsent-letter');
      expect(s.state.objectivesCompleted, where).toContain('guild-betrayal');
      const back = restored(s);
      expect(back.getState().knowledge, where).toEqual(s.state.knowledge);
      expect(back.projectFor('player').handouts, where).toEqual(
        s.t.session.projectFor('player').handouts,
      );
    },
  );

  it.fails(
    'PIN LIMITATION: a GM search cannot find the letter while the box is still locked',
    async () => {
      const { t, gm } = table('aldric');
      const s = new Steps(t, gm);
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      await upToTheCountingRoom(s);
      await s.act(
        'I search the counting room.',
        'search',
        [],
        rule('search', [{ category: 'discovery', secretId: 'iven-letter-read' }]),
      );
      expect(s.state.objects['floor-box']!.state).toBe('locked');
      // The module needs this; at the pin a lore secret is found from its region alone.
      expect(s.knows('iven-letter-read')).toBe(false);
    },
  );

  it.fails(
    'PIN LIMITATION: a letter carried out of the counting room can still be read',
    async () => {
      const { t, gm } = table('aldric');
      const s = new Steps(t, gm);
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
      await s.roll(pick.id, 20);
      await s.act('I lift the lid.', 'interact', ['floor-box'], OPEN_THE_BOX);
      await s.act(
        'I take the folded letter.',
        'interact',
        ['iven-letter'],
        rule('acquire', [
          { category: 'custody', item: { kind: 'object', objectId: 'iven-letter' }, to: 'hero' },
        ]),
      );
      expect(s.state.objects['iven-letter']!.carriedBy).toBe('hero');
      s.walk([19, 11], [17, 16]);
      // At the pin this is refused twice over: the intent's reach is measured from the letter's
      // authored place in the box, not from the hero carrying it, and the lore can only be found
      // from the counting room.
      let refused: unknown;
      await s
        .act('I read the letter.', 'interact', ['iven-letter'], cite('read-iven-letter', 'search'))
        .catch((error: unknown) => (refused = error));
      expect(refused).toBeUndefined();
      expect(s.knows('iven-letter-read')).toBe(true);
    },
  );
});

describe('Earned pay and closing images', () => {
  every(
    'pays for a rescue done without taking the job, and recruits nobody after the fact',
    async (s, where) => {
      await s.act('I open the front door.', 'interact', ['front-door']);
      s.walk([7, 29], [11, 28], [5, 22]);
      await s.act('I examine the paw prints by the drain.', 'search', ['yard-drain']);
      await s.act('I press the slab by its pivoting edge.', 'interact', ['yard-slab']);
      s.walk([4, 20], [4, 3], [30, 2], [30, 4]);
      await s.act('I examine the thumb bar on the back of the panel.', 'search', []);
      await s.act('I press the thumb bar.', 'interact', ['strongroom-panel']);
      s.walk([28, 6]);
      await s.act('I cut Edmund loose.', 'interact', ['edmund'], cite('untie-edmund'));
      await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
      outByTheCulvert(s);
      expect(s.regionOf('edmund'), where).toBe('common-room');
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      expect(s.value('rescue-fee'), where).toBe('paid');
      expect(s.value('job'), where).toBe('open');
      expect(s.state.creatures['hilda']!.escortedBy, where).toBeUndefined();
    },
  );

  every(
    'closing before the pest fee is collected still shows the thefts stopped',
    async (s, where) => {
      await rescueWithATruce(s);
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      await s.act('That settles it. Goodnight, Mabel.', 'talk', ['mabel'], close('leaving'));
      expect(s.value('pest-fee'), where).toBe('unpaid');
      expect(s.state.endingId, where).toBe('safe-and-settled');
    },
  );

  every(
    'a truce with scraps: the morning image only if the party stays; each fee once across a reload',
    async (s, where) => {
      await rescueWithATruce(s);
      await s.act(
        'Mabel, would you leave kitchen scraps at the culvert for him?',
        'talk',
        ['mabel'],
        cite('agree-scraps-for-oswald', 'converse'),
      );
      expect(s.value('scraps-deal'), where).toBe('agreed');
      await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
      await s.act(
        'The gap is mortared and the rats are called off.',
        'talk',
        ['mabel'],
        cite('collect-pest-fee', 'converse'),
      );
      const back = restored(s);
      expect(back.getState().adventureState, where).toEqual(s.state.adventureState);
      for (const id of ['collect-rescue-fee', 'collect-pest-fee']) {
        expect(available(s, id), `${where}: ${id}`).toBe(false);
      }
      await s.act("We'll stay the night, Mabel.", 'talk', ['mabel'], close('staying'));
      expect(s.state.endingId, where).toBe('a-truce');
    },
  );

  every('the same truce, leaving that night, closes on the settled image', async (s, where) => {
    await rescueWithATruce(s);
    await s.act(
      'Mabel, would you leave kitchen scraps at the culvert for him?',
      'talk',
      ['mabel'],
      cite('agree-scraps-for-oswald', 'converse'),
    );
    await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
    await s.act('Goodnight, Mabel. We are off home.', 'talk', ['mabel'], close('leaving'));
    expect(s.state.endingId, where).toBe('safe-and-settled');
  });
});
