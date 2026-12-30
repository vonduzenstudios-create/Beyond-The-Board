import { adjudicationContext, DEFAULT_CONTEXT_OPTIONS } from '@btb/gm';
import { availableInteractions, createSaveFile, playerIssuer, restoreSession } from '@btb/session';
import { describe, expect } from 'vitest';
import { available, every } from './every';
import {
  downTheHatch,
  findTheBox,
  findTheCountingRoomPanel,
  homeFromTheStrongroom,
  intoTheHall,
  outByTheCulvert,
  pastTheAlarm,
  solveTheHens,
  takeThePryBar,
  takeTheJob,
  throughTheCellar,
  toTheWorkshop,
  upToTheCountingRoom,
  workshopToCountingRoom,
} from './route';
import { cite, citeCheck, close, content, rule, type Steps } from './table';

/**
 * The module's own rules where play can go more than one way (review round 1 of PR #1): the
 * workshop pry bar, Oswald's departure, contact with the chest, the letter in the box, earned pay
 * and the closing images. Same harness and the same five GMs × two context settings as the
 * walkthroughs. The engine fixes the module needed (departure, access through containers,
 * custody) are required at the end.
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
  s.walk([10, 21], [9, 24]);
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
      // The offer feeds nothing by itself, and declining it leaves the chest as it is.
      expect(s.value('chest-fed'), where).toBe('fed-once');
      await s.act('No thanks, Oswald. Leave it be.', 'talk', ['oswald']);
      expect(s.value('chest-fed'), where).toBe('fed-once');
      // Accepted, his portion is the chest's second: it draws the chest off the wall, once.
      expect(available(s, 'ask-oswald-to-distract-the-chest'), where).toBe(false);
      await s.act(
        'All right, Oswald, keep it busy.',
        'talk',
        ['oswald'],
        cite('ask-oswald-to-distract-the-fed-chest'),
      );
      expect(s.value('chest-fed'), where).toBe('fed-twice');
      expect(s.value('chest-grip'), where).toBe('none');
      expect(s.state.keys?.['floor-box'], where).toEqual(['hero']);
      expect(available(s, 'ask-oswald-to-distract-the-fed-chest'), where).toBe(false);
      expect(available(s, 'ask-oswald-to-distract-the-chest'), where).toBe(false);
    },
  );

  const FED_TWICE_DEALS = [
    ['plan', 'offer-oswald-a-plan-chest-fed'],
    ['bluff', 'bluff-oswald-chest-fed'],
    ['assurance', 'assure-oswald-chest-fed'],
  ] as const;

  for (const [deal, interactionId] of FED_TWICE_DEALS) {
    every(
      `fed twice before a ${deal}: no distraction on offer, the chest stays off the wall, the key stays where it fell`,
      async (s, where) => {
        await intoTheStrongroomLeavingTheLineArmed(s);
        s.walk([33, 7]);
        await s.act(
          'I toss the chest a strip of dried fish.',
          'interact',
          ['strongroom-chest'],
          cite('feed-the-chest'),
        );
        await s.act(
          'And another strip.',
          'interact',
          ['strongroom-chest'],
          cite('feed-the-chest-again'),
        );
        expect(s.value('chest-fed'), where).toBe('fed-twice');
        expect(s.value('chest-key'), where).toBe('dropped');
        expect(s.state.keys?.['floor-box'], where).toEqual(['strongroom-chest']);
        expect(available(s, 'offer-oswald-a-plan'), where).toBe(false);
        expect(available(s, 'offer-oswald-a-plan-chest-exposed'), where).toBe(false);
        expect(available(s, interactionId), where).toBe(true);
        const text = 'Oswald, a fair deal: Edmund mortars the gap, we keep quiet, you let him go.';
        if (deal === 'plan') {
          await s.act(text, 'talk', ['oswald'], cite(interactionId, 'converse'));
        } else {
          const check = await s.act(text, 'talk', ['oswald'], citeCheck(interactionId));
          await s.roll(check.id, 20);
        }
        expect(s.value('oswald-terms'), where).toBe('truce');
        // The authored result keeps the chest where the second portion drew it (page 13).
        const narrated = s.gm.narrated.at(-1)?.interactionText ?? '';
        expect(narrated, where).toContain('second portion');
        expect(narrated, where).not.toContain('against the wall');
        // No offer is made, so none can be taken, and nobody moves the key.
        const told = [
          ...(s.state.knowledge['party']?.told ?? []),
          ...(s.state.knowledge['character:hero']?.told ?? []),
        ].map((entry) => entry.topic);
        expect(told, where).not.toContain('distracting the chest');
        expect(told, where).not.toContain('the chest');
        expect(available(s, 'ask-oswald-to-distract-the-fed-chest'), where).toBe(false);
        expect(available(s, 'ask-oswald-to-distract-the-chest'), where).toBe(false);
        expect(s.value('chest-fed'), where).toBe('fed-twice');
        expect(s.value('chest-key'), where).toBe('dropped');
        expect(s.state.keys?.['floor-box'], where).toEqual(['strongroom-chest']);
      },
    );
  }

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
        ['floor-box'],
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
        ['floor-box'],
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
});

/** Scraps agreed, in by the yard and the culvert, a feasible deal, out the same way: no seal. */
async function rescueByTheYardWithATruce(s: Steps) {
  await takeTheJob(s);
  await s.act(
    'Mabel, would you leave kitchen scraps at the culvert, if it gets Edmund out?',
    'talk',
    ['mabel'],
    cite('agree-scraps-for-oswald', 'converse'),
  );
  await s.act('I open the front door.', 'interact', ['front-door']);
  s.walk([7, 29], [11, 28], [5, 22]);
  await s.act('I examine the paw prints by the drain.', 'search', ['yard-drain']);
  await s.act('I press the slab by its pivoting edge.', 'interact', ['yard-slab']);
  s.walk([4, 20], [4, 3], [30, 2], [30, 4]);
  await s.act('I examine the thumb bar on the back of the panel.', 'search', []);
  await s.act('I press the thumb bar.', 'interact', ['strongroom-panel']);
  s.walk([28, 6]);
  await s.act(
    'Oswald: scraps at the culvert for seven nights, the thefts stop, and you let him go now.',
    'talk',
    ['oswald'],
    cite('offer-oswald-a-plan', 'converse'),
  );
  await s.act('Edmund, come with me. We are going home.', 'talk', ['edmund']);
  outByTheCulvert(s);
  await s.act('Mabel, here he is.', 'talk', ['mabel'], cite('collect-rescue-fee', 'converse'));
}

