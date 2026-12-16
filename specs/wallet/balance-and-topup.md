# Slice Spec: `wallet/balance-and-topup`

- **App:** `wallet` | **Domain:** Wallet | **Wave:** `1` | **Status:** `Approved` (local Stage A sign-off, 2026-12-14; ready for local Stage B trial only)
- **Baseline:** `next` (`dd50ca4f`) plus develop 9de4355d, #259, #277, #278, #279, regenerated API and UI through 535aaac0. Keep its authenticated `/` route (`apps/wallet/src/features/balance-and-topup/routes.tsx:5-13`).
- **Backend controllers:** `backend/src/controller/{balance,user,stripe,stripe-webhook}-controller.ts`. Backend citations below are relative to `backend/src/` unless noted.
- **Domain docs:** `backend/docs/content/general/1-core-concepts.md:29-73`, `2-key-workflows.md:70-88`, `4-external-integrations.md:41-53`. History: minimum #135 (`d095aee45`), cap #179 (`70fc29e86`), zero rejection #634 (`9237c5ba`), Swagger #263 (`1d9ccf57`).
- **Backend nuance audit checked:** `docs/backend-nuance-audit.md:9-18,26,43-58`. BE-01 supersedes the warning about the public key type. A fresh read-only Codex auditor ran `docs/nuance-auditor-prompt.md` across all six layers. Findings checked against this baseline and folded into sections 2 and 4-8.

> Quarantine: use backend contracts and history, never the legacy `frontend/`.

## 1. User Stories (Parity Checklist)

- [ ] A returning member can sign in with GEWIS Web on a phone without repeating consent, see EUR 10, add EUR 20 and see EUR 30 (`S1`).
- [ ] A local user can top up to the cap without paying twice on a double tap (`S2`).
- [ ] An inactive user can clear a small debt with a custom amount (`S3`).
- [ ] The user can correct invalid amounts without losing their input (`S4a`, `S4b`, `S4c`).
- [ ] The user can check one payment even if other credits arrive or it leaves the preview (`S5a`, `S5b`, `S5c`).
- [ ] The user can distinguish processing, failure and cancellation, and retry a status check safely (`S6a`, `S6b`, `S6c`, `S6d`, `S6e`).
- [ ] The user can read their own balance and recent activity without deposit access (`S7`, `S12a`, `S12b`, `S12c`).
- [ ] The user can return through login and terms without exposing account data (`S8a`, `S8b`, `S9`).
- [ ] The user can tell when maintenance or missing Stripe configuration prevents top-up (`S10a`, `S10b`, `S10c`, `S11`).

## 2. Auth Surface & Account-State Eligibility

