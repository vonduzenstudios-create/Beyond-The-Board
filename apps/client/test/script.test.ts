import { describe, expect, it } from 'vitest';
import { chunksOf, isMechanical, plan, type Cast } from '../src/speech/script';

const CAST: Cast = {
  speakers: [
    { entityId: 'warden', name: 'Old Tobin' },
    { entityId: 'bones', name: 'Restless bones' },
  ],
  party: [{ entityId: 'hero', name: 'Wren Ashford' }],
  aimedAt: [],
};

const say = (text: string, cast: Cast = CAST) => plan(text, true, cast).lines;

describe('speaker identification', () => {
  it('reads plain narration as the Game Master', () => {
    expect(say('The door groans open. Cold air spills out.')).toEqual([
      { speaker: null, text: 'The door groans open.' },
      { speaker: null, text: 'Cold air spills out.' },
    ]);
  });

  it('gives a quote to the creature named in its tag', () => {
    expect(say('"State your business," Tobin growls.')).toEqual([
      { speaker: 'warden', text: 'State your business,' },
      { speaker: null, text: 'Tobin growls.' },
    ]);
  });

  it('gives a quote to the one creature named in the lead-in', () => {
    const lines = say('Old Tobin squints at you. "Move along."');
    expect(lines.at(-1)).toEqual({ speaker: 'warden', text: 'Move along.' });
  });

  it('reads a player character’s own words as the Game Master, even in a conversation', () => {
    const cast = { ...CAST, aimedAt: ['warden'] };
    expect(say('"Where is the key?" Wren asks.', cast)[0]).toEqual({
      speaker: null,
      text: 'Where is the key?',
    });
  });

  it('continues a conversation with the creature the action was aimed at', () => {
    const cast = { ...CAST, aimedAt: ['warden'] };
    expect(say('The old man sighs. "The key is not for you."', cast).at(-1)?.speaker).toBe(
      'warden',
    );
  });

  it('never guesses a speaker when nothing says who it is', () => {
    expect(say('The air hums. "Beware."')[1]).toEqual({ speaker: null, text: 'Beware.' });
  });

  it('keeps the previous speaker for an unnamed reply in the same narration', () => {
    const lines = say('"Halt," Tobin says. "Who sent you?"');
    expect(lines.filter((l) => l.speaker === 'warden').map((l) => l.text)).toEqual([
      'Halt,',
      'Who sent you?',
    ]);
  });

  it('tells two creatures apart by the name beside each quote', () => {
    const lines = say('"Leave," Tobin says. The skeleton rattles. Bones: "Never."');
    expect(lines.find((l) => l.text === 'Never.')?.speaker).toBe('bones');
    expect(lines.find((l) => l.text === 'Leave,')?.speaker).toBe('warden');
  });

  it('handles curly quotes and ignores apostrophes', () => {
    expect(say('“Don’t touch that,” Tobin warns.')[0]).toEqual({
      speaker: 'warden',
      text: 'Don’t touch that,',
    });
  });
});

