# SudoSOS Security Audit

**Date:** 2026-10-22
**Method:** Six parallel read-only security-review slices (authentication, RBAC/IDOR, injection, money logic, infra/dependencies, frontend) plus independent manual verification of the core auth, token, invoice, and WebSocket code paths. Every finding was either verified line-by-line or is sourced to an audit slice with file/line evidence. Confidence is high for all findings unless noted.

**Scope swept clean** (evidence-backed):

- RBAC mutation routes: role/permission CRUD is Super-admin-only; default roles cannot be modified.
- Stripe webhook HMAC signature verification present and correct.
- LDAP filters escaped via `ldap-escape`.
- Reset tokens: 256-bit, bcrypt-hashed, 1h expiry, single-use.
- All raw SQL parameterized (`convertToPositional`) or whitelisted (order columns).
- Disk file storage traversal-safe (`path.basename` bounding).
- JWT algorithm pinning (`RS512` for SudoSOS, `HS512` for gewisweb); unset gewisweb secret fails closed.
- No SSRF, prototype-pollution, or ReDoS sinks.
- No end-user-input XSS in the frontend (the privileged-content ToS issue is listed separately).
- Dev/test-only controllers (`/v1/files`, `/v1/test`) gated by `isDevelopment`.
- No committed secrets or key material in git.

---

## 🔴 High

### H1 — QR login broadcasts the confirming user's full JWT over an unauthenticated WebSocket room (account takeover)

- **Location:** `backend/src/service/websocket-service.ts:507-510, 527-533`, `backend/src/controller/authentication-secure-controller.ts:233-265`
- **Detail:** `subscribe-qr-session` joins room `qr-session-{sessionId}` with **no authentication and no policy** — the only room type without one. The QR code displayed on the kiosk screen contains the sessionId in cleartext. When an authenticated user confirms the session, `emitQRConfirmed` broadcasts the complete `AuthenticationResponse` — including the freshly minted full-access JWT of the confirming user — to every subscriber of the room. Anyone who can observe the screen (photo/shoulder-surf) or otherwise learn the sessionId captures the victim's token the moment they confirm. Admin (LOCAL_ADMIN) tokens are equally exposed. The socket.io handshake never rejects unauthenticated connections (`io.use` calls `next()` on both success and failure paths), and there is no `cors`/allowed-origins pinning.
- **Fix:** Bind the QR session to its originating socket (e.g. server-side join of `client.id` to a private room, or a per-session subscriber secret returned only to the POST `/qr/generate` caller) and require it on subscribe; or have the kiosk poll an authenticated status endpoint instead of receiving the token via broadcast. Never emit bearer tokens into rooms keyed by screen-visible data. Additionally restrict socket.io CORS and treat failed handshakes as unauthorized for data rooms.

### H2 — "Lesser" kiosk tokens are accepted on nearly every endpoint (PIN grant ≈ full member identity)

- **Location:** `backend/src/middleware/restriction-middleware.ts:89-91`, `backend/src/service/authentication-service.ts` (`makeJsonWebToken`), `backend/src/rbac/default-roles.ts:125-131`
- **Detail:** Restriction middleware only rejects a token carrying `posId` when a route explicitly declares `lesser: false`. Across the whole backend only 6 route entries declare it (QR confirm, `/pin`, `/nfc`, `/ean`, `/member/pin`, `PATCH /transactions/:id`). Everything else — including `PUT /users/:id/authenticator/pin`, `PUT /users/:id/authenticator/local`, users/transfers/balances reads, payment requests — accepts lesser tokens, because the token embeds the member's **own roles** and passes RBAC as a full login. Consequence chain: an attacker with POS access who obtains a victim's 4-digit PIN gets a full member API identity and can **rewrite the victim's PIN** (Buyer role grants `Authenticator.update own ['pin','nfcCode']`), then re-authenticate at will — persistent account takeover. The code comment in `pin-authenticator.ts:31-33` states the lesser token exists precisely to prevent brute-force abuse; the enforcement does not exist beyond the 6 opt-in routes.
- **Fix:** Default-deny `posId` tokens (invert restriction middleware semantics: reject unless the route opts in), keeping an explicit allowlist for transaction creation/POS flows. Or stop minting member-role tokens at the POS and run the PIN flow server-side against a POS token scoped to one operation.

