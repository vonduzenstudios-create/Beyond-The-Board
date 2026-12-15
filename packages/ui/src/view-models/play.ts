import { TERMS } from '@btb/core';
import type { Command, GameEvent, PlayerView } from '@btb/protocol';
import {
  ABILITY_NAMES,
  describeDice,
  diceSlots,
  manualDiceProblem,
  skillName,
  type DiceRequest,
  type DieSides,
  type IntentType,
  type RawDie,
  type RollMethod,
} from '@btb/rules';
import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals-core';
import type { UiState } from './ui-state';

/**
 * The text play loop on the desktop (phase 3): declaring actions in plain words, answering the
 * GM, rolling (virtual or entered by hand, ADR 0019), reading narration, the objective and the
 * journal. DOM-free, so VR panels can present the same model later.
 */

export type CommandInput = Command extends infer C
  ? C extends Command
    ? Omit<C, 'id'>
    : never
  : never;

export interface PlayDeps {
  readonly ui: UiState;
  readonly submit: (command: CommandInput) => void;
  /** Where the player's own roll method preference is kept between sessions. */
  readonly preferences?: { get(): RollMethod | undefined; set(method: RollMethod): void };
  /** The host's clock, estimated from the last message (for countdowns). */
  readonly hostNow: () => number;
}

export interface LogEntry {
  readonly key: string;
  readonly kind: 'action' | 'narration' | 'streaming';
  readonly text: string;
  readonly private?: boolean;
}

export interface Target {
  readonly id: string;
  readonly name: string;
  readonly kind: 'creature' | 'object';
}

export interface RollPrompt {
  readonly adjudicationId: number;
  readonly label: string;
  readonly dc: number | undefined;
  readonly dice: string;
  readonly slots: readonly DieSides[];
  readonly modifiers: readonly { label: string; value: number }[];
  readonly advantage: 'advantage' | 'disadvantage' | 'none';
  readonly deadlineAt: number | null;
}

export const INTENT_LABELS: Readonly<Record<IntentType, string>> = {
  persuade: 'Persuade',
  deceive: 'Deceive',
  intimidate: 'Intimidate',
  insight: 'Read someone',
  search: 'Search',
  interact: 'Use or open',
  improvise: 'Try something',
};

const INTENT_WORDS: readonly [IntentType, readonly string[]][] = [
  ['intimidate', ['threaten', 'intimidate', 'scare', 'menace', 'demand', 'frighten']],
  ['deceive', ['lie', 'trick', 'deceive', 'pretend', 'bluff', 'disguise', 'fool']],
  [
    'insight',
    [
      'read his',
      'read her',
      'read their',
      'is he lying',
      'is she lying',
      'motive',
      'sense',
      'insight',
      'trust him',
      'trust her',
    ],
  ],
  [
    'search',
    ['search', 'look for', 'examine', 'inspect', 'investigate', 'hidden', 'secret', 'feel along'],
  ],
  [
    'persuade',
    [
      'ask',
      'persuade',
      'convince',
      'plead',
      'tell',
      'talk',
      'beg',
      'bribe',
      'offer',
      'greet',
      'promise',
      'swear',
    ],
  ],
  [
    'interact',
    ['open', 'unlock', 'pick', 'force', 'break', 'close', 'push', 'pull', 'take', 'use', 'lift'],
  ],
];

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((word) => word.length >= 4);
}

/** The visible creatures and objects an action could be aimed at. */
export function targetsIn(view: PlayerView): Target[] {
  const mine = new Set(view.you.characterIds);
  return [
    ...view.creatures
      .filter((creature) => !mine.has(creature.entityId))
      .map((creature) => ({
        id: creature.entityId,
        name: creature.name,
        kind: 'creature' as const,
      })),
    ...view.objects.map((object) => ({
      id: object.id,
      name: object.name,
      kind: 'object' as const,
    })),
  ];
}

/**
 * A first guess at what the player means, from their words: the kind of action and who or what
 * it is aimed at. The player can change both before sending; the GM rules on the words.
 */
