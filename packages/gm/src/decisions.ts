import { ActionPurposeSchema, CheckSpecSchema, ConsequenceSchema } from '@btb/rules';
import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';

/**
 * What a provider may answer, as closed vocabulary (docs/AI_GM_SPEC.md, adjudication flow).
 * Validated before anything reaches the session; the session validates again against the world.
 */
const Text = z.string().trim().min(1);

/**
 * A consequential fact the adventure did not supply (ADR 0024 §3): a note for the author, logged
 * on the server and never shown to players. Incidental detail the GM invents needs none.
 */
const AuthoringGap = Text.max(280).optional();

export const AdjudicationDecisionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('resolve_without_roll'),
    /** What the actor is doing, as the GM reads the words (ADR 0023). */
    purpose: ActionPurposeSchema,
    consequences: z.array(ConsequenceSchema).max(6),
    /**
     * An authored no-roll interaction from the context (ADR 0024, R3): its authored outcomes apply,
     * and `consequences` must be empty or exactly them.
     */
    interactionId: ContentIdSchema.optional(),
    /** Path D: narration written from the narration-safe part of the context. */
    narration: Text.max(4000).optional(),
    authoringGap: AuthoringGap,
  }),
  z.object({ kind: z.literal('decline'), reason: Text.max(500), authoringGap: AuthoringGap }),
  z.object({
    kind: z.literal('ask_clarification'),
    question: Text.max(500),
    authoringGap: AuthoringGap,
  }),
  z
    .object({
      kind: z.literal('request_check'),
      /**
       * An authored check from the context (ADR 0024, R3): the session commits its authored
       * ability, skill or tool, DC and outcomes. `check` may then be left out; if sent, it must
       * match exactly.
       */
      interactionId: ContentIdSchema.optional(),
      check: CheckSpecSchema.extend({ purpose: ActionPurposeSchema }).optional(),
      authoringGap: AuthoringGap,
    })
    .refine((decision) => decision.check !== undefined || decision.interactionId !== undefined, {
      message: 'request_check needs a check, an interactionId or both',
    }),
]);
export type AdjudicationDecision = z.infer<typeof AdjudicationDecisionSchema>;
export type AdjudicationDecisionInput = z.input<typeof AdjudicationDecisionSchema>;

export const InterpretationDecisionSchema = z.object({
  consequences: z.array(ConsequenceSchema).max(6),
  authoringGap: AuthoringGap,
});
export type InterpretationDecision = z.infer<typeof InterpretationDecisionSchema>;

export const InterpretAndNarrateDecisionSchema = z.object({
  consequences: z.array(ConsequenceSchema).max(6),
  narration: Text.max(4000),
  authoringGap: AuthoringGap,
});
export type InterpretAndNarrateDecision = z.infer<typeof InterpretAndNarrateDecisionSchema>;

/**
 * A `request_check` whose `purpose` was written beside the check instead of inside it, with the
 * check carrying none: the one place it can belong, so it is moved there. Anything else is left as
 * it is. (A model told its purpose conflicted with its consequences moved the field instead.)
 */
function withCheckPurpose(output: unknown): unknown {
  if (output === null || typeof output !== 'object' || Array.isArray(output)) return undefined;
  const decision = output as Record<string, unknown>;
  const check = decision['check'];
  if (
    decision['kind'] !== 'request_check' ||
    typeof decision['purpose'] !== 'string' ||
    check === null ||
    typeof check !== 'object' ||
    Array.isArray(check) ||
    'purpose' in check
  ) {
    return undefined;
  }
  const { purpose, ...rest } = decision;
  return { ...rest, check: { ...(check as Record<string, unknown>), purpose } };
}

/** The result of reading a provider's answer against a decision schema. */
export type DecisionParse<T> =
  | {
      readonly success: true;
      readonly data: T;
      /** Paths of `null` values read as absent optional fields, for diagnostics. */
      readonly normalized: readonly string[];
    }
  | { readonly success: false; readonly error: z.ZodError; readonly normalized: readonly string[] };

type Path = readonly PropertyKey[];

function valueAt(root: unknown, path: Path): unknown {
  let value = root;
  for (const key of path) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

/** Every path an issue points at, including inside each branch of a union. */
function issuePaths(issues: readonly z.core.$ZodIssue[], prefix: Path = []): Path[] {
  return issues.flatMap((issue) => {
    const path = [...prefix, ...issue.path];
    if (issue.code === 'invalid_union') {
      return [path, ...issue.errors.flatMap((branch) => issuePaths(branch, path))];
    }
    return [path];
  });
}

function copyWithout(root: unknown, paths: readonly Path[]): unknown {
  const clone = JSON.parse(JSON.stringify(root)) as unknown;
  for (const path of paths) {
    const parent = valueAt(clone, path.slice(0, -1));
    if (parent !== null && typeof parent === 'object' && !Array.isArray(parent)) {
      delete (parent as Record<PropertyKey, unknown>)[path.at(-1)!];
    }
  }
  return clone;
}

/**
 * Reads a provider's answer against a decision schema. Models often write `null` for an optional
 * field they mean to leave out (`"interactionId": null`). Where the schema rejects exactly such a
 * `null` on an object property, it is read as absent and the answer is checked again; it is kept
 * only if the whole answer then validates. A `null` the schema accepts is meaningful and never
 * touched, a `null` for a required field still fails. Haiku also sends an empty string for
 * an absent top-level interactionId. Only that exact empty string is omitted. Nonempty invalid
 * ids, wrong kinds and malformed consequences fail as before. Deterministic, so a harmless
 * representation difference costs no further model call (ADR 0021; post-R4b live regression).
 */
export function parseDecision<S extends z.ZodType>(
  schema: S,
  output: unknown,
): DecisionParse<z.infer<S>> {
  const first = schema.safeParse(output);
  if (first.success) return { success: true, data: first.data, normalized: [] };
  const moved = withCheckPurpose(output);
  let candidate = moved ?? output;
  let error = first.error;
  const normalized: string[] = moved ? ['purpose -> check.purpose'] : [];
  if (moved) {
    const again = schema.safeParse(candidate);
    if (again.success) return { success: true, data: again.data, normalized };
    error = again.error;
  }
  for (let round = 0; round < 4; round += 1) {
    const omitted = issuePaths(error.issues).filter(
      (path) =>
        path.length > 0 &&
        (valueAt(candidate, path) === null ||
          (schema === (AdjudicationDecisionSchema as z.ZodType) &&
            path.length === 1 &&
            path[0] === 'interactionId' &&
            valueAt(candidate, path) === '')) &&
        typeof path.at(-1) === 'string' &&
        !Array.isArray(valueAt(candidate, path.slice(0, -1))),
    );
    const unique = [...new Map(omitted.map((path) => [path.map(String).join('.'), path])).values()];
    if (unique.length === 0) break;
    candidate = copyWithout(candidate, unique);
    normalized.push(...unique.map((path) => path.map(String).join('.')));
    const again = schema.safeParse(candidate);
    if (again.success) return { success: true, data: again.data, normalized };
    error = again.error;
  }
  return { success: false, error: first.error, normalized: [] };
}
