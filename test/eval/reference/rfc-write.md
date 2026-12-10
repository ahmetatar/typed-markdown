# Rate limit the orders API

## Summary

Each API key gets at most 100 requests per second; more get a 429 response.

## Details

- **Status:** `draft`
- **Authors:** `ana`, `cem`
- **Created:** `2026-12-10`
- **Related:** `../adr/0002-store-orders-in-postgresql.md`

## Motivation

One merchant's batch job slowed the API down for every merchant last week.

## Design

A token bucket per API key, kept in the database, checked before each request.

## Alternatives

- A limit per IP address: merchants share proxies.
- A limit at the load balancer: it does not know the API key.

## Rollout

| Stage | Date | Owner |
| --- | --- | --- |
| Staging | `2026-12-20` | `cem` |
| Production, all merchants | `2027-01-10` | `ana` |

## Open questions

- [ ] `Q1` Should internal clients be exempt from the limit?
