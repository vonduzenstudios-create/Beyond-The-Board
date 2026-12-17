# Private content root fixture

A neutral stand-in for the server-only content root (`content-private/`, ADR 0024 §6), used by public tests and by
`pnpm check:bundle`. Every server-only text carries the canary `PRIVATE-CANARY-7Q4Z`: the client
build must never contain it, and no player view may carry it before the matching discovery.
It is not a real module.
