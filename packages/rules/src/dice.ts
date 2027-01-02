import { randomInt, type RandomSource } from '@btb/core';
import { z } from 'zod';
import { ProvenanceSchema, type Provenance } from './provenance';

/**
 * Dice requests and their resolution (ADR 0019). Every player-facing roll is described by a
 * request committed before any die is rolled. The raw dice come either from the session's RNG
 * (virtual) or from the player's own physical dice (manual entry); both are resolved by the same
 * function, so keeping, modifiers and totals never depend on the input method.
 */
export const DIE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;
export const DieSidesSchema = z.literal([...DIE_SIDES]);
export type DieSides = z.infer<typeof DieSidesSchema>;

export const DiceTermSchema = z
  .object({
    count: z.number().int().min(1).max(20),
    sides: DieSidesSchema,
    /** Keep only some of the dice: advantage is 2d20 keep highest 1. */
    keep: z
      .object({ which: z.enum(['highest', 'lowest']), count: z.number().int().min(1) })
      .optional(),
  })
  .refine((term) => !term.keep || term.keep.count <= term.count, {
    message: 'Cannot keep more dice than are rolled',
  });
export type DiceTerm = z.infer<typeof DiceTermSchema>;

/** The longest modifier label, counted in code points as Zod counts them. */
export const ROLL_MODIFIER_LABEL_MAX = 80;
/**
 * The most modifiers a request lists. A check has at most its ability, one proficiency, the GM's
 * situational modifier and the feature bonuses to that kind of check, which content validation
 * limits so that they fit (`CHECK_FEATURE_BONUSES_MAX`, C3h).
 */
export const ROLL_MODIFIERS_MAX = 8;

export const RollModifierSchema = z.object({
  value: z.number().int().min(-30).max(30),
  /** What the modifier is, for the roll breakdown ("Charisma", "Proficiency", ...). */
  label: z.string().min(1).max(ROLL_MODIFIER_LABEL_MAX),
  provenance: ProvenanceSchema,
});
export type RollModifier = z.infer<typeof RollModifierSchema>;

/**
 * One source of Advantage or Disadvantage on a roll, for its breakdown (C2c): what it is and where
 * the rule comes from. The dice terms already say which applies; these say why.
 */
export const ROLL_EDGE_LABEL_MAX = 120;
/**
 * The most sources a request lists. The session produces at most one per kind of source for seven
 * kinds (GM ruling, inspired, hindered, tool and skill, Help from any number of helpers, untrained
 * armour, the Stealth column: `CHECK_OTHER_EDGES_MAX`), plus one per feature that gives Advantage
 * on that kind of check, which content validation limits so that they fit
 * (`CHECK_FEATURE_ADVANTAGES_MAX`, C3h).
 */
export const ROLL_EDGES_MAX = 12;

export const RollEdgeSchema = z.object({
  effect: z.enum(['advantage', 'disadvantage']),
  label: z.string().min(1).max(ROLL_EDGE_LABEL_MAX),
  provenance: ProvenanceSchema,
});
export type RollEdge = z.infer<typeof RollEdgeSchema>;

/**
 * A label of at most `max` characters made of a name and a fixed explanation: when too long, the
 * name is shortened with "…" so the explanation ("without Heavy armor training") always survives.
 * Names in content have no length limit; generated labels must still fit their schema.
 */
export function boundedLabel(name: string, suffix = '', max = ROLL_EDGE_LABEL_MAX): string {
  const fixed = [...suffix];
  const chars = [...name];
  if (chars.length + fixed.length <= max) return name + suffix;
  const room = max - fixed.length - 1;
  if (room < 1) return [...(name + suffix)].slice(0, max - 1).join('') + '…';
  return chars.slice(0, room).join('').trimEnd() + '…' + suffix;
}

/**
 * One label for any number of helpers ("Help from Wren", "Help from Wren and Tam", "Help from
 * Wren, Tam and 3 more"), within the label limit. Help gives Advantage once however many help
 * (SRD 5.2.1 p. 8), so helpers share one source.
 */
