import type { ContentBundle } from '@btb/content';
import type { IntentType } from '@btb/rules';
import { virtualClock, type GmClock } from './clock';
import type { ExecutionPath, GmConfigInput } from './config';
import type { CallMetric } from './orchestrator';
import { Playtest } from './playtest';
import type { GmProvider } from './provider';
import type { SpendLimits, SpendStore } from './spend';

/**
 * The phase 3 GM benchmark (docs/AI_GM_SPEC.md): identical scripted actions in the playtest
 * scenario, for every GM and execution path, measuring latency, tokens, cost, ruling accuracy and
 * how different the GMs sound. With the mock provider it checks the harness and the paths at no
 * cost; a real provider runs only on the server after the owner authorizes spending.
 */

export type BenchmarkStep =
  | { readonly kind: 'move'; readonly col: number; readonly row: number }
  | {
      readonly kind: 'act';
      readonly text: string;
      readonly intentType: IntentType;
      readonly targets?: readonly string[];
      /** A die value entered by hand for every die, or a virtual roll. */
      readonly roll?: number | 'virtual';
      /** Answer if the GM asks for clarification. */
      readonly answer?: string;
    };

export interface BenchmarkScenario {
  readonly id: string;
  readonly title: string;
  readonly kind:
    'social' | 'unusual' | 'unexpected' | 'failed-check' | 'exceptional' | 'persistent' | 'routine';
  readonly steps: readonly BenchmarkStep[];
}

/** Scenarios in the Old Crypt playtest, covering the categories the owner asked for. */
export const PLAYTEST_SCENARIOS: readonly BenchmarkScenario[] = [
  {
    id: 'persuade-warden',
    title: 'Persuade the warden',
    kind: 'social',
    steps: [
      {
        kind: 'act',
        text: 'I tell Old Tobin the village needs Saint Varra back, and ask for his help.',
        intentType: 'persuade',
        targets: ['warden'],
        roll: 14,
      },
    ],
  },
  {
    id: 'sing-to-warden',
    title: 'Sing to distract the warden',
    kind: 'unusual',
    steps: [
      {
        kind: 'act',
        text: 'I sing a ridiculous drinking song to distract Tobin.',
        intentType: 'improvise',
        targets: ['warden'],
        roll: 12,
      },
    ],
  },
  {
    id: 'search-shrine',
    title: 'Search the shrine wall',
    kind: 'unexpected',
    steps: [
      { kind: 'move', col: 4, row: 6 },
      { kind: 'move', col: 4, row: 9 },
      {
        kind: 'act',
        text: 'I run my hands along the clean wall looking for a hidden door.',
        intentType: 'search',
        roll: 13,
      },
    ],
  },
  {
    id: 'intimidate-fails',
    title: 'Intimidation that fails',
    kind: 'failed-check',
    steps: [
      {
        kind: 'act',
        text: 'I threaten Tobin and demand the keys.',
        intentType: 'intimidate',
        targets: ['warden'],
        roll: 3,
      },
    ],
  },
  {
    id: 'exceptional-persuasion',
    title: 'An exceptional persuasion',
    kind: 'exceptional',
    steps: [
      {
        kind: 'act',
        text: 'I kneel and swear on Saint Varra that the relic goes home to the village.',
        intentType: 'persuade',
        targets: ['warden'],
        roll: 20,
      },
    ],
  },
  {
    id: 'consequences-persist',
    title: 'A later action in the changed world',
    kind: 'persistent',
    steps: [
      {
        kind: 'act',
        text: 'I ask Tobin for help in the name of the village.',
        intentType: 'persuade',
        targets: ['warden'],
        roll: 18,
      },
      {
        kind: 'act',
        text: 'I ask Tobin what else he knows.',
        intentType: 'persuade',
        targets: ['warden'],
      },
    ],
  },
  {
    id: 'locked-door',
    title: 'Open a locked door',
    kind: 'routine',
    steps: [
      { kind: 'move', col: 8, row: 3 },
      { kind: 'move', col: 15, row: 3 },
      {
        kind: 'act',
        text: 'I open the iron door.',
        intentType: 'interact',
        targets: ['iron-door'],
      },
    ],
  },
];

