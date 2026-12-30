# API keys

An API key lets another system use the SudoSOS API without a person signing in.

## What it is

An administrator makes a key and gives its secret to the other system, which sends it with every request:

```bash
curl -H 'Authorization: Bearer sudosos_...' https://sudosos.gewis.nl/api/v1/invoices
```

What a key may do is set by its **scopes**. A scope is a permission for all records, such as reading invoices. Scopes do not come from the person who made the key.

Each key has its own account of type `INTEGRATION`, with the same name. That account is the one that makes a change or creates something, so the audit log and other records name the key.

## Rules

- Nobody can give a key a scope that they do not have themselves.
- Some permissions can never be a scope:
  - those that give someone access, such as changing accounts, roles or API keys
  - those for whoever is signed in, such as topping up and accepting the terms
- A key can get the scope to create transfers, and so change balances. Give that one with care.
- A key that sells needs more than the scope to create transactions. Its account must also have a cashier role of the [point of sale](/topics/points-of-sale), which must be staffed. The key sells as the cashier (`createdBy`) and never as the buyer.
- A new permission is not a scope until someone adds it to the list. A test asks for that decision.
- A key can have an optional expiry date (`expiresOn`, Dutch time). After that date it is rejected and cannot be edited, though rolling it with a new non-past expiry date (or `null`) revives it.
- Rolling a key replaces its secret. Whoever does it must have every scope of the key, because they see the new secret.
- Revoking or rolling a key, or changing its scopes, works at the next request.
- Revoking a key closes its account, and closing the account revokes the key. A key does not work while its account is inactive.
- The account gets its name from the key. Rename the key to change it.
- Roles given to the account do not add to the scopes of the key.
- A key cannot manage API keys, use the sign-in endpoints or open WebSocket rooms.

## Why it works this way

- **Scopes instead of the maker's roles:** a key keeps working when its maker leaves, and never does more than it was made for.
- **No access to sign-in:** a leaked key could otherwise be used to make new keys or sign in as someone.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Scopes that exist | `rbac/api-key-scopes.ts` |
| Making, rolling and revoking | `service/api-key-service.ts` |
| Checking a key | `middleware/token-middleware.ts` |
| Endpoints that refuse keys | `middleware/refuse-api-key-middleware.ts` |

Endpoints, fields and error codes are in the [API docs](https://sudosos.gewis.nl/api/api-docs/).
