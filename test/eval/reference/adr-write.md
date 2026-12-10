# Move orders to a service of their own

## Status

- **Status:** `proposed`
- **Date:** `2026-12-10`
- **Deciders:** `ana`, `cem`
- **Supersedes:** `0002-store-orders-in-postgresql.md`

## Context

Every orders change waits for the monolith's weekly release, and the orders team is blocked by other teams'
releases.

## Decision

We will move orders out of the monolith into a separate service with its own database.

## Consequences

- Orders deploy on their own.
- A call between services can fail, and there is a second database to run and back up.