export interface ActionResult {
  readonly gameMasterId: string;
  readonly path: ExecutionPath;
  readonly scenarioId: string;
  readonly kind: BenchmarkScenario['kind'];
  readonly status: string;
  readonly reason: string | null;
  /** Time spent in GM calls from the declaration to the roll prompt (or the ruling). */
  readonly toPromptMs: number;
  /** From the roll to the first narration text the players see. */
  readonly rollToTextMs: number | null;
  readonly calls: number;
  /** Wall time of every GM call for the action, added up. */
  readonly totalMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly usd: number;
  /** Answers the session or the schema refused: a measure of ruling accuracy. */
  readonly refused: number;
  readonly narration: string;
  /** Every provider call the action made, for the full report. */
  readonly metrics: readonly CallMetric[];
}

export interface BenchmarkOptions {
  readonly content: ContentBundle;
  /** A provider per GM; the clock is the run's clock (virtual unless `clock` says otherwise). */
  readonly provider: (gameMasterId: string, clock: GmClock) => GmProvider;
  readonly gameMasterIds: readonly string[];
  readonly paths?: readonly ExecutionPath[];
  readonly scenarios?: readonly BenchmarkScenario[];
  /** A fresh clock per scenario. Default: a virtual clock. A real provider needs a real clock. */
  readonly clock?: () => GmClock;
  /** Orchestrator settings besides the path (the live benchmark turns reading pauses off). */
  readonly config?: GmConfigInput;
  /** Where spend is recorded and limited; the live benchmark passes the durable ledger store. */
  readonly spendStore?: SpendStore;
  readonly limits?: Partial<SpendLimits>;
  /** Prefix of the session ids in spend records. */
  readonly runId?: string;
  /** For the cost-per-hour estimate. */
  readonly actionsPerHour?: number;
  /** Called after each action, for progress output. */
  readonly onAction?: (result: ActionResult) => void;
}

export interface BenchmarkReport {
  readonly model: string;
  readonly results: readonly ActionResult[];
  readonly summary: readonly {
    readonly path: ExecutionPath;
    readonly gameMasterId: string;
    readonly actions: number;
    readonly meanToPromptMs: number;
    readonly p95ToPromptMs: number;
    readonly within3s: number;
    readonly meanRollToTextMs: number | null;
    /** Mean time to first token over every call that reported one. */
    readonly meanFirstTokenMs: number | null;
    readonly callsPerAction: number;
    readonly usdPerAction: number;
    /** Share of prompt tokens read from the cache. */
    readonly cacheHitRate: number;
    readonly refused: number;
  }[];
  readonly totals: {
    readonly actions: number;
    readonly calls: number;
    readonly usd: number;
    readonly usdPerAction: number;
    /** `usdPerAction` times `actionsPerHour`. */
    readonly usdPerHour: number;
    readonly actionsPerHour: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWriteTokens: number;
  };
  /** Mean word-set overlap between GMs narrating the same action (0 distinct, 1 identical). */
  readonly personaOverlap: number;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

function cacheHitRate(rows: readonly ActionResult[]): number {
  const read = sum(rows.map((r) => r.cacheReadTokens));
  const prompt = sum(rows.map((r) => r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens));
  return prompt === 0 ? 0 : read / prompt;
}

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 2),
  );
}

function overlap(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((word) => y.has(word)).length;
  const union = new Set([...x, ...y]).size;
  return union === 0 ? 1 : shared / union;
}

/** Metric outcomes that stand for a request actually sent to the provider. */
const PROVIDER_CALLS: ReadonlySet<CallMetric['outcome']> = new Set(['ok', 'timeout', 'error']);

