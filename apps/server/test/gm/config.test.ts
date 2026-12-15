import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GM_CONFIG_PATH, modelPricing, parseGmConfig } from '../../src/gm/config';
import { OUTPUT_SCHEMAS, UNSUPPORTED_KEYWORDS } from '../../src/gm/output-schema';

type Loose = Record<string, unknown>;
const raw = JSON.parse(readFileSync(DEFAULT_GM_CONFIG_PATH, 'utf8')) as Loose & {
  profiles: Record<string, Loose>;
};

function withHaiku(change: (haiku: Loose & { pricing: Loose }) => void) {
  const copy = structuredClone(raw);
  change(copy.profiles.haiku as Loose & { pricing: Loose });
  return parseGmConfig(copy);
}

describe('GM server configuration', () => {
  it('accepts the checked-in configuration, with the mock GM as the default', () => {
    const result = parseGmConfig(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.defaultProfile).toBe('mock');
    expect(Object.keys(result.config.profiles)).toEqual(['mock', 'haiku', 'sonnet']);
  });

  it('fails closed when a paid profile has no prices', () => {
    expect(withHaiku((h) => Reflect.deleteProperty(h, 'pricing')).ok).toBe(false);
  });

  it('fails closed on a missing, zero or misspelt price', () => {
    expect(withHaiku((h) => delete h.pricing.outputPerMTok).ok).toBe(false);
    expect(withHaiku((h) => (h.pricing.inputPerMTok = 0)).ok).toBe(false);
    expect(withHaiku((h) => (h.pricing.cacheWritePerMTok = 0.125)).ok).toBe(false);
    expect(withHaiku((h) => delete h.pricing.checkedOn).ok).toBe(false);
  });

  it('refuses a default profile that does not exist and a cache read dearer than input', () => {
    expect(parseGmConfig({ ...raw, defaultProfile: 'opus' }).ok).toBe(false);
    expect(withHaiku((h) => (h.pricing.cacheReadPerMTok = 1)).ok).toBe(false);
  });

  it('prices cache writes at the configured lifetime', () => {
    const result = withHaiku((h) => (h.cacheTtl = '1h'));
    expect(result.ok).toBe(true);
    if (!result.ok || result.config.profiles.haiku?.provider !== 'anthropic') return;
    const pricing = modelPricing(result.config.profiles.haiku);
    expect(pricing.cacheWritePerMTok).toBe(0.2);
    expect(pricing.longContext?.cacheWritePerMTok).toBe(1);
  });
});

describe('structured output schemas', () => {
  function walk(node: unknown, visit: (object: Record<string, unknown>) => void): void {
    if (Array.isArray(node)) for (const item of node) walk(item, visit);
    else if (typeof node === 'object' && node !== null) {
      visit(node as Record<string, unknown>);
      for (const value of Object.values(node)) walk(value, visit);
    }
  }

  it('use only keywords the API accepts and close every object', () => {
    for (const schema of Object.values(OUTPUT_SCHEMAS)) {
      walk(schema, (object) => {
        for (const keyword of UNSUPPORTED_KEYWORDS) {
          // `properties` may name a field like a keyword; only schema nodes are checked.
          if (Object.hasOwn(object, keyword) && typeof object.type === 'string') {
            throw new Error(`Unsupported keyword ${keyword}`);
          }
        }
        if (object.type === 'object') expect(object.additionalProperties).toBe(false);
        if ('minItems' in object) expect([0, 1]).toContain(object.minItems);
        expect(object).not.toHaveProperty('oneOf');
      });
    }
  });
});
