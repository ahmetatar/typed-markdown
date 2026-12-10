# Retry failed webhooks

## Summary

When a merchant's endpoint does not accept an order webhook, we retry it with a growing delay for a day, instead of
dropping it after the first failure.

## Details

- **Status:** `review`
- **Authors:** `bo`
- **Created:** `2026-12-02`
- **Related:** `../adr/0002-store-orders-in-postgresql.md`

## Motivation

Today a webhook that gets a timeout or a 5xx response is lost. Merchants then miss orders until they notice and
ask support to resend them by hand.

## Design

Each webhook becomes a row in a `webhook_deliveries` table with its payload, the number of attempts and the time
of the next one. A worker picks the rows that are due, sends them, and on failure schedules the next attempt after
1, 5, 30 and 120 minutes, then every 6 hours, for 24 hours in total. A 2xx response ends the delivery; a 4xx other
than 408 and 429 ends it as failed at once, because a retry would fail the same way.

Merchants see every attempt in the dashboard and can resend a failed delivery.

## Alternatives

- A message queue with a dead-letter queue: one more system to run, and the dashboard would still need the history
  in the database.
- Retrying inside the request that created the order: it makes order creation as slow as the slowest merchant.

## Rollout

| Stage | Date | Owner |
| --- | --- | --- |
| Staging, all merchants | `2026-12-15` | `bo` |
| Production, 10% of merchants | `2027-01-05` | `bo` |
| Production, 50% of merchants | `2027-01-12` | `bo` |
| Production, all merchants | `2027-01-19` | `ana` |

## Open questions

- [x] `Q1` Should a merchant be able to turn retries off?
- [ ] `Q2` How long do we keep delivered webhooks in the table?
- [ ] `Q3` Should merchants see the retry schedule in the dashboard?
