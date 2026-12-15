import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the build can be served from any folder (static hosts, Quest testing).
  base: './',
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'preact' },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js is large by design (~140 kB gzipped); split it so app changes don't bust its cache.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]\.pnpm[\\/]three@/ }],
        },
      },
    },
  },
  server: {
    // WebXR needs a secure context: localhost counts. For a headset use `adb reverse` (see TESTING.md).
    port: 5173,
    strictPort: true,
  },
});
