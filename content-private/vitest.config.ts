import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Walkthrough tests for the private adventures, run against a checkout of the public engine at the
 * pinned commit (ENGINE_COMMIT). The engine is the parent folder by default, the conventional
 * layout `<engine>/content-private/` (ADR 0024 §6); BTB_ENGINE overrides it. Never spends: the
 * mock GM only, and no credentials reach the tests.
 */
const here = dirname(fileURLToPath(import.meta.url));
const engine = resolve(process.env['BTB_ENGINE'] ?? resolve(here, '..'));
const PACKAGES = ['content', 'core', 'dice', 'gm', 'protocol', 'rules', 'session', 'spatial'];

export default defineConfig({
  root: here,
  resolve: {
    alias: [
      { find: /^@btb\/tools\/(.*)$/, replacement: resolve(engine, 'tools/$1.ts') },
      ...PACKAGES.map((name) => ({
        find: new RegExp(`^@btb/${name}$`),
        replacement: resolve(engine, 'packages', name, 'src/index.ts'),
      })),
    ],
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: { ANTHROPIC_API_KEY: '', BTB_ENGINE: engine },
  },
});