export function helpLabel(names: readonly string[], max = ROLL_EDGE_LABEL_MAX): string {
  const list = (shown: readonly string[], more: number): string => {
    const items = more > 0 ? [...shown, `${more} more`] : [...shown];
    if (items.length === 1) return `Help from ${items[0]}`;
    return `Help from ${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  };
  for (let shown = names.length; shown >= 1; shown -= 1) {
    const label = list(names.slice(0, shown), names.length - shown);
    if ([...label].length <= max) return label;
  }
  const more = names.length - 1;
  return boundedLabel('Help from ' + names[0]!, more > 0 ? ` and ${more} more` : '', max);
}

/**
 * Whether a roll has Advantage, Disadvantage or neither from its sources (SRD 5.2.1, "They Don't
 * Stack", p. 8): any number of either counts once, and having both means neither, however many
 * sources are on each side.
 */
export function edgeOf(edges: readonly RollEdge[]): 'advantage' | 'disadvantage' | 'none' {
  const advantage = edges.some((edge) => edge.effect === 'advantage');
  const disadvantage = edges.some((edge) => edge.effect === 'disadvantage');
  if (advantage === disadvantage) return 'none';
  return advantage ? 'advantage' : 'disadvantage';
}

export const DiceRequestSchema = z
  .object({
    /** An ability check, an Initiative roll, an attack roll or a damage roll (combat, ADR 0035). */
    purpose: z.enum(['ability-check', 'initiative', 'attack', 'damage', 'healing', 'saving-throw']),
    terms: z.array(DiceTermSchema).min(1).max(6),
    modifiers: z.array(RollModifierSchema).max(ROLL_MODIFIERS_MAX),
    /**
     * Every source of Advantage or Disadvantage considered, cancelled ones included (C2c). Omitted
     * when there are none, and in requests recorded before C2c.
     */
    edges: z.array(RollEdgeSchema).max(ROLL_EDGES_MAX).optional(),
    /** SRD 5.2.1 p. 112. A final penalty die follows any positive dice. */
    bane: z.literal(true).optional(),
    /** SRD 5.2.1 p. 87. The player elects to use the higher weapon set.
     * The first two terms are the alternatives. Remaining dice apply once. */
    savageAttacker: z.literal(true).optional(),
    /** SRD 5.2.1 p. 88. Raw and kept arrays retain the physical faces. */
    greatWeaponFighting: z.literal(true).optional(),
  })
  .refine(
    (r) => {
      if (!r.bane) return true;
      const last = r.terms.at(-1);
      return (
        (r.purpose === 'attack' || r.purpose === 'saving-throw') &&
        r.terms[0]?.sides === 20 &&
        last?.sides === 4 &&
        last.count === 1 &&
        !last.keep
      );
    },
    { message: 'Bane requires a final d4 on an attack roll or saving throw.' },
  )
  .refine((r) => !r.greatWeaponFighting || r.purpose === 'damage', {
    message: 'Great Weapon Fighting applies to damage only.',
  })
  .refine(
    (request) => {
      if (!request.savageAttacker) return true;
      const [a, b] = request.terms;
      return (
        request.purpose === 'damage' &&
        !!a &&
        !!b &&
        !a.keep &&
        !b.keep &&
        a.count === b.count &&
        a.sides === b.sides
      );
    },
    { message: 'Savage Attacker requires two identical weapon damage terms.' },
  );
export type DiceRequest = z.infer<typeof DiceRequestSchema>;

/** One physical or virtual die as rolled. A percentile die is one value from 1 to 100. */
export const RawDieSchema = z.object({
  sides: DieSidesSchema,
  value: z.number().int(),
});
export type RawDie = z.infer<typeof RawDieSchema>;

/** Savage Attacker (SRD 5.2.1 p. 87). Match the recorded weapon faces,
 * never a recomputed total. Separate damage dice follow the two sets in
 * the raw roll and the single chosen set in the kept roll. Identical
 * sets use the first, as in resolveRoll. */
export function recordedWeaponSets(result: {
  readonly savageSetSize?: number | undefined;
  readonly rawDice: readonly RawDie[];
  readonly kept: readonly number[];
}) {
  const { savageSetSize: n, rawDice, kept } = result;
  if (
    !n ||
    !Number.isInteger(n) ||
    n < 1 ||
    rawDice.length < 2 * n ||
    kept.length !== rawDice.length - n
  )
    return;
  const sides = rawDice[0]!.sides;
  if (rawDice.some((d) => !Number.isInteger(d.value) || d.value < 1 || d.value > d.sides)) return;
  if (sides === 100 || rawDice.slice(0, 2 * n).some((d) => d.sides !== sides)) return;
  if (rawDice.slice(2 * n).some((d, i) => d.value !== kept[n + i])) return;
  const matches = (start: number) =>
    rawDice.slice(start, start + n).every((d, i) => d.value === kept[i]);
  const winner = matches(0) ? 'A' : matches(n) ? 'B' : undefined;
  return winner ? ({ n, winner } as const) : undefined;
}

export const RollMethodSchema = z.enum(['virtual', 'manual']);
export type RollMethod = z.infer<typeof RollMethodSchema>;

export interface ResolvedTerm {
  readonly sides: DieSides;
  readonly rolled: readonly number[];
  readonly kept: readonly number[];
}

export interface ResolvedRoll {
  readonly terms: readonly ResolvedTerm[];
  readonly modifierTotal: number;
  readonly total: number;
}

export const DICE_PROVENANCE: Provenance = 'srd-5.2.1';

/** How many dice a request needs, in entry order: one slot per die, grouped by term. */
export function diceSlots(request: DiceRequest): DieSides[] {
  return request.terms.flatMap((term) => Array.from({ length: term.count }, () => term.sides));
}

/**
 * Why manual dice do not fit the request, or undefined when they do. The dice must be entered in
 * slot order (the prompt shows one slot per die), each an integer from 1 to its sides.
 */
export function manualDiceProblem(
  request: DiceRequest,
  dice: readonly RawDie[],
): string | undefined {
  const slots = diceSlots(request);
  if (dice.length !== slots.length) {
    return `Enter exactly ${slots.length} ${slots.length === 1 ? 'die' : 'dice'} (${describeDice(request)}).`;
  }
  for (const [index, sides] of slots.entries()) {
    const die = dice[index]!;
    if (die.sides !== sides) return `Die ${index + 1} must be a d${sides}.`;
    if (!Number.isInteger(die.value) || die.value < 1 || die.value > sides) {
      return `Die ${index + 1} (d${sides}) must be a whole number from 1 to ${sides}.`;
    }
  }
  return undefined;
}

/** Draws one virtual die per slot from the session's random source. */
export function rollVirtualDice(request: DiceRequest, source: RandomSource): RawDie[] {
  return diceSlots(request).map((sides) => ({ sides, value: randomInt(source, 1, sides) }));
}

/**
 * The one resolution function for every input method: keeps the highest or lowest dice where a
 * term says so, adds every kept die and every modifier. There is no automatic success or failure
 * on a natural 20 or 1 for ability checks (SRD 5.2.1); callers compare the total with the DC.
 * Throws if the dice do not fit the request: validate manual input with `manualDiceProblem` first.
 */
export function resolveRoll(request: DiceRequest, dice: readonly RawDie[]): ResolvedRoll {
  const problem = manualDiceProblem(request, dice);
  if (problem) throw new Error(`Dice do not fit the request: ${problem}`);
  let cursor = 0;
  const terms: ResolvedTerm[] = request.terms.map((term) => {
    const rolled = dice.slice(cursor, cursor + term.count).map((die) => die.value);
    cursor += term.count;
    if (!term.keep) return { sides: term.sides, rolled, kept: rolled };
    const order = [...rolled].sort((a, b) => (term.keep!.which === 'highest' ? b - a : a - b));
    return { sides: term.sides, rolled, kept: order.slice(0, term.keep.count) };
  });
  // Compare the adjusted totals. A kept face is still the face that
  // actually landed, so the log, manual entry and throws agree.
  const sum = (t: ResolvedTerm) =>
    t.kept.reduce((a, b) => a + (request.greatWeaponFighting ? Math.max(3, b) : b), 0);
  if (request.savageAttacker) {
    // Keep the first set on a tie. Retain every physical face for replay.
    const ignored = sum(terms[0]!) >= sum(terms[1]!) ? 1 : 0;
    terms[ignored] = { ...terms[ignored]!, kept: [] };
  }
  const diceTotal = terms.reduce(
    (total, term, index) =>
      total + (request.bane && index === terms.length - 1 ? -sum(term) : sum(term)),
    0,
  );
  const modifierTotal = request.modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  return { terms, modifierTotal, total: diceTotal + modifierTotal };
}

/** "2d20 (keep highest 1) + 1d4", for prompts and errors. */
export function describeDice(request: DiceRequest): string {
  const terms = request.savageAttacker
    ? request.terms.slice(1)
    : request.bane
      ? request.terms.slice(0, -1)
      : request.terms;
  const description = terms
    .map((term, index) => {
      const base = `${term.count}d${term.sides}`;
      if (index === 0 && request.savageAttacker) return base + ' twice (keep the higher set)';
      return term.keep ? `${base} (keep ${term.keep.which} ${term.keep.count})` : base;
    })
    .join(' + ');
  if (request.bane) return description + ' − 1d4 (Bane)';
  return request.greatWeaponFighting
    ? description + ' (Great Weapon Fighting · count 1s and 2s as 3s)'
    : description;
}