describe('Earned pay and closing images', () => {
  every(
    'an honored recall stops the thefts with the gap still open; without proof no 5 gp, and leaving shows no morning',
    async (s, where) => {
      await rescueByTheYardWithATruce(s);
      expect(s.value('cellar-seal'), where).toBe('open');
      expect(s.value('cellar-rats'), where).toBe('recalled');
      expect(s.value('oswald-terms'), where).toBe('truce');
      expect(s.value('rescue-fee'), where).toBe('paid');
      expect(s.value('recall-witnessed'), where).toBe('no');
      expect(s.state.objectivesCompleted, where).toContain('stop-the-thefts');
      expect(available(s, 'collect-pest-fee'), where).toBe(false);
      await s.act('Goodnight, Mabel. We are off home.', 'talk', ['mabel'], close('leaving'));
      expect(s.value('pest-fee'), where).toBe('unpaid');
      expect(s.state.endingId, where).toBe('safe-and-settled');
    },
  );

  every(
    'the same recall, shown to Mabel, earns the 5 gp once, also across a reload',
    async (s, where) => {
      await rescueByTheYardWithATruce(s);
      await s.act(
        'Mabel, come and see: he can call them off.',
        'talk',
        ['mabel'],
        cite('see-the-recall-demonstrated', 'converse'),
      );
      expect(s.value('recall-witnessed'), where).toBe('yes');
      expect(available(s, 'see-the-recall-demonstrated'), where).toBe(false);
      await s.act(
        'You saw it. The thefts have stopped.',
        'talk',
        ['mabel'],
        cite('collect-pest-fee', 'converse'),
      );
      expect(s.value('pest-fee'), where).toBe('paid');
      const back = restored(s);
      expect(back.getState().adventureState, where).toEqual(s.state.adventureState);
      for (const id of ['collect-pest-fee', 'collect-rescue-fee', 'see-the-recall-demonstrated']) {
        expect(available(s, id), `${where}: ${id}`).toBe(false);
      }
      await s.act("We'll stay the night, Mabel.", 'talk', ['mabel'], close('staying'));
      expect(s.state.endingId, where).toBe('a-truce');
    },
  );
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

/**
 * The engine fixes this module needed (review rounds 1 and 2; engine findings 3 to 5), now required:
 * a fled NPC is gone from the board, the views and the GM's context, also after a reload, and only
 * an authored interaction sends him away (owner, 2026-12-16); a search
 * finds nothing in a shut box (no knowledge, slip or objective); the reader reads a carried letter
 * anywhere. Each test asserts its setup like any other test.
 */
describe('Engine fixes: departure, access through containers, custody', () => {
  every('a fled NPC leaves the board for good, also after a reload', async (s, where) => {
    await intoTheStrongroomLeavingTheLineArmed(s);
    const threat = await s.act(
      'I tell Oswald to get out while he can.',
      'talk',
      ['oswald'],
      citeCheck('intimidate-oswald'),
    );
    await s.roll(threat.id, 20);
    expect(s.value('oswald-whereabouts'), where).toBe('fled');
    expect(s.state.objects['strongroom-panel']!.state, where).toBe('open');
    expect(s.state.creatures['oswald'], where).toBeUndefined();
    expect(s.state.departed?.['oswald'], where).toBeDefined();
    const shown = (view: ReturnType<Steps['t']['session']['projectFor']>) =>
      view.creatures.map((creature) => creature.entityId);
    expect(shown(s.t.session.projectFor('player')), where).not.toContain('oswald');
    // Nothing more is offered on him, and the GM's next context does not have him.
    expect(available(s, 'offer-oswald-a-plan'), where).toBe(false);
    const asked = s.gm.ruled.length;
    const look = await s.act(
      'I look around the strongroom.',
      'search',
      [],
      rule('search', [{ category: 'narrative-event', text: 'Dust and quiet.', subjectIds: [] }]),
    );
    const context = s.gm.ruled[asked]!;
    expect(
      context.scene.creatures.map((creature) => creature.id),
      where,
    ).not.toContain('oswald');
    expect(JSON.stringify(context.scene), where).not.toContain('"oswald"');
    const back = restored(s);
    expect(back.getState().creatures['oswald'], where).toBeUndefined();
    expect(back.getState().departed?.['oswald'], where).toEqual(s.state.departed?.['oswald']);
    expect(shown(back.projectFor('player')), where).not.toContain('oswald');
    expect(back.projectFor('player'), where).toEqual(s.t.session.projectFor('player'));
    // After the reload: no interaction targets him, he cannot be addressed, and the GM's context
    // (rebuilt from the restored state at this table's richness) does not have him.
    expect(
      availableInteractions(back.world, back.getState(), 'hero', ['oswald'])
        .filter((interaction) => 'npc' in interaction.on && interaction.on.npc === 'oswald')
        .map((interaction) => interaction.id),
      where,
    ).toEqual([]);
    expect(
      back.submit(
        playerIssuer('player'),
        {
          type: 'DeclareIntent',
          id: 'talk-after-reload',
          payload: { actorId: 'hero', intentType: 'talk', targetIds: ['oswald'], text: 'Wait!' },
        },
        Date.now(),
      ),
      where,
    ).toMatchObject({ outcome: 'rejected', rejection: { code: 'unknown-target' } });
    const record = back.getState().adjudications[String(look.id)]!;
    const richness = where.split('/')[1] as 'full' | 'lean';
    const { context: again } = adjudicationContext(back.world, back.getState(), record, 1, 'A', {
      ...DEFAULT_CONTEXT_OPTIONS,
      richness,
    });
    expect(
      again.scene.creatures.map((creature) => creature.id),
      where,
    ).not.toContain('oswald');
    expect(JSON.stringify(again.scene), where).not.toContain('"oswald"');
  });

  every(
    'the GM cannot send Oswald away on its own, only through the authored threat',
    async (s, where) => {
      await intoTheStrongroomLeavingTheLineArmed(s);
      const asked = s.gm.ruled.length;
      await s.act(
        'Go on, get out of here.',
        'talk',
        ['oswald'],
        rule('other', [{ category: 'set-state', id: 'oswald-whereabouts', value: 'fled' }]),
      );
      // The ruling reached the GM and was refused: departure stays an authored consequence.
      expect(s.gm.ruled.length, where).toBeGreaterThan(asked);
      expect(s.unused, where).toBe(0);
      expect(s.value('oswald-whereabouts'), where).toBe('home');
      expect(s.state.creatures['oswald'], where).toBeDefined();
      expect(s.state.departed?.['oswald'], where).toBeUndefined();
    },
  );

  for (const box of ['locked', 'unlocked but shut'] as const) {
    every(`a GM search ruling finds nothing while the box is ${box}`, async (s, where) => {
      await takeTheJob(s);
      await downTheHatch(s);
      await throughTheCellar(s);
      intoTheHall(s);
      await upToTheCountingRoom(s);
      await findTheBox(s);
      const shut = box === 'locked' ? 'locked' : 'closed';
      if (box === 'unlocked but shut') {
        const pick = await s.act(
          'I pick the lock on the box.',
          'interact',
          ['floor-box'],
          citeCheck('pick-the-box'),
        );
        await s.roll(pick.id, 20);
      }
      expect(s.state.objects['floor-box']!.state, where).toBe(shut);
      const asked = s.gm.ruled.length;
      await s.act(
        'I search the counting room.',
        'search',
        [],
        rule('search', [{ category: 'discovery', secretId: 'iven-letter-read' }]),
      );
      // The scripted search reached the GM, which was not told the letter could be found here.
      expect(s.gm.ruled.length, where).toBeGreaterThan(asked);
      expect(s.unused, where).toBe(0);
      expect(
        s.gm.ruled[asked]!.scene.secrets.map((secret) => secret.id),
        where,
      ).not.toContain('iven-letter-read');
      expect(s.state.objects['floor-box']!.state, where).toBe(shut);
      expect(s.knows('iven-letter-read'), where).toBe(false);
      expect(
        s.t.session.projectFor('player').handouts.map((handout) => handout.id),
        where,
      ).not.toContain('unsent-letter');
      expect(s.state.objectivesCompleted, where).not.toContain('guild-betrayal');
    });
  }

  every('the reader reads a letter carried out of the counting room', async (s, where) => {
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
    expect(s.state.objects['floor-box']!.state, where).toBe('open');
    await s.act(
      'I take the folded letter.',
      'interact',
      ['iven-letter'],
      rule('acquire', [
        { category: 'custody', item: { kind: 'object', objectId: 'iven-letter' }, to: 'hero' },
      ]),
    );
    expect(s.state.objects['iven-letter']!.carriedBy, where).toBe('hero');
    expect(s.knows('iven-letter-read'), where).toBe(false);
    s.walk([19, 11], [17, 16]);
    expect(s.regionOf('hero'), where).toBe('receiving-hall');
    await s.act(
      'I read the letter.',
      'interact',
      ['iven-letter'],
      cite('read-iven-letter', 'search'),
    );
    expect(s.state.knowledge['character:hero']?.discoveredSecrets, where).toContain(
      'iven-letter-read',
    );
    expect(s.state.knowledge['party']?.discoveredSecrets ?? [], where).not.toContain(
      'iven-letter-read',
    );
    expect(
      s.t.session.projectFor('player').handouts.map((handout) => handout.id),
      where,
    ).toContain('unsent-letter');
    expect(s.state.objectivesCompleted, where).toContain('guild-betrayal');
    const back = restored(s);
    expect(back.getState().knowledge, where).toEqual(s.state.knowledge);
    expect(back.getState().objects['iven-letter']!.carriedBy, where).toBe('hero');
  });
});

/**
 * The badge (page 7, slip 1) and the ledger's last page (page 8, slip 3) are clues on portable
 * objects (`foundOn`, review of 22f6317): taking one reveals nothing; whoever carries it can examine
 * it anywhere and gets the slip, kept across a reload; while somebody else carries it, nobody can
 * read it from the room it came from. Each clue stays its own revelation.
 */
describe('Clues on portable objects travel with their carrier', () => {
  const take = (objectId: string) =>
    rule('acquire', [{ category: 'custody', item: { kind: 'object', objectId }, to: 'hero' }]);
  const handouts = (s: Steps) =>
    s.t.session.projectFor('player').handouts.map((handout) => handout.id);

  every('the badge, taken unseen in the hall, is read in the counting room', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    s.walk([21, 18]);
    await s.act('I pocket the bent badge.', 'interact', ['guild-badge'], take('guild-badge'));
    expect(s.state.objects['guild-badge']!.carriedBy, where).toBe('hero');
    expect(s.knows('guild-badge-face'), where).toBe(false);
    expect(handouts(s), where).not.toContain('worn-brass-badge');
    await upToTheCountingRoom(s);
    expect(s.regionOf('hero'), where).toBe('counting-room');
    await s.act('I examine the bent badge.', 'search', ['guild-badge']);
    expect(s.knows('guild-badge-face'), where).toBe(true);
    expect(s.knows('ledger-last-page'), where).toBe(false);
    expect(handouts(s), where).toContain('worn-brass-badge');
    expect(handouts(s), where).not.toContain('last-payday');
    const back = restored(s);
    expect(back.getState().knowledge, where).toEqual(s.state.knowledge);
    expect(back.getState().objects['guild-badge']!.carriedBy, where).toBe('hero');
    expect(
      back.projectFor('player').handouts.map((handout) => handout.id),
      where,
    ).toContain('worn-brass-badge');
  });

  every('the ledger, taken unread in the counting room, is read in the hall', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    await upToTheCountingRoom(s);
    s.walk([17, 7]);
    await s.act(
      'I tuck the old ledger under my arm.',
      'interact',
      ['guild-ledger'],
      take('guild-ledger'),
    );
    expect(s.state.objects['guild-ledger']!.carriedBy, where).toBe('hero');
    expect(s.knows('ledger-last-page'), where).toBe(false);
    expect(handouts(s), where).not.toContain('last-payday');
    s.walk([19, 11], [17, 16]);
    expect(s.regionOf('hero'), where).toBe('receiving-hall');
    await s.act("I study the signatures on the ledger's last page.", 'search', ['guild-ledger']);
    expect(s.knows('ledger-last-page'), where).toBe(true);
    expect(s.knows('guild-badge-face'), where).toBe(false);
    expect(handouts(s), where).toContain('last-payday');
    expect(handouts(s), where).not.toContain('worn-brass-badge');
    const back = restored(s);
    expect(back.getState().knowledge, where).toEqual(s.state.knowledge);
    expect(back.getState().objects['guild-ledger']!.carriedBy, where).toBe('hero');
    expect(
      back.projectFor('player').handouts.map((handout) => handout.id),
      where,
    ).toContain('last-payday');
  });

  every('while Hilda holds the badge, nobody reads it at the table', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    s.walk([21, 18]);
    await s.act('I pick up the bent badge.', 'interact', ['guild-badge'], take('guild-badge'));
    await s.act(
      'Hilda, hold this for me.',
      'talk',
      ['hilda'],
      rule('give', [
        { category: 'custody', item: { kind: 'object', objectId: 'guild-badge' }, to: 'hilda' },
      ]),
    );
    expect(s.state.objects['guild-badge']!.carriedBy, where).toBe('hilda');
    expect(s.regionOf('hero'), where).toBe('receiving-hall');
    const asked = s.gm.ruled.length;
    // The GM rules a discovery, which is refused; asked again, it finds nothing.
    s.gm.next(rule('search', [{ category: 'discovery', secretId: 'guild-badge-face' }]));
    s.gm.next(rule('search', []));
    await s.act('I examine the table and the brass counters.', 'search', []);
    // Both rulings reached the GM, which was not told the badge could be read here.
    expect(s.gm.ruled.length, where).toBeGreaterThan(asked + 1);
    expect(s.unused, where).toBe(0);
    const told = s.gm.ruled[asked]!.scene.secrets.find(
      (secret) => secret.id === 'guild-badge-face',
    );
    expect(told?.searchableHere ?? false, where).toBe(false);
    expect(s.knows('guild-badge-face'), where).toBe(false);
    expect(handouts(s), where).not.toContain('worn-brass-badge');
    // Handed back, it is read where they stand.
    await s.act(
      'Hilda, give it back, please.',
      'talk',
      ['hilda'],
      rule('give', [
        { category: 'custody', item: { kind: 'object', objectId: 'guild-badge' }, to: 'hero' },
      ]),
    );
    expect(s.state.objects['guild-badge']!.carriedBy, where).toBe('hero');
    await s.act('I examine the bent badge.', 'search', ['guild-badge']);
    expect(s.knows('guild-badge-face'), where).toBe(true);
    expect(handouts(s), where).toContain('worn-brass-badge');
  });
});

