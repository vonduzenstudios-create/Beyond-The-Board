import type { GameEvent, PlayerView } from '@btb/protocol';
import type {
  VoiceAvailability,
  VoiceModel,
  VoiceOption,
  VoiceSettings,
  VoiceSpeaker,
} from '@btb/ui';
import { computed, signal, type Signal } from '@preact/signals';
import { skillPrompt, type RecordedLine } from './recordings';
import type { SpeechEngine } from './engine';
import { SpeechPlayer, type Job } from './player';
import { characterVoice, gameMasterVoice, type VoiceProfile } from './profiles';
import { plan, type Cast, type Line } from './script';
import type { SettingsStore } from './settings';
import { chooseVoice, usableVoices, type DeviceVoice } from './voices';

/**
 * Spoken narration for playtesting (ADR 0022): reads what the Game Master narrates, the words of
 * characters and a short introduction of each room, with the device's own voices. It only
 * observes what the client already receives (the narration stream, committed events and the
 * player's view) and never writes to the game, so the session stays authoritative and unchanged.
 */

export interface DirectorDeps {
  /** Undefined where the browser has no speech synthesis. */
  readonly engine: SpeechEngine | undefined;
  readonly settings: SettingsStore;
  readonly recordings?: boolean;
  /** During play, voice only authored room introductions and the speakers at the table. */
  readonly dialogueOnly?: boolean;
  /** How long to wait for the browser to list its voices before calling them missing. */
  readonly voiceWaitMs?: number;
}

export interface NarrationUpdate {
  readonly view: PlayerView;
  readonly events: readonly GameEvent[];
  /** A full resync (page load): what is already in the chronicle was heard before. */
  readonly snapshot: boolean;
}

/** Commands that mean the player has moved on: they cut off what is being said. */
const INTERRUPTING = new Set([
  'DeclareIntent',
  'AnswerClarification',
  'RollCheck',
  'SkipPresentation',
]);

/** What the player aimed each action at, kept for the conversation's sake. */
interface Aim {
  readonly question: boolean;
  readonly targetIds: readonly string[];
}

interface Stream {
  text: string;
  /** Finished groups already handed to the player. */
  spoken: number;
  /** Heard already, or silenced by the player: nothing more is said for it. */
  closed: boolean;
}

/**
 * How long the Game Master should hold the table's attention for narration that will be spoken:
 * about as long as saying it takes, not as long as reading it (about 13 characters a second at
 * normal speed). Presentation timing belongs to the GM, so this only tunes its pacing setting.
 */
export function spokenPacing(settings: VoiceSettings): {
  charsPerSecond: number;
  minMs: number;
  maxMs: number;
} {
  return { charsPerSecond: 13 * settings.rate, minMs: 1_500, maxMs: 75_000 };
}

const AIMS_KEPT = 50;
const STREAMS_KEPT = 200;

export class SpeechDirector implements VoiceModel {
  readonly settings: Signal<VoiceSettings>;
  private readonly loaded = signal(false);
  private readonly offered = signal<readonly DeviceVoice[]>([]);
  /** The voices that may be used: English, best first, and only local ones if so asked. */
  private readonly deviceVoices = computed(() =>
    usableVoices(this.offered.value, this.settings.value.localOnly),
  );
  /** Who is in the scene, for the voice panel. */
  private readonly roster = signal<readonly { key: string; label: string }[]>([]);
  private readonly gameMasterId = signal<string | null>(null);
  private readonly gameMasterName = signal<string | null>(null);
  private readonly player: SpeechPlayer | undefined;
  private readonly assigned = new Map<string, string>();
  private readonly streams = new Map<number, Stream>();
  private readonly aims = new Map<number, Aim>();
  private view: PlayerView | undefined;
  /** The newest transcript entry already read (or passed over), by event sequence. */
  private roomsHeard = 0;
  private warnedBlocked = false;

  readonly availability = computed<VoiceAvailability>(() => {
    if (!this.deps.engine) return 'unsupported';
    if (this.deviceVoices.value.length > 0) return 'ready';
    if (this.deps.recordings) return 'recorded';
    return this.loaded.value ? 'no-voices' : 'checking';
  });
  readonly voices = computed<readonly VoiceOption[]>(() =>
    this.deviceVoices.value.map((voice) => ({
      id: voice.id,
      label: `${voice.name} (${voice.lang})`,
    })),
  );
  readonly speakers = computed<readonly VoiceSpeaker[]>(() => {
    const all = this.deviceVoices.value;
    const nameOf = (id: string | undefined): string | null =>
      all.find((voice) => voice.id === id)?.name ?? null;
    const narrator = this.gameMasterName.value ?? 'Game Master';
    return [{ key: 'gm', label: narrator }, ...this.roster.value].map(({ key, label }) => ({
      key,
      label: key === 'gm' ? `${label} (narrator)` : label,
      current: nameOf(this.pick(key, label)?.id),
    }));
  });
  readonly speaking = computed(() => this.player?.speaking.value ?? null);
  readonly canReplay = computed(() => this.player?.canReplay.value ?? false);

