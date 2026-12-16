import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContent, type ContentBundle } from '@btb/content';
import {
  MockGmProvider,
  Playtest,
  type AdjudicationContext,
  type GmProvider,
  type InterpretationContext,
  type ModelPricing,
  type NarrationContext,
  type NarrationStream,
  type ProviderAnswer,
  type ProviderRequest,
} from '@btb/gm';
import { regionIdsOf } from '@btb/session';
import { PUBLIC_CONTENT_ROOT, readAllContent } from '@btb/tools/content-files';

/** This repository: the private content root. */
export const PRIVATE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

let cached: ContentBundle | undefined;

/** The engine's public content with this repository merged in, validated like the server does. */
export function content(): ContentBundle {
  if (cached) return cached;
  const result = loadContent(readAllContent(PUBLIC_CONTENT_ROOT, PRIVATE_ROOT));
  if (!result.ok) {
    throw new Error(result.problems.map((p) => `${p.path}: ${p.message}`).join('\n'));
  }
  cached = result.bundle;
  return cached;
}

/** The five GM profiles shipped with the engine. */
export function gameMasterIds(): string[] {
  return [...content().gameMasters.keys()].sort();
}

const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

type Scripted = (context: AdjudicationContext) => unknown;

/**
 * The mock GM with chosen adjudications scripted, standing in for a model's ruling. A scripted
 * answer is what a GM would send; the session still validates and applies it exactly as it would a
 * live model's. Nothing here spends.
 */
export class ScriptedGm implements GmProvider {
  readonly model = 'scripted';
  readonly calls: string[] = [];
  readonly ruled: AdjudicationContext[] = [];
  readonly narrated: NarrationContext[] = [];
  readonly pricing: ModelPricing;
  private readonly mock = new MockGmProvider({});
  private readonly queue: Scripted[] = [];

  constructor() {
    this.pricing = this.mock.pricing;
  }

  /** The next adjudication answers with this (a decision object, or a function of the context). */
  next(answer: unknown): this {
    this.queue.push(typeof answer === 'function' ? (answer as Scripted) : () => answer);
    return this;
  }

  /** Drops what was scripted but not asked for (a local ruling settled the action first). */
  clear(): number {
    return this.queue.splice(0).length;
  }

  maxCostUsd(request: ProviderRequest): number {
    return this.mock.maxCostUsd(request);
  }
  adjudicate(context: AdjudicationContext): Promise<ProviderAnswer> {
    this.calls.push('adjudicate');
    this.ruled.push(context);
    const scripted = this.queue.shift();
    if (scripted) return Promise.resolve({ output: scripted(context), usage: USAGE });
    return this.mock.adjudicate(context);
  }
  interpret(context: InterpretationContext): Promise<ProviderAnswer> {
    this.calls.push('interpret');
    return this.mock.interpret(context);
  }
  interpretAndNarrate(context: InterpretationContext): Promise<ProviderAnswer> {
    this.calls.push('interpretAndNarrate');
    return this.mock.interpretAndNarrate(context);
  }
  narrate(context: NarrationContext): NarrationStream {
    this.calls.push('narrate');
    this.narrated.push(context);
    return this.mock.narrate(context);
  }
}

/** A GM ruling that cites an authored interaction with no roll. */
export const cite = (interactionId: string, purpose = 'other') => ({
  kind: 'resolve_without_roll',
  purpose,
  consequences: [],
  interactionId,
});

/** A GM ruling that asks for an authored interaction's check. */
export const citeCheck = (interactionId: string) => ({
  kind: 'request_check',
  interactionId,
});

/** A GM ruling with no roll and these consequences. */
export const rule = (purpose: string, consequences: unknown[]) => ({
  kind: 'resolve_without_roll',
  purpose,
  consequences,
});

/** The GM closes the evening: the party leaves, or explicitly stays the night (page 16). */
export const close = (how: 'leaving' | 'staying') =>
  rule('converse', [{ category: 'set-state', id: 'job-closed', value: how }]);

export type Richness = 'full' | 'lean';

/** A table for the Ratcatcher with the test character, under one GM profile and context richness. */
export function table(gameMasterId: string, contextRichness: Richness = 'full') {
  const gm = new ScriptedGm();
  const t = new Playtest({
    content: content(),
    gameMasterId,
    adventureId: 'ratcatcher',
    characterIds: ['hero'],
    provider: gm,
    config: { contextRichness },
  });
  return { t, gm };
}

type IntentType = Parameters<Playtest['declare']>[1];

/** Steps of a walkthrough against one table, failing loudly on anything the session refuses. */
export class Steps {
  constructor(
    readonly t: Playtest,
    readonly gm: ScriptedGm,
  ) {}

  get state() {
    return this.t.state;
  }

  value(id: string): string | undefined {
    return this.t.state.adventureState[id]?.value;
  }

  /** Whether the party, or the named character alone (lore is learnt by the reader), knows a secret. */
  knows(secretId: string, holder = 'hero'): boolean {
    return [this.t.state.knowledge['party'], this.t.state.knowledge[`character:${holder}`]].some(
      (record) => record?.discoveredSecrets.includes(secretId) ?? false,
    );
  }

  /** Moves the hero to each cell in turn. */
  walk(...cells: [number, number][]): void {
    for (const [col, row] of cells) {
      const moved = this.t.move(col, row);
      if (moved.outcome !== 'accepted') {
        const reason = 'rejection' in moved ? JSON.stringify(moved.rejection) : moved.outcome;
        throw new Error(`Cannot move to [${col}, ${row}]: ${reason}`);
      }
    }
  }

  /** Declares an action, with the GM's ruling scripted when given, and lets the table settle. */
  async act(text: string, type: IntentType, targets: string[] = [], ruling?: unknown) {
    if (ruling !== undefined) this.gm.next(ruling);
    const id = this.t.declare(text, type, targets);
    await this.t.settle();
    // A ruling the GM was never asked for is dropped, so it cannot answer a later action.
    this.unused = this.gm.clear();
    return {
      id,
      adjudication: this.t.state.adjudications[String(id)],
      narration: this.t.narrationFor(id),
    };
  }

  /** How many scripted rulings the last action left unasked (a local ruling settled it first). */
  unused = 0;

  /** Rolls the pending check with every die showing `value` (manual entry). */
  async roll(id: number, value: number) {
    const rolled = this.t.rollManual(id, value);
    if (rolled.outcome !== 'accepted') throw new Error(`Roll refused: ${JSON.stringify(rolled)}`);
    await this.t.settle();
    return {
      adjudication: this.t.state.adjudications[String(id)],
      narration: this.t.narrationFor(id),
    };
  }

  get world() {
    return this.t.session.world;
  }

  /** The map regions a creature stands in. */
  regionOf(entityId: string): string | undefined {
    const creature = this.t.state.creatures[entityId];
    return creature ? regionIdsOf(this.t.session.world, creature)[0] : undefined;
  }
}