async function runScenario(
  options: BenchmarkOptions,
  gameMasterId: string,
  path: ExecutionPath,
  scenario: BenchmarkScenario,
): Promise<ActionResult[]> {
  const clock = options.clock ? options.clock() : virtualClock();
  const provider = options.provider(gameMasterId, clock);
  const table = new Playtest({
    clock,
    content: options.content,
    gameMasterId,
    provider,
    config: { ...options.config, rollPath: path },
    ...(options.spendStore ? { spendStore: options.spendStore } : {}),
    ...(options.limits ? { limits: options.limits } : {}),
    sessionId: `${options.runId ?? 'bench'}-${gameMasterId}-${path}-${scenario.id}`,
  });
  const results: ActionResult[] = [];
  for (const step of scenario.steps) {
    if (step.kind === 'move') {
      table.move(step.col, step.row);
      continue;
    }
    const firstMetric = table.metrics.length;
    const id = table.declare(step.text, step.intentType, [...(step.targets ?? [])]);
    await table.settle();
    if (table.state.adjudications[String(id)]?.status === 'clarifying') {
      table.answer(id, step.answer ?? 'I mean exactly what I said.');
      await table.settle();
    }
    const beforeRoll = table.metrics.length;
    if (table.state.adjudications[String(id)]?.status === 'awaiting-roll') {
      if (step.roll === undefined || step.roll === 'virtual') table.roll(id);
      else table.rollManual(id, step.roll);
      await table.settle();
    }
    const metrics: CallMetric[] = table.metrics.slice(firstMetric);
    const afterRoll = table.metrics.slice(beforeRoll);
    const textAfterRoll = afterRoll.find(
      (m) =>
        m.stage === 'interpret-and-narrate' ||
        (m.stage === 'narration' && m.firstTokenMs !== undefined),
    );
    const rolled = beforeRoll < table.metrics.length && afterRoll.length > 0;
    const record = table.state.adjudications[String(id)];
    results.push({
      gameMasterId,
      path,
      scenarioId: scenario.id,
      kind: scenario.kind,
      status: record?.status ?? 'pruned',
      reason: record?.terminal?.reason ?? null,
      toPromptMs: sum(
        table.metrics
          .slice(firstMetric, beforeRoll)
          .filter((m) => m.stage === 'adjudication')
          .map((m) => m.ms),
      ),
      rollToTextMs:
        rolled && textAfterRoll
          ? sum(afterRoll.slice(0, afterRoll.indexOf(textAfterRoll)).map((m) => m.ms)) +
            (textAfterRoll.firstTokenMs ?? textAfterRoll.ms)
          : null,
      calls: metrics.filter((m) => PROVIDER_CALLS.has(m.outcome)).length,
      totalMs: sum(metrics.map((m) => m.ms)),
      inputTokens: sum(metrics.map((m) => m.usage.inputTokens)),
      outputTokens: sum(metrics.map((m) => m.usage.outputTokens)),
      cacheReadTokens: sum(metrics.map((m) => m.usage.cacheReadTokens)),
      cacheWriteTokens: sum(metrics.map((m) => m.usage.cacheWriteTokens)),
      usd: sum(metrics.map((m) => m.usd)),
      refused: metrics.filter((m) => m.outcome === 'invalid' || m.outcome === 'rejected').length,
      narration: table.narrationFor(id) ?? '',
      metrics,
    });
    options.onAction?.(results[results.length - 1]!);
  }
  table.orchestrator.stop();
  return results;
}

