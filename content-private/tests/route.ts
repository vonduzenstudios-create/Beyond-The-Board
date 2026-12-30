import { cite, rule, type Steps } from './table';

/**
 * Shared legs of the Ratcatcher walkthroughs, on the two maps (engine cells [col, row]).
 * Each leg asserts nothing itself; the walkthroughs check state at the points that matter.
 *
 * The stairs, the gap and the passages are one square wide. Since engine PR 52 an escorted NPC is
 * the party's ally on the board (SRD 5.2.1 p. 14): it passes a hero who stops in a narrow way and
 * the hero passes it, though neither ends a move on the other (tests/rulings.test.ts). The legs
 * still step to the far end of each narrow way and on into the room it opens on, since a hero can
 * only move onto floor the party has seen; a crossing ends a move at the other landing.
 */

/** Read the notice, take the job: Hilda goes with the solo hero (owner decision D4). */
export async function takeTheJob(s: Steps) {
  await s.act('I examine the job notice on the board.', 'search', ['job-board']);
  await s.act(
    'I tell Mabel I will bring Edmund home.',
    'talk',
    ['mabel'],
    cite('accept-the-job', 'converse'),
  );
}

/** From the common room down the hatch to the foot of the cellar stairs. */
export async function downTheHatch(s: Steps) {
  s.walk([10, 23]);
  await s.act('I open the hatch.', 'interact', ['cellar-hatch']);
  s.walk([10, 21], [11, 19]);
}

/** Draw the rats off with food and read Edmund's trail. */
export async function throughTheCellar(s: Steps) {
  await s.act(
    'I drop a bit of food among the casks for the rats.',
    'interact',
    [],
    cite('lure-the-rats'),
  );
  s.walk([12, 17]);
  await s.act('I look closely at the white streak and the heel marks.', 'search', []);
}

/** Through the gap, across the receiving hall and the east door to the workshop. */
export async function toTheWorkshop(s: Steps) {
  s.walk([13, 17], [15, 17], [17, 16], [21, 17]);
  await s.act('I open the east door.', 'interact', ['receiving-hall-east-door']);
  s.walk([25, 17], [27, 16]);
}

/** Find the warning line, muffle the bells, open the north door and reach the strongroom door. */
export async function pastTheAlarm(s: Steps) {
  await s.act(
    'I look at the floor ahead for the bells I heard.',
    'search',
    [],
    rule('search', [{ category: 'discovery', secretId: 'warning-line-found' }]),
  );
  s.walk([30, 15]);
  await s.act(
    'I pack the bells with cloth.',
    'interact',
    ['warning-line'],
    cite('muffle-the-bells', 'operate'),
  );
  await s.act('I open the north door.', 'interact', ['workshop-north-door']);
  s.walk([30, 12]);
  await s.act('I open the strongroom door.', 'interact', ['strongroom-door']);
  s.walk([31, 10]);
}

/** Back from the strongroom to the common room by the way in. */
export function homeTheWayIn(s: Steps) {
  s.walk([29, 16], [17, 16], [11, 18], [10, 21], [9, 24]);
}

/** From the cask cellar through the gap into the receiving hall. */
export function intoTheHall(s: Steps) {
  s.walk([13, 17], [15, 17], [17, 16]);
}

/** From the receiving hall up the north passage into the counting room. */
export async function upToTheCountingRoom(s: Steps) {
  s.walk([19, 14]);
  await s.act('I open the north door.', 'interact', ['receiving-hall-north-door']);
  s.walk([19, 11]);
  await s.act('I open the counting room door.', 'interact', ['counting-room-door']);
  s.walk([19, 8]);
}

/** Solve the brass hens: the panel in the north wall opens on the treasurer's passage. */
export async function solveTheHens(s: Steps) {
  await s.act('I examine the brass hens and the inscription on the plinth.', 'search', [
    'brass-hens',
  ]);
  await s.act(
    'I press the middle hen, then the left, then the right.',
    'interact',
    ['brass-hens'],
    cite('press-hens-in-order', 'operate'),
  );
}

/** Along the treasurer's passage to the back of the strongroom panel, then in. */
export async function throughThePanelToTheStrongroom(s: Steps) {
  s.walk([19, 3], [30, 2], [30, 4]);
  await s.act('I examine the thumb bar on the back of the panel.', 'search', []);
  await s.act('I press the thumb bar.', 'interact', ['strongroom-panel']);
  // Well into the room, so the companion following in does not stop in the panel's opening.
  s.walk([32, 9]);
}

/** Feed the chest from the cellar's scraps: it drops the key. Then take the key. */
export async function feedTheChestForTheKey(s: Steps) {
  s.walk([33, 7]);
  await s.act(
    'I toss the chest a strip of dried fish.',
    'interact',
    ['strongroom-chest'],
    cite('feed-the-chest'),
  );
  await s.act(
    'I pick up the brass key it dropped.',
    'interact',
    ['strongroom-chest'],
    cite('take-the-dropped-key', 'acquire'),
  );
}

/** Find the loose board and the little box under it (from beside it). */
export async function findTheBox(s: Steps) {
  await s.act('I examine the loose board that squeaks underfoot.', 'search', []);
}

/** Out of the strongroom with Edmund by the treasurer's passage, the culvert and the yard. */
export function outByTheCulvert(s: Steps) {
  s.walk([30, 4], [4, 19], [4, 21], [4, 22], [7, 29], [7, 26]);
}

/** In the workshop, by the northwest bench: take the pry bar. */
export async function takeThePryBar(s: Steps) {
  await s.act(
    'I take the pry bar from the bench.',
    'interact',
    ['workshop-pry-bar'],
    rule('acquire', [
      {
        category: 'custody',
        item: { kind: 'object', objectId: 'workshop-pry-bar' },
        to: 'hero',
      },
    ]),
  );
}

/** From the workshop back through the hall and up into the counting room. */
export async function workshopToCountingRoom(s: Steps) {
  s.walk([17, 16]);
  await upToTheCountingRoom(s);
}

/** Find the counting room panel by its seam, without the hens. */
export async function findTheCountingRoomPanel(s: Steps) {
  s.walk([19, 6]);
  await s.act('I examine the north baseboard where the air moves.', 'search', []);
}

/** From the strongroom, out the ordinary way with Edmund, to the common room. */
export function homeFromTheStrongroom(s: Steps) {
  s.walk([29, 16], [17, 16], [11, 18], [10, 21], [9, 24]);
}
