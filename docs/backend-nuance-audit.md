# SudoSOS Backend Route & Nuance Audit

Evidence-backed audit of every unauthenticated, pre-ToS, maintenance-bypass, lesser/POS-token, and hidden domain rule in `backend/src/`. Read this alongside `backend/docs/content/general/` when authoring Stage A slice specs so OpenAPI omissions never leak into `apps/{wallet,pos,backoffice}`.

## 1. Middleware Pipeline & Global Traps

- **Mount order (`backend/src/index.ts:229-334`):**
  - Pre-auth raw Express (bypass auth AND maintenance): `/api-docs`, `/api-docs.json`, and dev-only `/static/*`.
  - Pre-auth `BaseController` mounts (bypass `TokenMiddleware`, still run `RestrictionMiddleware` maintenance check):
    - `RootController` (`/v1`): `/ping`, `/ready`, `/public/banners`, `/terms-of-service/latest`.
    - `StripeWebhookController` (`/v1/stripe`, only if `config.stripe.enabled`): `GET /public`, `POST /webhook`.
    - `PaymentRequestPublicController` (`/v1/public/payment-requests`, only if `config.stripe.enabled`): `GET /:id`, `POST /:id/start`.
    - `AuthenticationController` (`/v1/authentication`): `GET /providers`, `GET /public`, `POST /mock`, `POST /LDAP`, `POST /key`, `POST /local`, `PUT /local`, `POST /local/reset`.
    - `GewisAuthenticationController` (`/v1/authentication`): `GET /gewisweb`, `POST /gewisweb`, `POST /GEWIS/LDAP`.
    - `TillPairingController` (`/v1/authentication/till-pairing/sessions`): `POST /`, `POST /:sessionId/claim`.
  - **`TokenMiddleware` (`backend/src/middleware/token-middleware.ts:95-138`):** rejects missing/invalid JWT and `user.deleted === true`, allows `active: false`. Sliding refresh (`Set-Authorization`) re-derives user, roles, organs and `overrideMaintenance` from the database through `resolveRefreshPayload` (`backend/src/index.ts:189-211`) and re-reads ToS status through `AuthenticationService.makeJsonWebToken` (`backend/src/service/authentication-service.ts:219-229`).
- **RBAC is enforced in every environment (`backend/src/rbac/role-manager.ts:76-128`):** the former `NODE_ENV=development` bypass was removed in `c6b29650`; missing permissions and POS `email` redaction fail the same way locally and in production. Proof still runs under `NODE_ENV=test` against production-like roles.

## 2. Unauthenticated & Pre-Auth Route Matrix

