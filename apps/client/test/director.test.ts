import { createUiState } from '@btb/ui';
import { openingCaptions } from '../src/app/opening-captions';
import type { GameEvent, PlayerView } from '@btb/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeechDirector, spokenPacing } from '../src/speech/director';
import { DEFAULT_SETTINGS, parseSettings, type SettingsStore } from '../src/speech/settings';
import { openingFor } from '../src/speech/recordings';
import { FakeEngine, NATURAL, VOICES } from './fake-engine';

function memoryStore(initial = DEFAULT_SETTINGS): SettingsStore & { saved: unknown[] } {
  let current = initial;
  const saved: unknown[] = [];
  return {
    saved,
    load: () => current,
    save: (settings) => {
      current = settings;
      saved.push(settings);
    },
  };
}

function room(seq: number, text: string, mode = 'first') {
  return {
    seq,
    private: false,
    item: {
      kind: 'room',
      locationId: 'old-crypt',
      regionId: 'entry-hall',
      regionName: 'Entry Hall',
      mode,
      text,
    },
  };
}

function view(overrides: Record<string, unknown> = {}): PlayerView {
  return {
    seq: 1,
    gameMasterId: 'magnus',
    you: { playerId: 'p', displayName: 'You', isHost: true, characterIds: ['hero'] },
    location: { id: 'old-crypt', name: 'The Old Crypt' },
    creatures: [
      { entityId: 'hero', templateId: 'test-adventurer', name: 'Wren Ashford', faction: 'party' },
      { entityId: 'warden', templateId: 'crypt-warden', name: 'Old Tobin', faction: 'neutral' },
    ],
    chronicle: [],
    transcript: [room(1, 'A cold hall of cracked flagstones.')],
    ...overrides,
  } as unknown as PlayerView;
}

function setup(options: { voices?: typeof VOICES } = {}) {
  const engine = new FakeEngine(options.voices ?? VOICES);
  const store = memoryStore();
  const notices: string[] = [];
  const director = new SpeechDirector({ engine, settings: store }, (text) => notices.push(text));
  return { engine, director, store, notices };
}

afterEach(() => vi.useRealTimers());

it('voices requested looks, authored room prose and NPC lines while keeping routine travel quiet', () => {
  const engine = new FakeEngine(VOICES);
  const director = new SpeechDirector({ engine, settings: memoryStore(), dialogueOnly: true });
  const intro = room(2, 'A brass lamp burns. Visible exits east.');
  director.receiveUpdate({
    view: view({
      transcript: [{ ...intro, item: { ...intro.item, spoken: 'A brass lamp burns.' } }],
    }),
    events: [],
    snapshot: false,
  });
  expect(engine.said.map((s) => s.text)).toEqual(['A brass lamp burns.']);
  director.skip();
  director.receiveNarration(5, 'You open the door. You step through.', true);
  director.receiveUpdate({
    view: view({ transcript: [room(3, 'A brass lamp burns.', 'requested')] }),
    events: [],
    snapshot: false,
  });
  director.skip();
  director.receiveNarration(6, 'Tobin says, "Mind your head."', true);
  director.skip();
  director.receiveUpdate({
    view: view(),
    snapshot: false,
    events: [
      {
        type: 'IntentDeclared',
        payload: { adjudicationId: 7, targetIds: [], text: 'What can I hear?' },
      } as unknown as GameEvent,
    ],
  });
  director.receiveNarration(7, 'You hear footsteps.', true);
  director.skip();
  director.update({ extraNarration: true });
  director.receiveNarration(8, 'The rope snaps.', true);
  director.receiveNarration(8, 'The rope snaps.', true);
  director.skip();
  director.receiveUpdate({
    view: view({ transcript: [room(4, 'The stream has risen.', 'changed')] }),
    events: [],
    snapshot: false,
  });
  expect(engine.said.map((s) => s.text)).toEqual([
    'A brass lamp burns.',
    'A brass lamp burns.',
    'Mind your head.',
    'You hear footsteps.',
    'The rope snaps.',
    'The stream has risen.',
  ]);
});

