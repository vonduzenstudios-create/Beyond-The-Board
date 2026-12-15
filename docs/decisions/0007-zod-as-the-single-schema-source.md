# ADR 0007: Zod as the single schema source

Status: Accepted. Implemented for content, protocol and saves.
Date: 2026-12-15

## Context

External data (content, saves, messages and, later, AI output) must be validated (review D7).

## Decision

Zod 4 schemas define content, protocol messages, session state and save files. Each persisted
format carries a schema version and goes through `migrateToVersion`. AI tool schemas will be
generated from Zod in phase 3.

## Notes

None yet.
