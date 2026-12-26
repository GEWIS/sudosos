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
2. `TokenMiddleware` authenticates the request and attaches a token. It rejects tokens of deleted users and tokens of an unpaired point of sale.
3. `RequestValidatorMiddleware` validates the request body structure against the Swagger spec.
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
| 410 | A QR session or till pairing session expired or was closed. |
| 502 | An external service failed. |
| 503 | Maintenance mode or a disabled service. |

Clients should branch on `code`, not on `message`.

The practical rule: **controllers should stay thin**. Structural validation belongs in the middleware layers; deeper domain rules belong in a service or, when they need to run before the handler, in a spec registered with `AsyncValidatorRegistry`.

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

Mutations are recorded in `audit_log_entry`, so it stays answerable who changed what.
`AuditService.log` writes the entry and emits the matching log
line at the `AUDIT` level. Each entry holds the actor, the name that actor had at
the time, the action (`invoice.delete`), the kind and id of the mutated object,
and `changes`. The id is stored as a string, so numeric ids, the uuids of
payment requests and the keys of server settings share one filterable column.

The actor is usually the signed-in user. A login (which can create or update the account)
and setting a new password with a reset token have no session yet: there the account owner is
the actor. Everything else without a user has a `systemActor`:

| `systemActor` | Who made the change |
|---|---|
| `LDAP_SYNC` | The LDAP sync (`LdapSyncService`, `ADService`) |
| `GEWISDB_SYNC` | The GEWISDB sync (`GewisDBSyncService`) |
| `USER_EXPIRY` | The cron job for expired accounts (`UserExpiryService`) |
| `STRIPE` | A Stripe webhook event (`StripeWebhookService`) |
| `PAYMENT_LINK` | Someone who opened the public link of a payment request |
| `PASSWORD_RESET_REQUEST` | Someone who asked for a password reset, which only takes the email address of the account |

An entry with neither an `actor` nor a `systemActor` belongs to a user that has been removed.

What `changes` holds depends on the kind of action:

- **Updates** hold only the fields that differ, each as `{ before, after }`
  (`AuditService.diff`). An update that changed nothing stores no `changes`. For users,
  settings, banners, organ members and automated changes it writes no entry at all, because
  logins and syncs repeat the same data all day.
- **Deletes** hold what the deleted object was (amount, users involved), because
  the row itself is gone afterwards. A deleted transfer or seller payout is kept, so
  its entry also holds the id of the reversal (`reversedById`).
- **Creates** hold the fields that identify the new object, such as its owner and
  amount. A stored fine report or inactive administrative cost report records its period,
  reference and totals; a change records only its reference before and after, and a
  cancellation is recorded too.
- **Secrets** are never stored, nor their hashes. An authenticator entry only names the kind
  (`pin`, `nfc`, `key`, `local` or `ldap`).
- **Names and email addresses** of a user are only marked as `{ changed: true }`
  (`UserService.diffForAudit`), and a member number is not stored. `entityId` points to the
  user, who has the current values.

Read them through `GET /audit-logs`, which filters on actor, system actor, action, object
and a `createdAt` date range. `action` and `entityType` can be repeated to match any of the
values. `entityId` needs exactly one `entityType`, because ids repeat across object types.
`automated=false` leaves out the entries with a `systemActor`,
but keeps those of removed users. The `AuditLog` permission gates it; only Super admin holds
it by default.

Every point of sale account has the same name, "Point of Sale". When one is the actor, the response
also has a `pointOfSale` with the id and name of that point of sale, even if it has been deleted. It
is looked up when the log is read, so after a rename it shows the current name.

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
- seller payouts: create, update, delete by reversing the transfer (`SellerPayoutService`)
- payout requests: create, status update (`PayoutRequestService`, including the open
  requests that are cancelled when their requester is deleted). The create entry holds the
  balance at that moment, and a final status also records the amount when the balance changed since.
  When a request makes its requester inactive or active again, that is a separate `user.update` entry.
  Approving a request with `closeAccount` closes the account, which is a separate `user.delete` entry
- write-offs: create (`WriteOffService`, including closing the user; the transaction
  starts after open Stripe deposits are resolved)
- transactions: update, delete (`TransactionService`)
- transfers: create, delete (`TransferService`)
- fines: handing out fines, deleting a fine or a fine handout, waiving fines
  (`DebtorService`; fined users are emailed only after commit), and creating, changing or
  cancelling a stored fine report (`FineReport` / `fine_report.create`,
  `fine_report.update` and `fine_report.delete`, in the same transaction as the report)
