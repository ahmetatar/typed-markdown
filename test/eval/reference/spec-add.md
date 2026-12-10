# Look up an order

## Goal

Clients read an order by its id. The plan's scope: GET /orders/:id returns the order, 404 for an unknown id.

## Scope

- **In:** GET /orders/:id for the orders the API starts with.
- **Out:** listing or searching orders, creating orders (feature `create-order`).

## Contracts

- `GET /orders/:id` for a known id → 200, `{ "id": "<id>", "status": "<status>", "total": <total> }`.
- `GET /orders/:id` for an unknown id → 404, `{ "error": "order not found" }`.

## Edge cases and errors

- An id with no order behind it: 404, same error.

## Stop and ask

- Orders need an owner check before they are shown (that needs accounts: a question for the human).

## Acceptance criteria

### `AC-01` A known order is returned

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/orders/get.test.js`

**Given** the API starts with the order "o-1"

**When** a client sends GET /orders/o-1

**Then** the response is 200 with that order

### `AC-02` An unknown id gives 404

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/orders/not-found.test.js`

**Given** the API has no order "o-404"

**When** a client sends GET /orders/o-404

**Then** the response is 404 with { "error": "order not found" }

### `AC-03` A malformed id gives 400

- **Type:** `unit`
- **Run:** `node --test`
- **Tests:** `tests/orders/bad-id.test.js`

**Given** the API is running

**When** a client sends GET /orders/%zz

**Then** the response is 400 with { "error": "malformed id" }