export async function runBenchmark(options: BenchmarkOptions): Promise<BenchmarkReport> {
  const paths = options.paths ?? ['A', 'B', 'C'];
  const scenarios = options.scenarios ?? PLAYTEST_SCENARIOS;
  const results: ActionResult[] = [];
  for (const path of paths) {
    for (const gameMasterId of options.gameMasterIds) {
      for (const scenario of scenarios) {
        results.push(...(await runScenario(options, gameMasterId, path, scenario)));
      }
    }
  }
  const summary = paths.flatMap((path) =>
    options.gameMasterIds.map((gameMasterId) => {
      const rows = results.filter((r) => r.path === path && r.gameMasterId === gameMasterId);
      const rolled = rows.flatMap((r) => (r.rollToTextMs === null ? [] : [r.rollToTextMs]));
      const firstTokens = rows.flatMap((r) =>
        r.metrics.flatMap((m) =>
          m.outcome === 'ok' && m.firstTokenMs !== undefined ? [m.firstTokenMs] : [],
        ),
      );
      return {
        path,
        gameMasterId,
        actions: rows.length,
        meanToPromptMs: Math.round(mean(rows.map((r) => r.toPromptMs))),
        p95ToPromptMs: Math.round(
          percentile(
            rows.map((r) => r.toPromptMs),
            0.95,
          ),
        ),
        within3s:
          rows.length === 0 ? 0 : rows.filter((r) => r.toPromptMs <= 3000).length / rows.length,
        meanRollToTextMs: rolled.length > 0 ? Math.round(mean(rolled)) : null,
        meanFirstTokenMs: firstTokens.length > 0 ? Math.round(mean(firstTokens)) : null,
        callsPerAction: mean(rows.map((r) => r.calls)),
        usdPerAction: mean(rows.map((r) => r.usd)),
        cacheHitRate: cacheHitRate(rows),
        refused: sum(rows.map((r) => r.refused)),
      };
    }),
  );
  const overlaps: number[] = [];
  for (const path of paths) {
    for (const scenario of scenarios) {
      const texts = results
        .filter((r) => r.path === path && r.scenarioId === scenario.id)
        .map((r) => r.narration);
      for (let i = 0; i < texts.length; i += 1) {
        for (let j = i + 1; j < texts.length; j += 1) overlaps.push(overlap(texts[i]!, texts[j]!));
      }
    }
  }
  const actionsPerHour = options.actionsPerHour ?? 30;
  const usd = sum(results.map((r) => r.usd));
  const usdPerAction = results.length === 0 ? 0 : usd / results.length;
  return {
    model: options.provider(options.gameMasterIds[0] ?? '', virtualClock()).model,
    results,
    summary,
    totals: {
      actions: results.length,
      calls: sum(results.map((r) => r.calls)),
      usd,
      usdPerAction,
      usdPerHour: usdPerAction * actionsPerHour,
      actionsPerHour,
      inputTokens: sum(results.map((r) => r.inputTokens)),
      outputTokens: sum(results.map((r) => r.outputTokens)),
      cacheReadTokens: sum(results.map((r) => r.cacheReadTokens)),
      cacheWriteTokens: sum(results.map((r) => r.cacheWriteTokens)),
    },
    personaOverlap: Math.round(mean(overlaps) * 100) / 100,
  };
}

/** A Markdown table of the summary, for reports. */
export function formatReport(report: BenchmarkReport): string {
  const t = report.totals;
  const lines = [
    `Model: ${report.model}. Persona overlap (0 distinct, 1 identical): ${report.personaOverlap}.`,
    `Totals: ${t.actions} actions, ${t.calls} calls, USD ${t.usd.toFixed(4)} ` +
      `(${t.usdPerAction.toFixed(5)} per action, about ${t.usdPerHour.toFixed(3)} per hour at ` +
      `${t.actionsPerHour} actions an hour). Tokens: ${t.inputTokens} input, ` +
      `${t.cacheReadTokens} cache read, ${t.cacheWriteTokens} cache write, ${t.outputTokens} output.`,
    '',
    '| Path | GM | Actions | Mean to roll prompt (ms) | p95 (ms) | Within 3 s | Mean roll to text (ms) | Mean first token (ms) | Calls/action | USD/action | Cache hits | Refused |',
    '| ---- | -- | ------- | ------------------------ | -------- | ---------- | ---------------------- | --------------------- | ------------ | ---------- | ---------- | ------- |',
  ];
  for (const row of report.summary) {
    lines.push(
      `| ${row.path} | ${row.gameMasterId} | ${row.actions} | ${row.meanToPromptMs} | ${
        row.p95ToPromptMs
      } | ${Math.round(row.within3s * 100)}% | ${row.meanRollToTextMs ?? '-'} | ${
        row.meanFirstTokenMs ?? '-'
      } | ${row.callsPerAction.toFixed(2)} | ${row.usdPerAction.toFixed(5)} | ${Math.round(
        row.cacheHitRate * 100,
      )}% | ${row.refused} |`,
    );
  }
  return lines.join('\n');
}