- payment requests: create, cancel, mark fulfilled, settle after a Stripe payment, refuse
  a Stripe payment for a request that is already closed (`PaymentRequestService`), start a
  payment (`PaymentRequestCheckoutService`)
- Stripe deposits: start, settle (`StripeService`), cancel (`StripeWebhookService`)
- Stripe payments that succeeded but could not be booked, recorded on the deposit, terminal
  payment or payment request (`StripeWebhookService`). The entry is written after the
  settlement rolled back, in its own transaction
- terminal payments: create, start, cancel, decline, settle (`TerminalPaymentService`)
- inactive administrative costs: create, hand out, delete
  (`InactiveAdministrativeCostService`; a handout writes one entry per charged user), and
  creating, changing or cancelling a stored cost report (`InactiveAdministrativeCostReport` /
  `inactive_administrative_cost_report.create`, `inactive_administrative_cost_report.update`
  and `inactive_administrative_cost_report.delete`, in the same transaction as the report)
- products: create, update, delete (`ProductService`, including the new container and
  point of sale revisions it propagates to)
- product categories: create, update, delete (`ProductCategoryService`)
- containers: create, update, delete (`ContainerService`, including the new point of
  sale revisions it propagates to)
- VAT groups: create, update (`VatGroupService`)
- banners: create, update, delete, image upload (`BannerService`)
- points of sale: create, update, delete, unpair (`PointOfSaleService`; revisions
  propagated from a container or product change write no entry of their own), and pairing a till
  (`point_of_sale.pair`): with `changes.method: 'pairing_code'` through `TillPairingService`, or
  `'token_exchange'` when a session is exchanged for a till token. When that session came from a
  sign-in at a till, `changes.authenticatedAtPointOfSaleId` names it
- settings of a user (`UserSettingsStore`), an organ (`OrganSettingsStore`) and the server
  (`ServerSettingsStore.updateSetting`)
- notification preferences (`UserNotificationPreferenceService`)
- product images: upload, delete (`ProductService`; the replaced or deleted file is
  removed from storage only after commit)
- roles: create, update, delete, changing permissions, assigning and unassigning
  (`RBACService`; `RoleManager.setRoleUsers` and `LdapSyncService` for the LDAP sync)
- users: create, update, delete, reopen, change the user type, accept the terms (`UserService`),
  and accounts created or updated by a login or a sync (`AuthenticationService`, `Gewis`,
  `ADService`, `UserSyncService`, `UserExpiryService`)
- authenticators: set, delete, request a password reset, reset a password
  (`AuthenticationService`)
- organ members (`AuthenticationService`)
- a user computing their Wrapped (`WrappedService`)
- API keys: create, update, roll, revoke (`ApiKeyService`). A change made with a key names the key as
  the actor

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
to surface. `Transaction` is recorded only when one is changed or deleted. The `created`,
`processing` and `failed` events of a Stripe payment are left out too, because
`stripe_payment_intent_status` already keeps each of them.

A few other writes are left out because nobody decides them: the last login time, a PIN
hash that is encoded again, default notification preferences, the balance cache and the
nightly Wrapped.

## Where correctness is enforced

Money is not “best effort”. SudoSOS relies on a few hard guarantees:

- **Database transactions**: money-changing operations are executed atomically. If part of the operation fails, none of it is committed.
  - A transaction's manager runs one query at a time, so writes through it are sequential, never `Promise.all`.
  - Side effects that others can observe, such as WebSocket events or removing a replaced file, wait for the outermost commit through `afterCommit` (`src/subscriber/after-commit-subscriber.ts`), and are dropped on rollback.
  - No Stripe call happens while a transaction or row lock is open. Services call Stripe first and then save in a short transaction (`StripeService.createStripePaymentIntent`), or resolve Stripe state before opening one (`UserService.resolveOpenDeposits`). An intent whose records fail to save is cancelled at Stripe.
