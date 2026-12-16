import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockGmProvider, Playtest, SpendLedger, SpendLimitsSchema, virtualClock } from '@btb/gm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GM_CONFIG_PATH,
  loadGmConfig,
  modelPricing,
  type AnthropicProfile,
} from '../../src/gm/config';
import { openResponseStore, openSpendStore, spendLedgerPath } from '../../src/gm/stores';
import { realContent } from './fake-api';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'btb-spend-'));
  dirs.push(dir);
  return dir;
}

const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
const sonnetPricing = modelPricing(loaded.config.profiles.sonnet as AnthropicProfile);

function open(dir: string) {
  const result = openSpendStore(dir);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.store;
}

/** Plays one action with the mock GM priced like Sonnet, recording spend in `dir`. */
async function playOneAction(dir: string, sessionId: string): Promise<void> {
  const store = open(dir);
  try {
    const clock = virtualClock(Date.now());
    const table = new Playtest({
      content: realContent(),
      gameMasterId: 'magnus',
      provider: new MockGmProvider({ pricing: sonnetPricing }),
      clock,
      spendStore: store,
      sessionId,
    });
    const id = table.declare('I ask Old Tobin for help.', 'persuade', ['warden']);
    await table.settle();
    if (table.state.adjudications[String(id)]?.status === 'awaiting-roll') {
      table.rollManual(id, 15);
      await table.settle();
    }
    table.orchestrator.stop();
  } finally {
    store.close();
  }
}

describe('durable spend ledger', () => {
  it('keeps every reservation and settlement across restarts and sessions', async () => {
    const dir = tempDir();
    await playOneAction(dir, 'session-a');
    const store = open(dir);
    try {
      const totals = new SpendLedger(store, SpendLimitsSchema.parse({}), 'b', Date.now).totals();
      expect(totals.monthUsd).toBeGreaterThan(0);
      expect(totals.openRequests).toBe(0);
    } finally {
      store.close();
    }
  });

  it('counts spend from earlier sessions against the limits after a restart', async () => {
    const dir = tempDir();
    await playOneAction(dir, 'session-a');
    await playOneAction(dir, 'session-b');
    const store = open(dir);
    try {
      const entries = store.entries();
      expect(entries.filter((e) => e.kind === 'reserve').length).toBeGreaterThan(1);
      const reserves = entries.flatMap((e) => (e.kind === 'reserve' ? [e] : []));
      expect(reserves.every((e) => e.priceRef === undefined || e.priceRef.length > 0)).toBe(true);
      expect(new Set(reserves.map((e) => e.sessionId))).toEqual(
        new Set(['session-a', 'session-b']),
      );
      const settled = entries.filter((e) => e.kind === 'settle');
      expect(settled.every((e) => e.kind === 'settle' && e.ms !== undefined)).toBe(true);
      const ledger = new SpendLedger(store, SpendLimitsSchema.parse({}), 'session-c', Date.now);
      expect(ledger.totals().sessionUsd).toBe(0);
      expect(ledger.totals().dayUsd).toBeGreaterThan(0);
    } finally {
      store.close();
    }
  });

  it('marks a reservation left open by a crash as unknown and counts it in full', () => {
    const dir = tempDir();
    const store = open(dir);
    const ledger = new SpendLedger(store, SpendLimitsSchema.parse({}), 'session-a', Date.now);
    const reserved = ledger.reserve('adj-1:adjudication:1', 'claude-sonnet-5-5', 0.05);
    expect(reserved.ok).toBe(true);
    store.close(); // a crash: no settlement was written

    const reopened = open(dir);
    try {
      const after = new SpendLedger(reopened, SpendLimitsSchema.parse({}), 'session-a', Date.now);
      expect(after.recover()).toHaveLength(1);
      expect(after.totals().unknownUsd).toBeCloseTo(0.05);
      expect(after.statusOf('adj-1:adjudication:1')).toBe('unknown');
    } finally {
      reopened.close();
    }
  });

  it('discards a torn final entry and refuses a corrupt one in the middle', () => {
    const dir = tempDir();
    const store = open(dir);
    new SpendLedger(store, SpendLimitsSchema.parse({}), 's', Date.now).reserve('k', 'm', 0.01);
    store.close();
    const path = spendLedgerPath(dir);
    appendFileSync(path, '12345 {"kind":"res');
    const reopened = open(dir);
    expect(reopened.tornBytes).toBeGreaterThan(0);
    expect(reopened.entries()).toHaveLength(1);
    reopened.close();

    writeFileSync(path, `garbage line\n${readFileSync(path, 'utf8')}`);
    expect(openSpendStore(dir).ok).toBe(false);
  });

  it('lets only one process hold the ledger', () => {
    const dir = tempDir();
    const store = open(dir);
    try {
      // This process holds it; a second open in the same process is a crash reopen, so model a
      // different holder by writing another live pid (the parent process) into the lock.
      writeFileSync(join(dir, 'spend', 'ledger.lock'), String(process.ppid));
      const second = openSpendStore(dir);
      expect(second.ok).toBe(false);
    } finally {
      store.close();
    }
  });
});

describe('durable response store', () => {
  it('reopens after recording an answer that could not be read (no output)', () => {
    const dir = tempDir();
    const usage = { inputTokens: 900, outputTokens: 552, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const first = openResponseStore(dir);
    if (!first.ok) throw new Error(first.problems.join('\n'));
    first.store.put({ requestKey: 'adj:3:adjudication:2', output: undefined, usage });
    first.store.put({
      requestKey: 'adj:3:adjudication:3',
      output: { kind: 'decline', reason: 'No.' },
      usage,
    });
    first.store.close();
    const again = openResponseStore(dir);
    if (!again.ok) throw new Error(again.problems.join('\n'));
    expect(again.store.get('adj:3:adjudication:2')).toEqual({
      requestKey: 'adj:3:adjudication:2',
      output: undefined,
      usage,
    });
    expect(again.store.get('adj:3:adjudication:3')?.output).toEqual({
      kind: 'decline',
      reason: 'No.',
    });
    again.store.close();
  });
});
