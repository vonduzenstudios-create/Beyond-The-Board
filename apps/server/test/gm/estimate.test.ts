import { describe, expect, it } from 'vitest';
import { AnthropicGmProvider, createAnthropicClient } from '../../src/gm/anthropic-provider';
import { DEFAULT_GM_CONFIG_PATH, loadGmConfig, type AnthropicProfile } from '../../src/gm/config';
import { estimateRun, recordRun } from '../../src/gm/estimate';
import { realContent } from './fake-api';

describe('benchmark cost estimate', () => {
  it('prices every recorded request, never above the reservations', async () => {
    const loaded = loadGmConfig(DEFAULT_GM_CONFIG_PATH);
    if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
    const actions = await recordRun(realContent(), { gameMasterIds: ['magnus'], paths: ['C'] });
    expect(actions.length).toBeGreaterThan(5);
    for (const id of ['haiku', 'sonnet']) {
      const profile = loaded.config.profiles[id] as AnthropicProfile;
      // Never sends anything: an estimate only builds and prices requests.
      const provider = new AnthropicGmProvider({
        profile,
        client: createAnthropicClient('unused'),
      });
      const estimate = estimateRun(id, provider, profile, actions);
      expect(estimate.requests).toBe(actions.reduce((n, a) => n + a.requests.length, 0));
      expect(estimate.expectedUsd).toBeGreaterThan(0);
      expect(estimate.expectedUsd).toBeLessThan(estimate.worstUsd);
    }
  });
});
