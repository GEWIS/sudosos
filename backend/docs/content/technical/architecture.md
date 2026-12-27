# Architecture

The backend API owns every money decision, talks to the systems below, and handles each request through a fixed chain of checks.

## What it is

```mermaid
flowchart LR
  Apps[Apps] -->|REST, WebSocket| API[Backend API]
  Systems[Systems with an API key] -->|REST| API
  API --> DB[(MariaDB)]
  Cron[Scheduled jobs] --> DB
  Cron --> LDAP
  Cron -->|health check| GEWISDB
  API --> Redis[(Redis)]
  API --> Stripe
  API --> Mail[Mail server]
  API --> PDF[PDF compiler]
  API --> GEWISDB
  API --> LDAP[LDAP and AD]
  Apps -->|sign in| GEWISWeb[GEWIS Web]
```

The backend decides everything about money. It checks every request, whatever the app already checked. [Integrations](/technical/integrations) describes the outside systems.

## Rules

### How a request is handled

1. The request gets an id, which every log line carries.
2. The token or API key is checked.
3. Restrictions are checked: maintenance, lesser tokens and the terms of service.
4. The body is checked against the API spec.
5. The permission is checked.
6. Checks that need the database run, for requests that have them.
7. The controller calls a service, which holds the business rules.

So a user without access gets `403` even if their request has other mistakes that need the database to find.

### Status codes

| Status | Meaning |
|---|---|
| 400 | The request, or a value in it, is wrong. |
| 401 | The sign-in or token is missing, wrong or expired. |
| 403 | The caller may not do this. |
| 404 | The record does not exist. |
| 409 | The request is fine, but the current state blocks it. |
| 410 | A QR or pairing session has expired or was closed. |
| 502 | An outside system failed. |
| 503 | Maintenance, or a service that is turned off. |

Clients look at `code`, never at the text of `message`.

### Keeping the money correct

- Everything that belongs together is saved in one database transaction.
- Before a balance or state that is then changed is checked, its row is locked. Two requests at once can then not both pass.
- Do not call Stripe while a transaction is open. A service calls Stripe first and then saves. If saving fails, it cancels the payment at Stripe. One place still breaks this rule: when a guest cancels on the card reader.
- Events and emails go out after the transaction is saved (`afterCommit`).

### The balance cache

- `balance_period` holds the change per user for each closed day and month. A nightly job fills it.
- A read adds everything that the job has not counted yet, also rows with an older date.
- A read never writes and cannot see that an old row was changed or deleted. The service that does that calls `BalanceService.clearBalanceCache(userIds, createdAt)`. The nightly job stores id watermarks in `balance_period_state`. Do not add a `User.balance` column.

### Logging

- A log line is a fixed name with ids, such as `invoice.delete`. A failure adds `.failed` and the error. Fixed names can be counted and searched.
- Never log a whole record or personal data.
- The request id and the user are added automatically. Code outside a request, such as a scheduled job, has to log what it needs itself.
- `LOG_FORMAT` is `json` in production. The readable format, `pretty`, shows a short request id and no user.

## Why it works this way

- **Restrictions before the body:** during maintenance, a client should hear that and not that a field is missing.
- **Stripe outside transactions:** a slow answer from Stripe would keep rows locked, and other people could not buy.

## Where the code is

| What | Where in `backend/src` |
|---|---|
| Startup and routes | `index.ts` |
| Order of the checks | `controller/base-controller.ts` |
| Transactions and locks | `database/with-manager.ts`, `helpers/lock-users.ts` |
| Balance cache | `service/balance-service.ts`, `service/balance-period-service.ts` |
| Logging | `helpers/logging.ts` |

`backend/AGENTS.md` has the full list of folders and the coding rules.
