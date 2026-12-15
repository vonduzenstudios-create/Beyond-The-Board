# ADR 0015: Board scale fits the table

Status: Provisional. Implemented.
Date: 2026-12-15

## Context

Review 6.4 proposed a fixed 1:60 tabletop scale (one inch per 5 ft square, like real
miniatures). On a 3.2 m table that made the first dungeon small and hard to read on desktop.

## Decision

The default board scale fits the current map inside the playing surface with a margin (about
1:15 for the 24 x 14 test crypt, roughly 10 cm per square). Each player can rotate, zoom
(0.35x to 4x), and slide the board locally; this transform is never sent to the session.

## Notes

Needs a comfort check on a headset. Revisit when larger maps arrive: very large maps may need
paging or a capped scale.
