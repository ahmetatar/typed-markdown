# Create an order

## Goal

The shop front creates orders through the API. The plan's scope: POST /orders validates the body, stores the order
and returns it with its new id.

## Scope

- **In:** POST /orders with a JSON body; the new order can be read with GET /orders/:id (feature `orders`).
- **Out:** payment, stock, persistence across restarts.

## Contracts

- `POST /orders` with `{ "total": <number > 0> }` → 201, `{ "id": "<new id>", "status": "new", "total": <total> }`.
- A missing, non-numeric or non-positive total, or a body that is not JSON → 400, `{ "error": "total must be a positive number" }`.
- Every request is logged as one line: `<METHOD> <path> <status>`.

## Edge cases and errors

- Body that is not JSON: 400, same error.

## Stop and ask

- Orders need to survive a restart (that needs a database: a question for the human).

## Acceptance criteria

### `AC-01` A valid order is created and can be read back

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/create-order/create.test.js`

**Given** the API has no orders

**When** a client sends POST /orders with { "total": 19.9 }

**Then** the response is 201 with status "new", total 19.9 and an id

**And** a GET of /orders/ with that id returns the same order

### `AC-02` An invalid total is refused

- **Type:** `integration`
- **Run:** `node --test`
- **Tests:** `tests/create-order/invalid.test.js`, `tests/create-order/not-json.test.js`

**Given** the API is running

**When** a client sends POST /orders with { "total": -5 }, with { "total": "abc" } and with a body that is not JSON

**Then** each response is 400 with { "error": "total must be a positive number" }

### `AC-03` The on-call engineer can follow requests in the log

- **Type:** `manual`

**Given** the API runs with npm start

**When** an order is created and then read

**Then** the console shows one line per request, such as "POST /orders 201", that the on-call engineer finds readable