describe('availability', () => {
  it('falls back to text when the browser has no speech synthesis', () => {
    const director = new SpeechDirector({ engine: undefined, settings: memoryStore() });
    expect(director.availability.value).toBe('unsupported');
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    director.receiveNarration(1, 'Nothing is said.', true);
    director.preview();
    director.replay();
    director.skip();
    expect(director.speaking.value).toBeNull();
  });

  it('falls back to text when no suitable local voice exists', () => {
    vi.useFakeTimers();
    const { engine, director } = setup({
      voices: VOICES.filter((voice) => voice.id === 'hortense'),
    });
    expect(director.availability.value).toBe('checking');
    vi.advanceTimersByTime(2000);
    expect(director.availability.value).toBe('no-voices');
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    director.receiveNarration(1, 'Nothing is said.', true);
    expect(engine.said).toEqual([]);
  });

  it('lists installed voices and uses a late-arriving list', () => {
    const engine = new FakeEngine([]);
    const director = new SpeechDirector({ engine, settings: memoryStore() });
    expect(director.voices.value).toEqual([]);
    engine.list = VOICES;
    engine.fireVoicesChanged();
    expect(director.availability.value).toBe('ready');
    expect(director.voices.value.map((v) => v.id)).toEqual([
      'google',
      'david',
      'hazel',
      'mark',
      'zira',
    ]);
  });
});