describe('speaker identification: listeners, pronouns and context (playtest log 02)', () => {
  const MILL: Cast = {
    speakers: [
      { entityId: 'miller', name: 'Hedda Vane' },
      { entityId: 'ferryman', name: 'Osric' },
    ],
    party: [
      { entityId: 'pc-1', name: 'Kestrel' },
      { entityId: 'pc-2', name: 'Bram Holt' },
    ],
    aimedAt: [],
  };

  it('a sentence naming only the listener does not make the GM speak (run 2, events 8 to 11)', () => {
    const cast = { ...CAST, aimedAt: ['warden'] };
    const text =
      'He fixes a long stare on Wren. "Beat me silly, will you? Hah! I\'ve had sharper threats from rats," he says.';
    const quoted = say(text, cast).filter((l) => l.speaker !== null || /Hah|Beat/.test(l.text));
    expect(quoted.every((l) => l.speaker === 'warden')).toBe(true);
  });

  it('the same shape transfers to other names and wording', () => {
    const cast = { ...MILL, aimedAt: ['miller'] };
    const lines = say('She glances over at Kestrel. "Flour costs coin," she mutters.', cast);
    expect(lines.find((l) => l.text === 'Flour costs coin,')?.speaker).toBe('miller');
  });

  it('a party character acting in the lead-in keeps their words with the GM', () => {
    const cast = { ...MILL, aimedAt: ['miller'] };
    const lines = say('Kestrel leans on the counter. "We need the boat tonight."', cast);
    expect(lines.at(-1)).toEqual({ speaker: null, text: 'We need the boat tonight.' });
  });

  it('a tag addressed to a character names the listener, not the speaker', () => {
    const cast = { ...MILL, aimedAt: ['ferryman'] };
    const lines = say('"The river is high," Osric tells Kestrel.', cast);
    expect(lines[0]?.speaker).toBe('ferryman');
    const toListener = say('"Mind the rope," he says to Bram Holt.', cast);
    expect(toListener[0]?.speaker).toBe('ferryman');
  });

  it('a creature named only as a listener is not given the line by context', () => {
    const cast = { ...MILL, aimedAt: ['ferryman'] };
    const lines = say('A voice from the loft calls down to Osric. "Wait!"', cast);
    expect(lines.at(-1)).toEqual({ speaker: null, text: 'Wait!' });
  });

  it('with two creatures addressed and nothing else to go on, the GM reads it', () => {
    const cast = { ...MILL, aimedAt: ['miller', 'ferryman'] };
    expect(say('Someone laughs. "Not likely."', cast).at(-1)?.speaker).toBeNull();
  });

  it('several speakers in one narration keep their own voices', () => {
    const lines = say(
      'With a snort, Hedda Vane turns away. "Ask him." Osric shrugs. "Two silver." "Robbery," she says.',
      MILL,
    );
    const speakerOf = (text: string) => lines.find((l) => l.text === text)?.speaker;
    expect(speakerOf('Ask him.')).toBe('miller');
    expect(speakerOf('Two silver.')).toBe('ferryman');
    // A pronoun alone continues with the last speaker; the GM never guesses a gender.
    expect(speakerOf('Robbery,')).toBe('ferryman');
  });

  it('streamed and replayed text give the same speakers, even when a stream is cut short', () => {
    const cast = { ...MILL, aimedAt: ['miller'] };
    const full = 'She looks at Kestrel. "No." Osric coughs. "Yes."';
    const whole = plan(full, true, cast).lines;
    const first = plan(full.slice(0, 30), false, cast);
    const rest = plan(full, true, cast, first.groups).lines;
    expect([...first.lines, ...rest]).toEqual(whole);
    expect(whole.find((l) => l.text === 'No.')?.speaker).toBe('miller');
    expect(whole.find((l) => l.text === 'Yes.')?.speaker).toBe('ferryman');
  });
});

describe('what is not spoken', () => {
  it('drops dice and difficulty lines', () => {
    expect(isMechanical('Wren Ashford rolls Persuasion: 17 against DC 15, a success.')).toBe(true);
    expect(isMechanical('Wren rolls Strength: 9 (entered by hand), a failure.')).toBe(true);
    expect(isMechanical('The lock clicks open.')).toBe(false);
    const lines = say('Wren Ashford rolls Persuasion: 17 against DC 15, a success. Tobin relents.');
    expect(lines).toEqual([{ speaker: null, text: 'Tobin relents.' }]);
  });

  it('strips markup and skips text with nothing to say', () => {
    expect(chunksOf('**Careful** — `this` is _old_.')).toEqual(['Careful — this is old.']);
    expect(chunksOf('...')).toEqual([]);
  });

  it('splits very long sentences so no utterance is too long', () => {
    const long = `${'The torchlight wavers over the wet stone, '.repeat(12)}and then it fails.`;
    const chunks = chunksOf(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 220)).toBe(true);
  });
});

describe('streaming', () => {
  const full =
    'The warden lowers his lantern. "You should not be here," Tobin says. Then he steps aside. What do you do?';

  it('waits for complete sentences and never repeats one', () => {
    const spoken: string[] = [];
    let groups = 0;
    for (let end = 1; end <= full.length; end += 1) {
      const result = plan(full.slice(0, end), end === full.length, CAST, groups);
      groups = result.groups;
      spoken.push(...result.lines.map((line) => `${line.speaker ?? 'gm'}:${line.text}`));
    }
    expect(spoken).toEqual([
      'gm:The warden lowers his lantern.',
      'warden:You should not be here,',
      'gm:Tobin says.',
      'gm:Then he steps aside.',
      'gm:What do you do?',
    ]);
    // The same as saying the finished text at once.
    expect(spoken).toEqual(say(full).map((line) => `${line.speaker ?? 'gm'}:${line.text}`));
  });

  it('holds back a sentence that has no ending yet', () => {
    expect(plan('The warden lowers his lantern. He looks', false, CAST).lines).toEqual([
      { speaker: null, text: 'The warden lowers his lantern.' },
    ]);
  });

  it('does not end a sentence at an abbreviation', () => {
    expect(say('Mr. Tobin waits.')).toEqual([{ speaker: null, text: 'Mr. Tobin waits.' }]);
  });
});
