# SudoSOS Backend Issues Ledger (Perfect-World Backlog)

Checked-in mirror of the `App: backend` Draft cards on [SudoSOS v2](https://github.com/orgs/GEWIS/projects/14).

## Policy: Fix the Backend, Never Degrade the Frontend

When Stage A (or Stage B) uncovers a backend bug, wrong Swagger type, or missing server-side rule:

1. **Log it here and add a `backend` Draft card on Project #14.** Never silently mask a broken backend contract with type casts, client-only hacks, or compatibility shims in `apps/` or `packages/`.
2. **Tier 1 (Backend Blocker):** Fix on `develop` first (open a PR targeting `develop`, merge `develop -> next`, regenerate `@sudosos/api` with `pnpm generate:api`), then build the dependent frontend slice cleanly against the fixed contract.
3. **Tier 2 (Backend Hardening):** Track as a `Backend Hardening` card and burn down in focused `develop` PRs (coordinating any breaking contract changes with legacy `frontend/` before cutover).

## Tier 1: Backend Blockers (Fix on `develop` Before Masking in UI)

| ID | Summary | Affected Slices | Evidence (`file:line`) | Why Fix Beats Frontend Workaround | Status |
|---|---|---|---|---|---|
| `BE-01` | Wrong Swagger `@return` types on `GET /v1/stripe/public` (`string` instead of `StripePublicKeyResponse`) and `GET /v1/users/:id/deposits` (`Array.<RoleResponse>` instead of `Array.<StripeDepositResponse>`) | `wallet/public-pay`, `wallet/balance-and-topup` | `backend/src/controller/stripe-webhook-controller.ts:78`, `backend/src/controller/user-controller.ts:1702` | Prevents unsafe type casts in `@sudosos/api` and keeps `@hey-api/openapi-ts` generated types accurate. | In Review (PR #263 on `develop`) |
| `BE-02` | `PayoutRequestController` omits `await` on `this.roleManager.can(...)` (Promise is always truthy); blocks admins from cancelling another user's request (`DENIED` required) | `wallet/activity`, `backoffice/member-payouts` | `backend/src/controller/payout-request-controller.ts:266` | Security and RBAC enforcement cannot be masked in UI. | Backlog |
| `BE-03` | `UserService.parseGetUsersFilters` ignores `ofAge` and `deleted` query params unless `active` is also sent | `backoffice/users` | `backend/src/service/user-service.ts:99-104` | Avoids injecting dummy `active` filters or doing broken client-side filtering in backoffice tables. | Backlog |
| `BE-04` | `TransactionController` registers validation route as `/:validate` instead of `/validate` | `pos/checkout` | `backend/src/controller/transaction-controller.ts:137` | Prevents POS checkout from targeting a broken path-parameter route. | Backlog |
| `BE-05` | `PATCH /v1/users/:id` calls `User.update` directly, bypassing `UserService.updateUser`'s `Wrapped` deletion when `extensiveDataProcessing` becomes `false` | `wallet/account` | `backend/src/controller/user-controller.ts:943-951` | GDPR consent withdrawal must delete Wrapped data server-side. | Backlog |
| `BE-06` | `PUT /v1/authentication/local` lacks password-strength validation; auth endpoints lack rate limiting; each reset request overwrites the single token (`SECURITY_AUDIT H3`, spec `B5`) | `wallet/session`, `wallet/account` | `backend/src/controller/authentication-controller.ts:345-373`, `:383-407`; `backend/src/entity/authenticator/authentication-method.ts:37-38` | Removes client-only password strength enforcement (`D3`) and closes reset flooding / brute-force exposure. | Backlog |

## Tier 2: Backend Hardening (Burn Down on `develop`)

| ID | Summary | Affected Slices | Evidence (`file:line`) | Why Fix Beats Frontend Workaround | Status |
|---|---|---|---|---|---|
| `BE-07` | `UserService.acceptToS` is not atomic across acceptance row, `user.save`, and Wrapped delete (spec `B7`) | `wallet/session` | `backend/src/service/user-service.ts:479-491` | Prevents partial-failure retries turning into `ALREADY_ACCEPTED` and dropping consent withdrawal. | Backlog |
| `BE-08` | ToS `currentVersion` is cached in-process while `/terms-of-service/latest` reads from disk (spec `B3`) | `wallet/session` | `backend/src/service/terms-of-service-service.ts:48-63`, `:218-225` | Prevents `400 NOT_CURRENT` mismatches when adding a new ToS file without restarting. | Backlog |
| `BE-09` | Email lookups disagree on user-type filters across login vs password reset and emails are not unique (spec `B9`) | `wallet/session`, `backoffice/users` | `backend/src/controller/authentication-controller.ts:292-294`, `:388-390`; `backend/src/service/authentication-service.ts:192-194` | Prevents password reset succeeding while login continues returning `Invalid credentials.`. | Backlog |
| `BE-10` | `ofAge` alcohol checks, `PointOfSale.useAuthentication`, and `cashierRoles` are enforced only on the frontend | `pos/checkout`, `pos/operator-unlock` | `backend/src/service/transaction-service.ts:362-500` | Stops POS UI from being the sole enforcement layer for age and till authorization. | Backlog |
| `BE-11` | `acceptTos`, QR, and auth middleware return bare JSON strings or plain text instead of structured error codes | `wallet/session`, `pos/till-pairing` | `backend/src/controller/user-controller.ts:1060-1066`, `backend/src/controller/authentication-secure-controller.ts`, `backend/src/middleware/token-middleware.ts` | Replaces brittle string matching (`Invalid token supplied.`) and `GET /users/:id/tos` disambiguation workarounds (`D2`). | Backlog |
| `BE-12` | Sliding `Set-Authorization` refresh re-signs the old JWT payload verbatim instead of re-deriving claims from DB (`SECURITY_AUDIT M8`) | `wallet/session`, `backoffice/shell` | `backend/src/authentication/token-handler.ts:109-117`, `backend/src/middleware/token-middleware.ts:133-141` | Closes the stale-claim window (`acceptedToS`, `active`, `roles`, `overrideMaintenance`) for long-lived active tabs. | Backlog |

## Fixed on `develop` and Synced to `next`

| ID | Summary | Shipped In |
|---|---|---|
| `B1`, `B2`, `B6`, `B11` | QR sessions moved behind `TokenMiddleware`, bound to a `PointOfSale` (`pointOfSaleId`), atomic conditional-UPDATE confirm, authenticated POS WebSocket room, lesser `posId` token | PR #260 (merged to `develop` + `next`) |
| `B4`, `B12` | GEWISWeb SSO verifies `gewisweb.nonce === body.nonce`, reads `sub` instead of deprecated `lidnr`, guards missing `middle_name` | PR #260 (merged to `develop` + `next`; legacy dashboard nonce fix in PR #262) |