| Dimension | Rule for this slice | Backend evidence (`file:line`) |
|---|---|---|
| Auth surface | Authenticated own wallet. Balance, activity, processing and deposit creation follow token verification. Public Stripe config and signed webhook precede it. Only the Stripe controllers depend on all four settings. | `index.ts:186-187,252-259,292-294,307-308`, `config.ts:198-203,304-311` |
| RBAC permissions | `get:own:Balance:*`, `get:own:Transfer:*` for processing, both `get:own:Transfer:*` and `get:own:Transaction:*` for activity (BE-activity-permissions). User routes test organ before own, then all. Use only the session ID. `create:all:StripeDeposit:*` is required even for self. `own` alone fails; recipient always comes from the JWT. | `controller/balance-controller.ts:59-63,98-101`, `controller/user-controller.ts:370-386,434-437`, `controller/stripe-controller.ts:57-64,84-100`, `rbac/role-manager.ts:74-81,98-121` |
| Allowed `UserType`s | Default `User` reads: `MEMBER`, `LOCAL_USER`, `LOCAL_ADMIN`, `ORGAN`, `VOUCHER`, `INVOICE`. Default `AuthorizedBuyer` adds top-up only for `MEMBER`, `LOCAL_USER`. `Super admin` adds all three reads, not creation. Seller adds organ reads. Wallet excludes `POINT_OF_SALE` and `INTEGRATION` by product choice. Only POS is excluded by balance SQL, despite its all Balance and own Transaction grants. Check hydrated permissions, not a role name or buyer flag. | `entity/user/user.ts:83-92`, `rbac/default-roles.ts:60-85,151-166,172-259,263-292`, `rbac/role-manager.ts:142-153`, `service/balance-service.ts:344` |
| `active: false` | Same grants. No activity check on these reads or deposit creation. A purchase restriction does not apply here. | `middleware/token-middleware.ts:119-131`, `service/balance-service.ts:344-354,386-388`, `controller/user-controller.ts:1678-1688,1710-1719`, `controller/stripe-controller.ts:79-106` |
| `acceptedToS: NOT_ACCEPTED` | Protected calls fail 403. Let session finish `/tos` and store the explicit `/authentication/refreshToken` response after acceptance. Sliding token rotation preserves stale claims; explicit refresh reloads them and preserves `posId`. `NOT_REQUIRED` may proceed. No slice queries while anonymous or pre-ToS, even public config. | `middleware/restriction-middleware.ts:94-99`, `service/terms-of-service-service.ts:76-83`, `controller/authentication-secure-controller.ts:87-93,139-165`, `authentication/token-handler.ts:109-117` |
| `deleted: true` | Existing token rejected with 403 even though balance lookup permits historical reads. Missing Bearer: 401. Clear private data on session loss. An ordinary policy 403 is not logout. | `middleware/token-middleware.ts:103-130`, `middleware/policy-middleware.ts:67`, `service/balance-service.ts:386-388` |
| Maintenance (`503`) | Session notice for ordinary users; signed-in override users can read with banner. Even override cannot get public config or bypass webhook maintenance. Disable checkout for everyone, including with cached config. | `middleware/restriction-middleware.ts:69-89`, `controller/stripe-webhook-controller.ts:56-69`, `index.ts:252-259` |
| Client-enforced-only rules | Full wallet session only. None of these policies sets `lesser: false`. Never accept a till/customer handoff. Prevent repeated submission, clear return secrets before session redirects, never treat a redirect as settlement. | `middleware/restriction-middleware.ts:89-94`, `controller/base-controller.ts:83-92`, `service/stripe-service.ts:223-235,287-299` |

## 3. Scope & Non-Goals

- **Home:** Use one column on phones and tablets. From `lg` (1024 px), put the balance and top-up card on the left and recent activity in a wider right column, so browser visits use the screen. Keep one column when activity is hidden. Greet the member by first name in `PageHeader`, with a plain welcome if the name is missing. Keep the topbar free of duplicate greetings.
The [mobile iDEAL sandbox recording](media/ideal-mobile-topup.gif) shows a €20 top-up from a €23 balance through bank authorization, verification and settlement.

- **Balance card:** Center the signed balance. Use the same neutral size, weight and color for the sign, euro symbol and digits. Show positive net fines (`fine - fineWaived`, treating absent values as zero) as one line below the balance. They are already included.
- **Amount:** Use one labeled euro input and one primary action, without presets or a separate custom mode. Default to the exact debt, otherwise EUR 20. Offer Clear debt when the edited amount differs. Preview the resulting balance for valid input. Explain errors beside the field. Never silently submit a stale debt amount. Use server-provided bounds when available, not hardcoded fixture values (section 6).
- **Activity:** Show the latest five entries in a second card with the shared ledger rows from `@sudosos/ledger`, so labels, timestamps and aligned amounts follow the [activity format](activity.md). An entry that cannot be read shows inline as an unreadable row. The whole-card alert is for a failed read only. A row opens its detail in a dialog over the home page. Closing it returns focus to the same row. Show a "See all activity" link to `/activity` when the session may open that page. Keep processing separate. Refresh automatically rather than showing a permanent Refresh button. Show progress, retry on request and the last confirmed time on failure. Never invent a zero on first-load failure.
- **Return:** Only a posted receipt proves success. When its matching credit is visible in activity, announce success to screen readers without a duplicate banner. Otherwise keep confirmation visible. While verifying a returned payment, keep the amount field and primary action in place and disabled. Use the receipt amount for the projection and show verification or processing on the button. When the receipt amount is known, keep the heading Your balance and show the projected total in a slightly softer color, with the confirmed balance on the smaller line. Fall back to the confirmed headline on an unavailable, expired, failed, or cancelled receipt. Use the same panel geometry for entry, verification, terminal outcomes and recovery. Show recovery guidance inline with the manual check in the primary action’s usual position. Offer manual checks after timeout and a deliberate separate top-up even if the processing list is stale or unavailable (N4). Prevent duplicate submission of the same checkout.

