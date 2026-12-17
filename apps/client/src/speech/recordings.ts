import type { PlayerView, GameEvent } from '@btb/protocol';
import type { SpeechEngine } from './engine';
import welcome from './recordings/table-joe.mp3';
import first from './recordings/01-Aldric.mp3';
import second from './recordings/02-Copper-Hen.mp3';
import third from './recordings/03-Rats.mp3';
import fourth from './recordings/04-Ratcatcher.mp3';

export const tableWelcome = {
  text: 'Welcome, traveller. Come in out of the night and take your seat. Your Game Master will be with you in a moment.',
  recording: welcome,
};

export interface RecordedLine {
  readonly text: string;
  readonly recording: string;
}

const introduction = [
  { text: 'I’m Aldric. I’ll be fair. The dice make no such promise.', recording: first },
  { text: 'Two nights ago, the Copper Hen hired a ratcatcher.', recording: second },
  { text: 'The rats are still there.', recording: third },
  { text: 'The ratcatcher isn’t.', recording: fourth },
];

export function openingFor(adventureId: string, gm: string): readonly RecordedLine[] | undefined {
  return adventureId === 'ratcatcher' && gm === 'aldric' ? introduction : undefined;
}

const skills = import.meta.glob<string>(
  '../../../../content-private/creative/voice/aldric/gm.skill.*.mp3',
  { eager: true, query: '?url', import: 'default' },
);

export function skillPrompt(
  view: PlayerView,
  events: readonly GameEvent[],
): RecordedLine | undefined {
  const check = view.adjudication;
  const roll = check?.roll;
  if (
    view.gameMasterId !== 'aldric' ||
    !check ||
    check.status !== 'awaiting-roll' ||
    !roll?.yours ||
    !roll.skill
  )
    return;
  if (
    !events.some(
      (e) =>
        e.type === 'RollRequested' &&
        e.payload.adjudicationId === check.adjudicationId &&
        e.payload.skill === roll.skill,
    )
  )
    return;
  const take = 'abc'[check.adjudicationId % 3];
  const recording =
    skills[
      '../../../../content-private/creative/voice/aldric/gm.skill.' +
        roll.skill +
        '.' +
        take +
        '.mp3'
    ];
  if (!recording) return;
  return { text: 'Roll ' + roll.skill.replaceAll('-', ' ') + '.', recording };
}

/** Reuse the audio element started by the entrance button so mobile browsers can continue the sequence. */
export function recordedEngine(
  device: SpeechEngine | undefined,
  audio: HTMLAudioElement = new Audio(),
): SpeechEngine {
  let generation = 0;
  function clear() {
    generation++;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  }
  return {
    voices: () => device?.voices() ?? [],
    onVoicesChanged: (listener) => device?.onVoicesChanged(listener) ?? (() => undefined),
    speak(line, done, failed) {
      const fallback = () => {
        if (device && line.voiceId) device.speak(line, done, failed);
        else failed('unavailable');
      };
      if (!line.recording) {
        fallback();
        return;
      }
      const id = ++generation;
      const unavailable = () => {
        if (generation !== id) return;
        clear();
        fallback();
      };
      audio.onended = () => {
        if (generation === id) {
          clear();
          done();
        }
      };
      audio.onerror = unavailable;
      audio.src = line.recording;
      audio.volume = line.volume;
      audio.playbackRate = line.rate;
      void audio.play().catch((error: unknown) => {
        if (generation !== id) return;
        if (error instanceof Error && error.name === 'NotAllowedError') {
          clear();
          failed('not-allowed');
        } else unavailable();
      });
    },
    stop() {
      clear();
      device?.stop();
    },
  };
}
