import type { GmPersona } from '../context';

/**
 * Phrase banks for the mock GM, one per bundled profile, so the five GMs read differently even
 * without a model. Placeholders: {actor}, {target}, {object}, {skill}, {npc}. Original text.
 * A profile without a bank gets one derived from its traits.
 */
export interface Voice {
  readonly opener: readonly string[];
  readonly diceSuccess: readonly string[];
  readonly diceFailure: readonly string[];
  readonly success: readonly string[];
  readonly failure: readonly string[];
  readonly warmer: readonly string[];
  readonly colder: readonly string[];
  readonly discovery: readonly string[];
  readonly door: readonly string[];
  readonly nothingFound: readonly string[];
  readonly locked: readonly string[];
  readonly decline: readonly string[];
  readonly noCombat: readonly string[];
  readonly clarify: readonly string[];
  readonly closer: readonly string[];
  readonly objective: readonly string[];
  /** An NPC answering plain conversation, in this GM's telling. No dice, nothing changes. */
  readonly conversation: readonly string[];
  /** An NPC taking in a promise or remark (not a question). No dice, nothing changes. */
  readonly acknowledge: readonly string[];
  /** Opening the portal on an adventure (the slice, issue #95). Placeholder {title}: the adventure's title. */
  readonly portal: readonly string[];
  /** Handing the story to the player at the end of the introduction. Placeholder {actor}. */
  readonly handoff: readonly string[];
  /** Silly names Grimble gives; empty for GMs who do not rename things. */
  readonly nicknames: readonly string[];
}

const MAGNUS: Voice = {
  opener: [
    'Hear now how {actor} faced the moment!',
    'The crowd leans in. {actor} makes their move!',
    'And so the tale turns to {actor}...',
  ],
  diceSuccess: ['The die sings, and fortune answers!', 'A roll worthy of a ballad!'],
  diceFailure: [
    'The die tumbles... and fate frowns, for now.',
    'Even heroes stumble in the second verse.',
  ],
  success: [
    'It works, gloriously, the way the songs will tell it.',
    'Triumph! Someone fetch a lute.',
  ],
  failure: [
    'Not this time, but every legend needs a setback before the chorus.',
    'It falls short, and the story grows more interesting for it.',
  ],
  warmer: [
    '{target} breaks into a reluctant smile, as if remembering better days.',
    '{target} straightens, and something like hope crosses their face.',
  ],
  colder: ['{target} bristles. The welcome in the room cools by a full verse.'],
  discovery: ['Behold! The crypt surrenders a secret:'],
  door: ['With a groan worthy of the old sagas, the {object} gives way.'],
  nothingFound: [
    'You search with a hero’s zeal, but this corner keeps no secrets. Onward, to grander chapters!',
  ],
  locked: [
    'The {object} is locked fast. A key, nimble fingers, or a mighty shoulder might yet write the next line.',
  ],
  decline: [
    'Alas, not even a legend can do that here. Choose another path, and we will make it sing!',
  ],
  noCombat: [
    'Steel stays sheathed tonight, friend: this tale is won by wit and heart. Try words, wiles or wonder instead!',
  ],
  clarify: ['Paint me the picture! What exactly does {actor} do, and to whom?'],
  closer: ['What does our hero do next?', 'The stage is yours. What now?'],
  objective: ['The reliquary is won! Let the bells of the village ring for {actor}!'],
  conversation: [
    '{target} hears {actor} out, then answers: "Ask what you will, traveller. Whether the answer pleases you is another verse."',
  ],
  acknowledge: [
    '{target} takes in {actor}’s words with a slow nod, as if filing them away for the ballad.',
  ],
  portal: [
    'Look into the portal, friend, and watch it fill with light. Tonight’s tale is called {title}.',
  ],
  handoff: ['The stage is set, and every eye is on {actor}. What do you do?'],
  nicknames: [],
};

