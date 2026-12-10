# Cancel an order

## Goal

Clients cancel an order that has not shipped yet.

## Scope

- **In:** POST /orders/:id/cancel.
- **Out:** refunds.

## Contracts

- `POST /orders/:id/cancel` for a pending order → 200, `{ "id": "<id>", "status": "cancelled" }`.
- `POST /orders/:id/cancel` for a shipped order → 409, `{ "error": "order already shipped" }`.

## Edge cases and errors

- An unknown id: 404, `{ "error": "order not found" }`.

## Stop and ask

- Can a cancelled order be reopened?

## Acceptance criteria

### `AC-01` A pending order is cancelled

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/orders/cancel.test.js`

**Given** an order o-1 that is pending

**When** a client sends POST /orders/o-1/cancel

**Then** the response is 200 with the order's status set to cancelled

### `AC-02` A shipped order cannot be cancelled

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/orders/cancel-shipped.test.js`

**Given** an order o-2 that has shipped

**When** a client sends POST /orders/o-2/cancel

**Then** the response is 409

**And** the order is still shipped
