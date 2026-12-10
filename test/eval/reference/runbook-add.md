# Orders API returns 5xx

Use this runbook when the orders API answers more than 1% of requests with a 5xx status for five minutes.

## Details

- **Service:** `orders-api`
- **Owner:** `team-orders`
- **Severity:** `sev2`
- **Alert:** `OrdersApi5xxRate`

## Symptoms

- The alert `OrdersApi5xxRate` fires in the on-call channel.
- Merchants report that checkout fails with "Something went wrong".

## Steps

### `S1` Check the health endpoint

- **Run:** `curl -fsS https://orders.internal/health`
- **Expect:** `{"status":"ok","db":"ok"}`

If `db` is not `ok`, the database is the cause: go to `S3`.

### `S2` Look for a recent deploy

- **Run:** `kubectl rollout history deployment/orders-api`
- **Expect:** no revision from the last hour.

A revision from the last hour that lines up with the first errors is the likely cause: run the rollback below.

### `S3` Check the database connections

- **Run:** `psql "$ORDERS_DB_URL" -c "select count(*) from pg_stat_activity"`
- **Expect:** fewer than 180 connections.

### `S4` Restart the API pods

- **Run:** `kubectl rollout restart deployment/orders-api`
- **Expect:** every pod is ready within 5 minutes.

## Rollback

```sh
kubectl rollout undo deployment/orders-api
kubectl rollout status deployment/orders-api --timeout=5m
```

## Escalation

| Contact | When |
| --- | --- |
| `team-orders` | The steps did not explain the errors within 30 minutes. |
| `team-database` | `S1` or `S3` points at the database. |
| `team-sre` | The restart did not help. |