| Route | Auth / Maintenance | Intended actor & UI trap |
|---|---|---|
| `GET /v1/ping` | None; **maintenance allowed** | Only unauthenticated way to detect `{ maintenanceMode }` before login. |
| `GET /v1/ready` | None; **maintenance allowed** | DB + Redis readiness probe. |
| `GET /v1/public/banners` | None; 503 in maintenance | Used by `apps/pos` (`Point of Sale` role has NO `Banner` permission). Returns ALL banners unfiltered (`root-controller.ts:104`); client must filter `active` and dates. |
| `GET /v1/terms-of-service/latest` | None; **maintenance allowed** | Must be used on `/tos` pre-ToS screen; authenticated `GET /v1/terms-of-service` rejects `NOT_ACCEPTED` users with 403. Allowed during maintenance since PR #369 (`BE-tos-maintenance-lockout`). |
| `GET /v1/stripe/public` | None (Stripe only); **maintenance allowed** | Unauthenticated so `/pay/:id` can load Stripe.js without login. Returns `StripePublicKeyResponse` (`{ publicKey, returnUrl, minTopupAmount, maxBalanceAmount }`; fixed in PR #263 and PR #371). Allowed during maintenance since PR #368 (`BE-stripe-public-maintenance`). |
| `GET /v1/public/payment-requests/:id` & `POST .../start` | None (Stripe only); 503 in maintenance | Share-link checkout for accounts that do not log in (alumni `active: false` #139, `INVOICE` #197, external payers). Must live outside `wallet` login/ToS guards. Returns trimmed `PublicPaymentRequestResponse`. |
| `GET /v1/authentication/providers` | None; **maintenance allowed** | Reports `{ ldap }` so login forms know whether LDAP sign-in is enabled (PR #372, `BE-ldap-availability`). |
| `POST /v1/authentication/local` & `POST /v1/authentication/GEWIS/LDAP` | None; **maintenance allowed** | Lets admins log in to turn off maintenance. Non-admin local users ALSO succeed here during maintenance, then get 503 everywhere else; UI must check `ping.maintenanceMode` + `overrideMaintenance`. Allows `active: false` (`LOCAL_ADMIN` requires `active: true` since PR #369). |
| `POST /v1/authentication/local/reset` & `PUT /v1/authentication/local` | None; 503 in maintenance | Reset-request filters `type: LOCAL_USER` (`authentication-controller.ts:378`), silently returning 204 for `LOCAL_ADMIN`, whereas `PUT` accepts both `LOCAL_USER` and `LOCAL_ADMIN`. |
| `GET /v1/authentication/gewisweb` & `POST /v1/authentication/gewisweb` | None; 503 in maintenance | `POST` re-activates `active: false` members (unless a payout request is open, PR #769) and converts `LOCAL_USER -> MEMBER` (deleting `LocalAuthenticator`, `gewis/gewis.ts:90-110`). |
| `POST /v1/authentication/till-pairing/sessions` & `POST .../claim` | None (device secret); 503 in maintenance | Unpaired kiosk till pairing flow (PR #708, `BE-till-pairing-session`). Confirmation (`POST /v1/authentication/till-pairing/confirm`) is authenticated and requires organ/all till auth grants. |
| `POST /v1/authentication/qr/generate`, `GET .../status`, `POST .../cancel`, `POST .../claim` | **JWT required since #260**; 503 in maintenance | `generate` needs a `POINT_OF_SALE` token (`403 NOT_POINT_OF_SALE`), so it signs a member in at a paired till and cannot pair a till. The member's token arrives over WebSocket `qr-confirmed` or via `POST .../claim` fallback within a minute after confirmation (PR #714, `BE-qr-token-claim`). |
| `POST /v1/authentication/key` | None; 503 in maintenance | API integrations and headless POS (`allowPos: true`). |
| `POST /v1/authentication/mock` | None (dev/test only) | `UserService.getOptions` excludes `POINT_OF_SALE`, so mock login cannot mint a POS till token. |

## 3. Critical Authenticated Nuance Traps

### Pre-ToS lockout (`acceptedTOS: false` and `ownBeforeTOS`)
`RestrictionMiddleware` rejects `acceptedToS === 'NOT_ACCEPTED'` with 403 on EVERY authenticated route except:
1. `POST /v1/users/accept-tos` (`user-controller.ts:182`) -> returns 204 with **no new JWT**; UI **must** immediately call `GET /v1/authentication/refresh-token` and replace stored JWT.
2. `GET /v1/users/:id/tos` (`user-controller.ts:325`) -> requires `User: get: ['*']`, so `Point of Sale` role gets 403 in prod.
3. `GET /v1/authentication/refresh-token` (`authentication-secure-controller.ts:85`).
4. `GET /v1/balances` (`balance-controller.ts:64`, own balance, so members on `/tos` can inspect their balance before choosing a payout).
5. `PUT /v1/server-settings/maintenance-mode` (`server-settings-controller.ts:74`, `availableDuringMaintenance: true`, so an override admin with stale ToS is never locked out of ending maintenance, PR #369).
6. Own payout request routes via `ownBeforeTOS` (PR #777, `BE-payout-request-decline-tos`): `POST /v1/payout-requests`, `GET /v1/payout-requests/:id`, `POST /v1/payout-requests/:id/cancel`, and `GET /v1/users/:id/payout-requests` (only when the computed relation is `own`).

Pre-ToS UI shells (`wallet` `/tos`) MUST NOT fire `/users/:id`, `/terms-of-service`, or `/server-settings/wrapped-enabled` until ToS is accepted and refreshed.

### `active: false` (inactive/alumni) users
Allowed to log in (`local`, `LDAP`, `GEWIS/LDAP`, `key`, `pin`, `nfc`, `ean`), read balance and history, request/cancel a payout, and pay off their **exact debt** via Stripe top-up (`POST /v1/stripe/deposit`) or a `PaymentRequest` link (PR #764, `BE-inactive-topup`). Free top-ups (adding credit or paying another amount) and starting any payment while a payout request waits return `409 USER_INACTIVE`. Also blocked from creating transactions (`TransactionService`), terminal payments, and Wrapped. `apps/wallet` must NEVER lock out `active: false` users from balance, exact-debt payoff, payout requests, or activity history.

### POS token & lesser-token boundaries
- `POST /v1/authentication/{pin,nfc,ean,member/pin}` require a `POINT_OF_SALE` JWT (`lesser: false`) matching `body.posId` and return a **lesser customer JWT** (`posId` set). Keep `pos_jwt_token` and customer `jwt_token` strictly separate in `apps/pos`.
- All 4 endpoints WILL issue a lesser JWT for an `active: false` or `NOT_ACCEPTED`-ToS customer, who will then fail checkout (403/400). `apps/pos` must inspect `authResponse.acceptedToS` and `authResponse.user.active` immediately on unlock.
- `POST /v1/authentication/qr/:sessionId/confirm` and `PATCH /v1/transactions/:id` require a full JWT (`lesser: false`).

### Misleading route names & RBAC surprises
- `GET /v1/containers/public` (`container-controller.ts:102-107`) is **NOT** unauthenticated; requires JWT + RBAC.
- `GET /v1/rbac/roles` and `GET /v1/rbac/roles/:id` allow any authenticated ToS-accepted user (`policy: () => true`); never treat 200 as admin status.
- `Point of Sale` role lacks `User.get.['email']`; handlers strip `email` in prod (`canSeeEmail`) while dev leaks it. Never rely on `user.email` in `apps/pos`.
- `Seller` role is injected dynamically for organ members (`role-manager.ts:146-153`), and `organ` product/container writes additionally require `owner.productSelfService === true`.
- `Super admin` (`LOCAL_ADMIN`) lacks `StripeDeposit.create` (`default-roles.ts:207-268`), so `POST /v1/stripe/deposit` rejects `LOCAL_ADMIN` and `INVOICE` in prod.

### Rules enforced ONLY on the frontend (NOT enforced by backend)
- **`ofAge` vs `alcoholPercentage` (intentional, not a backend defect):** `TransactionService.verifyTransaction` (`transaction-service.ts`) intentionally never rejects alcohol products based on buyer `ofAge`. Under-18 accounts must remain able to buy alcoholic products at the API level; buyer `ofAge` alcohol checks remain frontend-only (`BE-10`). (`PointOfSale.useAuthentication` and `cashierRoles` are enforced server-side since PR #405.)

### Domain quirks to keep in mind (do not mask in frontend)
- `PayoutRequestController`: only the requester can cancel (`POST /v1/payout-requests/:id/cancel`); admins deny someone else's request via `POST /v1/payout-requests/:id/deny`.
- All open backend defects and hardening items are tracked in [specs/BACKEND_ISSUES.md](../specs/BACKEND_ISSUES.md).

## 4. Production role & permission shape

Derived from a `role` ⋈ `permission` dump of the live database (2026-12-18). Schema lives in `backend/src/migrations/1743601882766-initial-database.ts` (tables `role`, `permission`); to re-derive:

```sql
SELECT r.id, r.name, r.systemDefault, p.action, p.relation, p.entity, p.attributes
FROM role r
LEFT JOIN permission p ON p.roleId = r.id
ORDER BY r.name, p.entity, p.action, p.relation;
```

- **The permission tuple is `(roleId, action, relation, entity)` with `attributes` as a JSON-string array** (`backend/src/entity/rbac/permission.ts`). `attributes` is a **field allowlist**: a row with an explicit list authorizes exactly those fields, `["*"]` authorizes all, and a request for a field outside the list fails even when the tuple matches. The client mirrors this one-field-at-a-time (`packages/api/src/rbac.ts`).
- **`Point of Sale` `get all User` is field-restricted** to 12 non-email fields (`id`, `memberId`, name fields, `active`, `deleted`, `type`, `tosRequired`, `extensiveDataProcessing`, `ofAge`, `canGoIntoDebt`) — this row is the source of the `canSeeEmail` redaction above, not a handler constant. `Seller` by contrast holds `get all User ["*"]`, so committee members see everything while tills see a projection.
- **Actions go beyond CRUD.** Production rows use `acceptToS`, `authenticate`, `notify` (`Fine`, `InactiveAdministrativeCost`), `override` (`Maintenance`, `Wrapped`), `approve`, and `cancel`. `User.authenticate [pointOfSale]` (`own` and `organ`) is what authorizes till operator unlock (pin/nfc/ean). The `RbacAction` union in `packages/api/src/rbac.ts` includes these non-CRUD verbs so calls like `can(..., 'override', ...)` typecheck; stored `*` values are still never treated as wildcards.
- **`Role` and `Roles` are two different resource names** in production rows (`Role` guards creating, updating and deleting a role under `/rbac/roles`; `Roles` guards a user's assigned roles under `/users/:id/roles`; listing and reading roles under `/rbac/roles` needs no permission); likewise `ServerSettings`, `UserNotificationPreference`, `VatGroup`, `Wrapped`. Use the controller's resource string, never the entity class name.
- **GEWIS-managed roles exist only in the database.** `default-roles.ts` seeds the eight `systemDefault = 1` roles (`User`, `Local User`, `Buyer`, `AuthorizedBuyer`, `Invoice`, `Point of Sale`, `Seller`, `Super admin`); the `SudoSOS - Admin`, `SudoSOS - Audit`, `SudoSOS - BAC`, `SudoSOS - BAC PM`, `SudoSOS - Board`, `SudoSOS - BACFeut`, and `SudoSOS - Narrowcasting` roles (`systemDefault = 0`) are admin-created DB rows. Reading `default-roles.ts` alone understates production grants.
- **Roles with zero permission rows are legal** (`SudoSOS - BAC`, `SudoSOS - BACFeut`): `GET /v1/rbac/roles/:id` returns an empty permission list, and a role name carries no implicit rights. Never derive UI affordances from role names — evaluate `can()` on flattened permission rows (`packages/api/src/session-state.ts`).
- **The base `User` role updates one field group only:** `update own User ["settings"]`. Field-scoped update grants are the norm; a profile edit must target the endpoint whose attribute the role actually holds.
