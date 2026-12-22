# System Architecture

This page gives you a mental map of the backend: what it talks to, what it owns, and where the rules are enforced.

**After reading this page, you should know** how the backend is structured, and where the rules from **[Core Concepts](/general/1-core-concepts)** are enforced.

## System context

```mermaid
flowchart LR
  Frontend[Dashboard_and_POS] -->|REST| Backend[SudoSOS_Backend_API]
  Backend --> DB[(Database)]

  Backend -->|sync| GewisDB[GEWISDB]
  Backend -->|sync| LDAP[LDAP_AD]
  Backend -->|payments| Stripe[Stripe]
  Backend -->|mail| Mail[Mail_Service]
```

- **Backend is authoritative** for money-changing operations (transactions, transfers, invoices, payouts).
- **Frontend is not trusted** for correctness; it only proposes actions.
- **External systems are sources of truth** for identity/structure and payments; the backend stores what it needs locally.

## Request lifecycle (where things happen)

Most endpoints follow the same shape:

1. `RequestContextMiddleware` assigns a request id, which every log line of the request carries.
2. `TokenMiddleware` authenticates the request and attaches a token. It rejects tokens of deleted users.
3. `RequestValidatorMiddleware` validates the request body against the Zod schema in the policy of the route.
4. `PolicyMiddleware` checks RBAC. `RestrictionMiddleware` then enforces maintenance mode, lesser (point-of-sale) tokens and Terms of Service acceptance.
5. `AsyncValidatorMiddleware` runs registered business-rule specs (which may include async/DB checks). Runs after authorization so unauthorized requests never trigger DB-hitting validation.
6. **Controller handler** translates HTTP to typed input/output.
7. **Service** orchestrates domain logic across multiple entities.
8. **Entities** persist data via TypeORM.

Both `RequestValidatorMiddleware` and `AsyncValidatorMiddleware` return `{ valid: false, errors: string[] }` on failure so callers see a consistent 400 shape.

**Error status codes**

| Status | Meaning |
|---|---|
| 400 | The request or a value in it is invalid. |
| 401 | The credentials or token are missing, wrong or expired. |
| 403 | The caller is known but may not do this. |
| 404 | The resource does not exist. |
| 409 | The request is fine but the current state blocks it. |
| 410 | A QR session expired. |
| 502 | An external service failed. |
| 503 | Maintenance mode or a disabled service. |

Clients should branch on `code`, not on `message`.

The practical rule: **controllers should stay thin**. Structural validation belongs in the middleware layers; deeper domain rules belong in a service or, when they need to run before the handler, in a spec registered with `AsyncValidatorRegistry`.

## Where the API types come from: Zod and OpenAPI

Zod is the input, OpenAPI is the output. You write the shape of a request or response once, as a Zod schema. The backend generates the OpenAPI spec from those schemas, and never reads the spec itself.

```mermaid
flowchart LR
  Zod[Zod schemas] --> Types[TypeScript types]
  Zod --> Validation[Request validation]
  Zod --> Spec[OpenAPI spec]
  Operation["@Operation"] --> Spec
  Spec --> UI[Swagger UI]
  Spec --> Clients[Frontend clients]
```

| Piece | Job | Where |
|---|---|---|
| Zod schema | What the data looks like | `src/controller/request/`, `src/controller/response/` |
| `@Operation` | Which schemas an endpoint uses, with its description and status codes | Above the handler in the controller |
| `getPolicy()` | The route, who may call it, and the schema that validates the body | In the controller |
| OpenAPI spec | Description of the API, served on `/api-docs`. Generated, never edit it | `out/swagger.json`, from `pnpm swagger` |
| Frontend clients | Typed API calls. Generated, never edit them | `packages/sudosos-client` for the legacy frontend, `packages/api` on `next` |

The compiler checks that a handler only sends documented response bodies. `test/unit/openapi/operations.ts` checks that `@Operation` and `getPolicy()` agree on the route and the body schema. Query and path parameters are documented with Zod, but the handler still parses them itself.

**Example: add a field to banners**

1. Add the field to `BannerRequest`, `BannerResponse` or both. The types, the validation and the spec follow.
2. Save the field and return it in `BannerService`.
3. Run `pnpm generate:client` and commit the result. CI fails when the legacy client is out of date.

**Why the frontend has Zod schemas too**

The client on `next` contains Zod schemas that are generated from the OpenAPI spec. They are copies, not the files of the backend. The frontend never imports backend schemas: the spec is the only link between them.

The rules for writing schemas are in `backend/CLAUDE.md`, under "Zod & OpenAPI".

## Logging

Log calls pass a constant message first and their variable parts in an object after
it, for example `logger.trace('invoice.delete', { id })`. A constant message can be
grouped and counted across requests; a message with values interpolated into it
cannot. Never log a whole entity: log the id. Never log the caller either: the
`actorId` is added for you.

