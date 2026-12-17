import type { GmPersona } from '../context';
import { fill, pick, voiceFor, type Voice } from './voices';

/**
 * Combat narration hooks for the mock GM (the slice, issue #95, part S5). The encounter itself is
 * the session's (S4): it rolls initiative, validates attacks and applies damage. Once a beat is
 * committed, the presentation layer may ask for one line of colour in the selected GM's voice.
 * Every number in a beat is an engine fact and is said plainly; the line adds tone, never a
 * consequence. Provenance: implementation (presentation only).
 */
export type CombatBeat =
  | {
      readonly kind: 'start';
      /** Combatants in initiative order, by the name the table knows. */
      readonly order: readonly string[];
    }
  | { readonly kind: 'turn'; readonly name: string; readonly isParty: boolean }
  | {
      readonly kind: 'attack';
      readonly attacker: string;
      readonly target: string;
      /** The weapon or attack's name, if it has one ("shortsword", "bite"). */
      readonly attack?: string;
      readonly hit: boolean;
      readonly critical?: boolean;
      /** Damage dealt on a hit, after any reduction. */
      readonly damage?: number;
      readonly damageType?: string;
      /** The target dropped to 0 Hit Points. */
      readonly downed?: boolean;
    }
  | { readonly kind: 'retreat'; readonly name: string }
  | {
      readonly kind: 'end';
      /** As the session's EncounterEnded says it; `stopped` when the GM or host ended it. */
      readonly outcome: 'victory' | 'defeat' | 'foes-fled' | 'stopped';
    };

type CombatBank = Record<
  'start' | 'partyTurn' | 'enemyTurn' | 'hit' | 'critical' | 'miss' | 'downed' | 'retreat',
  readonly string[]
> &
  Record<'victory' | 'defeat' | 'foesFled' | 'stopped', readonly string[]>;

const BANKS: Readonly<Record<string, CombatBank>> = {
  magnus: {
    start: ['Steel rings out! Roll for initiative, heroes. The order of battle: {order}.'],
    partyTurn: ['{name}, the moment is yours!'],
    enemyTurn: ['{name} surges forward!'],
    hit: ['{attacker} strikes {target} true with the {attack}: {damage}!'],
    critical: ['A blow for the ballads! {attacker} lands a critical hit on {target}: {damage}!'],
    miss: ['{attacker} swings at {target}, and the {attack} finds only air!'],
    downed: ['{target} falls!'],
    retreat: ['{name} breaks and scrambles for the shadows!'],
    victory: ['The last foe falls, and the battle is yours! Catch your breath, champions.'],
    defeat: ['Darkness takes the field... for now. Every legend has its low verse.'],
    foesFled: ['They flee! The field is yours.'],
    stopped: ['Hold, all! The fight pauses here; the tale will pick it up anon.'],
  },
  seraphina: {
    start: ['Everything moves at once. Initiative decides it: {order}.'],
    partyTurn: ['{name}, it is your turn. Breathe, and choose.'],
    enemyTurn: ['{name} moves.'],
    hit: ['{attacker}’s {attack} finds {target}: {damage}.'],
    critical: ['{attacker} sees the opening and takes it. A critical hit on {target}: {damage}.'],
    miss: ['{target} twists aside from {attacker}’s {attack}.'],
    downed: ['{target} goes down and does not rise.'],
    retreat: ['{name} turns and flees.'],
    victory: ['It is over. The room is quiet again, and you are still standing.'],
    defeat: ['The world tilts and goes dark.'],
    foesFled: ['The last of them are gone. Only your heartbeat remains.'],
    stopped: ['Let us pause the fight here and take a breath.'],
  },
  aldric: {
    start: ['Combat begins. Initiative order: {order}.'],
    partyTurn: ['{name}’s turn. You have your movement and one action.'],
    enemyTurn: ['{name}’s turn.'],
    hit: ['{attacker} hits {target} with the {attack}: {damage}.'],
    critical: ['Critical hit. {attacker} hits {target} with the {attack}: {damage}.'],
    miss: ['{attacker} attacks {target} with the {attack} and misses.'],
    downed: ['{target} is at 0 Hit Points.'],
    retreat: ['{name} withdraws.'],
    victory: ['Combat ends. No hostile creatures remain.'],
    defeat: ['Combat ends. The party is down.'],
    foesFled: ['Combat ends. The remaining enemies have fled.'],
    stopped: ['Combat is stopped. Initiative is cleared.'],
  },
  grimble: {
    start: ['Fight! Fight! Everyone roll! In order of who jumped highest: {order}.'],
    partyTurn: ['{name}, you’re up! Do something I’ll tell stories about.'],
    enemyTurn: ['Uh oh, {name}’s turn.'],
    hit: ['Thwack! {attacker} bops {target} with the {attack}: {damage}.'],
    critical: ['CRITICAL! {attacker} absolutely wallops {target}: {damage}!'],
    miss: ['{attacker} swings, {target} ducks, and the {attack} hits a very surprised bit of air.'],
    downed: ['{target} is out cold! Somebody draw a little x over their eyes.'],
    retreat: ['{name} decides this was all a terrible idea and runs!'],
    victory: ['You win! Nobody tell the rats’ mothers.'],
    defeat: ['Oof. Everybody take a nap. A long one.'],
    foesFled: ['And they’re off! Cowards. Adorable cowards.'],
    stopped: ['Time out! Everybody freeze. Yes, you too.'],
  },
  morvane: {
    start: ['Blood will decide this. Initiative: {order}.'],
    partyTurn: ['{name}. Choose carefully.'],
    enemyTurn: ['{name} comes for you.'],
    hit: ['The {attack} bites into {target}: {damage}.'],
    critical: ['{attacker} finds the soft place. Critical: {damage} to {target}.'],
    miss: ['{attacker} misses. It will not miss forever.'],
    downed: ['{target} falls.'],
    retreat: ['{name} slips away into the dark. It will remember you.'],
    victory: ['It is done. Count your wounds.'],
    defeat: ['You fall. The dark closes over.'],
    foesFled: ['They run. Not far.'],
    stopped: ['Enough. The fight ends here, for now.'],
  },
};