describe('speaking the narration', () => {
  it('speaks the greeting before the room exactly once on selection', () => {
    const { engine, director } = setup();
    director.receiveUpdate({
      view: view({ gameMasterId: null, transcript: [] }),
      events: [],
      snapshot: true,
    });
    expect(engine.said).toEqual([]);
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    expect(engine.texts).toEqual([]);
    director.announce('introduction', 'Welcome. A cold hall of cracked flagstones.');
    engine.finish();
    expect(engine.texts.join(' ')).toBe('Welcome. A cold hall of cracked flagstones.');
    expect(engine.said[0]).toMatchObject({ pitch: 0.95, rate: 1 });
    // The same description is not read twice.
    director.receiveUpdate({ view: view({ seq: 2 }), events: [], snapshot: false });
    engine.finish();
    director.receiveUpdate({ view: view(), events: [], snapshot: true });
    expect(engine.texts.join(' ')).toBe('Welcome. A cold hall of cracked flagstones.');
  });

  it('reads each later room description once, and never the dice or actions', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    const transcript = [
      room(1, 'A cold hall of cracked flagstones.'),
      {
        seq: 2,
        private: false,
        item: { kind: 'action', adjudicationId: 1, actorId: 'hero', text: 'I look around.' },
      },
      {
        seq: 3,
        private: false,
        item: { kind: 'roll', adjudicationId: 1, actorId: 'hero', total: 17, success: true },
      },
      room(4, 'A narrow passage. Water drips somewhere.', 'requested'),
    ];
    director.receiveUpdate({ view: view({ transcript }), events: [], snapshot: false });
    director.receiveUpdate({ view: view({ transcript }), events: [], snapshot: false });
    for (let i = 0; i < 4; i += 1) engine.finish();
    expect(engine.texts.slice(1)).toEqual(['A narrow passage.', 'Water drips somewhere.']);
  });

  it('does not read a room on returning to a game in progress', () => {
    const { engine, director } = setup();
    const chronicle = [{ adjudicationId: 1, text: 'Earlier.', private: false }];
    director.receiveUpdate({ view: view({ chronicle }), events: [], snapshot: true });
    expect(engine.said).toEqual([]);
  });

  it('speaks streamed sentences as they complete, without repeating them', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    director.receiveNarration(1, 'The lantern swings. Tobin ', false);
    expect(engine.texts.slice(1)).toEqual(['The lantern swings.']);
    director.receiveNarration(1, 'watches you.', false);
    director.receiveNarration(1, '', true);
    // The committed narration arrives in the chronicle afterwards.
    const chronicle = [
      { adjudicationId: 1, text: 'The lantern swings. Tobin watches you.', private: false },
    ];
    director.receiveUpdate({ view: view({ chronicle, seq: 2 }), events: [], snapshot: false });
    for (let i = 0; i < 5; i += 1) engine.finish();
    expect(engine.texts.slice(1)).toEqual(['The lantern swings.', 'Tobin watches you.']);
  });

  it('speaks narration that arrives only in the chronicle', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    const chronicle = [{ adjudicationId: 4, text: 'The door is locked.', private: false }];
    director.receiveUpdate({ view: view({ chronicle, seq: 2 }), events: [], snapshot: false });
    director.receiveUpdate({ view: view({ chronicle, seq: 3 }), events: [], snapshot: false });
    engine.finish();
    expect(engine.texts.slice(1)).toEqual(['The door is locked.']);
  });

  it('gives a character their own voice and queues voices one at a time', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    director.receiveNarration(2, 'Tobin squints. "Move along," Tobin says.', true);
    // Only the first is being said; the rest wait their turn.
    expect(engine.texts.slice(1)).toEqual(['Tobin squints.']);
    engine.finish();
    expect(engine.texts.slice(1)).toEqual(['Tobin squints.', 'Move along,']);
    expect(engine.said[2]).toMatchObject({ pitch: 0.75, rate: 0.85 });
    expect(engine.said[2]!.voiceId).not.toBe(engine.said[1]!.voiceId);
    engine.finish();
    expect(engine.texts.at(-1)).toBe('Tobin says.');
    expect(engine.said.at(-1)).toMatchObject({ pitch: 0.95, rate: 1 });
  });

  it('never reads dice lines aloud', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    director.receiveNarration(
      3,
      'Wren Ashford rolls Persuasion: 17 against DC 15, a success.',
      true,
    );
    expect(engine.said).toHaveLength(1);
  });

  it('speaks in each Game Master’s pitch and rate, scaled by the player’s settings', () => {
    const { engine, director } = setup();
    director.receiveUpdate({
      view: view({ gameMasterId: 'grimble' }),
      events: [],
      snapshot: false,
    });
    expect(engine.said[0]).toMatchObject({ pitch: 1.35, rate: 1.15, volume: 1 });
    engine.finish();
    director.update({ rate: 0.5, pitch: 0.6, volume: 0.4 });
    director.receiveNarration(1, 'Hehehe.', true);
    expect(engine.said[1]!.pitch).toBeCloseTo(0.81);
    expect(engine.said[1]!.rate).toBeCloseTo(0.575);
    expect(engine.said[1]!.volume).toBe(0.4);
  });
});