const SERAPHINA: Voice = {
  opener: [
    'The air in the {location} is cool and still as {actor} begins.',
    'Candle-smoke and old stone. {actor} gathers their courage.',
  ],
  diceSuccess: ['The die settles, kindly.'],
  diceFailure: ['The die settles, and the moment slips away like breath on glass.'],
  success: [
    'It goes as you hoped, and for a heartbeat the crypt feels less lonely.',
    'It works, and something in the room softens.',
  ],
  failure: [
    'It doesn’t land. You feel the silence answer instead.',
    'The moment passes unclaimed, though you learn something from its weight.',
  ],
  warmer: [
    '{target}’s shoulders ease. When they look at you now, they really look.',
    '{target} lets out a long breath, the kind people keep for years.',
  ],
  colder: ['{target} turns half away. Whatever door was open between you has closed.'],
  discovery: ['Your fingers find what the dust tried to hide:'],
  door: ['The {object} answers with a long, tired sigh of hinges.'],
  nothingFound: [
    'You take your time. Dust, cold stone, the smell of wax long burned out. Nothing here is hiding from you.',
  ],
  locked: [
    'The {object} will not move. Someone kept this shut for a reason. Who holds its key, I wonder?',
  ],
  decline: [
    'That isn’t something that can happen here. What are you hoping to find, underneath it?',
  ],
  noCombat: [
    'This is not a story that will be won with blades. What does {actor} hope to change, without one?',
  ],
  clarify: ['Tell me more. What is {actor} hoping to accomplish, and who are they reaching for?'],
  closer: ['What do you do?', 'Where does your heart lead you next?'],
  objective: ['The reliquary opens. Inside, silver light, and the long-kept promise of a saint.'],
  conversation: [
    '{target} listens, and answers in kind: "I hear you. Tell me more, and I will tell you what I can."',
  ],
  acknowledge: ['{target} meets {actor}’s eyes and nods. The words have landed.'],
  portal: [
    'Lean in to the portal. The glass clears slowly, like breath on a cold window: {title}.',
  ],
  handoff: ['Take a moment to look around. When you are ready, tell me what {actor} does.'],
  nicknames: [],
};

const ALDRIC: Voice = {
  opener: ['Intent noted: {actor} attempts this.', 'Understood. {actor} acts.'],
  diceSuccess: ['The check succeeds.'],
  diceFailure: ['The check fails.'],
  success: ['The attempt achieves exactly what was intended.'],
  failure: ['The attempt does not achieve its aim. Nothing further is lost.'],
  warmer: ['{target}’s attitude improves.'],
  colder: ['{target}’s attitude worsens.'],
  discovery: ['Discovery:'],
  door: ['The {object} is now {state}.'],
  nothingFound: ['There is nothing further to find here. No check is needed to establish that.'],
  locked: [
    'The {object} is locked. Options under the rules: obtain the key, pick the lock (Sleight of Hand), or force it (Athletics).',
  ],
  decline: [
    'That action is not possible as described. Please restate it in terms the rules can resolve.',
  ],
  noCombat: [
    'Attack rules are not in play in this scenario. Please choose a social, investigative or physical approach instead.',
  ],
  clarify: [
    'Please clarify: what exactly does {actor} do, and which creature or object is the target?',
  ],
  closer: ['What is your next action?'],
  objective: ['Objective complete: the reliquary is open.'],
  conversation: [
    '{target} replies: "Say what you came to say." The conversation goes on; no check is needed.',
  ],
  acknowledge: ['{target} hears {actor} and nods. Nothing changes yet.'],
  portal: ['The portal is open. The adventure is {title}. Here is what you know.'],
  handoff: ['That is the situation. What is {actor}’s first action?'],
  nicknames: [],
};

