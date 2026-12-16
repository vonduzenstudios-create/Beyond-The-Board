import { ActionPurposeSchema, CheckSpecSchema, ConsequenceSchema } from '@btb/rules';
import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';

/**
 * What a provider may answer, as closed vocabulary (docs/AI_GM_SPEC.md, adjudication flow).
 * Validated before anything reaches the session; the session validates again against the world.
 */
const Text = z.string().trim().min(1);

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
  }),
  z.object({ kind: z.literal('decline'), reason: Text.max(500) }),
  z.object({ kind: z.literal('ask_clarification'), question: Text.max(500) }),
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
    })
    .refine((decision) => decision.check !== undefined || decision.interactionId !== undefined, {
      message: 'request_check needs a check, an interactionId or both',
    }),
]);
export type AdjudicationDecision = z.infer<typeof AdjudicationDecisionSchema>;
export type AdjudicationDecisionInput = z.input<typeof AdjudicationDecisionSchema>;

export const InterpretationDecisionSchema = z.object({
  consequences: z.array(ConsequenceSchema).max(6),
});
export type InterpretationDecision = z.infer<typeof InterpretationDecisionSchema>;

export const InterpretAndNarrateDecisionSchema = z.object({
  consequences: z.array(ConsequenceSchema).max(6),
  narration: Text.max(4000),
});
export type InterpretAndNarrateDecision = z.infer<typeof InterpretAndNarrateDecisionSchema>;