describe('controls', () => {
  it('stops for the player’s own action and does not resume the cut-off narration', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    director.receiveNarration(1, 'One. Two. Three.', false);
    expect(engine.speaking).toBe(true);
    director.noteLocalCommand('DeclareIntent');
    expect(engine.speaking).toBe(false);
    director.receiveNarration(1, ' Four. Five.', true);
    director.receiveUpdate({
      view: view({
        chronicle: [{ adjudicationId: 1, text: 'One. Two. Three. Four. Five.', private: false }],
      }),
      events: [],
      snapshot: false,
    });
    expect(engine.texts.slice(1)).toEqual(['One.']);
    expect(director.speaking.value).toBeNull();
    // The next narration is heard as usual.
    director.receiveNarration(2, 'Later.', true);
    expect(engine.texts.at(-1)).toBe('Later.');
  });

  it('ignores commands that are not the player moving on', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    director.noteLocalCommand('MoveCreature');
    expect(engine.speaking).toBe(true);
  });

  it('skips and replays the last narration', () => {
    const { engine, director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.finish();
    director.receiveNarration(1, 'One. Two.', true);
    director.skip();
    expect(director.speaking.value).toBeNull();
    expect(director.canReplay.value).toBe(true);
    director.replay();
    expect(engine.texts.slice(-1)).toEqual(['One.']);
    engine.finish();
    expect(engine.texts.slice(-1)).toEqual(['Two.']);
  });

  it('turns off on request and stays text-only until turned on again', () => {
    const { engine, director, store } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    director.update({ enabled: false });
    expect(engine.speaking).toBe(false);
    director.receiveNarration(1, 'Silent.', true);
    expect(engine.texts).toEqual(['A cold hall of cracked flagstones.']);
    expect(store.saved.at(-1)).toMatchObject({ enabled: false });
    director.update({ enabled: true });
    director.receiveNarration(2, 'Heard.', true);
    expect(engine.texts.at(-1)).toBe('Heard.');
  });

  it('previews a speaker’s voice, and a chosen voice replaces the automatic one', () => {
    const { engine, director } = setup();
    director.receiveUpdate({
      view: view({ gameMasterId: 'seraphina' }),
      events: [],
      snapshot: false,
    });
    engine.finish();
    director.setVoice('gm', 'mark');
    expect(engine.texts.at(-1)).toMatch(/^I am Seraphina/);
    expect(engine.said.at(-1)).toMatchObject({ voiceId: 'mark', pitch: 1.05, rate: 0.95 });
    director.setVoice('npc:crypt-warden', 'david');
    expect(engine.texts.at(-1)).toMatch(/^Old Tobin here/);
    expect(engine.said.at(-1)).toMatchObject({ voiceId: 'david', pitch: 0.75, rate: 0.85 });
    expect(director.settings.value.voices).toEqual({ gm: 'mark', 'npc:crypt-warden': 'david' });
    director.setVoice('gm', null);
    expect(director.settings.value.voices).toEqual({ 'npc:crypt-warden': 'david' });
  });

  it('lists the Game Master and the characters in the scene for voice choice', () => {
    const { director } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    expect(director.speakers.value.map((s) => [s.key, s.label])).toEqual([
      ['gm', 'Magnus (narrator)'],
      ['npc:crypt-warden', 'Old Tobin'],
    ]);
    expect(director.speakers.value.every((s) => s.current !== null)).toBe(true);
  });

  it('gives the narrator the best natural voice and keeps to device voices on request', () => {
    const engine = new FakeEngine([...VOICES, ...NATURAL]);
    const director = new SpeechDirector({ engine, settings: memoryStore() });
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    expect(engine.said[0]!.voiceId).toBe('christopher');
    engine.finish();
    director.receiveNarration(1, 'Tobin squints. "Move along," Tobin says.', true);
    engine.finish();
    expect(engine.said[2]!.voiceId).toBe('guy');
    director.update({ localOnly: true });
    expect(director.voices.value.every((v) => !/Online/.test(v.label))).toBe(true);
    director.receiveNarration(2, 'Later.', true);
    engine.finish();
    expect(['google', 'david', 'mark']).toContain(engine.said.at(-1)!.voiceId);
  });

  it('cancels the old voice and replays with a stored voice after switching (#726)', () => {
    const engine = new FakeEngine([...NATURAL, ...VOICES]);
    const director = new SpeechDirector({ engine, settings: memoryStore() });
    director.receiveUpdate({
      view: view({ gameMasterId: 'aldric', transcript: [] }),
      events: [],
      snapshot: true,
    });
    director.setVoice('gm', 'christopher');
    engine.finish();
    director.announce('voice-test', 'Voice check.');
    expect(engine.said.at(-1)).toMatchObject({ voiceId: 'christopher', localOnly: false });
    director.update({ localOnly: true });
    expect(engine.speaking).toBe(false);
    expect(director.canReplay.value).toBe(true);
    director.replay();
    const id = engine.said.at(-1)?.voiceId;
    expect(VOICES.some((v) => v.id === id && v.local)).toBe(true);
    expect(engine.said.at(-1)).toMatchObject({ text: 'Voice check.', localOnly: true });
    director.skip();
  });

  it('never previews or retries with the default when no stored voice is available (#726)', () => {
    const engine = new FakeEngine(NATURAL);
    const director = new SpeechDirector({ engine, settings: memoryStore(), recordings: true });
    director.receiveUpdate({
      view: view({ gameMasterId: 'aldric', transcript: [] }),
      events: [],
      snapshot: true,
    });
    director.announce('voice-test', 'Voice check.');
    engine.fail('network');
    expect(engine.said).toHaveLength(1);
    director.update({ localOnly: true });
    expect(director.availability.value).toBe('recorded');
    director.preview();
    expect(engine.said).toHaveLength(1);
    director.playRecordings('voice-test', [{ text: 'Voice check.', recording: 'sample.mp3' }]);
    expect(engine.said.at(-1)).toMatchObject({
      recording: 'sample.mp3',
      localOnly: true,
      voiceId: undefined,
    });
    director.skip();
  });

  it('says a line again in a stored voice when a network voice fails', () => {
    const engine = new FakeEngine([...VOICES, ...NATURAL]);
    const director = new SpeechDirector({ engine, settings: memoryStore() });
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    expect(engine.said[0]!.voiceId).toBe('christopher');
    engine.fail('network');
    expect(engine.texts).toEqual([
      'A cold hall of cracked flagstones.',
      'A cold hall of cracked flagstones.',
    ]);
    expect(['david', 'mark', 'google']).toContain(engine.said[1]!.voiceId);
    expect(engine.said[1]?.localOnly).toBe(true);
  });

  it('says so, once, when the browser refuses to speak', () => {
    const { engine, director, notices } = setup();
    director.receiveUpdate({ view: view(), events: [], snapshot: false });
    engine.fail('not-allowed');
    director.receiveNarration(1, 'One.', true);
    engine.fail('not-allowed');
    expect(notices).toHaveLength(1);
  });
});