Messages are event names of the form `<domain>.<action>`, such as `user.update_pin`
or `cron.sync_balances.started`. A failure uses the event of the operation with
`.failed` appended and passes the error as its own argument, for example
`logger.error('invoice.delete.failed', { id }, error)`. Wrapping it as `{ error }`
loses the message and stack.

`LOG_FORMAT` picks the output format. `json` emits one object per line and is the
default in production; `pretty` emits readable lines and is the default everywhere
else. Both formats annotate every line with the `requestId` of the request that
produced it, and with the `actorId` once the token middleware has accepted a token.
Code that runs outside a request, such as a cron task, has no such context, so
anything it needs to record it must pass explicitly.

## Audit log

Some financial mutations are recorded in `audit_log_entry`, so it stays answerable
who changed what: invoices, seller payouts, payout requests, write-offs, products,
product categories, containers, VAT groups, points of sale, transfers, changed or deleted
transactions, fine handouts and deletions, fine waivers, payment requests (creation,
cancellation, marking fulfilled externally) and inactive administrative costs. Changes
to roles and role assignments are recorded too. `AuditService.log` writes the entry and
emits the matching log
line at the `AUDIT` level. Each entry holds the actor, the name that actor had at
the time, the action (`invoice.delete`), the kind and id of the mutated object,
and `changes`. The id is stored as a string, so numeric ids and the uuids of
payment requests share one filterable column.

What `changes` holds depends on the kind of action:

- **Updates** hold only the fields that differ, each as `{ before, after }`
  (`AuditService.diff`). An update that changed nothing stores no `changes`.
- **Deletes** hold what the deleted object was (amount, users involved), because
  the row itself is gone afterwards.
- **Creates** hold the fields that identify the new object, such as its owner and
  amount.

Read them through `GET /audit-logs`, which filters on actor, action, object and a
`createdAt` date range. The `AuditLog` permission gates it; only Super admin holds
it by default.

Two rules keep the trail trustworthy:

- **Append only.** Nothing updates or deletes an entry, and there is no job that
  expires them. Bookkeeping needs the trail to stay complete.
- **Recorded, not derived.** The actor is an argument to `AuditService.log`, never
  read from ambient state, so no code path can quietly record a mutation with no
  actor. Removing a user clears the reference but leaves the entry and the name.

Coverage is maintained by convention in each service, not enforced by
construction: a new mutating method can skip calling `AuditService.log` and no
test will catch it.

The service that makes the change also writes the entry. It opens a transaction with
`runInTransaction` (or a variant that also takes locks), or joins the one its caller
already opened, and passes that transaction's manager to `AuditService`. The entry then
commits or rolls back with the mutation it describes. Controllers only pass the actor. A
failed insert answers 500 and leaves nothing changed. That covers:

- invoices: create, update, delete, and updating or deleting a user's invoice
  defaults (`InvoiceService`)
- seller payouts: create, update, delete (`SellerPayoutService`)
- payout requests: create, status update (`PayoutRequestService`)
- write-offs: create (`WriteOffService`, including closing the user; the transaction
  starts after open Stripe deposits are resolved)
- transactions: update, delete (`TransactionService`)
- transfers: create, delete (`TransferService`)
- fines: handing out fines, deleting a fine or a fine handout, waiving fines
  (`DebtorService`; fined users are emailed only after commit)
- payment requests: create, cancel, mark fulfilled (`PaymentRequestService`)
- inactive administrative costs: create, hand out, delete
  (`InactiveAdministrativeCostService`; a handout writes one entry per charged user)
- products: create, update, delete (`ProductService`, including the new container and
  point of sale revisions it propagates to)
- product categories: create, update, delete (`ProductCategoryService`)
- containers: create, update, delete (`ContainerService`, including the new point of
  sale revisions it propagates to)
- VAT groups: create, update (`VatGroupService`)
- points of sale: create, update, delete (`PointOfSaleService`; revisions propagated
  from a container or product change write no entry of their own)
- product images: upload, delete (`ProductService`; the replaced or deleted file is
  removed from storage only after commit)
- roles: create, update, delete, changing permissions, assigning and unassigning
  (`RBACService`)

This only holds if every query the service makes goes through that manager, reads
included. On MariaDB a read on another connection does not see the transaction's
own uncommitted writes, so a balance read that way still counts a fine that was
just deleted. The services called along the way (`TransferService`,
`BalanceService`, `SalesReportService`, `UserService.closeUser`) are handed the
same manager, and the `Transaction` and `Transfer` subscribers read through the
manager of the save that fired them.

The `AUDIT` log line is emitted when the entry is written, which inside a
transaction is before it commits. The table is the record; the log line only
points at it.

