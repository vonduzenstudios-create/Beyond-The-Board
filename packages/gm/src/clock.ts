/**
 * Time for the orchestrator. Headless: the browser and the server supply real timers; tests and
 * the benchmark use the virtual clock, which runs every wait instantly in order.
 */
export interface Timer {
  readonly done: Promise<void>;
  cancel(): void;
}

export interface GmClock {
  now(): number;
  after(ms: number): Timer;
}

export function sleep(clock: GmClock, ms: number): Promise<void> {
  return clock.after(ms).done;
}

interface Pending {
  readonly at: number;
  readonly order: number;
  readonly resolve: () => void;
}

export interface VirtualClock extends GmClock {
  advance(ms: number): Promise<void>;
  /** Runs every pending timer in time order until nothing is waiting. */
  runAll(limit?: number): Promise<void>;
}

/** Lets promise chains settle between timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 200; i += 1) await Promise.resolve();
}

export function virtualClock(start = 1_000_000): VirtualClock {
  let time = start;
  let order = 0;
  let pending: Pending[] = [];
  const next = (): Pending | undefined =>
    [...pending].sort((a, b) => a.at - b.at || a.order - b.order)[0];
  const fire = (timer: Pending): void => {
    pending = pending.filter((p) => p !== timer);
    time = Math.max(time, timer.at);
    timer.resolve();
  };
  return {
    now: () => time,
    after(ms) {
      if (ms <= 0) return { done: Promise.resolve(), cancel: () => undefined };
      let entry: Pending | undefined;
      const done = new Promise<void>((resolve) => {
        entry = { at: time + ms, order: (order += 1), resolve };
        pending.push(entry);
      });
      return {
        done,
        cancel: () => {
          pending = pending.filter((p) => p !== entry);
        },
      };
    },
    async advance(ms) {
      const target = time + ms;
      await settle();
      for (let timer = next(); timer && timer.at <= target; timer = next()) {
        fire(timer);
        await settle();
      }
      time = target;
    },
    async runAll(limit = 10_000) {
      await settle();
      for (let i = 0; i < limit; i += 1) {
        const timer = next();
        if (!timer) return;
        fire(timer);
        await settle();
      }
      throw new Error('The virtual clock did not settle.');
    },
  };
}