- **Live transaction updates**: transaction changes are announced over the WebSocket after commit (`TransactionService`). The rooms are `pos:{pointOfSaleId}:transactions`, `user:{buyerId}:transactions` for the current buyer, and `transactions:all`. `transaction:created` and `transaction:updated` carry a `TransactionResponse` to those rooms. `transaction:deleted` carries `{ id, version, pointOfSale: { id }, from: { id } }` to the same rooms. When a correction changes the buyer, `transaction:reassigned` goes only to `user:{previousBuyerId}:transactions` with `{ id, version, from: { id: previousBuyerId } }`, so the previous buyer drops it without learning the new buyer. Every correction raises the transaction's stored `version` and `updatedAt`, even when only its sub transactions change; a delete uses one higher than the last stored version. Clients use `version` to ignore events that are older than what they already have.
- **Historical truth via revisions**: products, containers, and points of sale are revisioned. Past purchases must keep referencing the revisions that were current at the time.
- **Balances are derived**: balances are computed from transactions and transfers. The `balance_period` table summarises closed days and months so reads stay fast; it is rebuilt from the event tables, which are the real history.
- **Soft deletion**: most entities are not hard-deleted, because financial history must remain auditable.

## Authorisation (RBAC)

RBAC checks live in controller policies. A request is authorised based on:
- action (`get`, `create`, `update`, `delete`)
- relation (`all`, `organ`, `own`)
- resource (e.g. `Transaction`, `Invoice`)
- attributes (which fields may be accessed)

The important part for contributors: **relation is computed per request** (often by loading a resource and comparing its ownership).

## Sessions, terms of service and maintenance

A JWT is a snapshot. `AuthenticationService.getSaltedToken` signs the user, role ids and names, organs, `acceptedToS`, `overrideMaintenance`, `posId` and, for a `POINT_OF_SALE` user or a lesser `posId` token, `posTokenVersion` into it. The sliding refresh in `TokenMiddleware` (`Set-Authorization` header) runs when at most half of `jwtExpiryDefault` is left before the token expires. This also holds for the longer-lived tokens of `POINT_OF_SALE` users. It reads the user, roles, organs, `acceptedToS` and `overrideMaintenance` from the database again (`resolveRefreshPayload` in `src/index.ts`) and keeps `posId` and `posTokenVersion` from the presented token, so a refresh that races an unpair cannot sign the new version and survive it. A login and `GET /authentication/refresh-token` read the user data again too. Permissions are never in the JWT; they arrive as `rolesWithPermissions` in the `AuthenticationResponse`, which the sliding refresh does not send.

`TokenMiddleware` refuses the tokens of deleted users and of deactivated `LOCAL_ADMIN` users. `POST /points-of-sale/:id/unpair` keeps the point of sale and its revisions, but increments its `tokenVersion`, removes the API key of its `POINT_OF_SALE` user, cancels its QR sessions that are pending or can still be claimed, and closes its approved till pairing sessions. Tokens of the till and lesser tokens scoped to it carry the version they were signed with, so they are refused with `401 INVALID_TOKEN`; tokens of other points of sale and ordinary user tokens are unaffected. Tokens signed before token versions were added lack the claim and count as version 0, so they keep working until the first unpair. WebSocket connections perform the same check, so a connected till stops receiving room events and QR confirmations. There is no logout endpoint, and a password reset or the deactivation of any other user leaves issued tokens valid.

**API keys.** Another system can call the API with an API key instead of a JWT. An administrator makes one with `POST /api-keys` and gives the secret, which starts with `sudosos_`, to that system. It is sent as is on every request:

```bash
curl -H 'Authorization: Bearer sudosos_...' https://sudosos.gewis.nl/api/v1/invoices
```

- A key can do what its scopes say, whatever its creator may do. A scope is a permission with relation `all`, stored on a private role, so the controller policies check a key like any other caller.
- `src/rbac/api-key-scopes.ts` lists the scopes a key may have. That is every permission except those that give someone access (changing accounts, authenticators, roles or points of sale, and everything on API keys), those that belong to whoever is signed in (sales, top-ups, accepting the terms), and `SimpleFile`. A new permission stays out until it is added there, and a test asks for that decision.
- Nobody can give a key a scope they do not have. Rolling a key shows a new secret, so it needs every scope of the key.
- `TokenMiddleware` looks the key up on every request. Revoking, rolling, changed scopes and `override:all:Maintenance` therefore apply to the next request. There is no `Set-Authorization` header. An unknown, revoked or replaced secret gets `401 INVALID_TOKEN`, an expired key `401 API_KEY_EXPIRED`.
- `RefuseApiKeyMiddleware` answers `403 API_KEY_FORBIDDEN` on `/api-keys` and on every `/authentication` route that needs a token, because those hand out keys and tokens. WebSocket rooms only accept a JWT.
- Each key acts as a hidden account of type `API_KEY` with the same id. `UserService.getOptions` leaves these accounts out unless `allowApiKey` is set. Responses that name such an account hold `apiKey` with the id and name of the key.

