# Playing with Claude as the Game Master

**Owner rule, 2026-12-23.** Only Aldric on live Claude Haiku is in scope. Disregard all
offline GM output and comparisons with other profiles or models. Without verified live
Aldric-on-Haiku evidence, GM behavior is unverified. See [Appendix A](../PROJECT_VISION.md).

The server keeps the credential on the host computer (ADR 0021). Confirm current owner
authorization and the applicable budget before any live play. The owner resumed #71 on
2026-12-30 with revised local limits. Preserve the original round start and ledger. #72
remains on hold. The owner starts live play. Automated tests never spend credits.

**Status:** implemented and tested without any paid call. The first paid request happens only when
you start the server with `--live` and play an action, or run the benchmark with
`--confirm-spend`.

## 1. Credentials (once)

You need a Claude Console organization with API credits (a Max plan's monthly API credits are
claimed on claude.ai under Settings, Billing, and linked to one Console organization). Use one of
these two ways. Never paste a key or code into a chat, and never commit one.

**Option A, recommended: sign in with the `ant` CLI (no key to handle).**

1. Install `ant`. On Windows there is no installer: download the Windows zip from
   https://github.com/anthropics/anthropic-cli/releases and put `ant.exe` on your `PATH`, or, with
   Go installed, run `go install github.com/anthropics/anthropic-cli/v2/cmd/ant@latest`.
2. In your own terminal: `ant auth login`, then approve in the browser tab and choose the Console
   organization and workspace that hold your credits.
3. Check: `ant auth status` should show an `(active)` profile row, and `ant models list` (free)
   should list models.

The game server picks this sign-in up by itself. It expires after some weeks; run `ant auth login`
again when the server reports a 401.

**Option B: an API key, for the server's window only.**

1. Create a key at https://platform.claude.com/keys/api-keys (name it, for example,
   `beyond-the-board-dev`). You can set a spend limit for its workspace in the Console too.
2. Set it **only in the terminal window that runs the server**, then start the server from that same
   window. In PowerShell:

   ```powershell
   cd C:\Games\Beyond-The-Board
   $env:ANTHROPIC_API_KEY = "<paste your key here, in your own terminal>"
   pnpm play:live
   ```

   Closing the window forgets the key. Do not use `setx` or the system environment settings.

**Important for Claude Code users.** Claude Code also reads `ANTHROPIC_API_KEY` and the `ant`
sign-in. A key set system-wide, or an `ant` sign-in while Claude Code's own login has lapsed, can
make Claude Code bill your Console organization instead of your plan. So keep the key to the
server's window as above, and if Claude Code warns that its own `/login` is expiring or has ended,
run `/login` in Claude Code first.

## 2. Play

From the repository folder (`C:\Games\Beyond-The-Board`), after `git pull` and `pnpm install`:

| Command                    | What runs                                                            |
| -------------------------- | -------------------------------------------------------------------- |
| `pnpm play`                | Server and client with the free mock GM. No request reaches the API. |
| `pnpm play:live`           | Start on Haiku only with authorization. Select Aldric.               |
| `pnpm play --live --reset` | Sets the stored game aside and starts the scenario afresh.           |

Then open **http://localhost:5173/?server=ws://127.0.0.1:8787**.

- With `--live`, the server first runs a free check for each paid model (the API's token counter,
  which costs nothing) and prints `[preflight] haiku: ready`. A model that fails the check is shown
  as unavailable in the game, with the reason in the server window.
- Choose **Aldric** and verify **Claude Haiku** on the server for the turns being assessed.
  Exclude scripted lines, fallback responses and turns with an unknown source.
- The top bar shows **AI today: $x / $5** (hover for this session and this month). Notices appear
  at 80% of a limit; at a limit the GM declines further actions until the next day, session or
  month.
- **New game** starts a fresh scenario on the server for everyone; select Aldric.
  When the server has more than one adventure, New game also offers a choice of adventure (by
  title). Adventures in the private content root (`content-private/` in the repository folder,
  or `--content-private <dir>`) appear there too; they are played only through the server.
- The server window prints one line per Claude request: stage, time, time to first token, tokens
  (input, cache read, cache write, output) and cost.
- Stop with Ctrl+C. Restarting resumes the game where it was.

### Playing from GitHub Pages instead

The hosted test build can use a server on your PC, so nothing else needs to run locally:

1. In the repository folder: `pnpm serve:live` (or `pnpm serve` for the free mock). This runs only
   the game server, allowing the Pages site as a browser origin.
2. Open https://vonduzenstudios-create.github.io/Beyond-The-Board/?server=ws://127.0.0.1:8787 on
   the same PC. If the browser asks to allow access to devices on your local network, allow it for
   this site. The credential stays in the server on your PC; the page only talks to it.

Without `?server=...` the Pages build plays in the browser with the mock GM, as before.