  constructor(
    private readonly deps: DirectorDeps,
    private readonly notify: (text: string) => void = () => undefined,
  ) {
    this.settings = signal(deps.settings.load());
    const engine = deps.engine;
    if (!engine) return;
    this.player = new SpeechPlayer({
      engine,
      sound: (job, retry) => this.sound(job, retry),
      onBlocked: () => {
        // Browsers refuse speech until the page has been clicked; Replay works after that.
        if (this.warnedBlocked) return;
        this.warnedBlocked = true;
        this.notify('The browser blocked spoken narration. Click Replay to hear it.');
      },
    });
    const refresh = (): void => {
      this.offered.value = engine.voices();
      this.assigned.clear();
    };
    refresh();
    engine.onVoicesChanged(() => {
      refresh();
      this.loaded.value = true;
    });
    // Some browsers never report the list when it is empty: stop waiting after a moment.
    setTimeout(() => {
      refresh();
      this.loaded.value = true;
    }, deps.voiceWaitMs ?? 1500);
  }

  /** Voice lists can arrive asynchronously. Decide pacing from support at session start. */
  localPacing(deviceSupported: boolean) {
    const settings = this.settings.value;
    return settings.enabled && deviceSupported ? { pacing: spokenPacing(settings) } : {};
  }

  /** A cinematic may finish while its audio is still playing at the listener's chosen speed. */
  afterSpeech(done: () => void): void {
    if (this.speaking.value === null) {
      done();
      return;
    }
    const unsubscribe = this.speaking.subscribe((speaker) => {
      if (speaker !== null) return;
      unsubscribe();
      done();
    });
  }

  // --- Settings and controls (the voice panel) ------------------------------------------------

  update(patch: Partial<Omit<VoiceSettings, 'voices'>>): void {
    const before = this.settings.value;
    this.change({ ...before, ...patch });
    if (patch.localOnly !== undefined && patch.localOnly !== before.localOnly)
      this.assigned.clear();
    // Cancel pending starts and recording fallbacks carrying the old
    // voice choice. Replay resolves each job with the new preference.
    if (!this.settings.value.enabled || (patch.localOnly && !before.localOnly)) this.silence();
  }

  setVoice(speakerKey: string, voiceId: string | null): void {
    const { [speakerKey]: _replaced, ...others } = this.settings.value.voices;
    this.change({
      ...this.settings.value,
      voices: voiceId ? { ...others, [speakerKey]: voiceId } : others,
    });
    this.preview(speakerKey);
  }

  reset(): void {
    this.assigned.clear();
    this.change({ ...this.settings.value, voices: {}, rate: 1, pitch: 1, volume: 1 });
  }

  preview(speakerKey = 'gm'): void {
    if (this.availability.value !== 'ready') return;
    const label =
      speakerKey === 'gm'
        ? this.narratorProfile().label
        : (this.roster.value.find((entry) => entry.key === speakerKey)?.label ?? speakerKey);
    this.player?.preview({
      group: 'preview',
      speakerKey,
      speakerLabel: label,
      text:
        speakerKey === 'gm'
          ? `I am ${label}. Shall we begin?`
          : `${label} here. What brings you to this place?`,
    });
  }

  private change(next: VoiceSettings): void {
    this.settings.value = next;
    this.deps.settings.save(next);
  }

  skip(): void {
    this.silence();
  }

  replay(): void {
    if (this.settings.value.enabled) this.player?.replay();
  }

  // --- What the game does ----------------------------------------------------------------------

  /**
   * Says something in the GM's voice outside any adjudication: the greeting at the table and the
   * portal introduction (slice #95). Paragraphs are said in order; quotes are not voiced apart.
   */
  playRecordings(group: string, lines: readonly RecordedLine[], caption?: Job['caption']): void {
    if (!this.player || !this.settings.value.enabled) return;
    this.player.enqueue(
      lines.map((line) => ({
        group,
        speakerKey: 'gm',
        speakerLabel: this.narratorProfile().label,
        ...(caption ? { caption } : {}),
        ...line,
      })),
    );
  }

  announce(group: string, text: string): void {
    if (!this.player || !this.settings.value.enabled || this.availability.value !== 'ready') return;
    const { lines } = plan(text, true, this.castFor(0));
    this.player.enqueue(lines.map((line) => this.job(group, line)));
  }

  /** The player is acting: stop talking over them. */
  noteLocalCommand(type: string): void {
    if (INTERRUPTING.has(type)) this.silence();
  }

