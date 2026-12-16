import { AdjudicationDecisionSchema, InterpretationDecisionSchema } from '@btb/gm';
import { describe, expect, it } from 'vitest';
import {
  AdjudicationEnvelope,
  OUTPUT_SCHEMAS,
  toApiSchema,
  UNSUPPORTED_KEYWORDS,
} from '../../src/gm/output-schema';

/**
 * Schema simplification tier A (owner, 2026-12-16): the model-facing schema is generated from the
 * input side of validation. Defaulted fields are optional for the model; validation is unchanged.
 */
type Node = { [key: string]: unknown };

/** Every object schema in a generated schema, keyed by its discriminator value when it has one. */
function objects(schema: unknown): Node[] {
  const found: Node[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    const node = value as Node;
    if (node['properties']) found.push(node);
    Object.values(node).forEach(walk);
  };
  walk(schema);
  return found;
}

function discriminated(schema: unknown, key: 'kind' | 'category', name: string): Node {
  const match = objects(schema).find((node) => {
    const property = (node['properties'] as Node)[key] as Node | undefined;
    if (!property) return false;
    return (
      property['const'] === name || (property['enum'] as unknown[] | undefined)?.includes(name)
    );
  });
  if (!match) throw new Error(`No ${key} ${name}`);
  return match;
}

const required = (node: Node): string[] => (node['required'] as string[] | undefined) ?? [];

describe('model-facing schemas from the input side of validation', () => {
  const adjudication = OUTPUT_SCHEMAS.adjudication;

  it('keeps every field validation needs required', () => {
    const check = objects(adjudication).find(
      (node) => 'successText' in (node['properties'] as Node),
    )!;
    expect(required(check)).toEqual(
      expect.arrayContaining([
        'ability',
        'purpose',
        'dc',
        'successText',
        'failureText',
        'permitted',
        'outcomes',
      ]),
    );
    expect(required(discriminated(adjudication, 'kind', 'resolve_without_roll'))).toEqual(
      expect.arrayContaining(['kind', 'purpose', 'consequences']),
    );
    expect(required(discriminated(adjudication, 'kind', 'decline'))).toContain('reason');
    expect(required(discriminated(adjudication, 'kind', 'ask_clarification'))).toContain(
      'question',
    );
    expect(required(OUTPUT_SCHEMAS.interpretation)).toContain('consequences');
    expect(required(OUTPUT_SCHEMAS['interpret-and-narrate'])).toEqual(
      expect.arrayContaining(['consequences', 'narration']),
    );
    const environment = discriminated(adjudication, 'category', 'environment');
    expect(required(environment)).toEqual(expect.arrayContaining(['objectId', 'state']));
    const custody = discriminated(adjudication, 'category', 'custody');
    expect(required(custody)).toEqual(expect.arrayContaining(['item', 'to']));
  });

  it('makes defaulted fields optional for the model', () => {
    const check = objects(adjudication).find(
      (node) => 'successText' in (node['properties'] as Node),
    )!;
    for (const field of [
      'advantage',
      'revealDc',
      'interpretation',
      'preconditions',
      'situational',
      'skill',
      'tool',
    ]) {
      expect(required(check)).not.toContain(field);
    }
    expect(required(discriminated(adjudication, 'category', 'temporary-effect'))).not.toContain(
      'apply',
    );
    const fact = discriminated(adjudication, 'category', 'narrative-event');
    expect(required(fact)).not.toContain('subjectIds');
  });

  it('still asks the GM who learns something; private stays optional (shared table by default)', () => {
    for (const stage of Object.values(OUTPUT_SCHEMAS)) {
      for (const category of ['discovery', 'tell', 'narrative-event', 'promise']) {
        const node = discriminated(stage, 'category', category);
        expect(required(node)).toContain('knownBy');
        expect(required(node)).not.toContain('private');
      }
    }
  });

  it('stays within what the API accepts', () => {
    const text = JSON.stringify(OUTPUT_SCHEMAS);
    for (const keyword of UNSUPPORTED_KEYWORDS) expect(text).not.toContain(`"${keyword}"`);
    // Measured 2026-12-16: 14,979 characters from the output side before escort, 14,770 from the
    // input side. Escort (R6) added two consequences and two bounds to both; the input side stays
    // the smaller of the two.
    const outputSide = JSON.stringify(toApiSchema(AdjudicationEnvelope, 'output')).length;
    expect(JSON.stringify(adjudication).length).toBeLessThan(outputSide);
    expect(JSON.stringify(adjudication).length).toBeLessThan(16_400);
  });
});

describe('abbreviated and full answers validate to the same decision', () => {
  const key = { kind: 'key', objectId: 'cell-door' };
  const full = {
    kind: 'request_check',
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      purpose: 'acquire',
      dc: 12,
      advantage: 'none',
      revealDc: false,
      successText: 'He hands it over.',
      failureText: 'He keeps it.',
      permitted: [{ category: 'custody', items: [key], recipients: ['hero-1'] }],
      outcomes: {
        success: [{ category: 'custody', item: key, from: 'porter', to: 'hero-1' }],
        failure: [
          {
            category: 'relationship',
            subjectIds: [],
            text: 'He said no.',
            knownBy: 'party',
            private: false,
          },
        ],
      },
      interpretation: 'gm',
      preconditions: [],
    },
  };
  const short = {
    kind: 'request_check',
    check: {
      ability: 'charisma',
      skill: 'persuasion',
      purpose: 'acquire',
      dc: 12,
      successText: 'He hands it over.',
      failureText: 'He keeps it.',
      permitted: [{ category: 'custody', items: [key], recipients: ['hero-1'] }],
      outcomes: {
        success: [{ category: 'custody', item: key, from: 'porter', to: 'hero-1' }],
        failure: [{ category: 'relationship', text: 'He said no.', knownBy: 'party' }],
      },
    },
  };

  it('fills each default exactly as the full form states it', () => {
    expect(AdjudicationDecisionSchema.parse(short)).toEqual(AdjudicationDecisionSchema.parse(full));
  });

  it('still refuses an answer missing a required field', () => {
    const { dc: _dc, ...noDc } = short.check;
    expect(AdjudicationDecisionSchema.safeParse({ ...short, check: noDc }).success).toBe(false);
    const { purpose: _purpose, ...noPurpose } = short.check;
    expect(AdjudicationDecisionSchema.safeParse({ ...short, check: noPurpose }).success).toBe(
      false,
    );
    expect(InterpretationDecisionSchema.safeParse({}).success).toBe(false);
  });

  it('keeps a private outcome private and a whisper with the actor', () => {
    const parsed = InterpretationDecisionSchema.parse({
      consequences: [
        {
          category: 'narrative-event',
          text: 'A note slipped to the actor.',
          knownBy: 'actor',
          private: true,
        },
        { category: 'discovery', secretId: 'hidden-door', knownBy: 'actor' },
      ],
    });
    expect(parsed.consequences[0]).toMatchObject({ knownBy: 'actor', private: true });
    expect(parsed.consequences[1]).toMatchObject({ knownBy: 'actor', private: false });
  });
});