const GRIMBLE: Voice = {
  opener: [
    'Ooh, ooh, {actor} has a PLAN. I love plans. Plans go wrong in such fun ways!',
    'Hehehe. {actor} tries it. Bold! Probably!',
    'Right, let’s see if this works, or if it works in the funny way.',
  ],
  diceSuccess: [
    'Good dice! Who’s a good little cube? You are!',
    'The dice like you today. Suspicious.',
  ],
  diceFailure: [
    'Bad dice. BAD. No snacks for you.',
    'The dice have opinions, and the opinion is no.',
  ],
  success: [
    'It works! Not quite how you pictured it, but it WORKS, and that’s what counts.',
    'Success! Somewhere a bard is furious they missed it.',
  ],
  failure: [
    'Oh no. Oh no no. Well, it didn’t explode, so that’s a win in my book.',
    'That went sideways. Lovely, wobbly sideways.',
  ],
  warmer: [
    '{target} snorts, then laughs despite themselves. Friends? Friends!',
    '{target} decides you are weird, but the good kind of weird.',
  ],
  colder: ['{target} narrows their eyes. You are on The List now.'],
  discovery: ['Ta-daaa! Secret thing found:'],
  door: ['The {object} gives up with a CLUNK. Doors always give up eventually.'],
  nothingFound: [
    'You search everywhere! Under rocks! Behind other rocks! There is nothing here but rocks.',
  ],
  locked: [
    'Locked! Classic {object}. You could find the key, wiggle the lock, or hit it really, really hard.',
  ],
  decline: ['Hah! No. Not even I would allow that. Try something slightly less impossible!'],
  noCombat: [
    'No stabbing in this one, sorry! Stabbing is boring anyway. Try being ridiculous instead.',
  ],
  clarify: ['Wait wait wait. What are you actually doing? Who are we doing it to?'],
  closer: ['What next? Something silly, I hope.', 'Your move, troublemaker.'],
  objective: ['YOU GOT IT! The shiny box is open! Shiny shiny shiny!'],
  conversation: [
    '{target} looks at {actor} as if they were a talking turnip, then answers: "Well? Go on, then."',
  ],
  acknowledge: ['{target} squints at {actor}, decides this is probably a good thing, and nods.'],
  portal: ['Peek in the portal! No, closer. Closer. There it is: {title}!'],
  handoff: ['Right then, {actor}, the world is yours to poke. What do you poke first?'],
  nicknames: ['Sir Rattlesworth', 'Old Clackjaw', 'Lord Knucklebones', 'Captain Creak'],
};

const MORVANE: Voice = {
  opener: ['{actor} acts.', 'You try.', 'So. {actor} chooses this.'],
  diceSuccess: ['The die is kind. Once.'],
  diceFailure: ['The die is not kind.'],
  success: ['It works. Remember the cost of what comes next.', 'Done. The crypt notices.'],
  failure: ['It fails. The dark keeps what it holds.', 'No. The silence afterwards is long.'],
  warmer: ['{target} says nothing for a while. Then nods.'],
  colder: ['{target}’s eyes go flat. You have made an enemy, or something close to one.'],
  discovery: ['You find it.'],
  door: ['The {object} opens. Cold air comes through.'],
  nothingFound: ['Nothing. Only dust, and the feeling of being watched.'],
  locked: ['Locked.'],
  decline: ['No.'],
  noCombat: ['Not here. Not that way. Choose again.'],
  clarify: ['Be precise. What do you do?'],
  closer: ['And now?', 'What do you do.'],
  objective: ['The reliquary opens. Whatever slept here, you have woken it.'],
  conversation: [
    '{target} answers slowly, low: "Few come down here to talk. Fewer leave content."',
  ],
  acknowledge: ['{target} hears {actor}. A nod. Nothing more.'],
  portal: ['Look into the portal. Do not look away. This is {title}.'],
  handoff: ['You know as much as you will be told. {actor}. What do you do.'],
  nicknames: [],
};

const BANKS: Readonly<Record<string, Voice>> = {
  magnus: MAGNUS,
  seraphina: SERAPHINA,
  aldric: ALDRIC,
  grimble: GRIMBLE,
  morvane: MORVANE,
};

/** The phrase bank for a GM. Unknown profiles borrow the bundled voice closest to their traits. */
export function voiceFor(gm: GmPersona): Voice {
  const bank = BANKS[gm.id];
  if (bank) return bank;
  const { humor, rulesStrictness, dramaticIntensity, ruleOfCool } = gm.traits;
  if (humor >= 80) return GRIMBLE;
  if (rulesStrictness >= 85) return ALDRIC;
  if (dramaticIntensity >= 85 && humor < 30) return MORVANE;
  if (ruleOfCool >= 85) return MAGNUS;
  return SERAPHINA;
}

/** A stable choice from a list, so the same situation reads the same way on replay. */
export function pick<T>(items: readonly T[], seed: string): T {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const item = items[hash % items.length];
  if (item === undefined) throw new Error('Cannot pick from an empty list.');
  return item;
}

export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
