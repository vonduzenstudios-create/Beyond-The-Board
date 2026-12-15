import { describe, expect, it } from 'vitest';
import { formatReport, LIFELIKE, MockGmProvider, runBenchmark, sleep } from '../src';
import { GM_IDS, realContent } from './content';

describe('GM benchmark harness (mock provider, no paid calls)', () => {
  it('runs every scenario for every GM and path and reports the measures', async () => {
    const report = await runBenchmark({
      content: realContent(),
      gameMasterIds: GM_IDS,
      provider: (_gm, clock) =>
        new MockGmProvider({ latency: LIFELIKE, delay: (ms) => sleep(clock, ms) }),
    });
    expect(report.model).toBe('mock');
    expect(report.summary).toHaveLength(15);
    const byPath = (path: string) => report.summary.filter((row) => row.path === path);
    const calls = (path: string) =>
      byPath(path).reduce((total, row) => total + row.callsPerAction, 0) / 5;
    // Path A needs the most calls, B and C fewer (docs/AI_GM_SPEC.md).
    expect(calls('A')).toBeGreaterThan(calls('B'));
    expect(calls('A')).toBeGreaterThan(calls('C'));
    expect(report.summary.every((row) => row.refused === 0)).toBe(true);
    expect(report.summary.every((row) => row.within3s === 1)).toBe(true);
    expect(report.personaOverlap).toBeLessThan(0.6);
    expect(report.results.every((r) => r.usd === 0)).toBe(true);
    expect(formatReport(report)).toContain('| C | morvane |');
  });
});
