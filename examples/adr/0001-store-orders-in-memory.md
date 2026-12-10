# Store orders in memory

## Status

- **Status:** `superseded`
- **Date:** `2026-09-14`
- **Deciders:** `ana`
- **Superseded by:** `0002-store-orders-in-postgresql.md`

## Context

The first version of the orders API has to run on a laptop with no setup. Orders only need to live as long as the
process: the API is a prototype, and nobody depends on its data yet.

## Decision

We will keep orders in a `Map` inside the API process, keyed by order id.

## Consequences

- Starting the API needs nothing but Node.
- Every restart loses every order, so the API cannot go to production like this.
- Two API processes would each see their own orders, so the API cannot scale out.
