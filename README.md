# Beyond the Board

**Adventure spoilers.** The owner approved publishing the content main snapshot at
`60cff4a` in `content-private/` as an exception to ADR 0024 §6. Its original README and
engine pin document the source checkout. This checkout already includes the files. Run
`pnpm check:adventures` from the root. Keep adventure data server-side and additional
unpublished work out of Git. If you have a separate clone at that path, back it up and
move it outside the engine before updating, or use a fresh checkout.

A WebXR and desktop tabletop fantasy RPG with selectable AI Game Masters. Built with three.js,
TypeScript, Vite and Preact; rules based on the System Reference Document 5.2.1.

**Status:** first playable milestone (phases 1 and 2). You can choose one of five Game Masters, sit
at a table in a tavern, and move a miniature through a test dungeon with fog of war, on desktop or
in WebXR. There is no AI, dice or combat yet. See [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Run it

Requires Node 22.12 or later and pnpm 10 (`corepack enable` provides it).

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm check      # typecheck, lint, boundaries, format, content, tests, build
pnpm game-server   # hosts a session at ws://127.0.0.1:8787/play?player=player-1 (data in .data/)
pnpm play          # server and client together, free mock GM: open the URL it prints
pnpm play:live     # GMs on Claude Haiku or Sonnet (paid; see docs/LIVE_AI_SETUP.md)
pnpm bench:gm      # GM benchmark with the mock; --estimate prices a live run offline
```

`pnpm game-server --reset` sets the stored session aside and starts the scenario afresh; see
`apps/server/src/main.ts` for the other options.

Add `?xr-emulator` to the dev URL to try the VR path in a desktop browser. For a Quest headset see
[`docs/TESTING.md`](docs/TESTING.md).

## Repository

| Path          | Contents                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `apps/client` | The browser app and composition root                                                                |
| `apps/server` | Node game server: sessions over WebSocket, journal and recovery, AI GM with Claude, spend ledger    |
| `packages/*`  | `core`, `rules`, `spatial`, `content`, `protocol`, `session` (headless), `rendering`, `input`, `ui` |
| `content/`    | GM profiles, comparison scenarios, creatures, adventures (JSON)                                     |
| `tools/`      | Content validator, `pnpm play` launcher                                                             |
| `docs/`       | Architecture, decisions, rules coverage, testing, performance                                       |

Start with [`CLAUDE.md`](CLAUDE.md) for the working rules and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for how the parts fit.

## Attribution

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of
the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the
Creative Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode.

All art in this repository is generated procedurally in code; see
[`docs/ASSET_LICENSES.md`](docs/ASSET_LICENSES.md).