### H3 — No brute-force protection on any authentication endpoint; 4-digit PIN space is unguarded

- **Location:** `backend/src/controller/authentication-controller.ts:286-345, 179-219`, `backend/src/controller/authentication-secure-controller.ts:283-306`, `backend/src/controller/member-authentication-secure-controller.ts:92-133`, `backend/src/index.ts:220-345`
- **Detail:** Zero rate limiting, lockout, backoff, honeypot, or alerting exists anywhere. No limiter dependency is even present (`express-rate-limit`/`helmet` absent from `backend/package.json`; middleware tree contains only policy/token/validator/restriction middleware). Login endpoints are registered with `policy: async () => true` with no throttling. PINs are constrained to exactly 4 digits (`update-pin-request-spec.ts:37-40`), so 10⁴ online attempts through `/authentication/pin` or `/authentication/member/pin` (only requiring a POS-user JWT) cover the whole keyspace — sub-millisecond checks at H4's default cost.
- **Fix:** Add per-IP + per-account rate limiting with exponential backoff and hard lockout/alerting on all `/authentication/*` login/reset/PIN/NFC/EAN routes (`express-rate-limit` + failed-attempt counters persisted per account). Set `app.set('trust proxy', N)` since the app is behind ingress. Consider ≥6-digit PINs or device-bound tokens long-term.

### H4 — PINs bcrypt-hashed at cost 1 by default; existing stronger hashes actively downgraded on login

- **Location:** `backend/src/config.ts:261`, `backend/src/service/authentication-service.ts:110-113, 148-153, 326-329`
- **Detail:** `bcryptRoundsPin` defaults to 1 (comment: "lower for performance"), and `migratePinAuthenticatorIfNeeded` re-hashes at the lower configured cost whenever a stored hash has MORE rounds — a one-way downgrade on every successful PIN login. A 4-digit PIN at bcrypt cost 1 cracks offline in milliseconds after any DB leak (10⁴ space). Password default (12 rounds) is fine; the issue is PIN-specific.
- **Fix:** Set the default to ≥10, reject configurations below a floor in production, and make migration one-directional (upgrade when stored rounds < target, never downgrade).

### H5 — Credential changes require no proof of the current secret (token theft → permanent takeover)

- **Location:** `backend/src/controller/user-controller.ts:170-177, 547-568 (PIN)`, `209-216, 726-748 (password)`
- **Detail:** `PUT /users/:id/authenticator/pin` and `PUT /users/:id/authenticator/local` set the new PIN/password directly from the request body with no current-PIN/current-password or recent re-authentication requirement. Any stolen access token (XSS, referrer/log leak, kiosk leftover session, H1/H2 chain) yields permanent account takeover. This is also H2's persistence mechanism.
- **Fix:** Require the current secret (or a recent-password re-authentication/webauthn ceremony) before accepting a new authenticator value.

### H6 — POST /invoices mints arbitrary balance credits (amount decoupled from invoiced rows)

- **Location:** `backend/src/service/invoice-service.ts:214-230, 454-476`; validator `backend/src/controller/request/validators/invoice-request-spec.ts` (no amount rule); `backend/src/service/transfer-service.ts:181-196`
- **Detail:** `createTransfer(forId, transactions, amount)` builds the Transfer from the caller-supplied `amount` without recomputing the sum of the invoiced rows. The async validator validates `forId` existence, row ownership, and non-invoicing, but has **no rule for amount at all** (no sign check, no bound check, no row-sum cross-check). `forId` can be any user type. The transfer is a void→user credit (`fromId: 0`), so the amount lands as spendable balance. Only detection exists (`GET /invoices/drift`), not prevention. Privilege required: any role with `create all Invoice` (treasurer-class) — which makes the invariant break trivially exploitable by insider or admin-comromise, with no audit trail.
- **Fix:** Server-side recompute the transfer amount as the sum over the selected rows and reject mismatch; restrict `forId` to INVOICE-type users; validate positive amount.

### H7 — IDOR: GET /users/{id}/transactions/report returns reports for query-supplied users