Purchases are deliberately not recorded. They arrive by the thousand each day and
would bury the handful of monthly invoice and payout changes that the log exists
to surface. `Transaction` is recorded only when one is changed or deleted.

## Where correctness is enforced

Money is not “best effort”. SudoSOS relies on a few hard guarantees:

- **Database transactions**: money-changing operations are executed atomically. If part of the operation fails, none of it is committed.
  - A transaction's manager runs one query at a time, so writes through it are sequential, never `Promise.all`.
  - Side effects that others can observe, such as WebSocket events or removing a replaced file, wait for the outermost commit through `afterCommit` (`src/subscriber/after-commit-subscriber.ts`), and are dropped on rollback.
  - No Stripe call happens while a transaction or row lock is open. Services call Stripe first and then save in a short transaction (`StripeService.createStripePaymentIntent`), or resolve Stripe state before opening one (`UserService.resolveOpenDeposits`). An intent whose records fail to save is cancelled at Stripe.
- **Historical truth via revisions**: products, containers, and points of sale are revisioned. Past purchases must keep referencing the revisions that were current at the time.
- **Balance cache**: balances are stored in the `balance` table and updated from transactions and transfers. Treat it as a cache; the event tables are the real history.
- **Soft deletion**: most entities are not hard-deleted, because financial history must remain auditable.

## Authorisation (RBAC)

RBAC checks live in controller policies. A request is authorised based on:
- action (`get`, `create`, `update`, `delete`)
- relation (`all`, `organ`, `own`)
- resource (e.g. `Transaction`, `Invoice`)
- attributes (which fields may be accessed)

The important part for contributors: **relation is computed per request** (often by loading a resource and comparing its ownership).

## Sessions, terms of service and maintenance

A JWT is a snapshot. `AuthenticationService.getSaltedToken` signs the user, role ids and names, organs, `acceptedToS`, `overrideMaintenance` and `posId` into it. The sliding refresh in `TokenMiddleware` (`Set-Authorization` header) runs when at most half of `jwtExpiryDefault` is left before the token expires. This also holds for the longer-lived tokens of `POINT_OF_SALE` users. It reads the user, roles, organs, `acceptedToS` and `overrideMaintenance` from the database again (`resolveRefreshPayload` in `src/index.ts`) and keeps `posId`. A login and `GET /authentication/refresh-token` read them again too. Permissions are never in the JWT; they arrive as `rolesWithPermissions` in the `AuthenticationResponse`, which the sliding refresh does not send.

`TokenMiddleware` refuses the tokens of deleted users and of deactivated `LOCAL_ADMIN` users. Nothing else revokes a token. There is no logout endpoint, and a password reset or the deactivation of any other user leaves issued tokens valid.

**Terms of Service.** Until a user accepts the current version, `RestrictionMiddleware` returns `403` on every route except `POST /users/accept-tos`, `GET /users/:id/tos` and `GET /authentication/refresh-token`. `acceptTos` returns `204` without a new token, so clients must call `/authentication/refresh-token` afterwards. The old token keeps `acceptedToS: NOT_ACCEPTED`.

**Maintenance.** Maintenance mode is read from the database on every request (`ServerSettingsStore.getSettingFromDatabase`). Authenticated routes return `503` unless the token has `overrideMaintenance`. Routes mounted before `TokenMiddleware` have no token, so they ignore `overrideMaintenance`: in maintenance only `POST /authentication/local` and `POST /authentication/gewis/ldap` still answer there. A login in maintenance succeeds, but a token without `overrideMaintenance` cannot be used.

**Inactive is not deleted.** `active: false` users (for example alumni) can sign in and use their own account. Deleted users cannot.

**QR sign-in at a till.** Only a point of sale starts a session (`POST /authentication/qr/generate` with a `POINT_OF_SALE` token); the session records that point of sale. A user confirms it in the wallet with `POST /authentication/qr/:sessionId/confirm`. The confirm claims the session with one conditional update and signs a lesser token scoped to that point of sale, like PIN, NFC and EAN login. Only a WebSocket client authenticated as that point of sale can subscribe to the session and receive the token.

## What lives where (backend structure)

At a high level:

- `src/controller/`: routes, RBAC policy, request/response DTOs.
- `src/service/`: domain logic and orchestration.
- `src/entity/`: database models (including revisioned entities).
- `src/middleware/`: auth/token and request shaping.
- `src/rbac/`: roles, permissions, and enforcement helpers.
- `src/gewis/`: GEWIS-specific integrations (sync).

## What this page intentionally does not cover

- Endpoint-by-endpoint API reference. Use Swagger.
- Entity-by-entity code reference. Use TypeDoc.

::: tip References
- Swagger: `https://sudosos.gewis.nl/api/api-docs/`
- TypeDoc: `/typedoc/`
:::
