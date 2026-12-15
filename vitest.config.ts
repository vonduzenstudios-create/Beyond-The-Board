import { defineConfig } from 'vitest/config';

/**
 * One Vitest run for the whole workspace. Everything runs in Node: the headless packages must,
 * and rendering/input/ui tests only touch logic that does not need a GPU or a DOM.
 */
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    // A guard against accidental paid API use: tests must never see real credentials.
    env: { ANTHROPIC_API_KEY: '' },
  },
});