- **Location:** `backend/src/controller/user-controller.ts:342-349 (policy), 1729-1764 (handler)`; sink `backend/src/service/transaction-service.ts:1195-1202`
- **Detail:** The route policy authorizes on the **path** id (any member passes with relation `own`), then the handler builds the report exclusively from **query** filters (`fromId`/`toId`/...) — the fetched path user is dead code. A normal MEMBER calls `/v1/users/<own id>/transactions/report?fromId=<victim>` and receives the victim's full transaction report (product counts, category/VAT totals, periods). The sibling routes (`/sales/report`, `/purchases/report`) already do this correctly by forcing `forId` from the path user.
- **Fix:** Force `filters.fromId`/`toId` to the path user (mirror `getUsersTransactionsQuery`), or remove this deprecated route entirely.

---

## 🟠 Medium

### M1 — PATCH /invoices/{id} silently rewrites the invoice Transfer amount (including negative)

- **Location:** `backend/src/service/invoice-service.ts:294-324`
- **Detail:** Docstring states "It is not possible to change the amount or details of the transfer itself", yet `if (amount) await this.manager.update(Transfer, ...)` writes the body amount straight onto the money movement — including negative values (turns the credit into a debit and drains the user's balance). `updateInvoiceRequestSpec` contains no `amount` validation. No audit trail entry.
- **Fix:** Remove `amount` from `UpdateInvoiceRequest`, or implement corrections as explicit reversing transfers with actor logging.

### M2 — Payout requests accept negative amounts (negative debit credits the requester)

- **Location:** `backend/src/controller/payout-request-controller.ts:200-215, 260-269`; `backend/src/service/payout-request-service.ts:161-170, 255-258`
- **Detail:** Sign of `amount` is never validated at creation or approval. Both balance gates (`balance.amount.amount < body.amount.amount`) trivially pass for negatives. On approval a Transfer is created with `fromId = requestedBy` and the negative amount; the balance SQL debits `from` by `amountInclVat`, so a negative amount **credits** the requester's balance.
- **Fix:** Validate `amount > 0` on create and again on approval (mirror `StripeService.validateStripeRequestMinimumAmount`).

### M3 — No separation of duties: payout-request approver may be the requester

- **Location:** `backend/src/controller/payout-request-controller.ts:225-243`; `backend/src/service/payout-request-service.ts:254-262`
- **Detail:** `/payoutrequests/{id}/status` gates non-CANCELLED states purely on RBAC (`update all PayoutRequest`) and never rejects `APPROVED` when `requestedBy === token user`. Self-approval immediately creates the debit transfer — the documented two-person control is not enforced in code.
- **Fix:** Reject self-approval (or require a distinct approving admin/role) for terminal states.

### M4 — Double-approval race on payout requests (no unique index on state)

- **Location:** `backend/src/service/payout-request-service.ts:187-195, 233-263`; `backend/src/controller/payout-request-controller.ts:258-290`; migration `1743601882766-initial-database.ts:1806-1828`
- **Detail:** `canUpdateStatus` is checked-then-acted outside the write path; `payout_request_status` has no unique index on `(payoutRequestId, state)` (unlike `stripe_payment_intent_status`, which does). Two concurrent approvals both pass, both insert status rows, and both create transfers debiting the requester.
- **Fix:** Wrap transition + side effect in one transaction with `SELECT ... FOR UPDATE` on the payout request; add a unique index on `(payoutRequestId, state)`.

### M5 — DELETE /invoices/{id} accepts PAID invoices → re-invoicing the same purchases (double credit)

- **Location:** `backend/src/service/invoice-service.ts:268-281, 337-347`; `backend/src/controller/invoice-controller.ts:368-389`
- **Detail:** `updateInvoice` refuses PAID invoices but `deleteInvoice` only refuses DELETED. Deleting a PAID invoice (a) creates an undo transfer debiting the member even though they already paid, and (b) unlinks the rows (`row.invoice = null`), making them re-invoiceable — a delete/recreate cycle credits the same purchases repeatedly.
- **Fix:** Refuse PAID (and SENT) deletes like the update path, or handle paid reversal via an explicit credit-note flow that keeps rows linked.

### M6 — Concurrent POST /invoices double-counts the same transactions (TOCTOU, no DB constraint)

- **Location:** `backend/src/service/invoice-service.ts:400-409, 454-476, 497-507`; `entity/transactions/sub-transaction-row.ts`; migration `1743601882766-initial-database.ts:927, 1138-1146`
- **Detail:** `checkIfInvoiced` is an in-memory snapshot check followed by unlinked UPDATEs; there is no unique index on `sub_transaction_row.invoiceId` (only an FK). Two concurrent requests with identical bodies both see `invoice === null`, both pass, and both create credit transfers for the same purchases.
- **Fix:** Re-check inside the transaction with locking reads (`SELECT ... FOR UPDATE`), and/or add a DB-enforced unique key preventing double row linking.

### M7 — Purchase insufficient-balance check is a race (parallel POSTs overdraft non-debt accounts)

- **Location:** `backend/src/controller/transaction-controller.ts:196-211`; `transaction-service.ts:165-186, 1012-1043`; `balance-service.ts:218-386`
- **Detail:** `verifyBalance` reads a derived SQL aggregate with no row lock, outside any transaction that wraps the subsequent save, so N parallel purchases each read the pre-purchase balance and all pass. Applies to any user with `canGoIntoDebt=false` holding Buyer (`create own`). No DB constraint/trigger prevents negative effective balances.
- **Fix:** Wrap verify+create in one transaction and lock the anchor rows, or make an atomic conditional insert that re-evaluates balance in the same statement.

### M8 — No token revocation; silent sliding refresh re-signs frozen claims; POS tokens live 14 days

- **Location:** `backend/src/middleware/token-middleware.ts:104-113`; `backend/src/authentication/token-handler.ts:96-117`; `backend/src/server-settings/setting-defaults.ts:32-33`
- **Detail:** No server-side session store, `jti` ledger, or blacklist exists; the signed `nonce` is never validated. The `Set-Authorization` sliding refresh re-signs the verified payload verbatim (roles, `acceptedToS`, `overrideMaintenance`, embedded user are frozen at first issuance, in contrast to the explicit refresh endpoint which re-derives). Password/PIN changes and role revocation invalidate nothing. POS tokens default to 14 days, refreshed indefinitely while used.
- **Fix:** Track issued-token identifiers (Redis/DB), revoke on logout/credential change/role revocation; make the silent refresh re-derive claims (or at minimum compare a credential-changed-at timestamp against `iat`); shorten POS expiry.

### M9 — Unbounded multipart uploads (memory-buffered DoS; no MIME allowlist)

- **Location:** `backend/src/index.ts:235`; `product-controller.ts:114-118, 284-298`; `banner-controller.ts:91-95, 207-219`
- **Detail:** `application.app.use(fileUpload())` passes no options; express-fileupload/bosboy imposes no fileSize limit by default and `file.data` buffers the entire body in RAM. Any user with product/banner upload rights (organ members) can exhaust pod memory with multi-GB multiparts. No content-type allowlist either (arbitrary file types accepted; download disposition `attachment` mitigates prod XSS, but SVG direct serving exists in dev static).
- **Fix:** `{ limits: { fileSize: <cap>, files: 1 } }`, reject on `file.truncated`, proxy-level body limit, content-type allowlist.

### M10 — POS kiosk provisioning key delivered to the URL and never scrubbed

- **Location:** `frontend/apps/point-of-sale/src/utils/beforeLoadUtil.ts:43-63`
- **Detail:** Kiosk auto-login reads `?apiKey=&userId=` from the URL and exchanges it for a JWT; no `history.replaceState`/`router.replace` anywhere in the flow. The durable API key remains in browser history, access logs, screenshots of setup instructions, and intermediate proxies.
- **Fix:** Deliver the key via POST body or a short-lived provisioning code; at minimum scrub the URL immediately after exchange.

### M11 — Borrel-mode disables inactivity logout; personal JWT persists on shared kiosks

- **Location:** `frontend/apps/point-of-sale/src/stores/activity.store.ts:80-86`; `PointOfSaleSwitchService.ts:27-33`; `settings.store.ts:13-16`
- **Detail:** The inactivity timer is explicitly disabled exactly when `useAuthentication` is false (borrelmode). After a customer PIN-logs into a shared terminal, their stored `jwt_token` persists indefinitely; the next visitor inherits the session.
- **Fix:** Keep a (short) inactivity logout in all POS modes; also shorten token TTL minted from POS contexts (see M8).

### M12 — HTML injection into server-generated transaction PDFs

- **Location:** `backend/src/html/transaction.html.ts:79, 93, 98` (rendered via `service/pdf/pdf-service.ts`, `transaction-pdf-service.ts:66-80`)
- **Detail:** The one template that omits `escapeHtml` (all sibling templates escape). `item.description` = product name (settable by organ members) and `fromUser`/`createdBy` names (user-updatable) are interpolated raw into the HTML served to the external Chromium pdf-compiler. Definite impact: arbitrary attacker HTML in financial documents (spoofing, external-resource fetching by the render engine); engine-side SSRF/file access depends on pdf-compiler sandboxing [INFERENCE].
- **Fix:** Wrap every interpolated value in `escapeHtml()` as the sibling templates do; consider escaping at the template-parameter boundary.

### M13 — Docker runtime images run as root; unpinned global npm install

- **Location:** `backend/Dockerfile:1-32` (no `USER`; `RUN npm install -g typeorm` line 22)
- **Detail:** Node process runs as root in the final stage (the chown init scripts exist solely because of this). A compromised backend shell owns a root container. The unpinned global `typeorm` makes the image content drift with registry state.
- **Fix:** Add `USER node`; pin the global (or drop it — runtime CLI is in node_modules).

### M14 — Production seed provisions usable admin credentials

- **Location:** `backend/test/seed/user-seeder.ts:163-190, 211-279`; `backend/test/seed/all.ts:96-104`; `backend/cli/seed.ts`; `backend/README.md:41`
- **Detail:** `pnpm seed` (the production-documented flow) creates `LOCAL_ADMIN` users (`userN@example.com`) and seeds LocalAuthenticator/PinAuthenticator rows hashed from `String(user.id)` at bcrypt-4 — i.e. predictable passwords. `init()` (dev richer seed) ships `admin@sudosos.nl`/`admin`/PIN `0000` with no environment guard inside the seeder itself; `seed:dev`/`init:dev` wrap it only at the CLI layer.
- **Fix:** Remove credential-bearing seeding from the production CLI path; guard credential seeders behind dev/test checks; add a maintenance check that no authenticator matches known fixture hashes.

---

## 🟡 Low

| # | Finding | Location |
|---|---------|----------|
| L1 | WS JWT accepted via `?token=` URL query (deprecated but honored) — leaks into access logs/history; no cutoff date | `websocket-service.ts:368-388` |
| L2 | NFC and EAN authenticator codes stored/looked up in plaintext (credential-equivalent; HMAC would keep lookup semantics) | `entity/authenticator/nfc-authenticator.ts`, `ean-authenticator.ts` |
| L3 | Email HTML injection: all mailer templates interpolate product/event/user names unescaped | `mailer/messages/*.ts`, `mailer/mail-body-generator.ts:104-129` |
| L4 | `Content-Disposition` filename built from unvalidated user input (stored self-DoS possible; CRLF blocked by Node; dev-only surface) | `files/response.ts:30-36`, `file-service.ts:110-121` |
| L5 | Latent SQL injection in `QueryFilter.applyFilter` (string arrays quote-wrapped into `andWhere`); unreachable today — sole caller coerces via `asNumber` | `helpers/query-filter.ts:63-92` |
| L6 | `Roles create own` self-assignment footgun: any custom role with this permission can self-grant ANY role incl. Super admin; safe under defaults | `user-controller.ts:257-268`; `user-service.ts:535-543` |
| L7 | RBAC role catalog + full permission matrices readable by any authenticated user | `rbac-controller.ts:66-81` |
| L8 | Swagger UI + raw `/api-docs.json` served unauthenticated in production | `start/swagger.ts:148-155` |
| L9 | Express hardening gaps: no helmet/security headers, `X-Powered-By` enabled, no `trust proxy`, no global error handler, dev-only surfaces keyed only on NODE_ENV | `index.ts:232-240` |
| L10 | `backend/.dockerignore` misses `.env`, `config/` (JWT signing key), `data/` — dev secrets enter build-stage layers | `backend/.dockerignore`, `Dockerfile:13-15` |
| L11 | Redis unauthenticated and plaintext by design (no config options exist); reset-token emails transiently persisted in it; dev compose publishes Redis/MariaDB with literal credentials | `config.ts:285-288`, `helpers/redis-connection.ts:45-48`, `docker-compose.dev.yml` |
| L12 | Local-login timing oracle on nonexistent emails; member-PIN endpoint discloses registration status (reset flow itself is enumeration-safe) | `authentication-controller.ts:286-330`; `member-authentication-secure-controller.ts:112-126` |
| L13 | Admin-only invariant gaps: `PATCH /transactions` skips balance/credit-limit checks entirely; `POST /transfers` accepts negative amounts, `from==to`, and attacker-chosen `createdAt` (backdates historical balances used by fines); `PATCH /seller-payouts` overwrites the transfer amount with no reconciliation | `transaction-controller.ts:270-306`; `transfer-service.ts:181-196, 336-346`; `seller-payout-service.ts:147-164` |
| L14 | Dashboard vendors pdf.js **3.6.4** via `vue3-pdf-app@1.0.3` (version string verified in the bundle) — CVE-2024-4367 class (JS execution when rendering crafted PDFs; fix ≥ 4.2.67) | `frontend/apps/dashboard/node_modules/vue3-pdf-app/dist/`, `package.json:54` |
| L15 | ToS markdown rendered via `marked()` → `v-html` with no sanitizer (admin-authored content can persist HTML for all users) | `AuthTermsOfServiceView.vue:16, 58`; `FooterTermsOfServiceModal.vue:9, 27` |
| L16 | SSO/reset tokens consumed from URL query without scrubbing (history/log artifacts) | `AuthLoginView.vue:40-53`; `AuthResetView.vue:43-49` |

## ⚪ Info

- JWTs in localStorage (`jwt_token`/`pos_jwt_token`) — standard SPA tradeoff; signature is re-verified against the served public key on boot and rotated via `Set-Authorization` header (`TokenHelper.ts:20-39, 88-116`).
- CSRF not applicable to the API (pure bearer headers, no auth cookies; client baseURL fixed to same origin).
- Post-login redirect target `fromPath` taken verbatim from sessionStorage (same-origin write only; SPA-local push). Validate against `router.resolve` as hardening.
- Leftover debug `console.info` printing a full user object (PII) in the write-off form (`WriteOffCreateForm.vue:72-74`).
- `NfcSearchComponent` captures every keystroke on the kiosk and probes `findUserNfc` with prefix-stripped input; unbounded buffer; missing the `nfc` prefix gate its sibling has.
- Kiosk makes hourly outbound calls to third-party `infoscherm.gewis.nl` for alcohol-time gating — client-trusted policy on a money terminal; should be served by the SudoSOS backend.

---

## Recommended fix order

1. **QR flow (H1):** bind `qr-session` rooms to the originating socket or a per-session secret; never broadcast tokens into rooms keyed by screen-visible data. Drop the WS `?token=` path in the same release (L1).
2. **POS token containment (H2, H3, H4, H5):** default-deny `posId` tokens outside an allowlist; rate limit + lockout on all auth endpoints (+ `trust proxy`); floor `BCRYPT_ROUNDS_PIN` ≥ 10 and make migration upgrade-only; require the current secret for credential changes.
3. **Money invariants (H6, M1–M7):** server-side recompute of invoice amounts; reject negative/unbound amounts on invoices, payouts, transfers, seller-payouts; separate-approval guard; unique indexes + `FOR UPDATE` locks for the three races; refuse PAID invoice deletes.
4. **Sessions (M8):** revocation on credential change, re-derive claims on silent refresh, shorten POS token TTL.
5. **Hygiene batch (M9–M14, lows):** upload limits, helmet/error handler/`trust proxy`, `.dockerignore` entries, seeder guards, `USER node`, `escapeHtml` in PDF/email templates, remove the deprecated report route (fixes H7 too).

---

*Generated 2026-10-22 from a six-slice parallel security review with manual verification. Findings retain file/line references to the working tree at audit time; re-validate lines after any upstream merge.*
