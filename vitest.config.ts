import { defineConfig } from 'vitest/config';

/**
 * Node by default, including all headless packages. UI component tests
 * opt into happy-dom per file to exercise the rendered controls.
 */
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    // A guard against accidental paid API use: tests must never see real credentials.
    env: { ANTHROPIC_API_KEY: '' },
  },
});
