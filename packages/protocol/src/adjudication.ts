import { ContentIdSchema } from '@btb/core';
import { z } from 'zod';

/** Shared shapes for adjudication commands, events and views (ADR 0016). */

/** Session-assigned id of an adjudication: the sequence number of its `IntentDeclared` event. */
export const AdjudicationIdSchema = z.number().int().positive();

/** Session-assigned id of a queued action: the sequence number of its `ActionQueued` event. */
export const QueueIdSchema = z.number().int().positive();

export const AdjudicationStageSchema = z.enum(['adjudication', 'interpretation', 'narration']);
export type AdjudicationStage = z.infer<typeof AdjudicationStageSchema>;

export const AdjudicationStatusSchema = z.enum([
  'pending',
  'clarifying',
  'awaiting-roll',
  'rolled',
  'resolved',
  'stale',
  'timed-out',
  'cancelled',
]);
export type AdjudicationStatus = z.infer<typeof AdjudicationStatusSchema>;

export const TERMINAL_STATUSES: ReadonlySet<AdjudicationStatus> = new Set([
  'resolved',
  'stale',
  'timed-out',
  'cancelled',
]);

/**
 * The revisions an AI attempt read (ADR 0016 section 5). Keys of `entities` are creature and
 * object ids; keys of `presence` are `locationId/regionId`. Server-only.
 */
export const BasisSchema = z.object({
  entities: z.record(ContentIdSchema, z.number().int().nonnegative()),
  presence: z.record(z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/), z.number().int().nonnegative()),
  /** Revisions of the adventure's declared state the attempt read (ADR 0024). */
  state: z.record(ContentIdSchema, z.number().int().nonnegative()).optional(),
});
export type Basis = z.infer<typeof BasisSchema>;

/** Which stage and attempt a GM answer belongs to; anything else is a late or stray answer. */
export const StageRefSchema = z.object({
  adjudicationId: AdjudicationIdSchema,
  stage: AdjudicationStageSchema,
  attempt: z.number().int().positive(),
});
export type StageRef = z.infer<typeof StageRefSchema>;

/** Who holds a piece of knowledge (audit F8): the party, or one character privately. */
export const HolderSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('party') }),
  z.object({ kind: z.literal('character'), characterId: ContentIdSchema }),
]);
export type Holder = z.infer<typeof HolderSchema>;
