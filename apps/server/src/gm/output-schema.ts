import {
  AdjudicationDecisionSchema,
  InterpretAndNarrateDecisionSchema,
  InterpretationDecisionSchema,
} from '@btb/gm';
import { z } from 'zod';

/**
 * JSON schemas for structured outputs, generated from the same Zod schemas the orchestrator
 * validates every answer with (`packages/gm/src/decisions.ts`), so there is one source.
 *
 * The API accepts a subset of JSON Schema (docs: structured outputs, "JSON Schema limitations").
 * `toApiSchema` removes what it does not accept (numeric and length limits, `maxItems`, regex
 * patterns, `minItems` above 1) and turns `oneOf` into `anyOf`. Nothing is lost: the orchestrator
 * still validates the answer against the full Zod schema, and the session validates it again
 * against the world. It also merges union members that differ only in their discriminator, so
 * the grammar the API compiles stays small.
 */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const DROPPED_KEYWORDS = new Set([
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'maxItems',
  'pattern',
  'default',
  'format',
]);

const DISCRIMINATORS = ['kind', 'category'];

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The discriminator a union member fixes with `const`, if it has exactly one. */
function discriminatorOf(member: JsonObject): { key: string; value: string } | undefined {
  const properties = member['properties'];
  if (!isObject(properties)) return undefined;
  for (const key of DISCRIMINATORS) {
    const property = properties[key];
    if (isObject(property) && typeof property['const'] === 'string') {
      return { key, value: property['const'] };
    }
  }
  return undefined;
}

/** Merges members identical except for their discriminator's value into one with an `enum`. */
function mergeUnion(members: Json[]): Json[] {
  const groups = new Map<string, { member: JsonObject; key: string; values: string[] }>();
  const out: Json[] = [];
  for (const member of members) {
    const found = isObject(member) ? discriminatorOf(member) : undefined;
    if (!isObject(member) || !found) {
      out.push(member);
      continue;
    }
    const properties = member['properties'] as JsonObject;
    const shape = JSON.stringify({
      ...member,
      properties: { ...properties, [found.key]: null },
    });
    const group = groups.get(shape);
    if (group) {
      group.values.push(found.value);
    } else {
      const entry = { member, key: found.key, values: [found.value] };
      groups.set(shape, entry);
      out.push(member);
    }
  }
  return out.map((member) => {
    if (!isObject(member)) return member;
    const group = [...groups.values()].find((g) => g.member === member);
    if (!group || group.values.length === 1) return member;
    const properties = member['properties'] as JsonObject;
    return {
      ...member,
      properties: { ...properties, [group.key]: { type: 'string', enum: group.values } },
    };
  });
}

function clean(value: Json): Json {
  if (Array.isArray(value)) return value.map(clean);
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    if (DROPPED_KEYWORDS.has(key)) continue;
    if (key === 'minItems' && typeof child === 'number' && child > 1) continue;
    if (key === 'oneOf' || key === 'anyOf') {
      out['anyOf'] = mergeUnion((child as Json[]).map(clean));
      continue;
    }
    out[key] = clean(child);
  }
  if (out['type'] === 'object' && out['additionalProperties'] === undefined) {
    out['additionalProperties'] = false;
  }
  return out;
}

/**
 * Defaulted fields the model must still decide every time. `knownBy` says which characters learn
 * something in the world (ADR 0027): its default ("party") is right for most outcomes, but a
 * whisper left to the default would become everyone's knowledge, so the model states it.
 * (`private` stays optional: its default, false, is the shared-table default.)
 */
const DECIDED_BY_THE_GM = ['knownBy'];

function keepRequired(value: Json): Json {
  if (Array.isArray(value)) return value.map(keepRequired);
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) out[key] = keepRequired(child);
  const properties = out['properties'];
  if (isObject(properties)) {
    const required = Array.isArray(out['required']) ? [...(out['required'] as string[])] : [];
    for (const key of DECIDED_BY_THE_GM) {
      if (key in properties && !required.includes(key)) required.push(key);
    }
    if (required.length > 0) out['required'] = required;
  }
  return out;
}

/**
 * A Zod schema as the API accepts it, for `output_config.format` and the prompted-JSON format.
 * Generated from the input side (schema simplification tier A, 2026-12-16): what validation
 * accepts, so a field with a default (advantage, revealDc, interpretation, preconditions,
 * knownBy, private, apply, subjectIds) is optional for the model and filled in by the same Zod
 * schemas that validate every answer. Required fields stay required; validation is unchanged.
 * `io: 'output'` builds the schema as it was before tier A, for comparison only.
 */
export function toApiSchema(schema: z.ZodType, io: 'input' | 'output' = 'input'): JsonObject {
  const generated = z.toJSONSchema(schema, { io, target: 'draft-7' }) as unknown as Json;
  const cleaned = keepRequired(clean(generated));
  if (!isObject(cleaned)) throw new Error('A schema must be an object.');
  // The API wants an object at the top: a top-level union is wrapped by the caller.
  return cleaned;
}

/**
 * The adjudication answer is a union at the top level; structured outputs need an object there,
 * so it travels as `{ "decision": ... }` and is unwrapped before validation.
 */
export const AdjudicationEnvelope = z.object({ decision: AdjudicationDecisionSchema });

export const OUTPUT_SCHEMAS = {
  adjudication: toApiSchema(AdjudicationEnvelope),
  interpretation: toApiSchema(InterpretationDecisionSchema),
  'interpret-and-narrate': toApiSchema(InterpretAndNarrateDecisionSchema),
} as const;

export type StructuredStage = keyof typeof OUTPUT_SCHEMAS;

/** Removes the adjudication envelope; other stages are passed through unchanged. */
export function unwrap(stage: StructuredStage, output: unknown): unknown {
  if (stage !== 'adjudication') return output;
  if (typeof output === 'object' && output !== null && 'decision' in output) {
    return output.decision;
  }
  // Prompted mode may answer with the bare decision.
  return output;
}

/** Keywords the API does not accept anywhere in a schema; a test checks none remain. */
export const UNSUPPORTED_KEYWORDS = [
  'oneOf',
  'not',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'maxItems',
  'pattern',
] as const;
