import { ContentIdSchema } from '@btb/core';
import {
  AttitudeSchema,
  AdventureItemRefSchema as ItemRefSchema,
  ObjectStateSchema,
  type Attitude,
} from '@btb/rules';
import type { AdventureItemRef as ItemRef, ObjectState } from '@btb/rules';
import { z } from 'zod';

/**
 * Who a condition asks about: a creature by placement id, or `party` for any party character
 * (ADR 0024).
 */
export const ConditionSubjectSchema = ContentIdSchema;

/**
 * One closed type for every authored "if" (ADR 0024 §2): objectives, endings and, in later PRs,
 * interactions, room lines and NPC knowledge. No arithmetic, no variables, no loops: a module that
 * needs more needs a new generic engine feature and an ADR. Each condition is an object with
 * exactly one key, as written in adventure files (docs/ADVENTURE_AUTHORING.md §4.6).
 */
export type Condition =
  | { readonly all: readonly Condition[] }
  | { readonly any: readonly Condition[] }
  | { readonly not: Condition }
  /** A declared state variable has this value. */
  | { readonly 'state-is': readonly [string, string] }
  | { readonly 'object-state': readonly [string, ObjectState] }
  /** The holder (a creature, or `party` for any party character) holds the item. */
  | { readonly 'holds-item': { readonly holder: string; readonly item: ItemRef } }
  /** The party, or any party character privately, knows the secret. */
  | { readonly 'knows-secret': string }
  | { readonly 'attitude-at-least': readonly [string, Attitude] }
  /** The creature (or `party`: any party character) stands in the region. */
  | {
      readonly 'present-in-region': {
        readonly who: string;
        readonly locationId: string;
        readonly regionId: string;
      };
    }
  /** The objective has been recorded as complete. */
  | { readonly 'offer-is': readonly [string, 'accepted' | 'settled'] }
  | { readonly 'objective-done': string };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({ all: z.array(ConditionSchema).min(1) }),
    z.strictObject({ any: z.array(ConditionSchema).min(1) }),
    z.strictObject({ not: ConditionSchema }),
    z.strictObject({ 'state-is': z.tuple([ContentIdSchema, ContentIdSchema]) }),
    z.strictObject({ 'object-state': z.tuple([ContentIdSchema, ObjectStateSchema]) }),
    z.strictObject({
      'holds-item': z.strictObject({ holder: ConditionSubjectSchema, item: ItemRefSchema }),
    }),
    z.strictObject({ 'knows-secret': ContentIdSchema }),
    z.strictObject({ 'attitude-at-least': z.tuple([ContentIdSchema, AttitudeSchema]) }),
    z.strictObject({
      'present-in-region': z.strictObject({
        who: ConditionSubjectSchema,
        locationId: ContentIdSchema,
        regionId: ContentIdSchema,
      }),
    }),
    z.strictObject({ 'offer-is': z.tuple([ContentIdSchema, z.enum(['accepted', 'settled'])]) }),
    z.strictObject({ 'objective-done': ContentIdSchema }),
  ]),
);

/** Every leaf of a condition, depth first: for reference checks and for reading its inputs. */
export function conditionLeaves(condition: Condition): Condition[] {
  if ('all' in condition) return condition.all.flatMap(conditionLeaves);
  if ('any' in condition) return condition.any.flatMap(conditionLeaves);
  if ('not' in condition) return conditionLeaves(condition.not);
  return [condition];
}
