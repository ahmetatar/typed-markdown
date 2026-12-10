# Store orders in PostgreSQL

## Status

- **Status:** `superseded`
- **Date:** `2026-11-30`
- **Deciders:** `ana`, `bo`
- **Supersedes:** `0001-store-orders-in-memory.md`
- **Superseded by:** `0003-move-orders-to-a-service.md`

## Context

The orders API goes to production in January. Orders must survive a restart, and two API processes must see the
same orders. The team already runs PostgreSQL 16 for the accounts service and knows how to back it up.

## Decision

We will store orders in a PostgreSQL table `orders`, one row per order, written in the request's transaction. The
schema is changed only by numbered migration files in `db/migrations/`.

## Consequences

- Orders survive restarts, and any number of API processes share them.
- Running the API locally now needs a database; `docker compose up db` starts one.
- Tests that create orders run against a real database, which makes the suite slower.