**Terms of Service.** Until a user accepts the current version, `RestrictionMiddleware` returns `403 TOS_NOT_ACCEPTED` on every route with a login, except `POST /users/accept-tos`, `GET /users/:id/tos`, `GET /balances`, `GET /authentication/refresh-token`, `PUT /server-settings/maintenance-mode` and the routes that let them ask for their money back: `POST /payout-requests`, `GET /payout-requests/:id`, `POST /payout-requests/:id/cancel` and `GET /users/:id/payout-requests`. Those last four set `restrictions.ownBeforeTOS`, so they only open for the user's own records, also when a role grants `all`; a record that does not exist gets the same answer as someone else's. `restrictions.acceptedTOS: false` skips the check for everyone. `acceptTos` returns `204` without a new token, so clients must call `/authentication/refresh-token` afterwards. The old token keeps `acceptedToS: NOT_ACCEPTED`.

**Maintenance.** Maintenance mode is read from the database on every request (`ServerSettingsStore.getSettingFromDatabase`). Authenticated routes return `503` unless the token has `overrideMaintenance`. Routes mounted before `TokenMiddleware` have no token, so they ignore `overrideMaintenance`: in maintenance only `POST /authentication/local` and `POST /authentication/gewis/ldap` still answer there. A login in maintenance succeeds, but a token without `overrideMaintenance` cannot be used.

**Inactive is not deleted.** `active: false` users (for example alumni) can sign in and see their own account, but they cannot buy, and the only payment they can start is one for their exact debt. An account is also inactive while its payout request waits. Then no payment can start at all, and nothing makes the account active before the request is handled. Deleted users cannot sign in, until an administrator reopens the account with `POST /users/:id/reopen`. See "Deletion and audit trail" in [Core Concepts](/general/1-core-concepts).

**QR sign-in at a till.** Only a point of sale starts a session (`POST /authentication/qr/generate` with a `POINT_OF_SALE` token); the session records that point of sale. A user confirms it in the wallet with `POST /authentication/qr/:sessionId/confirm`. The confirm claims the session with one conditional update and signs a lesser token scoped to that point of sale, like PIN, NFC and EAN login. Only a WebSocket client authenticated as that point of sale can subscribe to the session and receive the token. The point of sale can also collect the token with `POST /authentication/qr/:sessionId/claim`, which answers `202` until the session is confirmed. It may repeat the claim until a minute after the confirmation, so a lost connection does not lose the sign-in. A cancelled session never gives a token through a claim, also when it was confirmed first. Unpairing or deleting the point of sale cancels its sessions that are pending or can still be claimed.

**WebSocket rooms.** A socket joins the public `system` room or a registered room with `subscribe`. A point-of-sale socket joins its QR session room with `subscribe-qr-session`. Both events answer through the Socket.IO acknowledgement. Success is `{ ok: true, room }`. A refusal is `{ ok: false, room, code, message }`. The `room` is the requested room name, `qr-session-<sessionId>` for a QR session, or `null` for a non-string argument. The codes are `INVALID_ROOM`, `ROOM_NOT_FOUND`, `UNAUTHENTICATED`, `FORBIDDEN` and `INTERNAL_ERROR`. A missing QR session, a non-pending one and one of another till all answer `ROOM_NOT_FOUND`. A token refused at connect, expired, revoked or belonging to a user that is no longer allowed answers `UNAUTHENTICATED`. Roles, organs and tokens are checked again on every event. A socket that fails the login check or room policy is removed and receives `room:removed` with `{ room, code }`. The code is `UNAUTHENTICATED` or `FORBIDDEN`. A policy error leaves the socket in place and sends no event. A client that leaves with `unsubscribe` receives no `room:removed`.

**Till pairing.** A till without a token starts a session with `POST /authentication/till-pairing/sessions`. It receives the session ID, a device secret and a six-character code. The signed-in user approves it with `POST /authentication/till-pairing/confirm`. That checks `authenticate` on `User` for the `pointOfSale` attribute, with the relation of the point of sale's owner read from the database. Approval extends the session by ten minutes and writes a `point_of_sale.pair` audit entry. The till claims its `POINT_OF_SALE` token with `POST /authentication/till-pairing/sessions/:sessionId/claim` and its device secret. The operator's token never reaches the till. Five wrong codes close the session. Unpairing or deleting a point of sale closes its approved sessions.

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