### Windows invitation playtest

Double-click `Start-Haiku-Playtest.cmd` in a complete checkout with dependencies installed,
the Ratcatcher world pack, Anthropic credentials and an active Haiku round in the local GM
configuration. This opt-in host uses the same installation's `.data/server` ledger and existing
limits. Close any other host using that ledger first. It checks the configured model with the
token counter before accepting players. No fallback provider is offered. Starting or resuming
a game in this mode can spend API credits. The introduction uses the recorded Aldric lines.
The default Pages address without an invite still runs locally with the mock GM.

1. Leave the Windows host window running. On first use it downloads the official Windows x64
   cloudflared 2026.12.1 release to local application data and checks its SHA-256 before use.
   A temporary Cloudflare Quick Tunnel forwards only the invitation listener. It is a third-party
   testing service that carries game traffic, including player text. The API key stays on the host.
2. Use **Play on this PC** for your own game and allow browser access to the local connection.
   Copy a different link for each tester. Anyone with a link can play that slot and use the
   shared budget until you stop hosting. Send privately and keep each slot with its original
   tester. Reusing a slot resumes that person's save.
3. Use **Stop hosting** to close the listener. On restart, issue fresh links for the same slots.
   If an invite is incomplete, expired or the tunnel is unavailable, check the host and resend
   the entire current link including its fragment.

The host mounts five independent sessions on one listener. The browser supplies a random key
in the WebSocket handshake, never in HTTP request URLs. The existing scene token remains
specific to a connected player and their revealed world. Games have separate journals and
recordings under `sessions/invited-0` through `sessions/invited-4`. One process recovers the
ledger before starting any GM. All five count against the same concurrent, rate, round, daily
and monthly limits. The session limit still applies per playthrough. This is a playtest
invitation mechanism, not a persistent identity system.

## 3. Limits and records

GM context settings (ADR 0024, R4b) go in the same file's `orchestrator` block and default when
absent: `contextRichness` (`"full"` or `"lean"`; descriptive detail only, never mechanics) and
`contextBudgetTokens` (default 3000 estimated tokens for the per-turn part of a context). Each GM
call's context, its size report, any `authoringGap` note and each narration with its source are
appended to `<sessionDir>/gm-diagnostics.jsonl` on the server (never sent to players; no
credentials). `provider-output` entries record a model answer that had to be normalized (null
read as absent), was invalid, or could not be read (with up to 8000 characters of its text and
the stop reason); the server window prints one line for each. Delete it freely; nothing reads it back.

Limits are in `apps/server/config/gm.json` (`limits`): USD 50 a month, 5 a day, 2 a session, 0.25
a request, 30 requests a minute, 2 at once. Every request reserves its worst-case cost before it is
sent, and is settled with its real cost when it ends. The ledger is
`.data/server/spend/ledger.jsonl`; it survives restarts and new games, and it is the record the
limits use. A request that was in flight when the server stopped is counted at its reserved cost
and never resent.

A playtest round can have its own fixed budget (`limits.round`, implemented for task #71): `usd`,
the ISO time it began (`since`) and, optionally, the only `models` it may use. Every language-model
request reserved since then counts against it, whatever the game, session, restart, day or month:
open reservations and unrecorded outcomes at their worst case, each retry separately. A request
whose worst case does not fit what is left is refused before it is sent, and profiles for other
models are shown as unavailable. A paid request reserved before `since` (for example with the
clock set back) is refused, and so is any paid request when the start or clock time cannot be
read. The free mock GM costs nothing, so the round neither restricts nor counts it. For example, Round 1 of the Ratcatcher playtests:

```json
"round": { "usd": 2, "since": "2026-12-16T22:00:00Z", "models": ["claude-haiku-5-5"], "label": "Ratcatcher Round 1" }
```

Prices are in the same file, with the date they were checked. If Anthropic changes its prices,
update them there (the server refuses to start with a missing or zero price).

## 4. GM evaluation

Use only verified Aldric responses from live Haiku. Keep model calls out of tests.
The existing benchmark defaults include retired profiles. Do not run the default matrix.
See `docs/GM_EVALUATION_PLAN.md` for the held evaluation.

## 5. Troubleshooting

| You see                                                 | Do this                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| `GM profile "haiku" cannot be used: ... without --live` | Start with `pnpm play:live`.                                       |
| `[preflight] haiku unavailable: ... 401`                | No working credential: redo step 1 in the server's window.         |
| `... credit balance is too low`                         | Add or claim credits for that Console organization.                |
| The page says it lost the connection                    | The server stopped; start it again. The page reconnects by itself. |
| `The spend ledger ... is open in process N`             | Another server or benchmark is running; stop it first.             |
| `Anthropic API 400: ...` in the server window           | Unbilled; the GM retries the action. Report it if it repeats.      |