  receiveUpdate(update: NarrationUpdate): void {
    const { view, events } = update;
    const selected = this.view !== undefined && this.gameMasterId.value !== view.gameMasterId;
    if (selected || update.snapshot || this.view?.sessionId !== view.sessionId) {
      this.silence();
      this.player?.forget();
      this.aims.clear();
    }
    this.view = view;
    this.roster.value = rosterOf(view, this.roster.value);
    this.gameMasterId.value = view.gameMasterId;
    this.gameMasterName.value = view.gameMasterId ? gameMasterVoice(view.gameMasterId).label : null;
    for (const event of events) {
      if (event.type !== 'IntentDeclared') continue;
      this.aims.set(event.payload.adjudicationId, {
        targetIds: event.payload.targetIds,
        question: /\?\s*$|^\s*(what|who|why|how|where|when|which|can|could|does|is|are)\b/i.test(
          event.payload.text,
        ),
      });
      if (this.aims.size > AIMS_KEPT) this.aims.delete(this.aims.keys().next().value!);
    }
    if (update.snapshot) {
      // After a reload nothing already told is told again.
      for (const entry of view.chronicle) this.streams.set(entry.adjudicationId, closed());
    }
    this.introduce(view, update.snapshot || selected);
    if (!update.snapshot && this.deps.recordings) {
      const prompt = skillPrompt(view, events);
      if (prompt) this.playRecordings('roll-' + view.adjudication?.adjudicationId, [prompt]);
    }
    for (const entry of view.chronicle) this.narrate(entry.adjudicationId, entry.text, true);
  }

  /** A piece of streamed narration. Sentences are spoken as soon as they are complete. */
  receiveNarration(adjudicationId: number, delta: string, done: boolean): void {
    const stream = this.streamOf(adjudicationId);
    if (stream.closed) return;
    stream.text += delta;
    this.say(adjudicationId, stream, done);
    if (done) stream.closed = true;
  }

  // --- Internals -------------------------------------------------------------------------------

  /** The final text of a narration the stream did not (fully) deliver. */
  private narrate(adjudicationId: number, text: string, final: boolean): void {
    const stream = this.streamOf(adjudicationId);
    if (stream.closed) return;
    // A stream that stopped short is finished from the final text; one that differs is not
    // repeated, because what was already said cannot be unsaid.
    if (stream.text.length > 0 && !text.startsWith(stream.text)) {
      stream.closed = true;
      return;
    }
    stream.text = text;
    this.say(adjudicationId, stream, final);
    if (final) stream.closed = true;
  }

  private streamOf(adjudicationId: number): Stream {
    let stream = this.streams.get(adjudicationId);
    if (!stream) {
      stream = { text: '', spoken: 0, closed: false };
      this.streams.set(adjudicationId, stream);
      if (this.streams.size > STREAMS_KEPT) this.streams.delete(this.streams.keys().next().value!);
    }
    return stream;
  }

  private say(adjudicationId: number, stream: Stream, final: boolean): void {
    if (!this.player || !this.settings.value.enabled || this.availability.value !== 'ready') {
      // Text only: nothing waits to be said later.
      if (final) stream.closed = true;
      return;
    }
    const { lines, groups } = plan(stream.text, final, this.castFor(adjudicationId), stream.spoken);
    stream.spoken = groups;
    const full =
      !this.deps.dialogueOnly ||
      this.settings.value.extraNarration ||
      this.aims.get(adjudicationId)?.question ||
      this.view?.transcript.some(
        ({ item }) => item.kind === 'roll' && item.adjudicationId === adjudicationId,
      );
    const replies = full ? lines : lines.filter((line) => line.speaker !== null);
    if (replies.length)
      this.player.enqueue(replies.map((line) => this.job(`narration-${adjudicationId}`, line)));
  }

  /**
   * Reads room descriptions as the engine writes them (first entry, a changed room, a requested
   * look): the transcript's `room` items, in order, once each. Actions and dice in the transcript
   * are never read.
   */
  private introduce(view: PlayerView, snapshot: boolean): void {
    const transcript = view.transcript;
    const newest = transcript.reduce((top, entry) => Math.max(top, entry.seq), 0);
    // Selection is narrated by the greeting. Reconnect never replays it.
    if (snapshot) this.roomsHeard = newest;
    if (!view.gameMasterId) return;
    const speak = this.player && this.settings.value.enabled && this.availability.value === 'ready';
    const rooms = transcript.filter(
      (entry) => entry.item.kind === 'room' && entry.seq > this.roomsHeard,
    );
    this.roomsHeard = Math.max(this.roomsHeard, newest);
    if (!speak) return;
    for (const entry of rooms) {
      if (entry.item.kind !== 'room') continue;
      const room = entry.item;
      if (this.deps.dialogueOnly && !this.settings.value.extraNarration && room.mode === 'changed')
        continue;
      const prose = room.mode === 'first' ? (room.spoken ?? room.text) : room.text;
      const { lines } = plan(prose, true, this.castFor(0));
      this.player?.enqueue(lines.map((line) => this.job(`room-${entry.seq}`, line)));
    }
  }

