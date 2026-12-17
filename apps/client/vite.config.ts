import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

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
      // dice-lab.html is the development-only dice prototype (ADR 0025), characters.html the
      // development character gallery (C5a+), handouts.html the handout demonstration (task #87)
      // and door-preview.html the door preview (task #90); the game loads none of them.
      input: {
        index: page('./index.html'),
        'dice-lab': page('./dice-lab.html'),
        characters: page('./characters.html'),
        handouts: page('./handouts.html'),
        // The door preview (task #90): the game on a neutral offline fixture, a playtest aid.
        'door-preview': page('./door-preview.html'),
      },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]\.pnpm[\\/]three@/ },
            // Rapier with its WebAssembly inlined (~1.7 MB gzipped); only the dice lab loads it.
            { name: 'rapier', test: /node_modules[\\/]\.pnpm[\\/]@dimforge\+rapier3d/ },
          ],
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