Exclude payment requests, links, public checkout, payouts, terminal payments, other accounts and session policy changes. `wallet/activity` owns history and pagination.

## 4. Acceptance Scenarios

One Playwright test per ID in `e2e/specs/wallet/balance-and-topup.spec.ts`. Reset the isolated Scenario DB per test. Use `NODE_ENV=test`, maintenance off, EUR precision 2, minimum 1000 and cap 15000 cents. Count changes after fixture setup. Use distinct timestamps only when testing the order of activity. Do not delay payments to avoid equal timestamps.

**Real backend, synthetic providers.** Double outbound Stripe SDK calls deterministically in the backend process and Stripe.js confirmation/return in the browser. Send signed synthetic events for the resulting intent through the real `/v1/stripe/webhook` controller with matching service metadata. Keep signature verification, auth, RBAC, wallet HTTP, services and DB real. No live calls. Wait for committed state, not a 204.

**Every case:** Compare the live balance (`inspect-user --id`, deleted-inclusive inspection for S9) with independent sales + incoming transfers - purchases - outgoing transfers before rebuilding the cache. Then run `BalanceService.updateBalances` and `verify-balances --user-id` to check persisted balances (`inspect-user` in `backend/cli/scenario/users.ts`, `verify-balances` in `backend/cli/scenario/harness.ts`). Assert visible updates without forced reloads.

### S1: Returning member tops up on a phone, EUR 10 + EUR 20 -> EUR 30

- **Prior visit (setup only):** POST a test-signed HS512 GEWIS Web token and matching nonce to `/v1/authentication/gewisweb` with a unique positive numeric `sub` as a string and synthetic email. Record the user ID and discard the session. This creates `MemberUser.memberId = Number(sub)`. Email or `--type MEMBER` alone does not create that link (`gewis/controller/gewis-authentication-controller.ts:131-173`, `gewis/gewis.ts:89-141`).
- **Starting state:** Run `arrange-user --email <same-email> --type MEMBER --balance 1000` without `--skip-tos`. It finds the existing user by email, accepts current terms and funds by transfer (`arrange-user` in `backend/cli/scenario/users.ts`). Verify same ID, active MEMBER, `ACCEPTED`, 1000 cents.
- **Mobile login:** In a signed-out browser context with a phone viewport (390 x 844), open `/login` and choose GEWIS. Intercept only the external GEWIS page for SSO. Echo the captured fresh nonce in a newly signed token with the same `sub` and email. Visit `/auth/gewisweb/callback#token=...` as in `e2e/specs/wallet/session.spec.ts:487-543`. Assert the real exchange returns the original user, `/` shows EUR 10, no `/tos`, consent prompt or `acceptTos` call. No local login or injected session.
- **Payment:** Select EUR 20, confirm once and return before any webhook. Show checking, then processing on the processing event, still EUR 10. Deliver success, then replay the same event. Show EUR 30 and one matching posted top-up in place.
- **Proof:** One deposit POST, one intent, one deposit to this member. No early credit. Verify `SUCCEEDED` and exactly one new linked void -> member transfer of 2000 cents with description equal to `stripeId`. The lookup, activity and DB identify the same transfer. Assert the live balance before any cache rebuild (BE-balance-cursor). Live and recomputed balances are 3000 cents.

### Local login and amounts

