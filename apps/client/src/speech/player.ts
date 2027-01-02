import { signal, type ReadonlySignal } from '@preact/signals';
import type { SpeechEngine, Utterance } from './engine';

/** One thing to say, with the speaker it belongs to. Voice settings are applied when it starts. */
export interface Job {
  /** The narration (adjudication or introduction) this belongs to, for replay. */
  readonly group: string;
  readonly speakerKey: string;
  readonly speakerLabel: string;
  readonly text: string;
  readonly recording?: string;
  /** A recording group owns its captions even when replayed without camera movement. */
  readonly caption?: (text: string | null, failed?: boolean) => void;
}

export interface PlayerDeps {
  readonly engine: SpeechEngine;
  /** How a job sounds right now (settings are read when it starts, so changes apply at once). */
  readonly sound: (job: Job, retry?: boolean) => Omit<Utterance, 'text'>;
  /** Called when the engine refuses to speak (for example before the page has been clicked). */
  readonly onBlocked?: () => void;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/** Longest an utterance may take before it is assumed stuck and skipped. */
function allowedMs(text: string, rate: number): number {
  return 4_000 + (text.length / 8 / Math.max(0.3, rate)) * 1000;
}

/**
 * One voice at a time: a queue in front of the engine. Voices never overlap, a stuck utterance
 * never blocks the rest, and the last narration can be said again.
 */
export class SpeechPlayer {
  private queue: Job[] = [];
  private current: Job | undefined;
  private watchdog: unknown;
  private lastGroup: Job[] = [];
  private readonly retried = new WeakSet<Job>();
  private readonly speakingSignal = signal<string | null>(null);
  private readonly replayableSignal = signal(false);

  constructor(private readonly deps: PlayerDeps) {}

  /** Who is speaking now, or null. */
  get speaking(): ReadonlySignal<string | null> {
    return this.speakingSignal;
  }

  get canReplay(): ReadonlySignal<boolean> {
    return this.replayableSignal;
  }

  get busy(): boolean {
    return this.current !== undefined || this.queue.length > 0;
  }

  enqueue(jobs: readonly Job[]): void {
    if (jobs.length === 0) return;
    for (const job of jobs) this.remember(job);
    this.queue.push(...jobs);
    this.next();
  }

  /** Silences what is being said and drops what is waiting. */
  stop(): void {
    this.queue = [];
    this.finish(true);
  }

  /** A new snapshot or speaker must never inherit another table's replay. */
  forget(): void {
    this.stop();
    this.lastGroup = [];
    this.replayableSignal.value = false;
  }

  /** Says the last narration again from its start, in place of whatever is being said. */
  replay(): void {
    const jobs = this.lastGroup;
    if (jobs.length === 0) return;
    this.stop();
    this.queue = [...jobs];
    this.next();
  }

  /** Says something that is not part of the game narration (a voice preview). */
  preview(job: Job): void {
    this.stop();
    this.queue = [job];
    this.next();
  }

  private remember(job: Job): void {
    if (job.group.startsWith('preview')) return;
    if (this.lastGroup[0]?.group !== job.group) this.lastGroup = [];
    this.lastGroup.push(job);
    this.replayableSignal.value = true;
  }

  private next(): void {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) {
      this.speakingSignal.value = null;
      return;
    }
    this.current = job;
    job.caption?.(job.text);
    this.speakingSignal.value = job.speakerLabel;
    const sound = this.deps.sound(job);
    this.watch(job, sound.rate);
    this.deps.engine.speak(
      { text: job.text, ...sound },
      () => this.finish(false),
      (reason) => this.failed(job, sound.voiceId, reason),
    );
  }

  /** Gives up on an utterance that never ends. */
  private watch(job: Job, rate: number): void {
    const setTimer = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.watchdog = setTimer(() => this.finish(true, true, true), allowedMs(job.text, rate));
  }

  private failed(job: Job, tried: string | undefined, reason: string): void {
    // The engine was not allowed to speak: the rest would fail the same way.
    if (reason === 'not-allowed') {
      this.queue = [];
      this.deps.onBlocked?.();
    } else if (this.current === job && !this.retried.has(job)) {
      // A voice served over the network can fail where a stored one does not: say the line once
      // more in a voice stored on the device, rather than losing it.
      this.retried.add(job);
      const again = this.deps.sound(job, true);
      if (again.voiceId && again.voiceId !== tried) {
        clearTimer(this.deps, this.watchdog);
        this.watch(job, again.rate);
        this.deps.engine.speak(
          { text: job.text, ...again },
          () => this.finish(false),
          () => this.finish(false, false, true),
        );
        return;
      }
    }
    this.finish(false, false, true);
  }

  /** Ends the current utterance, then starts the next. `silence` stops the engine first. */
  private finish(silence: boolean, advance = false, failed = false): void {
    if (!this.current) return;
    clearTimer(this.deps, this.watchdog);
    if (silence) this.deps.engine.stop();
    const caption = this.current.caption;
    this.current = undefined;
    if (failed) caption?.(null, true);
    if (caption && caption !== this.queue[0]?.caption) caption(null);
    if (!silence || advance) this.next();
    else this.speakingSignal.value = null;
  }
}

function clearTimer(deps: PlayerDeps, handle: unknown): void {
  (deps.clearTimer ?? ((h) => clearTimeout(h as never)))(handle);
}
