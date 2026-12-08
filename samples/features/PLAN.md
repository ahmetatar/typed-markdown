# Plan

## Intent

A tiny HTTP API for our shop's orders: look an order up by its id, and create new orders. JSON in, JSON out.

## Features

### `orders` Look up an order

GET /orders/:id returns the order, 404 for an unknown id.

### `create-order` Create an order

- **Depends:** `orders`

POST /orders validates the body, stores the order and returns it with its new id.