For S2 onward, use `arrange-user --email wallet@example.test --type LOCAL_USER --balance 0` and local sign-in with current terms accepted unless specified. Amounts below are cents unless labeled EUR. Each row is independent.

| ID | Setup and action | Visible result | Backend proof |
|---|---|---|---|
| S2 | Start at 14000. Double tap EUR 10 submit, confirm once, deliver processing then success. | One checkout, EUR 140 pending, EUR 150 posted. | One POST, intent and deposit, one linked 1000 credit. |
| S3 | `--inactive --balance -833`, current fines included, `inactiveNotificationSend` set. Enter Dutch `8,33` in the amount field. Confirm, deliver direct success. | Shortcut agrees. EUR -8.33 becomes zero. | One 833 credit. Still inactive, `currentFines` cleared, warning flag reset. Use local login: GEWIS Web can reactivate linked members. |
| S4a | At -833 try blank, zero, negative and three decimals. | Inline errors, input retained. | No POST. |
| S4b | At -833 submit EUR 8.32. | Too low, editable amount, refreshed balance. | 422, still -833, no intent or deposit. |
| S4c | At -833 submit EUR 158.34. | Too high, editable amount, refreshed balance. | 422, still -833, no intent or deposit. |

### Returns and recovery

Start with one own EUR 20 attempt at zero. No return or refresh starts a payment. S5 and S6 use the required own-deposit lookup in section 6.

| ID | Action | Visible result | Backend proof |
|---|---|---|---|
| S5a | Return with a success hint but no event. Advance the test clock to 60 seconds and check manually. | Unconfirmed, not failed or paid. Offer refresh and support guidance. | Automatic checks stop at 60 seconds. Manual refresh reads status only. No transfer, zero. |
| S5b | While processing add an unrelated 2000 credit, then deliver success. | EUR 20 with this payment pending, then EUR 40 confirmed. | Two credits, only one linked. |
| S5c | Settle before return. Add five later 100 credits, then return. | EUR 25 and confirmed EUR 20 even with only newer credits visible. | Neither list includes the deposit. Lookup returns its linked transfer. |
| S6a | Deliver PROCESSING -> FAILED, reopen the deposit return URL. | Show failure for this deposit, not pending. Never retry automatically. | Both states stored. Own lookup confirms failure. Zero credit. |
| S6b | Deliver PROCESSING -> CANCELLED, reopen the deposit return URL. | Show cancellation for this deposit, not pending. | Both states stored. Own lookup confirms cancellation. Zero credit. |
| S6c | After confirmed failure explicitly start a new EUR 20 payment and succeed. | Only the new payment posts. | Two distinct intents, one credit linked to the second. |
| S6d | Interrupt the processing list read while processing. Restore it and retry the read. | Keep zero visible and separate top-ups available. Show check unavailable, then pending. | Real retry returns one processing deposit, no new POST or credit. |
| S6e | Start the first deposit in another session and deliver PROCESSING. Explicitly start and settle a separate EUR 10 top-up here. | The first stays pending. The second posts once. Balance EUR 10. | Two intents, one new POST in this wallet. One credit for 1000, none for the first. |

### Access and activity

