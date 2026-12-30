# Beyond the Board

A WebXR and desktop tabletop fantasy RPG with Aldric as Game Master. Built with three.js,
TypeScript, Vite and Preact; rules based on the System Reference Document 5.2.1.

**[Play Beyond the Board](https://vonduzenstudios-create.github.io/Beyond-The-Board/)** on desktop.
Choose **Enter the hall · Free scripted GM**, pick a character and sit down with Aldric.
Explore the first adventure, talk to the people you meet and play through a turn-based fight.
The free session runs in your browser without a server or API key.

**GM development focuses exclusively on Aldric on live Claude Haiku.** The free scripted
session cannot establish how Aldric plays. See [the owner rule in Appendix A](PROJECT_VISION.md).

Click to move or drag your miniature to preview a path. Press **F** to walk with **WASD**.
Use **E** to open or close a nearby door or hatch and **T** to start a conversation on foot.
Step onto open stairs or a hatch to change floors, or open **Travel** with **M**.

Choose **Roll**, enter your own dice or use **Throw on glass** at the table. In first person,
face a clear stretch of known floor for **Throw on floor**. Close any open handout first.
The gold ring marks the kept d20. Switching views before a throw keeps the prompt. Press
**Esc** or switch views during a throw to skip its animation. The result stays in chat.

Before choosing **Play with Aldric**, the host can open **Campaign settings** to change
check difficulty, whether players see the DC, and how long they have to roll. Choose
**Apply settings** to use the changes. Reopen the panel from **Change** between fights.
Restoring these three defaults keeps other campaign overrides intact.

The [roadmap](docs/ROADMAP.md) separates this slice from live play with Aldric, the physical
dice lab and the rest of the combat rules.

## Run it

Requires Node 22.12 or later and pnpm 10 (`corepack enable` provides it).

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm check      # typecheck, lint, boundaries, format, content, tests, build
pnpm game-server   # hosts a session at ws://127.0.0.1:8787/play?player=player-1 (data in .data/)
pnpm play          # server and client together, free mock GM: open the URL it prints
pnpm play:live     # Aldric on Claude Haiku (requires authorization, see docs/LIVE_AI_SETUP.md)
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

See [`docs/ASSET_LICENSES.md`](docs/ASSET_LICENSES.md) for asset provenance.