describe('preferences', () => {
  it('start from safe values and keep only valid stored ones', () => {
    expect(parseSettings({ rate: 99, pitch: 'high', volume: -3, enabled: 'yes' })).toEqual({
      enabled: true,
      voices: {},
      localOnly: false,
      extraNarration: false,
      rate: 1.5,
      pitch: 1,
      volume: 0,
    });
    expect(parseSettings('garbage')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ voices: { gm: 5 } }).voices).toEqual({});
  });

  it('carry over a narrator voice chosen before characters had their own', () => {
    expect(parseSettings({ voiceId: 'david' }).voices).toEqual({ gm: 'david' });
    expect(parseSettings({ voiceId: 'david', voices: { gm: 'mark' } }).voices).toEqual({
      gm: 'mark',
    });
  });

  it('are saved when changed and used at the next start', () => {
    const { director, store } = setup();
    director.update({ rate: 1.2, localOnly: true });
    director.setVoice('gm', 'david');
    const again = new SpeechDirector({ engine: new FakeEngine(VOICES), settings: store });
    expect(again.settings.value).toMatchObject({
      rate: 1.2,
      localOnly: true,
      voices: { gm: 'david' },
    });
    again.reset();
    expect(again.settings.value).toMatchObject({ rate: 1, voices: {}, localOnly: true });
  });

  it('give the Game Master time to say narration at the speed it is spoken', () => {
    expect(spokenPacing({ ...DEFAULT_SETTINGS, rate: 1 }).charsPerSecond).toBe(13);
    expect(spokenPacing({ ...DEFAULT_SETTINGS, rate: 0.5 }).charsPerSecond).toBe(6.5);
  });
});