| ID | Setup and action | Visible result | Backend proof |
|---|---|---|---|
| S7 | `LOCAL_ADMIN` at 2500 opens home. Probe valid deposit separately. | EUR 25 and own activity, no top-up. Session remains valid. | No UI POST. Probe 403, no deposit. |
| S8a | Signed out, `--skip-tos --balance 123`. Return with synthetic Stripe parameters and unknown ID. Log in, accept and refresh. | Login -> terms -> EUR 1.23. Only lookup ID survives cleanup in `next`. No receipt. | No slice calls before explicit refresh. One acceptance, no financial writes. |
| S8b | A settles EUR 20, signs out. Follow A's return URL and sign in as B at zero. | Only B's zero balance. No flash of A's data or receipt. | Foreign and unknown IDs indistinguishable. A retains one credit, B none. |
| S9 | At zero without an intent, `delete-user --email wallet@example.test` after login. Refresh. | Signed out, private data cleared. | Invalid-token 403, no financial writes. Closure race separate (N3). |
| S10a | After config loads, turn maintenance on, revisit, then restore service. | Notice, no checkout even from cache, fresh data on recovery. | Ordinary protected reads during maintenance return 503. No deposit. |
| S10b | Signed-in override admin revisits during maintenance. Probe config, then restore service. | Banner and balance, no checkout. | Balance succeeds, public config 503 even with override. |
| S10c | Start EUR 20 before maintenance. During maintenance deliver signed success, then redeliver after recovery and replay. | No checkout during maintenance. After recovery, EUR 20 and one receipt. | Webhook returns 503 without a credit, then 204 on redelivery and replay. Exactly one linked transfer. |
| S11 | Start server without Stripe settings. Open home and retry. | Balance and preview work, top-up unavailable, still signed in. | Stripe routes absent, processing route mounted. No POST. Do not assume a missing-route status. |
| S12a | Open an empty wallet with unrelated activity on another account. | Zero and empty preview. | Empty own page, no writes. |
| S12b | Refresh after five incoming 100 transfers then a 125 purchase. | EUR 3.75, purchase first then four credits. On desktop, activity sits right of the balance; on a phone, below it. | Five of six own records. Only fixture writes. |
| S12c | At 2500 interrupt preview read, then retry. | EUR 25 stays visible. Activity recovers. | Own page returns setup credit. No new writes. |

## 5. Maintainer sign-off (2026-12-14)

| ID | Decision | Acceptance or follow-up | Maintainer call |
|---|---|---|---|
| N1 | Only full wallet sessions may create online top-ups. | Never use a POS customer token. Server enforcement is separate hardening (BE-deposit-token). | Approved |
| N2 | Keep 503 for Stripe webhooks during maintenance. | No queue. Redelivery after maintenance must credit once (S10c). | Approved |
| N3 | Resolve or cancel payable deposits before closing the account. | Reconcile late payments. Account closure enforcement stays separate (BE-deposit-closure). | Approved |
| N4 | Allow a separate top-up while another processes or the list is unavailable. | Guard the current submission only (S2, S6d, S6e). BE-deposit-processing is Tier 2. | Approved |
| N5 | Stop automatic checks for an unconfirmed payment after 60 seconds. | Offer manual status refresh and support guidance. No automatic retry or failure claim (S5a). | Approved |
| Receipt | Confirm the specific deposit even when it leaves recent activity. | Require a matching posted transfer to the signed-in user (S5b, S5c, S8b, BE-deposit-lookup). | Approved |

## 6. API & Data Contract

Use `packages/api/src/generated/@tanstack/react-query.gen.ts` through `packages/api/src/domains/{balance,stripe,activity}.ts`. Paths relative to `/v1`. Wait for hydrated `useSession()` permissions, including wildcard attributes. An `organ` grant alone does not satisfy own on the server (`rbac/role-manager.ts:98-107`; check parity with `packages/api/src/rbac.ts:10-15`). Isolate caches by session, cancel and clear on identity change.

