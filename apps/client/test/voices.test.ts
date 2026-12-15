import { describe, expect, it } from 'vitest';
import { characterVoice, gameMasterVoice } from '../src/speech/profiles';
import { chooseVoice, genderOf, qualityOf, usableVoices } from '../src/speech/voices';
import { NATURAL, VOICES } from './fake-engine';

describe('voice profiles', () => {
  it('gives the five Game Masters the owner’s pitch and rate', () => {
    const table = {
      magnus: [0.95, 1.0],
      aldric: [0.8, 0.9],
      grimble: [1.35, 1.15],
      morvane: [0.6, 0.8],
      seraphina: [1.05, 0.95],
    } as const;
    for (const [id, [pitch, rate]] of Object.entries(table)) {
      const profile = gameMasterVoice(id);
      expect([profile.pitch, profile.rate]).toEqual([pitch, rate]);
    }
    expect(gameMasterVoice('seraphina').gender).toBe('female');
  });

  it('gives Old Tobin his voice whatever he is called, and others a stable one', () => {
    const tobin = characterVoice('crypt-warden', 'Old Tobin');
    expect([tobin.pitch, tobin.rate]).toEqual([0.75, 0.85]);
    expect(characterVoice('crypt-warden', 'The Keeper').pitch).toBe(0.75);
    const bones = characterVoice('restless-bones', 'Restless bones');
    expect(characterVoice('restless-bones', 'Rattles')).toMatchObject({
      pitch: bones.pitch,
      rate: bones.rate,
      gender: bones.gender,
    });
    expect(bones.pitch).toBeGreaterThanOrEqual(0.75);
    expect(bones.pitch).toBeLessThanOrEqual(1.25);
  });
});

describe('device voices', () => {
  it('offers English voices, best first, and can keep to those stored on the device', () => {
    expect(usableVoices(VOICES).map((voice) => voice.id)).toEqual([
      'google',
      'david',
      'hazel',
      'mark',
      'zira',
    ]);
    expect(usableVoices(VOICES, true).map((voice) => voice.id)).toEqual([
      'david',
      'hazel',
      'mark',
      'zira',
    ]);
  });

  it('puts natural and neural voices ahead of the old system voices', () => {
    expect(qualityOf(NATURAL[0]!)).toBe(3);
    expect(
      usableVoices([...VOICES, ...NATURAL])
        .map((voice) => voice.id)
        .slice(0, 4),
    ).toEqual(['aria', 'christopher', 'guy', 'jenny']);
    expect(qualityOf({ id: 'x', name: 'Samantha (Enhanced)', lang: 'en-US', local: true })).toBe(2);
  });

  it('gives the narrator the best voice and each character the next best of their gender', () => {
    const voices = usableVoices([...VOICES, ...NATURAL]);
    const narrator = chooseVoice('gm', 'male', voices, new Set())!;
    expect(narrator.id).toBe('christopher');
    const next = chooseVoice('npc:a', 'male', voices, new Set([narrator.id]))!;
    expect(next.id).toBe('guy');
    expect(chooseVoice('npc:b', 'female', voices, new Set())!.id).toBe('aria');
  });

  it('reads gender from common voice names', () => {
    expect(genderOf('Microsoft Zira - English (United States)')).toBe('female');
    expect(genderOf('Google UK English Female')).toBe('female');
    expect(genderOf('Google UK English Male')).toBe('male');
    expect(genderOf('Microsoft David - English (United States)')).toBe('male');
    expect(genderOf('Some Voice')).toBeUndefined();
  });

  it('prefers the right gender and avoids voices already taken', () => {
    const voices = usableVoices(VOICES);
    expect(chooseVoice('gm', 'female', voices, new Set())?.id).toMatch(/zira|hazel/);
    expect(genderOf('Microsoft Jenny Online (Natural) - English (United States)')).toBe('female');
    expect(genderOf('Microsoft Christopher Online (Natural) - English (United States)')).toBe(
      'male',
    );
    const first = chooseVoice('a', 'male', voices, new Set())!;
    const second = chooseVoice('b', 'male', voices, new Set([first.id]))!;
    expect(second.id).not.toBe(first.id);
    expect(['google', 'david', 'mark']).toContain(second.id);
  });

  it('falls back to what exists, and to nothing when nothing does', () => {
    const onlyMale = usableVoices(VOICES).filter((voice) => ['david', 'mark'].includes(voice.id));
    expect(chooseVoice('gm', 'female', onlyMale, new Set())).toBeDefined();
    expect(chooseVoice('gm', 'male', [], new Set())).toBeUndefined();
  });

  it('chooses the same voice every time for the same speaker', () => {
    const voices = usableVoices(VOICES);
    expect(chooseVoice('npc:warden', 'male', voices, new Set())).toEqual(
      chooseVoice('npc:warden', 'male', voices, new Set()),
    );
  });
});
