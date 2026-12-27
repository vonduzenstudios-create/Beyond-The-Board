import { ContentIdSchema } from '@btb/core';
import { COIN_DENOMINATIONS, COIN_VALUE_CP } from '@btb/rules';
import { z } from 'zod';
import { ConditionSchema } from './conditions';

/** One independently earned component, one shop quote or one service.
 * Only label, terms, kind, scope and the current amount are public when available.
 * The limit and the DC are homebrew data, never a catalog override. */
export const OfferSchema = z
  .strictObject({
    id: ContentIdSchema,
    npc: ContentIdSchema,
    kind: z.enum(['reward', 'goods', 'service']),
    itemId: ContentIdSchema.optional(),
    label: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[^?!.,;:\r\n]+$/)
      .refine(
        (label) => !/\bat\s+\d+\s+[gcsep]p$/i.test(label),
        'Keep the price out of the label.',
      ),
    terms: z.string().trim().min(1).max(240),
    amount: z.number().int().positive().max(1_000_000),
    unit: z.enum(COIN_DENOMINATIONS),
    scope: z.enum(['party', 'character']),
    availableWhen: ConditionSchema.optional(),
    settleWhen: ConditionSchema.optional(),
    haggle: z
      .strictObject({
        maxPercent: z.number().int().min(1).max(100),
        dc: z.number().int().min(1).max(30),
      })
      .optional(),
  })
  .superRefine((offer, ctx) => {
    if (offer.haggle && offer.amount * COIN_VALUE_CP[offer.unit] * offer.haggle.maxPercent < 100)
      ctx.addIssue({
        code: 'custom',
        message: 'The bargaining limit must allow at least one copper piece.',
      });
  });
export type Offer = z.infer<typeof OfferSchema>;