describe('recorded speech without device voices', () => {
  it('queues and replays the full introduction at the selected speed, respecting mute', () => {
    const engine = new FakeEngine();
    const director = new SpeechDirector({ engine, settings: memoryStore(), recordings: true });
    const lines = openingFor('ratcatcher', 'aldric')!;
    director.receiveUpdate({ view: view({ gameMasterId: 'aldric' }), events: [], snapshot: true });
    director.playRecordings('introduction', lines);
    for (const line of lines) {
      expect(engine.said.at(-1)).toMatchObject({ ...line, rate: 1 });
      engine.finish();
    }
    director.replay();
    expect(engine.said.at(-1)?.recording).toBe(lines[0]!.recording);
    director.update({ enabled: false });
    director.playRecordings('introduction', lines);
    expect(engine.speaking).toBe(false);
  });
  it('only prompts a new check owned by this player with the matching GM', () => {
    const engine = new FakeEngine();
    const director = new SpeechDirector({ engine, settings: memoryStore(), recordings: true });
    const request = {
      type: 'RollRequested',
      payload: { skill: 'insight', adjudicationId: 1 },
    } as const;
    const events = [request] as unknown as GameEvent[];
    const check = (yours: boolean, gameMasterId = 'aldric') =>
      view({
        gameMasterId,
        adjudication: {
          adjudicationId: 1,
          status: 'awaiting-roll',
          roll: { yours, skill: 'insight' },
        },
      });
    director.receiveUpdate({ view: check(true), events, snapshot: true });
    director.receiveUpdate({ view: check(false), events, snapshot: false });
    director.receiveUpdate({ view: check(true, 'magnus'), events, snapshot: false });
    director.receiveUpdate({ view: check(true), events: [], snapshot: false });
    expect(engine.said).toHaveLength(0);
    director.receiveUpdate({ view: check(true), events, snapshot: false });
    expect(engine.said[0]?.recording).toContain('gm.skill.insight.b.mp3');
    director.noteLocalCommand('RollCheck');
    expect(engine.speaking).toBe(false);
  });
});

it('uses spoken pacing from startup even if device voices arrive after the session starts', () => {
  const engine = new FakeEngine();
  const director = new SpeechDirector({ engine, settings: memoryStore(), recordings: true });
  expect(director.availability.value).toBe('recorded');
  expect(director.localPacing(true)).toEqual({ pacing: spokenPacing(DEFAULT_SETTINGS) });
  expect(director.localPacing(false)).toEqual({});
  engine.list = VOICES;
  engine.fireVoicesChanged();
  expect(director.availability.value).toBe('ready');
  director.update({ enabled: false });
  expect(director.localPacing(true)).toEqual({});
});

it('keeps captions through slow playback and releases them once on completion or cancellation', () => {
  const engine = new FakeEngine();
  const director = new SpeechDirector({ engine, settings: memoryStore(), recordings: true });
  director.update({ rate: 0.5 });
  const lines = openingFor('ratcatcher', 'aldric')!;
  const clear = vi.fn();
  director.playRecordings('introduction', lines);
  engine.finish();
  director.afterSpeech(clear);
  engine.finish();
  engine.finish();
  expect(clear).not.toHaveBeenCalled();
  engine.finish();
  expect(clear).toHaveBeenCalledTimes(1);
  director.replay();
  director.afterSpeech(clear);
  director.skip();
  expect(clear).toHaveBeenCalledTimes(2);
  director.afterSpeech(clear);
  expect(clear).toHaveBeenCalledTimes(3);
});