  private silence(): void {
    this.player?.stop();
    // Narration still arriving for what was cut off is not said later.
    for (const stream of this.streams.values()) stream.closed = true;
    for (const entry of this.view?.chronicle ?? []) {
      if (!this.streams.has(entry.adjudicationId)) this.streams.set(entry.adjudicationId, closed());
    }
  }

  private castFor(adjudicationId: number): Cast {
    const view = this.view;
    if (!view) return { speakers: [], party: [], aimedAt: [] };
    const mine = new Set(view.you.characterIds);
    const ofCreature = (creature: PlayerView['creatures'][number]) => ({
      entityId: creature.entityId,
      name: creature.name,
    });
    return {
      speakers: view.creatures
        .filter((creature) => !mine.has(creature.entityId) && creature.faction !== 'party')
        .map(ofCreature),
      party: view.creatures
        .filter((creature) => mine.has(creature.entityId) || creature.faction === 'party')
        .map(ofCreature),
      aimedAt: this.aims.get(adjudicationId)?.targetIds ?? [],
    };
  }

  private job(group: string, line: Line): Job {
    if (line.speaker === null) {
      const profile = this.narratorProfile();
      return { group, speakerKey: 'gm', speakerLabel: profile.label, text: line.text };
    }
    const creature = this.view?.creatures.find((c) => c.entityId === line.speaker);
    return {
      group,
      speakerKey: `npc:${creature?.templateId ?? line.speaker}`,
      speakerLabel: creature?.name ?? line.speaker,
      text: line.text,
    };
  }

  private narratorProfile(): VoiceProfile {
    const id = this.gameMasterId.value ?? 'narrator';
    return gameMasterVoice(id, this.gameMasterName.value ?? 'The Game Master');
  }

  private profileOf(key: string, label: string): VoiceProfile {
    return key === 'gm' ? this.narratorProfile() : characterVoice(key.slice('npc:'.length), label);
  }

  /** How a job sounds: the speaker's own pitch and pace, scaled by the player's settings. */
  private sound(
    job: Job,
    retry = false,
  ): {
    recording?: string;
    voiceId: string | undefined;
    localOnly: boolean;
    pitch: number;
    rate: number;
    volume: number;
  } {
    const settings = this.settings.value;
    const profile = this.profileOf(job.speakerKey, job.speakerLabel);
    // A voice that failed is replaced by the best one stored on the device.
    const voice = retry
      ? chooseVoice(
          job.speakerKey,
          profile.gender,
          usableVoices(this.offered.value, true),
          new Set(),
        )
      : this.pick(job.speakerKey, job.speakerLabel);
    return {
      ...(job.recording && !retry ? { recording: job.recording } : {}),
      voiceId: voice?.id,
      localOnly: settings.localOnly || retry,
      pitch: Math.min(2, Math.max(0.1, profile.pitch * settings.pitch)),
      rate: Math.min(2, Math.max(0.5, (job.recording ? 1 : profile.rate) * settings.rate)),
      volume: settings.volume,
    };
  }

  /**
   * The voice for a speaker: the one the player chose, else the best unused voice of their
   * gender, kept for the session.
   */
  private pick(key: string, label: string): DeviceVoice | undefined {
    const voices = this.deviceVoices.value;
    const chosen = this.settings.value.voices;
    const own = voices.find((voice) => voice.id === chosen[key]);
    if (own) return own;
    const known = voices.find((voice) => voice.id === this.assigned.get(key));
    if (known) return known;
    // Voices the player chose for others are theirs; the narrator picks first.
    const taken = new Set([...this.assigned.values(), ...Object.values(chosen)]);
    const picked = chooseVoice(key, this.profileOf(key, label).gender, voices, taken);
    if (picked) this.assigned.set(key, picked.id);
    return picked;
  }
}

/** The non-player creatures in the scene, kept once each by template, in view order. */
function rosterOf(
  view: PlayerView,
  previous: readonly { key: string; label: string }[],
): { key: string; label: string }[] {
  const mine = new Set(view.you.characterIds);
  const seen = new Map(previous.map((entry) => [entry.key, entry]));
  for (const creature of view.creatures) {
    if (mine.has(creature.entityId) || creature.faction === 'party') continue;
    // A disguised creature has no template in the view (ADR 0024, R5): its own id keys its voice.
    const key = `npc:${creature.templateId ?? creature.entityId}`;
    seen.set(key, {
      key,
      label: creature.name,
    });
  }
  return [...seen.values()];
}

function closed(): Stream {
  return { text: '', spoken: 0, closed: true };
}
