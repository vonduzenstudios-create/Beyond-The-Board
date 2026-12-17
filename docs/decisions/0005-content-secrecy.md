# ADR 0005: Content secrecy

Status: Accepted. Partly implemented.
Date: 2026-12-15

## Context

Retrofitting secrecy after content is authored means re-authoring it (review D5).

## Decision

- Map regions can be marked secret; secret regions and secret doors are never projected until
  revealed, and the projection tests check every raw message.
- Planned: content records split public and secret fields, and the client build ships only
  public data, once the server exists.

## Notes

In local mode the whole content folder is bundled into the client, so a determined player can
read secrets in devtools. Acceptable for development; not for distribution.

2026-12-15: ADR 0024 §6 plans the minimum for development: unpublished adventures live in a
separate private content repository that only the server loads, and the client stops reading adventure content
(it already renders the map from the projected view). The field-level public/secret split for
shipping builds stays planned here.

2026-12-16 (R7, implemented): the server reads a private content root that no client bundles;
the client takes adventure titles, miniatures and the character card from the server's messages
and public templates, and `pnpm check:bundle` fails the build if private fixture text reaches it.
Public adventures are still bundled whole for local play.

2026-12-17 (owner): the separate content repository was merged into this one as the tracked
folder `content-private/` (ADR 0024 §6, amendment). Server-only loading and the client bundle
guard are unchanged.