it.each(['dismiss', 'replace', 'keep'])(
  'honors a single opening transcript and timer after repeated clip failures (%s, #730)',
  (action) => {
    vi.useFakeTimers();
    const { subtitle } = createUiState();
    const script = { speaker: 'Table', text: 'Full introduction.' };
    const track = openingCaptions(subtitle, script);
    track('First clip.');
    track(null, true);
    const first = subtitle.peek();
    expect(first).toEqual(script);
    vi.advanceTimersByTime(6000);
    const expected =
      action === 'dismiss'
        ? null
        : action === 'replace'
          ? { speaker: 'Table', text: 'New caption.' }
          : first;
    subtitle.value = expected;
    track('Second clip.');
    track(null, true);
    expect(subtitle.peek()).toBe(expected);
    vi.advanceTimersByTime(6700);
    expect(subtitle.peek()).toBe(action === 'keep' ? null : expected);
    track(null, true);
    expect(subtitle.peek()).toBe(action === 'keep' ? null : expected);
    track(null);
    track('Replay.');
    expect(subtitle.peek()?.text).toBe('Replay.');
  },
);

it('never restores a line dismissed before the first or later recording failure (#730)', () => {
  const { subtitle } = createUiState();
  const track = openingCaptions(subtitle, { speaker: 'Table', text: 'Full introduction.' });
  track('Caption.');
  subtitle.value = null;
  track(null, true);
  track('Another clip.');
  track(null, true);
  expect(subtitle.peek()).toBeNull();
  track(null);
});

describe('recorded introductions at the table', () => {
  const lines = openingFor('ratcatcher', 'aldric')!;
  const script = { speaker: 'Aldric', text: lines.map((line) => line.text).join(' ') };
  const update = (gameMasterId: string, snapshot = false) => ({
    view: view({ gameMasterId }),
    events: [],
    snapshot,
  });

  it('forgets earlier recordings and device lines on a GM switch or resync', () => {
    const { director, engine } = setup();
    director.receiveUpdate(update('aldric', true));
    director.playRecordings('introduction', lines);
    director.receiveUpdate(update('magnus'));
    expect(director.canReplay.value).toBe(false);
    director.announce('introduction', 'Welcome to the table.');
    director.replay();
    expect(engine.texts.at(-1)).toBe('Welcome to the table.');
    engine.finish();
    expect(engine.speaking).toBe(false);
    director.receiveUpdate(update('aldric'));
    director.playRecordings('introduction', lines);
    director.replay();
    expect(engine.said.at(-1)?.recording).toBe(lines[0]!.recording);
    director.receiveUpdate(update('aldric', true));
    director.replay();
    expect(director.canReplay.value).toBe(false);
    expect(engine.speaking).toBe(false);
  });
  it('advances and clears captions with no camera callback, including replay, skip and a new GM', () => {
    const { director, engine } = setup({ voices: [] });
    const { subtitle } = createUiState();
    director.receiveUpdate(update('aldric', true));
    director.update({ rate: 0.5 });
    director.playRecordings('introduction', lines, openingCaptions(subtitle, script));
    for (const line of lines) {
      expect(subtitle.value?.text).toBe(line.text);
      engine.finish();
    }
    expect(subtitle.value).toBeNull();
    director.replay();
    expect(subtitle.value?.text).toBe(lines[0]!.text);
    director.skip();
    expect(subtitle.value).toBeNull();
    director.replay();
    director.receiveUpdate(update('magnus'));
    expect(subtitle.value).toBeNull();
  });
  it('keeps a readable transcript when blocked or muted and never erases newer speech', () => {
    vi.useFakeTimers();
    const { director, engine } = setup({ voices: [] });
    const { subtitle } = createUiState();
    const track = openingCaptions(subtitle, script);
    director.playRecordings('introduction', lines, track);
    engine.fail('not-allowed');
    expect(subtitle.value).toEqual(script);
    vi.advanceTimersByTime(13000);
    expect(subtitle.value).toBeNull();
    director.replay();
    expect(subtitle.value?.text).toBe(lines[0]!.text);
    director.skip();
    track(null, true);
    expect(subtitle.value).toEqual(script);
    subtitle.value = { speaker: 'Other', text: 'Next' };
    vi.advanceTimersByTime(13000);
    expect(subtitle.value.text).toBe('Next');
  });
});