| Operation | Contract and use |
|---|---|
| `getBalancesOptions()` | `GET /balances` returns `BalanceResponse.amount` in integer minor units. Use its currency and precision. Do not subtract `fine` again (`service/balance-service.ts:103-119`). |
| `getUsersFinancialMutationsOptions({path:{id},query:{take:5,skip:0}})` | `GET /users/{id}/financialmutations`. Newest first. Transfers use `from`/`to` and `amountInclVat`. Transaction `value` is the buyer total or the seller subtotal. No supported same-basket buyer/seller case identified. Treat mixed roles as unproven, not a top-up blocker (BE-activity-direction) (`service/user-service.ts:501-538`, `service/transfer-service.ts:148-166,254-285`). |
| `getUsersProcessingDepositsOptions({path:{id}})` | `GET /users/{id}/deposits` lists processing deposits only. This list can be stale (BE-deposit-processing). It never gates checkout or overrides an individual receipt. Absence proves nothing. |
| **`getStripeDepositReceiptOptions({path:{depositId}})`** | `GET /stripe/deposits/{depositId}` by deposit `id` from creation. Require authenticated own Transfer read and recipient equal to JWT user, even for broader grants. Return the same 404 for foreign and unknown IDs. Return ID, amount, authoritative status and nullable linked transfer ID, never secrets. Available locally from #279. POSTED is the only confirmed credit. |
| `getStripePublicKeyOptions()` | `GET /stripe/public` returns `{publicKey, returnUrl}`. Check configured wallet return destination before creating an intent. Fail closed if unavailable. No key or URL hardcoded (`controller/stripe-webhook-controller.ts:74-89`). |
| `depositMutation()` | `POST /stripe/deposit` body `{amount:{amount:1000,currency:'EUR',precision:2}}`. No recipient. 200 returns deposit `id`, timestamps, provider `stripeId` and `clientSecret` for Stripe.js confirmation. No credit yet (`controller/stripe-controller.ts:79-110`, `service/stripe-service.ts:253-280`). |

- **Amounts:** React Hook Form + Zod via `zodResolver`. Parse ungrouped locale decimals into positive safe integer units, no floating rounding or exponent notation. Given balance B and amount A, require `A > 0 && (A >= MIN_TOPUP || A == -B) && B + A <= MAX_BALANCE`. Only the server enforces these configured bounds, minimum first. The public response exposes neither limit. S4b and S4c must reach the server. Defaults 1000/15000 are test fixtures, not client constants (`config.ts:267-268,310-311`). On protected endpoints token verification precedes body validation, then policy, maintenance, ToS and any async validator. No `userMustExist`, `POSTokenVerifier` or Stripe-specific async validator here (`controller/base-controller.ts:83-92`, `middleware/async-validator-middleware.ts:67-72`). Reject unsupported currency/precision before transformer assertions (`entity/transformer/dinero-transformer.ts:71-74`).
- **Errors:** Model 400, permission 403, low/high 422 (`{code,error}`, AMOUNT_TOO_LOW or AMOUNT_TOO_HIGH), maintenance 503, provider/server 500 or interrupted POST. Use shared API/session handling. Do not retry mutations automatically. Offer a status check for an unknown result. Do not present a separate top-up as a retry of that payment. No casts or parsing English prose to patch broken contracts.
- **Return:** Add only the non-secret deposit ID to the configured wallet return URL before provider confirmation. Treat it as untrusted. Replace the URL before guards copy it into `next`, dropping client secret, intent and status hints (`apps/wallet/src/layouts/route-access.pure.ts:49-70`). Keep checkout state in memory. No secrets in history, storage, logs, keys or proof.
- **Receipt:** Require the server to verify a committed matching transfer to self for this deposit and amount. Neither a URL, balance change, description, preview nor SUCCEEDED without a link proves credit. Missing data or read errors mean unconfirmed. Show failure or cancellation only on explicit evidence.
- **Refresh:** Money `staleTime: 0`. Invalidate `getBalancesQueryKey()`, `getUsersProcessingDepositsQueryKey({path:{id}})`, the `getUsersFinancialMutationsQueryKey({path:{id}})` family and own-deposit lookup key (session + deposit ID) on creation, confirmation/return and settlement. Refetch on focus/manual check. Poll the individual lookup for at most 60 seconds after confirmation or return (N5). Stop earlier on a confirmed outcome, logout or maintenance. Focus and manual reads must not restart the timeout. No raw effects, timers, mutation replay or forced reload.
- **Settlement:** Only Stripe calls `POST /stripe/webhook`. Signature, service metadata and known intent matter; a 204 can mean ignored. Status history: CREATED (1), PROCESSING (2), SUCCEEDED (3), FAILED (4), CANCELLED (5). `depositStatus` has no guaranteed order. Even CREATED comes from a webhook, not the initial save (`service/stripe-service.ts:136-145,253-258`). Do not rely on database uniqueness for terminal events. A successful event must create and link one transfer. Deposit settlement commits before acknowledgement in #277. Clearing `currentFines` requires resulting balance >= 0. Transfers reset the inactive warning flag (`controller/stripe-webhook-controller.ts:101-151`, `entity/stripe/stripe-payment-intent-status.ts:34-48`, `service/stripe-webhook-service.ts:89-116,171-196`, `subscriber/transfer-subscriber.ts:39-59`, `service/transfer-service.ts:171-197`).
- **UI:** Reuse the UI branch's `@sudosos/ui` Money for locale formatting and tabular digits. Do not build another. Reuse Button, FormField, Input, Alert and Dialog. Associate the amount label and errors with the input, announce processing and restore focus after checkout. Follow `docs/design/DESIGN.md`.