describe('Engine fixes (PR 52): narrow ways and mechanisms', () => {
  const cell = (s: Steps, id: string) => {
    const at = s.state.creatures[id]!.position;
    return [Math.floor(at.x / 600), Math.floor(at.z / 600)];
  };
  const refused = (s: Steps, col: number, row: number) => {
    const moved = s.t.move(col, row);
    return 'rejection' in moved ? moved.rejection.code : moved.outcome;
  };

  every('Hilda, escorted, passes the hero in the gap and the hero passes her', async (s, where) => {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    // The hero stops in the first square of the one-square gap: Hilda follows on past.
    s.walk([14, 17]);
    expect(cell(s, 'hilda'), where).toEqual([15, 17]);
    // Nobody ends a move on her (SRD 5.2.1 p. 14), but the hero walks through her.
    expect(refused(s, 15, 17), where).toBe('occupied');
    s.walk([17, 16]);
    expect(s.regionOf('hilda'), where).toBe('receiving-hall');
    // Back the other way: into the gap, then through her again to the cellar.
    s.walk([15, 17]);
    expect(cell(s, 'hilda'), where).toEqual([14, 17]);
    expect(refused(s, 14, 17), where).toBe('occupied');
    s.walk([12, 17]);
    expect(s.regionOf('hilda'), where).toBe('cask-cellar');
    expect(s.state.creatures['hilda']!.escortedBy, where).toBe('hero');
  });

  /** At the back of the strongroom panel, by the treasurer's passage. */
  async function behindTheStrongroomPanel(s: Steps) {
    await takeTheJob(s);
    await downTheHatch(s);
    await throughTheCellar(s);
    intoTheHall(s);
    await upToTheCountingRoom(s);
    await solveTheHens(s);
    s.walk([19, 3], [30, 2], [30, 4]);
    await s.act('I examine the thumb bar on the back of the panel.', 'search', []);
  }

  every(
    "the panel is worked only by a plain action on it; anything else is the GM's",
    async (s, where) => {
      await behindTheStrongroomPanel(s);
      for (const text of [
        "I don't press the thumb bar.",
        "I press the thumb bar on Edmund's signal.",
        'I press my ear to the panel.',
      ]) {
        // A GM that changes nothing: the shortcut would have used this ruling up front.
        const ruled = await s.act(text, 'interact', ['strongroom-panel'], rule('operate', []));
        expect(s.unused, `${where}: ${text}`).toBe(0);
        expect(ruled.adjudication?.status, `${where}: ${text}`).toBe('resolved');
        expect(s.state.objects['strongroom-panel']!.state, `${where}: ${text}`).toBe('closed');
      }
      // "I press it", aimed at the panel, works its thumb bar with no GM call.
      await s.act('I press it.', 'interact', ['strongroom-panel'], rule('operate', []));
      expect(s.unused, where).toBe(1);
      expect(s.state.objects['strongroom-panel']!.state, where).toBe('open');
    },
  );
});
