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