## 7. Verification Checklist (Stage B Definition of Done)

For the local trial, upstream merges, board updates, PRs and backend-only changes are outside scope. Use the integrated baseline as-is.

- [x] Independent review complete and all six maintainer decisions recorded.
- [ ] Merge the spec on `next`. Backport confirmed limits, permissions, processing caveats and settlement effects to `backend/docs/content/general/2-key-workflows.md`.
- [ ] Resolve blockers on `develop`, sync to `next`, run `pnpm generate:api`. Verify generated contracts without casts.
- [ ] Add test-only fixtures for the provider doubles and signed events. `scripts/verify.mjs:147-150` supplies dummy keys only. Extend Scenario inspection for deposits, histories, linked transfers, independent sums, deleted users and cache refresh. Arrange purchases, fines, notification flags and grants through services. Assert the stored flag in S3, not email delivery. `NODE_ENV=test` skips transaction receipt and debt emails (`config.ts:179-180`, `subscriber/transaction-subscriber.ts:47`).
- [ ] Run every section 4 ID via ARIA drivers. Test real RBAC outside development (`rbac/role-manager.ts:81`): inactive MEMBER, INVOICE, own-only deposit denial, each activity grant alone and foreign lookup. Test separate buyer and seller accounts. Cover processing in another session and failed reads per N4.
- [ ] Backend settlement tests: reject invalid signatures, ignore foreign metadata, and credit once on duplicate or concurrent success. Cover success before the deposit link exists.
- [ ] Inject a transient transfer failure on success. Redeliver after recovery. Require exactly one linked credit, never a stranded SUCCEEDED row.
- [ ] Unit-test decimal conversion, exact debt and cap boundaries, changed settings, status reconciliation, return scrubbing, key invalidation and no mutation retries. Storybook interaction/a11y for Money and the checkout widget, EN/NL parity.
- [ ] `pnpm check`, `pnpm build:apps`, `pnpm verify wallet/balance-and-topup` and full `pnpm verify` pass. Review sanitized proof in `e2e/proof/`. Move the board card during authorized review.

## 8. Backend Defects Observed (Perfect-World Policy)

