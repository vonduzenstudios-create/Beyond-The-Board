import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeSync,
} from 'node:fs';

/**
 * Exclusive lock files holding the owning process id. Two processes writing one append-only file
 * would interleave entries, so each durable file (a session journal, the spend ledger) has one.
 */

/** The id of another running process that holds the lock at `path`, if any. */
export function lockHolder(path: string): number | undefined {
  let holder: number;
  try {
    holder = Number(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
  return Number.isInteger(holder) && holder !== process.pid && isRunning(holder)
    ? holder
    : undefined;
}

/**
 * Creates the lock exclusively; a lock left by a process that no longer runs (a crash) is removed
 * and the exclusive create tried once more, so of two processes taking it over only one succeeds.
 * `what` names the locked thing in problems, such as `Session <dir>`.
 */
export function acquireLockFile(
  path: string,
  what: string,
): { ok: true } | { ok: false; problems: string[] } {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(path, 'wx');
      try {
        writeSync(fd, String(process.pid));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      return { ok: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const holder = lockHolder(path);
    if (holder !== undefined) {
      return { ok: false, problems: [`${what} is open in process ${holder}`] };
    }
    // Left by a process that has stopped, or by this one (a test reopening after a simulated crash).
    rmSync(path, { force: true });
  }
  return { ok: false, problems: [`${what} is being opened by another process`] };
}

export function releaseLockFile(path: string): void {
  try {
    if (Number(readFileSync(path, 'utf8')) === process.pid) unlinkSync(path);
  } catch {
    // Already gone.
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