export function suggestIntent(
  text: string,
  view: PlayerView,
): { intentType: IntentType; targetIds: string[] } {
  const lower = ` ${text.toLowerCase()} `;
  const said = new Set(words(text));
  const targets = targetsIn(view).filter((target) =>
    words(`${target.id.replace(/-/g, ' ')} ${target.name}`).some(
      (word) => said.has(word) && !['door', 'wall', 'room'].includes(word),
    ),
  );
  const describedCreature = view.creatures.find(
    (creature) =>
      creature.description &&
      !targets.some((t) => t.id === creature.entityId) &&
      words(creature.description).some((word) => word.length >= 7 && said.has(word)),
  );
  if (describedCreature) {
    targets.push({
      id: describedCreature.entityId,
      name: describedCreature.name,
      kind: 'creature',
    });
  }
  const aimsAtCreature = targets.some((target) => target.kind === 'creature');
  let intentType: IntentType = 'improvise';
  for (const [type, cues] of INTENT_WORDS) {
    if (!cues.some((cue) => new RegExp(`\\b${cue}`).test(lower))) continue;
    if (
      (type === 'persuade' || type === 'deceive' || type === 'intimidate' || type === 'insight') &&
      !aimsAtCreature
    ) {
      continue;
    }
    intentType = type;
    break;
  }
  return { intentType, targetIds: targets.slice(0, 3).map((target) => target.id) };
}

function rollLabel(roll: NonNullable<NonNullable<PlayerView['adjudication']>['roll']>): string {
  return roll.skill
    ? `${ABILITY_NAMES[roll.ability]} (${skillName(roll.skill)})`
    : ABILITY_NAMES[roll.ability];
}

function advantageOf(request: DiceRequest): RollPrompt['advantage'] {
  const d20 = request.terms.find((term) => term.sides === 20);
  if (!d20?.keep) return 'none';
  return d20.keep.which === 'highest' ? 'advantage' : 'disadvantage';
}

export interface PlayModel {
  readonly draft: Signal<string>;
  /** Null: follow the suggestion. */
  readonly chosenIntent: Signal<IntentType | null>;
  readonly chosenTargets: Signal<readonly string[] | null>;
  readonly suggestion: ReadonlySignal<{ intentType: IntentType; targetIds: string[] }>;
  readonly intentType: ReadonlySignal<IntentType>;
  readonly targetIds: ReadonlySignal<readonly string[]>;
  readonly targets: ReadonlySignal<readonly Target[]>;
  readonly actorId: ReadonlySignal<string | undefined>;
  /** Why the player cannot declare right now, or null. */
  readonly blocked: ReadonlySignal<string | null>;
  readonly status: ReadonlySignal<string>;
  readonly clarification: ReadonlySignal<{ adjudicationId: number; question: string } | null>;
  readonly rollPrompt: ReadonlySignal<RollPrompt | null>;
  /** How this roll will be made; starts at the player's default. */
  readonly rollMethod: Signal<RollMethod>;
  /** The player's own default, kept between sessions. */
  readonly defaultMethod: ReadonlySignal<RollMethod>;
  readonly manualValues: Signal<readonly string[]>;
  readonly manualProblem: ReadonlySignal<string | null>;
  readonly log: ReadonlySignal<readonly LogEntry[]>;
  readonly canSkip: ReadonlySignal<boolean>;
  readonly hostNow: () => number;
  readonly toggleTarget: (id: string) => void;
  readonly declare: () => void;
  readonly answer: () => void;
  readonly rollVirtual: () => void;
  readonly submitManual: () => void;
  readonly setDefaultMethod: (method: RollMethod) => void;
  readonly skip: () => void;
  readonly receive: (events: readonly GameEvent[]) => void;
  readonly receiveNarration: (adjudicationId: number, delta: string, done: boolean) => void;
}

const ACTIONS_KEPT = 40;

