/**
 * Package boundaries (docs/ARCHITECTURE.md, ADR 0002). Workspace imports resolve through pnpm's
 * symlinks to `packages/<name>/src`, so rules are written against real paths.
 *
 * Changing an allowed edge needs an ADR. `pnpm lint:boundaries` runs this.
 */

/** Matches files inside an npm package, with or without pnpm's `.pnpm/<name>@<version>` store. */
const npm = (...names) => {
  const group = `(${names.join('|')})`;
  return `node_modules/${group}/|node_modules/[.]pnpm/[^/]*/node_modules/${group}/`;
};

/** Which workspace packages and npm packages each workspace package may import. */
const ALLOWED = {
  core: { packages: [], npm: ['zod'] },
  rules: { packages: ['core'], npm: ['zod'] },
  spatial: { packages: ['core', 'rules'], npm: ['zod'] },
  content: { packages: ['core', 'rules', 'spatial'], npm: ['zod'] },
  protocol: { packages: ['core', 'rules', 'spatial'], npm: ['zod'] },
  session: { packages: ['content', 'core', 'protocol', 'rules', 'spatial'], npm: ['zod'] },
  gm: { packages: ['content', 'core', 'protocol', 'rules', 'session'], npm: ['zod'] },
  rendering: { packages: ['content', 'core', 'protocol', 'rules', 'spatial'], npm: ['three'] },
  // Cosmetic physical dice (ADR 0025): headless, so it can run in a worker; no game state.
  dice: { packages: [], npm: ['@dimforge/rapier3d-compat'] },
  input: { packages: ['core'], npm: ['three'] },
  ui: {
    packages: ['content', 'core', 'protocol', 'rules'],
    npm: ['preact', '@preact/signals', '@preact/signals-core'],
  },
};

const HEADLESS = ['core', 'rules', 'spatial', 'content', 'protocol', 'session', 'gm', 'dice'];

const packageRules = Object.entries(ALLOWED).flatMap(([name, allowed]) => {
  const self = [name, ...allowed.packages].join('|');
  return [
    {
      name: `${name}-workspace-imports`,
      comment: `packages/${name} may import only: ${allowed.packages.join(', ') || 'no other workspace package'}.`,
      severity: 'error',
      from: { path: `^packages/${name}/` },
      to: { path: '^(packages|apps|tools)/', pathNot: `^packages/(${self})/` },
    },
    {
      name: `${name}-npm-imports`,
      comment: `packages/${name} may import only these npm packages: ${allowed.npm.join(', ')}.`,
      severity: 'error',
      from: { path: `^packages/${name}/src/` },
      to: {
        dependencyTypes: [
          'npm',
          'npm-dev',
          'npm-peer',
          'npm-optional',
          'npm-no-pkg',
          'npm-unknown',
        ],
        pathNot: npm(...allowed.npm),
      },
    },
  ];
});

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: 'Circular imports hide ownership and break tree shaking.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'headless-no-node-builtins',
      comment: 'Headless packages run in browsers, workers and Node alike: no Node built-ins.',
      severity: 'error',
      from: { path: `^packages/(${HEADLESS.join('|')})/src/` },
      to: { dependencyTypes: ['core'] },
    },
    ...packageRules,
    {
      name: 'session-only-in-local-host',
      comment:
        'The client talks to the session through the protocol. Only the local host may embed it and its GM.',
      severity: 'error',
      from: { path: '^apps/client/src/', pathNot: '^apps/client/src/local/' },
      to: { path: '^packages/(session|gm)/' },
    },
    {
      name: 'server-headless-only',
      comment:
        'The server (apps/server) hosts sessions in Node: never rendering, input, UI or client code.',
      severity: 'error',
      from: { path: '^apps/server/' },
      to: { path: '^(packages/(rendering|input|ui)|apps/client)/' },
    },
    {
      name: 'client-not-server',
      comment: 'The client reaches the server only through the protocol, over a transport.',
      severity: 'error',
      from: { path: '^apps/client/' },
      to: { path: '^apps/server/' },
    },
    {
      name: 'claude-api-server-only',
      comment:
        'The Claude API client holds the credential; only the game server may use it (ADR 0021).',
      severity: 'error',
      from: { pathNot: '^apps/server/' },
      to: { path: npm('@anthropic-ai/sdk') },
    },
    {
      name: 'no-test-code-in-src',
      comment: 'Production code must not import tests or fixtures.',
      severity: 'error',
      from: { path: '/src/' },
      to: { path: '/test/' },
    },
    {
      name: 'tools-headless-only',
      comment: 'Node tools may use content, protocol and session, never rendering or UI.',
      severity: 'error',
      from: { path: '^tools/' },
      to: { path: '^packages/(rendering|input|ui)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^(apps|packages)/[^/]+/(dist|coverage)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.json'],
    },
    combinedDependencies: false,
  },
};