/** The bundled GM's lines, or those of the bundled voice a custom profile borrows. */
function bankFor(gm: GmPersona): CombatBank {
  const own = BANKS[gm.id];
  if (own) return own;
  const voice: Voice = voiceFor(gm);
  const borrowed = Object.entries(BANKS).find(([id]) => {
    const persona = { ...gm, id };
    return voiceFor(persona) === voice;
  });
  return borrowed?.[1] ?? BANKS['seraphina']!;
}

function damageText(beat: Extract<CombatBeat, { kind: 'attack' }>): string {
  if (beat.damage === undefined) return 'a hit';
  return `${beat.damage} ${beat.damageType ? `${beat.damageType} ` : ''}damage`;
}

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')}, then ${names.at(-1)}`;
}

/**
 * One line for a committed combat beat, in the GM's voice. `seed` keeps a replay identical: pass
 * something unique to the beat, such as the event sequence number.
 */
export function mockCombatLine(gm: GmPersona, beat: CombatBeat, seed: string | number): string {
  const bank = bankFor(gm);
  const say = (lines: readonly string[], values: Record<string, string>): string =>
    fill(pick(lines, `${gm.id}:combat:${seed}`), values);
  switch (beat.kind) {
    case 'start':
      return say(bank.start, { order: listed(beat.order) });
    case 'turn':
      return say(beat.isParty ? bank.partyTurn : bank.enemyTurn, { name: beat.name });
    case 'attack': {
      const values = {
        attacker: beat.attacker,
        target: beat.target,
        attack: beat.attack ?? 'attack',
        damage: damageText(beat),
      };
      if (!beat.hit) return say(bank.miss, values);
      const line = say(beat.critical ? bank.critical : bank.hit, values);
      return beat.downed ? `${line} ${say(bank.downed, values)}` : line;
    }
    case 'retreat':
      return say(bank.retreat, { name: beat.name });
    case 'end':
      return say(
        beat.outcome === 'victory'
          ? bank.victory
          : beat.outcome === 'defeat'
            ? bank.defeat
            : beat.outcome === 'foes-fled'
              ? bank.foesFled
              : bank.stopped,
        {},
      );
  }
}