export function createPlayModel(deps: PlayDeps): PlayModel {
  const { ui } = deps;
  const draft = signal('');
  const chosenIntent = signal<IntentType | null>(null);
  const chosenTargets = signal<readonly string[] | null>(null);
  const defaultMethod = signal<RollMethod>(deps.preferences?.get() ?? 'virtual');
  const rollMethod = signal<RollMethod>(defaultMethod.value);
  const manualValues = signal<readonly string[]>([]);
  const actions = signal<readonly { adjudicationId: number; text: string }[]>([]);
  const streaming = signal<{ adjudicationId: number; text: string } | null>(null);

  const view = (): PlayerView | undefined => ui.view.value;
  const actorId = computed(() => view()?.you.characterIds[0]);
  const targets = computed(() => {
    const current = view();
    return current ? targetsIn(current) : [];
  });
  const suggestion = computed(() => {
    const current = view();
    return current
      ? suggestIntent(draft.value, current)
      : { intentType: 'improvise' as const, targetIds: [] };
  });
  const intentType = computed(() => chosenIntent.value ?? suggestion.value.intentType);
  const targetIds = computed(() => chosenTargets.value ?? suggestion.value.targetIds);

  const mine = (characterId: string | undefined): boolean =>
    characterId !== undefined && (view()?.you.characterIds.includes(characterId) ?? false);

  const gmName = (): string => TERMS.gameMaster;

  const blocked = computed(() => {
    const current = view();
    if (!current) return 'Connecting…';
    if (!current.gameMasterId) return `Choose a ${TERMS.gameMaster} first.`;
    const attention = current.attention;
    if (attention && mine(attention.characterId)) {
      return attention.phase === 'presenting'
        ? `The ${gmName()} is telling what happens.`
        : `The ${gmName()} is considering your action.`;
    }
    if (current.queue.some((entry) => mine(entry.characterId)))
      return 'Your action is waiting its turn.';
    return null;
  });

  const status = computed(() => {
    const current = view();
    if (!current?.gameMasterId) return '';
    const attention = current.attention;
    if (!attention) return 'The table is yours. What do you do?';
    const who =
      current.creatures.find((c) => c.entityId === attention.characterId)?.name ?? 'Someone';
    const adjudication = current.adjudication;
    if (attention.phase === 'presenting') return `The ${gmName()} is narrating ${who}’s action…`;
    if (adjudication?.status === 'awaiting-roll') return `Waiting for ${who} to roll.`;
    if (adjudication?.status === 'clarifying') return `The ${gmName()} has a question for ${who}.`;
    return `The ${gmName()} is considering ${who}’s action…`;
  });

  const clarification = computed(() => {
    const adjudication = view()?.adjudication;
    if (!adjudication?.clarification || adjudication.status !== 'clarifying') return null;
    if (!mine(adjudication.actorId)) return null;
    return {
      adjudicationId: adjudication.adjudicationId,
      question: adjudication.clarification.question,
    };
  });

  const rollPrompt = computed<RollPrompt | null>(() => {
    const adjudication = view()?.adjudication;
    const roll = adjudication?.roll;
    if (!adjudication || !roll || adjudication.status !== 'awaiting-roll' || !roll.yours)
      return null;
    return {
      adjudicationId: adjudication.adjudicationId,
      label: rollLabel(roll),
      dc: roll.dc,
      dice: describeDice(roll.request),
      slots: diceSlots(roll.request),
      modifiers: roll.request.modifiers.map((m) => ({ label: m.label, value: m.value })),
      advantage: advantageOf(roll.request),
      deadlineAt: roll.deadlineAt,
    };
  });

  const manualDice = (): RawDie[] | undefined => {
    const prompt = rollPrompt.value;
    if (!prompt) return undefined;
    return prompt.slots.map((sides, index) => ({
      sides,
      value: Number((manualValues.value[index] ?? '').trim() || NaN),
    }));
  };

  const manualProblem = computed(() => {
    const prompt = rollPrompt.value;
    const adjudication = view()?.adjudication;
    const dice = manualDice();
    if (!prompt || !adjudication?.roll || !dice) return null;
    if (
      manualValues.value.length < prompt.slots.length ||
      manualValues.value.some((v) => v.trim() === '')
    ) {
      return 'Enter every die.';
    }
    return manualDiceProblem(adjudication.roll.request, dice) ?? null;
  });

  const log = computed<readonly LogEntry[]>(() => {
    const current = view();
    const entries: (LogEntry & { order: number })[] = [];
    for (const action of actions.value) {
      entries.push({
        key: `action-${action.adjudicationId}`,
        kind: 'action',
        text: action.text,
        order: action.adjudicationId * 2,
      });
    }
    const narrated = new Set<number>();
    for (const entry of current?.chronicle ?? []) {
      narrated.add(entry.adjudicationId);
      entries.push({
        key: `narration-${entry.adjudicationId}`,
        kind: 'narration',
        text: entry.text,
        private: entry.private,
        order: entry.adjudicationId * 2 + 1,
      });
    }
    const live = streaming.value;
    if (live && !narrated.has(live.adjudicationId) && live.text.length > 0) {
      entries.push({
        key: `streaming-${live.adjudicationId}`,
        kind: 'streaming',
        text: live.text,
        order: live.adjudicationId * 2 + 1,
      });
    }
    return entries.sort((a, b) => a.order - b.order).map(({ order: _order, ...entry }) => entry);
  });

  const canSkip = computed(() => {
    const current = view();
    return Boolean(current?.you.isHost && current.attention?.phase === 'presenting');
  });

  return {
    draft,
    chosenIntent,
    chosenTargets,
    suggestion,
    intentType,
    targetIds,
    targets,
    actorId,
    blocked,
    status,
    clarification,
    rollPrompt,
    rollMethod,
    defaultMethod,
    manualValues,
    manualProblem,
    log,
    canSkip,
    hostNow: deps.hostNow,
    toggleTarget(id) {
      const current = new Set(targetIds.value);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      chosenTargets.value = [...current].slice(0, 3);
    },
    declare() {
      const text = draft.value.trim();
      const actor = actorId.value;
      if (!text || !actor || blocked.value) return;
      deps.submit({
        type: 'DeclareIntent',
        payload: {
          actorId: actor,
          intentType: intentType.value,
          targetIds: [...targetIds.value],
          text,
        },
      });
      draft.value = '';
      chosenIntent.value = null;
      chosenTargets.value = null;
    },
    answer() {
      const question = clarification.value;
      const text = draft.value.trim();
      if (!question || !text) return;
      deps.submit({
        type: 'AnswerClarification',
        payload: { adjudicationId: question.adjudicationId, text },
      });
      draft.value = '';
    },
    rollVirtual() {
      const prompt = rollPrompt.value;
      // A second press sends a second command; the session refuses it (one roll per check).
      if (!prompt) return;
      deps.submit({
        type: 'RollCheck',
        payload: { adjudicationId: prompt.adjudicationId, input: { method: 'virtual' } },
      });
    },
    submitManual() {
      const prompt = rollPrompt.value;
      const dice = manualDice();
      if (!prompt || !dice || manualProblem.value) return;
      deps.submit({
        type: 'RollCheck',
        payload: {
          adjudicationId: prompt.adjudicationId,
          input: { method: 'manual', dice },
        },
      });
      manualValues.value = [];
    },
    setDefaultMethod(method) {
      rollMethod.value = method;
      defaultMethod.value = method;
      deps.preferences?.set(method);
    },
    skip() {
      if (canSkip.value) deps.submit({ type: 'SkipPresentation', payload: {} });
    },
    receive(events) {
      for (const event of events) {
        if (event.type === 'IntentDeclared') {
          const name =
            view()?.creatures.find((c) => c.entityId === event.payload.actorId)?.name ?? 'Someone';
          actions.value = [
            ...actions.value,
            {
              adjudicationId: event.payload.adjudicationId,
              text: `${name}: ${event.payload.text}`,
            },
          ].slice(-ACTIONS_KEPT);
        } else if (event.type === 'ClarificationAnswered') {
          // The answer becomes part of the action the GM rules on.
          actions.value = actions.value.map((action) =>
            action.adjudicationId === event.payload.adjudicationId
              ? { ...action, text: `${action.text} (${event.payload.text})` }
              : action,
          );
        } else if (event.type === 'RollRequested') {
          manualValues.value = [];
          rollMethod.value = defaultMethod.value;
        }
      }
    },
    receiveNarration(adjudicationId, delta, done) {
      const current = streaming.value;
      const text = current?.adjudicationId === adjudicationId ? current.text + delta : delta;
      streaming.value = done && text.length === 0 ? null : { adjudicationId, text };
    },
  };
}

/** Seconds left until a host-time deadline, never negative. */
export function secondsLeft(deadlineAt: number | null, hostNow: number): number | null {
  if (deadlineAt === null) return null;
  return Math.max(0, Math.ceil((deadlineAt - hostNow) / 1000));
}

export { describeDice, INTENT_LABELS as intentLabels };
export type { RollMethod };
