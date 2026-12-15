# Multiplayer

Status: the session model and protocol are multiplayer-ready and tested with two simulated clients.
Networking (rooms, invitations, WebSocket transport, reconnect, presence, voice) is **planned** for
phase 12; the server itself arrives in phase 3.

## What exists

- **Session host** (`packages/session/src/host.ts`): accepts connections by player id. On connect a
  player gets a `welcome` with their own projected view. Accepted commands broadcast `update`
  messages: each connection receives only the events its audience allows plus its own view.
  Rejections go only to the sender. `sync` re-sends the current view. Malformed messages get an
  `error` and change nothing.
- **Protocol** (`packages/protocol`): versioned, Zod-validated client and server messages.
  `PROTOCOL_VERSION` is checked on welcome.
- **Authority and roles**: one host per session. Only the host can choose the GM or change campaign
  settings. A player can move only characters they control. Connections always act as their player;
  no message can act as the GM, whatever fields it carries (ADR 0018).
- **Idempotency**: command ids are scoped to the player who sent them and recorded with their
  outcome, including across save and load. A resent command gets its original `accepted` or
  `rejected` result with `replayed: true` and is applied once; reusing an id for a different
  command is rejected `command-id-conflict`. A client whose acknowledgement was lost and whose
  command was accepted should `sync` to get the resulting view.
- **Failures**: if the session fails while handling a command nothing is committed, the sender gets
  `internal-error`, and the host keeps serving.
- **Ordering**: commands are processed one at a time in arrival order. Of two conflicting moves into
  the same cell, the first wins and the second is rejected as `occupied`.

## Two-client integration test

`packages/session/test/two-clients.test.ts` connects two simulated clients through the real wire
codec and checks: initial views, broadcast of accepted moves, sender-only rejections, simultaneous
conflicting commands, sync requests, replayed results for resent commands, that a host connection
cannot act as the GM, that other players never see a command's id, malformed messages, and that no
raw message to either client contains hidden information (RNG state, secret regions, unseen
creatures).

## Planned

- `apps/server` hosting sessions over WebSocket, with the same host code.
- Rooms, invitations and host controls; evaluate Colyseus for rooms and reconnection only (no
  Schema state sync), against a thin `ws` server.
- Reconnect restores state from the projected view plus missed events.
- Cosmetic presence (heads, hands, pointing) on a separate, rate-limited channel the session never
  sees.
- Per-player board transforms stay local; they are never sent.