Historical findings. All four blockers are fixed on `develop` and synced to `next` (#277 settlement, #278 permissions, #279 contract and lookup). Tier 2 regressions belong to their backend follow-ups, not the wallet acceptance gate.

| ID | Dependency | Evidence | Action on `develop` |
|---|---|---|---|
| BE-balance-cursor | Hardening (Tier 2) | A credit inserted after a cached transfer at the same or an earlier timestamp is omitted by the strict date comparison (`service/balance-service.ts:231-236,292-313`). Reproduced in SQLite: live 1000, ledger 3000. | Separate Tier 2 regression, not a Stage B gate: cache 1000 at T, insert 2000 at T, T + 1s and T - 1s in separate cases. Expect 3000 before rebuilding. Cover debits and transactions too. |
| BE-activity-permissions | Preview blocker | Financial mutations combine two async permissions with `&&` without awaiting the first. Only Transaction decides access (`controller/user-controller.ts:370-376`, `rbac/role-manager.ts:74-81`). | Require both and test each grant separately. |
| BE-deposit-processing | Hardening (Tier 2) | Filtering the join to PROCESSING hides later FAILED or CANCELLED before the final check. Both `[2,4]` and `[2,5]` can return `[2]` (`service/stripe-service.ts:162-182`). | Select uncredited processing deposits against complete histories. Adding CANCELLED to the final filter alone cannot work. Test both transitions. |
| BE-deposit-contract | Blocker | Handler needs `amount` and emits two 422 errors, but Swagger makes it optional and omits 422. Service allows a null secret despite the required string (`controller/request/stripe-request.ts:30-34`, `controller/stripe-controller.ts:70-99`, `service/stripe-service.ts:217-220,253-258`, `controller/response/stripe-response.ts:43-49`). | Require the field, validate currency/precision before Stripe, guarantee a usable secret on success and publish typed low/high failures. |
| BE-deposit-settlement | Blocker | The controller acknowledges before commit and the service swallows errors after writing the success status (`controller/stripe-webhook-controller.ts:138-151`, `service/stripe-webhook-service.ts:104-115,194-196`). | Land #277 to commit status, transfer and link atomically. Return a retryable error on failure. Duplicate delivery must not credit twice. |
| BE-sqlite-webhook-overlap | Hardening (Tier 2) | Two overlapping deliveries on SQLite can share one transaction. A savepoint release can precede rollback of both credits (`controller/stripe-webhook-controller.ts:132-147` on #277). | Test independent concurrent deliveries separately. Not a Stage B gate: production uses MariaDB. |
| BE-deposit-retry | Hardening (Tier 2) | FAILED excludes a later genuine success for the same intent (`service/stripe-webhook-service.ts:89-101`, `backend/test/unit/service/stripe-webhook-service.ts:203-209`). | Track same-intent retries separately. S6c starts a fresh intent, so this is not a Stage B gate. |
| BE-deposit-concurrency | Hardening (Tier 2) | No reservation or create idempotency key. Two 1000 starts at 13500 can settle at 15500 against a 15000 cap (`controller/stripe-controller.ts:84-100`, `service/stripe-service.ts:223-235,287-299`). | Define duplicate prevention and concurrent cap policy separately from settlement. |
| BE-activity-schema | Hardening | Required mutation payload marked optional. Nullable balance/transfer fields do not match generated optional fields (`controller/response/financial-mutation-response.ts:31-37`, `service/balance-service.ts:114-119`, `service/transfer-service.ts:158-166`). | Publish accurate required and nullable schemas and regenerate. |
| BE-activity-direction | Hardening | `CreateContainerRequest` requires an ORGAN owner (`controller/container-controller.ts:61,76`, `controller/request/validators/container-request-spec.ts:71`, `controller/request/validators/general-validators.ts:65-68`). The recipient must be that owner and an ORGAN cannot buy (`service/transaction-service.ts:343,397-398`). | No supported mixed-role fixture identified. Consider explicit direction and stable ordering for ties (`service/transaction-service.ts:934-964`, `service/user-service.ts:525-529`). Neither blocks payment. |
| BE-deposit-closure | Hardening (Tier 2) | Deletion checks zero balance but not outstanding deposits. A later transfer can credit a deleted recipient (`service/user-service.ts:422-439`, `service/stripe-service.ts:287-298`, `service/transfer-service.ts:181-195`). | Resolve or cancel payable deposits before closure and reconcile late credits (N3). |
| BE-deposit-token | Hardening (Tier 2) | Deposit policy has no full-token restriction (`controller/stripe-controller.ts:57-64`, `middleware/restriction-middleware.ts:89-94`). | Require a full wallet session and test rejection of restricted POS customer tokens (N1). |
| BE-deposit-lookup | Receipt blocker (new contract) | Processing and recent activity omit older settled deposits. `StripeService.getStripeDeposit` is an internal helper without own authorization (`service/stripe-service.ts:185-195`, `controller/user-controller.ts:1696-1719`). | Implement the approved own-deposit lookup from section 6. Verify linkage, late returns and account isolation before generating a client. |
