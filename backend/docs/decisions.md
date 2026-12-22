# Backend baseline rules

## API

- Change the API in place on `/v1`: no `/v2`, no compatibility paths.
- `400` is a wrong request, `409` is a request the current state blocks. `422` is not used.

## Services and layers

- Controllers handle HTTP and permissions. Services hold the business rules.
- Services import nothing from the HTTP layer except the request and response types.
- Services return entities. Static, synchronous `as<Entity>Response` methods on the service turn them into responses.
- Services open the transactions, controllers never do.

## Money

- Lock before you check a balance or state that you then change.
- Never call an external service inside a transaction.
- Effects that others can see happen after the commit.

## Audit log

- Every mutation writes an audit entry in the same transaction, except purchases.

## Security

- Whether a record is `own` follows from the stored record, never from the request body.
- Logs hold ids, never personal data.
- Raw SQL binds its values.
