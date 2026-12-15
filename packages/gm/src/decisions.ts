import { ActionPurposeSchema, CheckSpecSchema, ConsequenceSchema } from '@btb/rules';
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
    /** Path D: narration written from the narration-safe part of the context. */
    narration: Text.max(4000).optional(),
  }),
  z.object({ kind: z.literal('decline'), reason: Text.max(500) }),
  z.object({ kind: z.literal('ask_clarification'), question: Text.max(500) }),
  z.object({
    kind: z.literal('request_check'),
    check: CheckSpecSchema.extend({ purpose: ActionPurposeSchema }),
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
