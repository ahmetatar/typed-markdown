# Orders database disk almost full

Use this runbook when the orders database's disk is more than 85% full.

## Details

- **Service:** `orders-db`
- **Owner:** `team-database`
- **Severity:** `sev2`
- **Alert:** `OrdersDbDiskUsage`

## Symptoms

- The alert `OrdersDbDiskUsage` fires.
- Order writes fail with "could not extend file".

## Steps

### `S1` Check the disk usage

- **Run:** `df -h /var/lib/postgresql`
- **Expect:** use below 85%.

### `S2` Find the largest tables

- **Run:** `psql "$ORDERS_DB_URL" -c "select relname from pg_statio_user_tables order by pg_total_relation_size(relid) desc limit 5"`
- **Expect:** `webhook_deliveries` is not first.

If it is first, go on with `S3`.

### `S3` Stop the webhook worker

- **Run:** `kubectl scale deployment/webhook-worker --replicas=0`
- **Expect:** no worker pods.

## Rollback

```sh
kubectl scale deployment/webhook-worker --replicas=2
```

## Escalation

| Contact | When |
| --- | --- |
| `team-database` | The disk is above 95%. |
| `team-orders` | `webhook_deliveries` is the largest table. |
